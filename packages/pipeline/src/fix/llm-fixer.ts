import { modelForRole, type LlmConfig, type LlmProvider, type LlmRole } from '@aaf/llm';

import { assertAllowedRelativePath } from './apply-patch.js';
import type { FilePatch, Fixer, FixFailure, FixPatch, ProjectFiles } from './types.js';

export const LLM_FIXER_ID = 'llm';
export const LLM_ESCALATE_FIXER_ID = 'llm-escalate';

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
  'Only edit existing project files or create missing source files under the project root.',
  'Never touch .git, node_modules, or .aaf-output.json. Prefer minimal full-file replacements.',
].join(' ');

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
 * (`assertAllowedRelativePath`) before returning. Unsafe / invalid output → `null`.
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
        maxTokens: 8192,
      });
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

/** Parse model JSON and drop any path that fails safety checks. */
export function parseSafePatch(raw: string): FixPatch {
  const parsed = safeJson(raw);
  if (parsed === null || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.reason !== 'string' || !Array.isArray(obj.files)) return null;

  const files: FilePatch[] = [];
  for (const item of obj.files) {
    if (item === null || typeof item !== 'object') continue;
    const file = item as Record<string, unknown>;
    if (typeof file.path !== 'string' || typeof file.content !== 'string') continue;
    const rel = file.path.replaceAll('\\', '/').replace(/^\.\//, '');
    if (rel === '' || rel.startsWith('/') || rel.includes('..')) continue;
    try {
      assertAllowedRelativePath(rel);
    } catch {
      continue;
    }
    files.push({ path: rel, content: file.content });
  }

  if (files.length === 0) return null;
  return { reason: obj.reason, files };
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
    if (d.file) relevantPaths.add(d.file.replaceAll('\\', '/'));
  }
  if (relevantPaths.size === 0) {
    for (const key of files.keys()) {
      if (key.endsWith('.ts') || key.endsWith('.tsx') || key === 'package.json') {
        relevantPaths.add(key);
      }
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
