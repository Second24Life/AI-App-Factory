import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import path from 'node:path';

import { safeRelativePath } from '@aaf/validator';

import type { FilePatch } from './types.js';

/** Compared case-insensitively (macOS / Windows). */
const DENIED_ROOTS = new Set(['.git', 'node_modules']);
const DENIED_FILES = new Set(['.aaf-output.json']);

/**
 * Apply full-file patches under `projectDir` only.
 * Refuses path escape, symlinks (file or dir), and writes to `.aaf-output.json` / `.git/**` /
 * `node_modules/**`. Uses `O_NOFOLLOW` when opening the target file.
 */
export async function applyPatch(projectDir: string, files: readonly FilePatch[]): Promise<void> {
  const resolvedRoot = path.resolve(projectDir);
  const realRoot = await realpath(resolvedRoot);

  for (const file of files) {
    const rel = safeRelativePath(file.path);
    assertAllowedRelativePath(rel);
    const target = await resolveWritableTarget(realRoot, rel);
    await writeNoFollow(target, file.content);
  }
}

export function assertAllowedRelativePath(rel: string): void {
  const normalized = rel.replaceAll('\\', '/');
  const segments = normalized.split('/');
  const base = (segments[segments.length - 1] ?? '').toLowerCase();
  if ([...DENIED_FILES].some((name) => name.toLowerCase() === base)) {
    throw new Error(`Refusing to write denied path: ${normalized}`);
  }
  if (
    segments.some((segment) =>
      [...DENIED_ROOTS].some((name) => name.toLowerCase() === segment.toLowerCase()),
    )
  ) {
    throw new Error(`Refusing to write denied path: ${normalized}`);
  }
}

/**
 * Walk `rel` under `realRoot`, refusing any symlink along the way.
 * Returns the absolute path of the file to create/overwrite (never through a symlink).
 */
export async function resolveWritableTarget(realRoot: string, rel: string): Promise<string> {
  const parts = rel.replaceAll('\\', '/').split('/');
  let current = realRoot;

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    const next = path.join(current, part);
    const isLast = i === parts.length - 1;

    let info;
    try {
      info = await lstat(next);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT') throw error;
      // Missing prefix: create parents under the verified real directory, then join the rest.
      if (!isLast) {
        await mkdir(next, { recursive: true });
        const realNext = await realpath(next);
        if (!isInsideOrEqual(realRoot, realNext)) {
          throw new Error(`Refusing to write outside project dir: ${rel}`);
        }
        current = realNext;
        continue;
      }
      await mkdir(path.dirname(next), { recursive: true });
      const parentReal = await realpath(path.dirname(next));
      if (!isInsideOrEqual(realRoot, parentReal)) {
        throw new Error(`Refusing to write outside project dir: ${rel}`);
      }
      return path.join(parentReal, part);
    }

    if (info.isSymbolicLink()) {
      throw new Error(`Refusing to write through symlink: ${rel}`);
    }

    if (!isLast) {
      if (!info.isDirectory()) {
        throw new Error(`Refusing to write: path component is not a directory (${rel})`);
      }
      const realNext = await realpath(next);
      if (!isInsideOrEqual(realRoot, realNext)) {
        throw new Error(`Refusing to write outside project dir: ${rel}`);
      }
      current = realNext;
      continue;
    }

    // Existing non-symlink file — overwrite in place (still under realRoot).
    if (!info.isFile()) {
      throw new Error(`Refusing to write: target is not a regular file (${rel})`);
    }
    const parentReal = await realpath(path.dirname(next));
    if (!isInsideOrEqual(realRoot, parentReal)) {
      throw new Error(`Refusing to write outside project dir: ${rel}`);
    }
    return path.join(parentReal, part);
  }

  throw new Error(`Refusing to write empty path`);
}

async function writeNoFollow(target: string, content: string): Promise<void> {
  // O_NOFOLLOW: fail if the path is a symlink (Linux/macOS). Combined with the lstat walk above.
  const flags =
    constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | (constants.O_NOFOLLOW ?? 0);

  let handle;
  try {
    handle = await open(target, flags);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ELOOP' || code === 'EMLINK') {
      throw new Error(`Refusing to write through symlink: ${path.basename(target)}`);
    }
    throw error;
  }
  try {
    await handle.writeFile(content, 'utf8');
  } finally {
    await handle.close();
  }
}

function isInsideOrEqual(root: string, candidate: string): boolean {
  if (root === candidate) return true;
  const rel = path.relative(root, candidate);
  return rel !== '' && !rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel);
}
