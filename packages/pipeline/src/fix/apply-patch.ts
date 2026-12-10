import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { safeRelativePath } from '@aaf/validator';

import type { FilePatch } from './types.js';

/**
 * Apply full-file patches under `projectDir` only.
 * Rejects paths that escape the real project root.
 */
export async function applyPatch(projectDir: string, files: readonly FilePatch[]): Promise<void> {
  const resolvedRoot = path.resolve(projectDir);
  const realRoot = await realpath(resolvedRoot);

  for (const file of files) {
    const rel = safeRelativePath(file.path);
    const target = path.join(realRoot, ...rel.split('/'));
    const realParent = await realpath(path.dirname(target)).catch(async () => {
      // Parent may not exist yet — create under the project root after checking escape.
      const parentRel = path.dirname(rel);
      if (parentRel === '.') return realRoot;
      const parentAbs = path.join(realRoot, ...parentRel.split('/'));
      await mkdir(parentAbs, { recursive: true });
      return realpath(parentAbs);
    });

    if (!isInsideOrEqual(realRoot, realParent) && realParent !== realRoot) {
      throw new Error(`Refusing to write outside project dir: ${rel}`);
    }

    // Ensure the final file path stays under realRoot even after mkdir.
    const finalTarget = path.join(realParent, path.basename(rel));
    const finalResolved = path.resolve(finalTarget);
    if (!isInsideOrEqual(realRoot, path.dirname(finalResolved))) {
      throw new Error(`Refusing to write outside project dir: ${rel}`);
    }
    if (
      path.relative(realRoot, finalResolved).startsWith('..') ||
      path.isAbsolute(path.relative(realRoot, finalResolved))
    ) {
      throw new Error(`Refusing to write outside project dir: ${rel}`);
    }

    await mkdir(path.dirname(finalTarget), { recursive: true });
    await writeFile(finalTarget, file.content, 'utf8');
  }
}

function isInsideOrEqual(root: string, candidate: string): boolean {
  if (root === candidate) return true;
  const rel = path.relative(root, candidate);
  return rel !== '' && !rel.startsWith(`..${path.sep}`) && rel !== '..' && !path.isAbsolute(rel);
}
