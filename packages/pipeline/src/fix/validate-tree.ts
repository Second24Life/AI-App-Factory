import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { writeTree, type ValidateProjectOptions } from '@aaf/validator';
import type { AppPlan } from '@aaf/core';
import type { GeneratedTree } from '@aaf/generator';

import { runValidateFixLoop } from './loop.js';
import type { Fixer, FixLoopReport } from './types.js';

export interface ValidateFixTreeOptions {
  maxIterations?: number;
  fixer?: Fixer;
  escalate?: boolean;
  escalateFixer?: Fixer;
  validate?: ValidateProjectOptions;
  plan?: AppPlan;
  /** Parent for the temp work dir. Default: `os.tmpdir()`. */
  tempRoot?: string;
}

export interface ValidateFixTreeResult {
  ok: boolean;
  fixLoop: FixLoopReport;
  /** Present when `ok` — original tree with on-disk fixes applied. */
  tree?: GeneratedTree;
}

/**
 * Write `tree` to a temp dir, run the validate→fix loop there, and (on success)
 * return a new tree reflecting the fixed files. Temp dir is always removed.
 * Does not write `outDir`.
 */
export async function validateAndFixTree(
  tree: GeneratedTree,
  options: ValidateFixTreeOptions = {},
): Promise<ValidateFixTreeResult> {
  const workDir = await mkdtemp(path.join(options.tempRoot ?? os.tmpdir(), 'aaf-fix-'));
  try {
    await writeTree(tree, workDir);
    const fixLoop = await runValidateFixLoop(workDir, {
      ...(options.maxIterations !== undefined ? { maxIterations: options.maxIterations } : {}),
      ...(options.fixer !== undefined ? { fixer: options.fixer } : {}),
      ...(options.escalate !== undefined ? { escalate: options.escalate } : {}),
      ...(options.escalateFixer !== undefined ? { escalateFixer: options.escalateFixer } : {}),
      ...(options.validate !== undefined ? { validate: options.validate } : {}),
      ...(options.plan !== undefined ? { plan: options.plan } : {}),
    });

    if (!fixLoop.ok) {
      return { ok: false, fixLoop };
    }

    const fixed = await rereadFixedTree(tree, workDir, fixLoop);
    return { ok: true, fixLoop, tree: fixed };
  } finally {
    await rm(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
  }
}

async function rereadFixedTree(
  original: GeneratedTree,
  workDir: string,
  fixLoop: FixLoopReport,
): Promise<GeneratedTree> {
  const paths = new Set(Object.keys(original.files));
  for (const iteration of fixLoop.iterations) {
    if (iteration.fix?.applied && iteration.fix.files) {
      for (const file of iteration.fix.files) {
        paths.add(file.replaceAll('\\', '/'));
      }
    }
  }

  const files: Record<string, string> = { ...original.files };
  for (const rel of paths) {
    // Never package install artifacts from the temp work dir.
    if (rel === 'package-lock.json' || rel.startsWith('node_modules/') || rel.startsWith('dist/')) {
      continue;
    }
    try {
      files[rel] = await readFile(path.join(workDir, ...rel.split('/')), 'utf8');
    } catch {
      // File removed by a rolled-back create — drop it if it was new.
      if (!(rel in original.files)) {
        delete files[rel];
      }
    }
  }

  return { files, meta: original.meta };
}
