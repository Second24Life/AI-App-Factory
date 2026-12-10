import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { TreeFile, ValidatorTree } from './types.js';

export class InvalidTreeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidTreeError';
  }
}

export function treeFiles(tree: ValidatorTree): TreeFile[] {
  const { files } = tree;
  if (Array.isArray(files)) return [...(files as ReadonlyArray<TreeFile>)];
  if (files instanceof Map) {
    return [...files].map(([filePath, content]) => ({ path: filePath, content }));
  }
  return Object.entries(files).map(([filePath, content]) => ({ path: filePath, content }));
}

/**
 * Validates a tree-relative path and returns it normalized (POSIX separators).
 * Rejects anything that could escape the target directory.
 */
export function safeRelativePath(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/');
  const segments = normalized.split('/');
  if (
    normalized.length === 0 ||
    normalized.includes('\0') ||
    normalized.startsWith('/') ||
    /^[a-zA-Z]:/.test(normalized) ||
    segments.some((s) => s === '' || s === '.' || s === '..')
  ) {
    throw new InvalidTreeError(`Unsafe file path in tree: ${JSON.stringify(filePath)}`);
  }
  return normalized;
}

/** Writes every file of `tree` under `dir`. Throws `InvalidTreeError` on bad paths. */
export async function writeTree(tree: ValidatorTree, dir: string): Promise<void> {
  const files = treeFiles(tree);
  const seen = new Set<string>();
  const targets = files.map((file) => {
    const rel = safeRelativePath(file.path);
    const key = rel.toLowerCase();
    if (seen.has(key)) throw new InvalidTreeError(`Duplicate file path in tree: ${rel}`);
    seen.add(key);
    return { target: path.join(dir, ...rel.split('/')), content: file.content };
  });

  for (const { target, content } of targets) {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}
