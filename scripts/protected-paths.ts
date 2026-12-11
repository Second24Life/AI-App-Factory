#!/usr/bin/env node
/**
 * Protected-paths check: fails when a change touches files listed in
 * `.github/protected-paths.txt` (owner approval needed — PR label `allow-protected`).
 *
 *   # changed files from git (three-dot diff against the merge base)
 *   node scripts/protected-paths.ts --base origin/master
 *   PROTECTED_PATHS_BASE=origin/master node scripts/protected-paths.ts
 *
 *   # changed files from stdin: NUL-separated (preferred) or one path per line
 *   git diff -z --name-only --no-renames master...HEAD | node scripts/protected-paths.ts --stdin -z
 *
 *   # another list file (CI loads script + list from the base branch)
 *   node scripts/protected-paths.ts --base origin/master --list /tmp/protected-paths.txt
 *
 * Exit codes: 0 = no protected changes, 1 = protected changes found, 2 = usage / git error.
 *
 * Imports only `node:` modules and uses erasable TypeScript only, so Node 24 runs it
 * directly (type stripping) without `npm ci` — CI runs the base branch's copy this way.
 *
 * Glob matching uses a small built-in matcher instead of `path.matchesGlob`: the latter is
 * still experimental on Node 22 (our minimum engine) and its result depends on the host
 * separator, while this check must behave the same on Windows and Linux. Matching is
 * case-insensitive so `agents.md` cannot slip past on case-insensitive file systems.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const DEFAULT_LIST_PATH = '.github/protected-paths.txt';

/** Parse the list file: one glob per line, `#` starts a comment, blank lines ignored. */
export function parseProtectedList(text: string): string[] {
  const globs: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const hash = rawLine.indexOf('#');
    const line = (hash === -1 ? rawLine : rawLine.slice(0, hash)).trim();
    if (line !== '') globs.push(normalizePath(line));
  }
  return globs;
}

/**
 * Repo-relative POSIX form: `\` → `/`, `//`, `/./` and `a/../` resolved, no leading `./`
 * or `/`. Throws for a path that escapes the repository root (`../x`).
 */
export function normalizePath(file: string): string {
  const slashed = file.trim().replaceAll('\\', '/');
  if (slashed === '') return '';
  const resolved = path.posix.normalize(slashed).replace(/^\/+/, '');
  if (resolved === '..' || resolved.startsWith('../')) {
    throw new Error(`Path escapes the repository root: ${JSON.stringify(file)}`);
  }
  if (resolved === '.' || resolved === './') return '';
  return resolved.replace(/\/+$/, '');
}

/**
 * Undo git's C-style quoting (`core.quotePath`): `"…"` with `\\`, `\"`, `\t`, `\n`, and
 * `\ooo` octal UTF-8 bytes. Unquoted input is returned as is.
 */
export function unquoteGitPath(raw: string): string {
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) return raw;
  const body = raw.slice(1, -1);
  const bytes: number[] = [];
  const simple: Record<string, number> = {
    a: 7,
    b: 8,
    t: 9,
    n: 10,
    v: 11,
    f: 12,
    r: 13,
    '"': 34,
    '\\': 92,
  };
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i]!;
    if (ch !== '\\') {
      bytes.push(...Buffer.from(ch, 'utf8'));
      continue;
    }
    const next = body[i + 1];
    if (next !== undefined && /[0-7]/.test(next)) {
      const oct = body.slice(i + 1, i + 4);
      bytes.push(Number.parseInt(oct, 8));
      i += oct.length;
      continue;
    }
    const code = next !== undefined ? simple[next] : undefined;
    if (code === undefined) return raw; // not a git-quoted name; leave untouched
    bytes.push(code);
    i += 1;
  }
  return Buffer.from(bytes).toString('utf8');
}

/** Split command / stdin output into paths: NUL-separated with `nul`, else by line. */
export function splitPathList(text: string, nul: boolean): string[] {
  const parts = nul ? text.split('\0') : text.split(/\r?\n/).map(unquoteGitPath);
  return parts.filter((p) => p.trim() !== '');
}

/**
 * Convert a glob to an anchored, case-insensitive RegExp.
 * Supported: `**` (any depth, including zero dirs), `*` (within one segment), `?` (one char).
 * Everything else is literal.
 */
export function globToRegExp(glob: string): RegExp {
  const g = normalizePath(glob);
  let out = '';
  let i = 0;
  while (i < g.length) {
    const ch = g[i]!;
    if (ch === '*') {
      if (g[i + 1] === '*') {
        const atSegmentStart = i === 0 || g[i - 1] === '/';
        const next = g[i + 2];
        if (atSegmentStart && next === '/') {
          out += '(?:.*/)?'; // `**/` → zero or more leading directories
          i += 3;
          continue;
        }
        if (atSegmentStart && next === undefined && out.endsWith('/')) {
          out = `${out.slice(0, -1)}(?:/.*)?`; // `dir/**` → dir itself or anything below
          i += 2;
          continue;
        }
        out += '.*';
        i += 2;
        continue;
      }
      out += '[^/]*';
      i += 1;
      continue;
    }
    if (ch === '?') {
      out += '[^/]';
      i += 1;
      continue;
    }
    out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    i += 1;
  }
  return new RegExp(`^${out}$`, 'i');
}

/**
 * Changed files (any separator style) that match at least one protected glob.
 * Throws if a path escapes the repository root.
 */
export function findProtectedChanges(
  changedFiles: readonly string[],
  globs: readonly string[],
): string[] {
  const matchers = globs.map(globToRegExp);
  const hits = new Set<string>();
  for (const raw of changedFiles) {
    const file = normalizePath(raw);
    if (file === '') continue;
    if (matchers.some((re) => re.test(file))) hits.add(file);
  }
  return [...hits].sort();
}

/**
 * Files changed between the merge base of `base` and HEAD.
 * `--no-renames`: a rename shows as delete(old) + add(new), so both names are checked.
 * `-z`: names are NUL-separated and never C-quoted (non-ASCII, quotes, tabs survive).
 */
export function changedFilesFromGit(base: string, cwd?: string): string[] {
  // Reject option-like refs so the value can never become a git flag.
  if (base.startsWith('-') || /\s/.test(base)) {
    throw new Error(`Invalid base ref "${base}"`);
  }
  const out = execFileSync('git', ['diff', '-z', '--name-only', '--no-renames', `${base}...HEAD`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    ...(cwd !== undefined ? { cwd } : {}),
  });
  return splitPathList(out, true);
}

export function main(argv: readonly string[], env: NodeJS.ProcessEnv = process.env): number {
  const { values } = parseArgs({
    args: [...argv],
    options: {
      base: { type: 'string' },
      stdin: { type: 'boolean', default: false },
      null: { type: 'boolean', short: 'z', default: false },
      list: { type: 'string', default: DEFAULT_LIST_PATH },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
  });

  if (values.help) {
    console.log(
      'Usage: protected-paths.ts (--stdin [-z] | --base <ref>) [--list <file>]\n' +
        '  --base   git ref to diff against (default: env PROTECTED_PATHS_BASE)\n' +
        '  --stdin  read changed paths from stdin; -z for NUL-separated input\n' +
        `  --list   protected globs file (default: ${DEFAULT_LIST_PATH})`,
    );
    return 0;
  }

  const globs = parseProtectedList(readFileSync(values.list, 'utf8'));
  let changed: string[];
  if (values.stdin) {
    changed = splitPathList(readFileSync(0, 'utf8'), values.null);
  } else {
    const base = values.base?.trim() || env.PROTECTED_PATHS_BASE?.trim();
    if (!base) {
      console.error('protected-paths: pass --stdin or --base <ref> (or PROTECTED_PATHS_BASE).');
      return 2;
    }
    changed = changedFilesFromGit(base);
  }

  const hits = findProtectedChanges(changed, globs);
  if (hits.length === 0) {
    console.log('protected-paths: no protected files changed.');
    return 0;
  }
  console.error('protected-paths: this change touches protected files (owner approval needed):');
  for (const file of hits) console.error(`  ${JSON.stringify(file)}`);
  console.error('Ask the owner to add the `allow-protected` label to the PR if this is intended.');
  return 1;
}

const isEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntry) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`protected-paths: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 2;
  }
}
