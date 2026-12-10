import type { Diagnostic } from '@aaf/validator';

import type { FilePatch, Fixer, FixFailure, FixPatch, ProjectFiles } from './types.js';

export const DETERMINISTIC_FIXER_ID = 'deterministic';

/**
 * Small offline rule set for realistic generated-project failures.
 * Returns `null` for anything it cannot safely fix (most cases).
 */
export class DeterministicFixer implements Fixer {
  readonly id = DETERMINISTIC_FIXER_ID;

  fix(failure: FixFailure, files: ProjectFiles): FixPatch {
    const unused = tryFixUnusedVariable(failure.diagnostics, files);
    if (unused !== null) return unused;

    const missingImport = tryFixMissingGeneratedImport(failure.diagnostics, files);
    if (missingImport !== null) return missingImport;

    const missingScript = tryFixMissingPackageScript(failure, files);
    if (missingScript !== null) return missingScript;

    return null;
  }
}

export function createDeterministicFixer(): Fixer {
  return new DeterministicFixer();
}

/** TS6133: prefix the unused binding with `_` in generated sources. */
function tryFixUnusedVariable(diagnostics: readonly Diagnostic[], files: ProjectFiles): FixPatch {
  const hit = diagnostics.find((d) => d.code === 'TS6133');
  if (hit === undefined) return null;
  const content = files.get(normalizePath(hit.file));
  if (content === undefined) return null;

  const nameMatch = hit.message.match(/'([^']+)'/);
  const name = nameMatch?.[1];
  if (name === undefined || name.startsWith('_')) return null;

  const next = renameBinding(content, name, `_${name}`);
  if (next === null || next === content) return null;

  return {
    reason: `Prefix unused binding '${name}' with underscore (TS6133).`,
    files: [{ path: normalizePath(hit.file), content: next }],
  };
}

/**
 * TS2307: if the missing module resolves to an existing generated file under src/,
 * rewrite the import path to the correct relative specifier.
 */
function tryFixMissingGeneratedImport(
  diagnostics: readonly Diagnostic[],
  files: ProjectFiles,
): FixPatch {
  const hit = diagnostics.find((d) => d.code === 'TS2307');
  if (hit === undefined) return null;
  const moduleMatch = hit.message.match(/Cannot find module '([^']+)'/);
  const requested = moduleMatch?.[1];
  if (requested === undefined) return null;

  const sourceFile = normalizePath(hit.file);
  const sourceContent = files.get(sourceFile);
  if (sourceContent === undefined) return null;

  const baseName = requested
    .split('/')
    .pop()
    ?.replace(/\.(js|ts|tsx)$/, '');
  if (baseName === undefined || baseName === '' || baseName === '.' || baseName === '..') {
    return null;
  }

  const candidates = [...files.keys()].filter((filePath) => {
    const base = filePath.split('/').pop() ?? '';
    const stem = base.replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '');
    return stem === baseName;
  });
  if (candidates.length !== 1) return null;

  const target = candidates[0]!;
  const relative = relativeModuleSpecifier(sourceFile, target);
  if (relative === requested) return null;

  const next = sourceContent.split(requested).join(relative);
  if (next === sourceContent) return null;

  return {
    reason: `Rewrite missing import '${requested}' → '${relative}'.`,
    files: [{ path: sourceFile, content: next }],
  };
}

/**
 * Failed `npm run <script>` because the script is missing from package.json —
 * add a no-op stub for known validation script ids.
 */
function tryFixMissingPackageScript(failure: FixFailure, files: ProjectFiles): FixPatch {
  const step = failure.failedStep;
  if (step === undefined || step.status !== 'failed') return null;
  if (step.id !== 'typecheck' && step.id !== 'build' && step.id !== 'test' && step.id !== 'lint') {
    return null;
  }

  const combined = `${step.stderr}\n${step.stdout}\n${step.error ?? ''}`;
  const missing =
    /Missing script:\s*["']?(\w+)/i.test(combined) ||
    /npm error Missing script:\s*["']?(\w+)/i.test(combined);
  if (!missing) return null;

  const pkgRaw = files.get('package.json');
  if (pkgRaw === undefined) return null;

  let pkg: { scripts?: Record<string, string>; [key: string]: unknown };
  try {
    pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
  } catch {
    return null;
  }

  const scripts = { ...(pkg.scripts ?? {}) };
  if (typeof scripts[step.id] === 'string' && scripts[step.id]!.trim() !== '') return null;

  scripts[step.id] = defaultScriptStub(step.id);
  const next: FilePatch = {
    path: 'package.json',
    content: `${JSON.stringify({ ...pkg, scripts }, null, 2)}\n`,
  };
  return {
    reason: `Add missing package.json script "${step.id}".`,
    files: [next],
  };
}

function defaultScriptStub(id: string): string {
  switch (id) {
    case 'typecheck':
      return 'tsc --noEmit';
    case 'build':
      return 'tsc -p tsconfig.build.json';
    case 'test':
      return 'node --test';
    case 'lint':
      return 'eslint .';
    default:
      return 'node -e "process.exit(0)"';
  }
}

function renameBinding(source: string, from: string, to: string): string | null {
  // Conservative: only rewrite a local const/let/var/function/param-looking binding at a word boundary.
  const pattern = new RegExp(`\\b${escapeRegExp(from)}\\b`, 'g');
  const matches = source.match(pattern);
  if (matches === null || matches.length === 0) return null;
  // Avoid rewriting if it appears too often (likely a real symbol used elsewhere).
  if (matches.length > 4) return null;
  return source.replace(pattern, to);
}

function relativeModuleSpecifier(fromFile: string, toFile: string): string {
  const fromParts = fromFile.split('/').slice(0, -1);
  const toParts = toFile.split('/');
  const toStem = toParts[toParts.length - 1]!.replace(/\.(ts|tsx)$/, '.js');
  const toDir = toParts.slice(0, -1);

  let common = 0;
  while (
    common < fromParts.length &&
    common < toDir.length &&
    fromParts[common] === toDir[common]
  ) {
    common += 1;
  }
  const ups = fromParts.length - common;
  const down = [...toDir.slice(common), toStem];
  const rel = `${'../'.repeat(ups)}${down.join('/')}`;
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function normalizePath(filePath: string): string {
  return filePath.replaceAll('\\', '/');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
