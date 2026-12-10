import { randomBytes } from 'node:crypto';
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath as fsRealpath,
  rename as fsRename,
  rm as fsRm,
  stat,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { writeTree, type ValidatorTree } from '@aaf/validator';

import { PipelineStageError } from './errors.js';

/** Ownership marker written into every packaged `outDir`. */
export const AAF_OUTPUT_MARKER = '.aaf-output.json';

/** Value of `generator` inside {@link AAF_OUTPUT_MARKER}. */
export const AAF_OUTPUT_GENERATOR = 'aaf';

export interface AafOutputMarker {
  generator: string;
  version: string;
  createdAt: string;
}

/** Minimal path API so win32 behavior can be tested on any host. */
export interface PathOps {
  resolve: (...paths: string[]) => string;
  dirname: (p: string) => string;
  basename: (p: string, suffix?: string) => string;
  join: (...paths: string[]) => string;
  relative: (from: string, to: string) => string;
  parse: (p: string) => path.ParsedPath;
  isAbsolute: (p: string) => boolean;
  readonly sep: string;
}

export interface OutDirOptions {
  /** Working directory used for safety checks (default: `process.cwd()`). */
  cwd?: string;
  /** Home directory used for safety checks (default: `os.homedir()`). */
  home?: string;
  /**
   * Factory repository root (directory that contains `.git`).
   * Default: discovered by walking up from this package.
   * Pass `null` to skip repo-root checks (tests).
   */
  repoRoot?: string | null;
  /** Override `process.platform` (win32 case / root tests). */
  platform?: NodeJS.Platform;
  /** Path implementation (default: `node:path`; pass `path.win32` in tests). */
  path?: PathOps;
  /** `fs.realpath` override. */
  realpath?: (p: string) => Promise<string>;
  /** `fs.rename` override (atomic swap / failure injection). */
  rename?: (from: string, to: string) => Promise<void>;
  /** `fs.rm` override. */
  rm?: (
    target: string,
    opts?: { recursive?: boolean; force?: boolean; maxRetries?: number; retryDelay?: number },
  ) => Promise<void>;
  /** Random id for sibling temp/old directories. */
  randomId?: () => string;
  /** Version written into the ownership marker (default: this package's package.json). */
  version?: string;
  /** Optional hook after the temp tree is written (tests). */
  afterTempWrite?: (tmpDir: string) => Promise<void>;
  /** Warning sink when post-swap cleanup of the old dir fails (default: `console.warn`). */
  warn?: (message: string) => void;
}

let cachedPackageVersion: string | undefined;

/**
 * Fail-fast gate for `outDir` before expensive pipeline stages.
 * Missing / empty dirs are fine; non-empty dirs require `overwrite` **and**
 * an aaf ownership marker. Directories that contain `.git` are always refused.
 */
export async function assertOutDirReady(
  outDir: string,
  overwrite: boolean,
  options: OutDirOptions = {},
): Promise<void> {
  const p = pathOps(options);
  const resolved = p.resolve(outDir);
  await assertSafeOutDir(resolved, options);

  const state = await inspectOutDir(resolved, options);
  if (state.kind === 'missing') return;
  if (state.kind === 'not-directory') {
    throw new PipelineStageError('package', `Output path is not a directory: ${resolved}`);
  }
  if (state.kind === 'symlink') {
    throw symlinkRefusedError(resolved);
  }
  if (!state.nonEmpty) return;

  if (!overwrite) {
    throw new PipelineStageError('package', `Output directory is not empty: ${resolved}`);
  }
  assertClearAllowed(resolved, state);
}

/**
 * Package `tree` into `outDir` atomically:
 * write to a sibling temp dir → rename outDir aside → rename temp into place → delete old.
 * On failure, rolls back and removes the temp dir. Always writes {@link AAF_OUTPUT_MARKER}.
 */
export async function writePackagedTree(
  tree: ValidatorTree,
  outDir: string,
  overwrite: boolean,
  options: OutDirOptions = {},
): Promise<void> {
  const p = pathOps(options);
  const rename = options.rename ?? fsRename;
  const rm = options.rm ?? fsRm;
  const resolved = p.resolve(outDir);

  await assertOutDirReady(resolved, overwrite, options);

  const parent = p.dirname(resolved);
  await mkdir(parent, { recursive: true });

  const id = (options.randomId ?? defaultRandomId)();
  const base = p.basename(resolved);
  const tmpDir = p.join(parent, `${base}.aaf-tmp-${id}`);
  const oldDir = p.join(parent, `${base}.aaf-old-${id}`);

  await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  await rm(oldDir, { recursive: true, force: true }).catch(() => undefined);

  try {
    await mkdir(tmpDir, { recursive: true });
    await writeTree(tree, tmpDir);
    await writeAafOutputMarker(tmpDir, options);
    if (options.afterTempWrite) {
      await options.afterTempWrite(tmpDir);
    }

    const state = await inspectOutDir(resolved, options);
    if (state.kind === 'missing') {
      await rename(tmpDir, resolved);
      return;
    }
    if (state.kind === 'symlink') {
      throw symlinkRefusedError(resolved);
    }
    if (state.kind === 'not-directory') {
      throw new PipelineStageError('package', `Output path is not a directory: ${resolved}`);
    }
    if (state.nonEmpty) {
      assertClearAllowed(resolved, state);
    }

    await rename(resolved, oldDir);
    try {
      await rename(tmpDir, resolved);
    } catch (error) {
      try {
        await rename(oldDir, resolved);
      } catch (rollbackError) {
        throw new PipelineStageError(
          'package',
          `Failed to replace output directory and rollback also failed: ${errorMessage(error)}`,
          { cause: rollbackError },
        );
      }
      throw error;
    }

    try {
      await rm(oldDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch (cleanupError) {
      const warn = options.warn ?? console.warn;
      warn(
        `aaf: failed to remove previous output directory ${oldDir}: ${errorMessage(cleanupError)}`,
      );
    }
  } catch (error) {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    if (error instanceof PipelineStageError) throw error;
    throw error;
  }
}

/** Shared non-empty check used by the early gate and the package stage. */
export async function isNonEmptyDir(dir: string, options: OutDirOptions = {}): Promise<boolean> {
  const p = pathOps(options);
  const entries = await readdir(p.resolve(dir));
  return entries.length > 0;
}

export async function hasAafOutputMarker(
  dir: string,
  options: OutDirOptions = {},
): Promise<boolean> {
  const marker = await readAafOutputMarker(dir, options);
  return marker !== null;
}

export async function readAafOutputMarker(
  dir: string,
  options: OutDirOptions = {},
): Promise<AafOutputMarker | null> {
  const p = pathOps(options);
  try {
    const raw = await readFile(p.join(p.resolve(dir), AAF_OUTPUT_MARKER), 'utf8');
    const parsed = JSON.parse(raw) as Partial<AafOutputMarker>;
    if (parsed.generator !== AAF_OUTPUT_GENERATOR) return null;
    if (typeof parsed.version !== 'string' || typeof parsed.createdAt !== 'string') return null;
    return {
      generator: AAF_OUTPUT_GENERATOR,
      version: parsed.version,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

export async function writeAafOutputMarker(
  dir: string,
  options: OutDirOptions = {},
): Promise<AafOutputMarker> {
  const p = pathOps(options);
  const marker: AafOutputMarker = {
    generator: AAF_OUTPUT_GENERATOR,
    version: options.version ?? (await readPackageVersion()),
    createdAt: new Date().toISOString(),
  };
  await writeFile(
    p.join(p.resolve(dir), AAF_OUTPUT_MARKER),
    `${JSON.stringify(marker, null, 2)}\n`,
  );
  return marker;
}

async function readPackageVersion(): Promise<string> {
  if (cachedPackageVersion !== undefined) return cachedPackageVersion;
  try {
    const pkgPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json');
    const raw = await readFile(pkgPath, 'utf8');
    const pkg = JSON.parse(raw) as { version?: unknown };
    cachedPackageVersion = typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    cachedPackageVersion = '0.0.0';
  }
  return cachedPackageVersion;
}

/**
 * Refuse destinations that must never be treated as a generated project root.
 * Compares **real** paths (symlink-aware) for outDir, cwd, home, and repo root.
 *
 * Policy when `--out` is a symlink: **refuse** (do not replace or follow the link as outDir).
 * Paths that resolve into the home directory via a symlink from outside home are also refused.
 */
export async function assertSafeOutDir(outDir: string, options: OutDirOptions = {}): Promise<void> {
  const p = pathOps(options);
  const platform = options.platform ?? process.platform;
  const resolved = p.resolve(outDir);

  if (resolved.includes('\0')) {
    throw new PipelineStageError(
      'package',
      'Refusing output directory: path contains invalid characters.',
    );
  }

  const cwd = p.resolve(options.cwd ?? process.cwd());
  const home = p.resolve(options.home ?? os.homedir());
  const realpath = options.realpath ?? fsRealpath;

  const realOut = await resolveRealPath(resolved, realpath, p, platform);
  const realCwd = await resolveRealPath(cwd, realpath, p, platform);
  const realHome = await resolveRealPath(home, realpath, p, platform);

  if (isFileSystemRoot(realOut, p, platform) || isFileSystemRoot(resolved, p, platform)) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is the filesystem root (${resolved}).`,
    );
  }

  if (samePath(realOut, realHome, platform) || samePath(resolved, home, platform)) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is the home directory (${resolved}).`,
    );
  }

  if (
    isStrictAncestor(realOut, realHome, p, platform) ||
    isStrictAncestor(resolved, home, p, platform)
  ) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is an ancestor of the home directory (${resolved}).`,
    );
  }

  // Symlink escape: logical path outside home, real path inside/equal home.
  if (
    isInsideOrEqual(realHome, realOut, p, platform) &&
    !isInsideOrEqual(home, resolved, p, platform) &&
    !isInsideOrEqual(realHome, resolved, p, platform)
  ) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path resolves into the home directory via a symlink (${resolved}).`,
    );
  }

  if (samePath(realOut, realCwd, platform) || samePath(resolved, cwd, platform)) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is the current working directory (${resolved}).`,
    );
  }

  if (
    isStrictAncestor(realOut, realCwd, p, platform) ||
    isStrictAncestor(resolved, cwd, p, platform)
  ) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is an ancestor of the working directory (${resolved}).`,
    );
  }

  const repoRoot = await resolveRepoRoot(options, p, realpath, platform);
  if (repoRoot !== null) {
    const realRepo = await resolveRealPath(repoRoot, realpath, p, platform);
    if (samePath(realOut, realRepo, platform) || samePath(resolved, repoRoot, platform)) {
      throw new PipelineStageError(
        'package',
        `Refusing output directory: path is the factory repository root (${resolved}).`,
      );
    }
    if (
      isStrictAncestor(realOut, realRepo, p, platform) ||
      isStrictAncestor(resolved, repoRoot, p, platform)
    ) {
      throw new PipelineStageError(
        'package',
        `Refusing output directory: path is an ancestor of the factory repository (${resolved}).`,
      );
    }

    const gitDir = p.join(realRepo, '.git');
    if (samePath(realOut, gitDir, platform) || isInsideOrEqual(gitDir, realOut, p, platform)) {
      throw new PipelineStageError(
        'package',
        `Refusing output directory: path is inside the factory repository .git directory (${resolved}).`,
      );
    }
  }
}

type OutDirState =
  | { kind: 'missing' }
  | { kind: 'not-directory' }
  | { kind: 'symlink' }
  | { kind: 'directory'; nonEmpty: boolean; hasMarker: boolean; hasGit: boolean };

async function inspectOutDir(resolved: string, options: OutDirOptions): Promise<OutDirState> {
  const p = pathOps(options);
  try {
    const linkInfo = await lstat(resolved);
    if (linkInfo.isSymbolicLink()) {
      return { kind: 'symlink' };
    }
    if (!linkInfo.isDirectory()) {
      return { kind: 'not-directory' };
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return { kind: 'missing' };
    throw error;
  }

  const nonEmpty = await isNonEmptyDir(resolved, options);
  const hasMarker = await hasAafOutputMarker(resolved, options);
  const hasGit = await hasGitEntry(resolved, p);
  return { kind: 'directory', nonEmpty, hasMarker, hasGit };
}

function assertClearAllowed(
  resolved: string,
  state: Extract<OutDirState, { kind: 'directory' }>,
): void {
  if (state.hasGit) {
    throw new PipelineStageError(
      'package',
      `Refusing to clear a directory that contains .git (${resolved}). Remove .git or choose another --out.`,
    );
  }
  if (!state.hasMarker) {
    throw new PipelineStageError(
      'package',
      `Refusing to clear a directory not created by aaf; remove it manually or choose another --out (${resolved}).`,
    );
  }
}

async function hasGitEntry(dir: string, p: PathOps): Promise<boolean> {
  try {
    const info = await lstat(p.join(dir, '.git'));
    return info.isDirectory() || info.isFile() || info.isSymbolicLink();
  } catch {
    return false;
  }
}

function symlinkRefusedError(resolved: string): PipelineStageError {
  return new PipelineStageError(
    'package',
    `Refusing output directory: path is a symbolic link (${resolved}). Pass a real directory path instead.`,
  );
}

async function resolveRepoRoot(
  options: OutDirOptions,
  p: PathOps,
  realpath: (target: string) => Promise<string>,
  platform: NodeJS.Platform,
): Promise<string | null> {
  if (options.repoRoot === null) return null;
  if (options.repoRoot !== undefined) {
    return p.resolve(options.repoRoot);
  }

  let dir = p.dirname(fileURLToPath(import.meta.url));
  for (;;) {
    try {
      await stat(p.join(dir, '.git'));
      return await resolveRealPath(dir, realpath, p, platform);
    } catch {
      const parent = p.dirname(dir);
      if (samePath(parent, dir, platform)) return null;
      dir = parent;
    }
  }
}

/**
 * Real path of `target`, or of the nearest existing ancestor joined with the
 * missing suffix when `target` does not exist yet.
 */
export async function resolveRealPath(
  target: string,
  realpath: (p: string) => Promise<string> = fsRealpath,
  p: PathOps = path,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  const resolved = p.resolve(target);
  const missing: string[] = [];
  let probe = resolved;

  for (;;) {
    try {
      const real = await realpath(probe);
      if (missing.length === 0) return real;
      return p.resolve(real, ...missing.reverse());
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      // ENOTDIR: an intermediate component is a file (e.g. worktree `.git` file + `/x`).
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = p.dirname(probe);
      if (samePath(parent, probe, platform)) {
        return resolved;
      }
      missing.push(p.basename(probe));
      probe = parent;
    }
  }
}

function pathOps(options: OutDirOptions): PathOps {
  return options.path ?? path;
}

function isFileSystemRoot(resolved: string, p: PathOps, platform: NodeJS.Platform): boolean {
  const root = p.parse(resolved).root;
  if (!root) return false;
  return samePath(resolved, root, platform);
}

function isStrictAncestor(
  ancestor: string,
  descendant: string,
  p: PathOps,
  platform: NodeJS.Platform,
): boolean {
  if (samePath(ancestor, descendant, platform)) return false;
  const rel = p.relative(ancestor, descendant);
  return rel !== '' && !rel.startsWith(`..${p.sep}`) && rel !== '..' && !p.isAbsolute(rel);
}

function isInsideOrEqual(
  root: string,
  candidate: string,
  p: PathOps,
  platform: NodeJS.Platform,
): boolean {
  return samePath(root, candidate, platform) || isStrictAncestor(root, candidate, p, platform);
}

export function samePath(
  a: string,
  b: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform === 'win32') {
    return a.toLowerCase() === b.toLowerCase();
  }
  return a === b;
}

function defaultRandomId(): string {
  return randomBytes(6).toString('hex');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
