import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolve the repo `templates/` directory without relying on POSIX-only paths.
 *
 * Candidates (first hit wins):
 * 1. Walk parents of **this module's directory** (`import.meta.url`) looking for a
 *    child `templates/` that passes `isTemplatesRoot`. Works from `src/templates/`
 *    and from a future `dist/` layout without hard-coding `../../../templates`.
 * 2. Secondary: `cwd/templates` and the same walk up from `cwd` (helps when the
 *    package is invoked from inside the monorepo checkout).
 */
export function resolveDefaultTemplateRoot(
  cwd: string = process.cwd(),
  fromModuleUrl: string = import.meta.url,
): string {
  const candidates: string[] = [];

  for (const start of [path.dirname(fileURLToPath(fromModuleUrl)), path.resolve(cwd)]) {
    let dir = start;
    for (;;) {
      candidates.push(path.join(dir, 'templates'));
      const parent = path.dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }

  const seen = new Set<string>();
  for (const candidate of candidates) {
    const normalized = path.resolve(candidate);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    if (isTemplatesRoot(normalized)) return normalized;
  }

  throw new Error(
    'Cannot resolve templates/ directory (expected node-api and vite-react starters). ' +
      'Pass GenerateOptions.templateRoot explicitly.',
  );
}

/** Non-throwing variant for callers that prefer a stub fallback. */
export function tryResolveDefaultTemplateRoot(
  cwd: string = process.cwd(),
  fromModuleUrl: string = import.meta.url,
): string | undefined {
  try {
    return resolveDefaultTemplateRoot(cwd, fromModuleUrl);
  } catch {
    return undefined;
  }
}

export function isTemplatesRoot(dir: string): boolean {
  return (
    existsSync(path.join(dir, 'node-api', 'template.json')) &&
    existsSync(path.join(dir, 'vite-react', 'template.json'))
  );
}
