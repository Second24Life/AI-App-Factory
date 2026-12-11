import { modelForRole, type LlmConfig, type LlmProvider, type LlmRole } from '@aaf/llm';

import { assertAllowedRelativePath } from './apply-patch.js';
import type { FilePatch, Fixer, FixFailure, FixPatch, ProjectFiles } from './types.js';

export const LLM_FIXER_ID = 'llm';
export const LLM_ESCALATE_FIXER_ID = 'llm-escalate';

/** Hard caps against prompt-injection / DoS via huge model output. */
export const LLM_PATCH_MAX_FILES = 8;
export const LLM_PATCH_MAX_FILE_BYTES = 200_000;
export const LLM_PATCH_MAX_TOTAL_BYTES = 500_000;

/** Response token limit for fix / escalate; override with `AAF_LLM_MAX_TOKENS[_FIX]`. */
export const FIX_DEFAULT_MAX_TOKENS = 8192;

const PATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    reason: { type: 'string' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          path: { type: 'string' },
          content: { type: 'string' },
        },
        required: ['path', 'content'],
      },
    },
  },
  required: ['reason', 'files'],
} as const;

const SYSTEM_PROMPT = [
  'You repair a generated TypeScript project so typecheck/build/test pass.',
  'Reply with one JSON object: {"reason":"...","files":[{"path":"relative/posix","content":"full file"}]}',
  'Only edit application source under src/ (TypeScript/JavaScript).',
  'Never create or modify test files (*.test.*, *.spec.*, tests/, test/, __tests__/).',
  'Never modify package.json, lockfiles, .npmrc, tsconfig, vite/eslint/webpack configs, .git, or node_modules.',
  'Prefer minimal full-file replacements.',
].join(' ');

/** Paths the LLM may never rewrite (executed or sensitive during validate). */
const DENIED_BASENAME = new Set([
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '.npmrc',
  '.yarnrc',
  '.yarnrc.yml',
  '.pnpmfile.cjs',
  '.aaf-output.json',
]);

const DENIED_PATH_RE =
  /(?:^|\/)(?:\.npmrc|\.yarnrc(?:\.yml)?|\.pnpmfile\.cjs|tsconfig(?:\.[^/]+)?\.json|jsconfig(?:\.[^/]+)?\.json|vite\.config\.[^/]+|vitest\.config\.[^/]+|eslint\.config\.[^/]+|\.eslintrc(?:\.[^/]+)?|prettier\.config\.[^/]+|\.prettierrc(?:\.[^/]+)?|webpack\.config\.[^/]+|rollup\.config\.[^/]+|next\.config\.[^/]+|babel\.config\.[^/]+|\.babelrc(?:\.[^/]+)?)$/i;

// Only application source under src/ — never tests. Generated node-api runs
// `node --test` on src test globs during --validate, so a fixer-written
// "*.test.*" / "*.spec.*" file would execute arbitrary code.
const ALLOWED_PATH_RE = /^src(?:\/.+)?\.(?:ts|tsx|js|jsx|mjs|cjs)$/i;
const TEST_PATH_RE =
  /(?:^|\/)(?:tests|test|__tests__)(?:\/|$)|(?:^|\/)[^/]+\.(?:test|spec)\.[^/]+$/i;

export interface LlmFixerOptions {
  provider: LlmProvider;
  config: LlmConfig;
  /** Model role. Default `fix`; use `escalate` for Opus after exhaustion. */
  role?: LlmRole;
  /** Override fixer id (tests / escalate wrapper). */
  id?: string;
}

/**
 * LLM fixer: asks the model for full-file patches, then filters through path safety
 * and size caps before returning. Unsafe / invalid / oversized output → `null`.
 *
 * `package.json` (including `scripts` / `bin` / lifecycle fields) is never patchable:
 * validate runs `npm run typecheck|lint|build|test`, so a rewritten script is RCE.
 * Test files are never patchable: generated `npm test` would execute them.
 */
export class LlmFixer implements Fixer {
  readonly id: string;
  private readonly provider: LlmProvider;
  private readonly config: LlmConfig;
  private readonly role: LlmRole;

  constructor(options: LlmFixerOptions) {
    this.provider = options.provider;
    this.config = options.config;
    this.role = options.role ?? 'fix';
    this.id = options.id ?? (this.role === 'escalate' ? LLM_ESCALATE_FIXER_ID : LLM_FIXER_ID);
  }

  async fix(failure: FixFailure, files: ProjectFiles): Promise<FixPatch> {
    const model = modelForRole(this.config, this.role);
    const prompt = buildFixPrompt(failure, files);

    let raw: string;
    try {
      const result = await this.provider.complete({
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: prompt }],
        model,
        responseFormat: 'json',
        jsonSchema: {
          name: 'fix_patch',
          schema: PATCH_SCHEMA as unknown as Record<string, unknown>,
          strict: true,
        },
        temperature: 0,
        maxTokens: this.config.maxTokens?.[this.role] ?? FIX_DEFAULT_MAX_TOKENS,
        ...(this.config.reasoningEffort !== undefined
          ? { reasoningEffort: this.config.reasoningEffort }
          : {}),
      });
      if (result.truncated) return null;
      raw = result.text;
    } catch {
      return null;
    }

    return parseSafePatch(raw);
  }
}

export function createLlmFixer(options: LlmFixerOptions): LlmFixer {
  return new LlmFixer(options);
}

/**
 * Parse model JSON and keep only allowlisted, size-capped source/test files.
 * Rejects the whole patch when any file is oversize or the batch exceeds caps
 * (fail closed — do not partially apply a hostile oversized dump).
 */
export function parseSafePatch(raw: string): FixPatch {
  const parsed = safeJson(raw);
  if (parsed === null || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.reason !== 'string' || !Array.isArray(obj.files)) return null;
  if (obj.files.length === 0 || obj.files.length > LLM_PATCH_MAX_FILES) return null;

  const files: FilePatch[] = [];
  let totalBytes = 0;

  for (const item of obj.files) {
    if (item === null || typeof item !== 'object') return null;
    const file = item as Record<string, unknown>;
    if (typeof file.path !== 'string' || typeof file.content !== 'string') return null;

    const rel = normalizeRel(file.path);
    if (rel === undefined || !isLlmPatchablePath(rel)) return null;

    const bytes = Buffer.byteLength(file.content, 'utf8');
    if (bytes > LLM_PATCH_MAX_FILE_BYTES) return null;
    totalBytes += bytes;
    if (totalBytes > LLM_PATCH_MAX_TOTAL_BYTES) return null;

    try {
      assertAllowedRelativePath(rel);
    } catch {
      return null;
    }

    files.push({ path: rel, content: file.content });
  }

  if (files.length === 0) return null;
  return { reason: obj.reason, files };
}

/** True when the LLM fixer is allowed to write this relative path. */
export function isLlmPatchablePath(rel: string): boolean {
  const normalized = normalizeRel(rel);
  if (normalized === undefined) return false;
  const base = normalized.split('/').pop()?.toLowerCase() ?? '';
  if (DENIED_BASENAME.has(base)) return false;
  if (DENIED_PATH_RE.test(normalized)) return false;
  if (TEST_PATH_RE.test(normalized)) return false;
  return ALLOWED_PATH_RE.test(normalized);
}

function normalizeRel(path: string): string | undefined {
  const rel = path.replaceAll('\\', '/').replace(/^\.\//, '');
  if (rel === '' || rel.startsWith('/') || rel.includes('..')) return undefined;
  return rel;
}

function buildFixPrompt(failure: FixFailure, files: ProjectFiles): string {
  const failed = failure.failedStep;
  const diagnostics = failure.diagnostics.slice(0, 20).map((d) => ({
    code: d.code,
    file: d.file,
    message: d.message,
    line: d.line,
  }));
  const relevantPaths = new Set<string>();
  for (const d of failure.diagnostics) {
    if (d.file) {
      const rel = d.file.replaceAll('\\', '/');
      if (isLlmPatchablePath(rel)) relevantPaths.add(rel);
    }
  }
  if (relevantPaths.size === 0) {
    for (const key of files.keys()) {
      if (!isLlmPatchablePath(key)) continue;
      relevantPaths.add(key);
      if (relevantPaths.size >= 12) break;
    }
  }

  const snippets: Record<string, string> = {};
  for (const path of relevantPaths) {
    const content = files.get(path);
    if (content !== undefined) {
      snippets[path] =
        content.length > 8_000 ? `${content.slice(0, 8_000)}\n/* …truncated… */` : content;
    }
  }

  return [
    `Iteration: ${failure.iteration}`,
    `Failed step: ${failed?.id ?? 'unknown'} (exit ${failed?.exitCode ?? 'null'})`,
    `Diagnostics: ${JSON.stringify(diagnostics)}`,
    failed?.stderr ? `stderr tail:\n${failed.stderr.slice(-2_000)}` : '',
    `Files:\n${JSON.stringify(snippets)}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function safeJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  const body = fenced?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}
