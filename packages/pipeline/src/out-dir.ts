import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { PipelineStageError } from './errors.js';

export interface OutDirOptions {
  /** Working directory used for safety checks (default: `process.cwd()`). */
  cwd?: string;
}

/**
 * Fail-fast gate for `outDir` before expensive pipeline stages.
 * Missing dirs are fine; non-empty dirs require `overwrite`.
 * Dangerous destinations are refused up front (clear error).
 */
export async function assertOutDirReady(
  outDir: string,
  overwrite: boolean,
  options: OutDirOptions = {},
): Promise<void> {
  const resolved = path.resolve(outDir);
  assertSafeOutDir(resolved, options.cwd ?? process.cwd());

  let entries: string[];
  try {
    const info = await stat(resolved);
    if (!info.isDirectory()) {
      throw new PipelineStageError('package', `Output path is not a directory: ${resolved}`);
    }
    entries = await readdir(resolved);
  } catch (error) {
    if (error instanceof PipelineStageError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return;
    throw error;
  }

  if (entries.length > 0 && !overwrite) {
    throw new PipelineStageError('package', `Output directory is not empty: ${resolved}`);
  }
}

/**
 * Ensure `outDir` exists and, when `overwrite` is set, contains nothing stale.
 * Call only after validation succeeds (so a failed run does not wipe the directory).
 */
export async function prepareOutDir(
  outDir: string,
  overwrite: boolean,
  options: OutDirOptions = {},
): Promise<void> {
  const resolved = path.resolve(outDir);
  const cwd = options.cwd ?? process.cwd();
  assertSafeOutDir(resolved, cwd);

  let exists = true;
  let empty = true;
  try {
    const info = await stat(resolved);
    if (!info.isDirectory()) {
      throw new PipelineStageError('package', `Output path is not a directory: ${resolved}`);
    }
    empty = (await readdir(resolved)).length === 0;
  } catch (error) {
    if (error instanceof PipelineStageError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      exists = false;
    } else {
      throw error;
    }
  }

  if (exists && !empty) {
    if (!overwrite) {
      throw new PipelineStageError('package', `Output directory is not empty: ${resolved}`);
    }
    await clearOutDir(resolved, { cwd });
    return;
  }

  await mkdir(resolved, { recursive: true });
}

/** Remove `outDir` entirely and recreate it empty. Refuses dangerous paths. */
export async function clearOutDir(outDir: string, options: OutDirOptions = {}): Promise<void> {
  const resolved = path.resolve(outDir);
  assertSafeOutDir(resolved, options.cwd ?? process.cwd());
  await rm(resolved, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  await mkdir(resolved, { recursive: true });
}

/**
 * Refuse destinations that must never be wiped or treated as a generated project root:
 * filesystem root, home directory, cwd / repo root, or any ancestor of cwd
 * ("outside the intended target" upward from the working tree).
 */
export function assertSafeOutDir(outDir: string, cwd: string = process.cwd()): void {
  const resolved = path.resolve(outDir);
  if (resolved.includes('\0')) {
    throw new PipelineStageError(
      'package',
      'Refusing output directory: path contains invalid characters.',
    );
  }

  const resolvedCwd = path.resolve(cwd);
  const home = path.resolve(os.homedir());

  if (isFileSystemRoot(resolved)) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is the filesystem root (${resolved}).`,
    );
  }

  if (samePath(resolved, home)) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is the home directory (${resolved}).`,
    );
  }

  if (samePath(resolved, resolvedCwd)) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is the current working directory (${resolved}).`,
    );
  }

  if (isStrictAncestor(resolved, resolvedCwd)) {
    throw new PipelineStageError(
      'package',
      `Refusing output directory: path is an ancestor of the working directory (${resolved}).`,
    );
  }
}

function isFileSystemRoot(resolved: string): boolean {
  const root = path.parse(resolved).root;
  return samePath(resolved, root);
}

/** True when `ancestor` is a parent of `descendant` (not equal). */
function isStrictAncestor(ancestor: string, descendant: string): boolean {
  if (samePath(ancestor, descendant)) return false;
  const rel = path.relative(ancestor, descendant);
  return rel !== '' && !rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel);
}

function samePath(a: string, b: string): boolean {
  const left = path.resolve(a);
  const right = path.resolve(b);
  if (process.platform === 'win32') {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}
