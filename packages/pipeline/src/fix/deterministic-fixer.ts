import type { FilePatch, Fixer, FixFailure, FixPatch, ProjectFiles } from './types.js';

export const DETERMINISTIC_FIXER_ID = 'deterministic';

/**
 * Small offline rule set for realistic generated-project failures.
 * Returns `null` for anything it cannot safely fix (most cases).
 *
 * Reachable rules:
 * - TS2307 missing import → rewrite to a unique generated module (keeps original extension)
 * - Missing package.json script for a failed typecheck/build/test/lint step
 *
 * TS6133 (unused locals) is intentionally omitted: templates do not enable
 * `noUnusedLocals`, so that diagnostic never fires on generated projects.
 */
export class DeterministicFixer implements Fixer {
  readonly id = DETERMINISTIC_FIXER_ID;

  fix(failure: FixFailure, files: ProjectFiles): FixPatch {
    const missingImport = tryFixMissingGeneratedImport(failure, files);
    if (missingImport !== null) return missingImport;

    const missingScript = tryFixMissingPackageScript(failure, files);
    if (missingScript !== null) return missingScript;

    return null;
  }
}

export function createDeterministicFixer(): Fixer {
  return new DeterministicFixer();
}

/**
 * TS2307: if the missing module resolves to an existing generated file,
 * rewrite only the matched import specifier, keeping the original extension
 * (`.ts` for node-api, `.js` when that was requested, etc.).
 */
function tryFixMissingGeneratedImport(failure: FixFailure, files: ProjectFiles): FixPatch {
  const hit = failure.diagnostics.find((d) => d.code === 'TS2307' && d.file !== '');
  if (hit === undefined) return null;
  const moduleMatch = hit.message.match(/Cannot find module '([^']+)'/);
  const requested = moduleMatch?.[1];
  if (requested === undefined) return null;

  const sourceFile = normalizePath(hit.file);
  const sourceContent = files.get(sourceFile);
  if (sourceContent === undefined) return null;

  const requestedBase = requested.split('/').pop() ?? '';
  const extMatch = requestedBase.match(/(\.[a-zA-Z0-9]+)$/);
  const requestedExt = extMatch?.[1] ?? '';
  const baseName = requestedBase.replace(/\.(js|ts|tsx|mjs|cjs)$/, '');
  if (baseName === '' || baseName === '.' || baseName === '..') return null;

  const candidates = [...files.keys()].filter((filePath) => {
    const base = filePath.split('/').pop() ?? '';
    const stem = base.replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '');
    return stem === baseName;
  });
  if (candidates.length !== 1) return null;

  const target = candidates[0]!;
  const relative = relativeModuleSpecifier(sourceFile, target, requestedExt);
  if (relative === requested) return null;

  const next = replaceFirstImportSpecifier(sourceContent, requested, relative);
  if (next === null || next === sourceContent) return null;

  return {
    reason: `Rewrite missing import '${requested}' → '${relative}'.`,
    files: [{ path: sourceFile, content: next }],
  };
}

/**
 * Failed `npm run <script>` because the script is missing from package.json —
 * add a stub for known validation script ids. Reachable when project steps always
 * attempt typecheck/build even if the script key is absent.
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

/** Replace only the first import/require of `from` with `to`. */
function replaceFirstImportSpecifier(source: string, from: string, to: string): string | null {
  const patterns = [
    new RegExp(`(from\\s+['"])${escapeRegExp(from)}(['"])`),
    new RegExp(`(import\\s*\\(\\s*['"])${escapeRegExp(from)}(['"]\\s*\\))`),
    new RegExp(`(require\\s*\\(\\s*['"])${escapeRegExp(from)}(['"]\\s*\\))`),
  ];
  for (const pattern of patterns) {
    if (pattern.test(source)) {
      return source.replace(pattern, `$1${to}$2`);
    }
  }
  return null;
}

function relativeModuleSpecifier(fromFile: string, toFile: string, requestedExt: string): string {
  const fromParts = fromFile.split('/').slice(0, -1);
  const toParts = toFile.split('/');
  const toBase = toParts[toParts.length - 1]!;
  const toStem = toBase.replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '');
  // Keep the caller's extension when present; otherwise keep the file's own extension
  // (node-api imports use `.ts`).
  const ext =
    requestedExt !== ''
      ? requestedExt
      : ((toBase.match(/(\.[a-zA-Z0-9]+)$/)?.[1] ?? '.ts') as string);
  const toDir = toParts.slice(0, -1);
  const toName = `${toStem}${ext}`;

  let common = 0;
  while (
    common < fromParts.length &&
    common < toDir.length &&
    fromParts[common] === toDir[common]
  ) {
    common += 1;
  }
  const ups = fromParts.length - common;
  const down = [...toDir.slice(common), toName];
  const rel = `${'../'.repeat(ups)}${down.join('/')}`;
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function normalizePath(filePath: string): string {
  return filePath.replaceAll('\\', '/');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
