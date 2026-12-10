import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { DEFAULT_STEPS, isValidationStepId } from './steps.js';
import { writeTree } from './tree.js';
import { DEFAULT_MAX_LOG_CHARS, DEFAULT_TIMEOUT_MS, runValidationSteps } from './run-steps.js';
import type { ValidateOptions, ValidationReport, ValidatorTree } from './types.js';

/**
 * Writes `tree` to a fresh temp directory, runs the selected allowlisted steps there and
 * returns a report. Step failures are reported, not thrown. Throws only on invalid input
 * (unknown step id, unsafe file path) or if the temp directory cannot be written.
 */
export async function validate(
  tree: ValidatorTree,
  options: ValidateOptions = {},
): Promise<ValidationReport> {
  const steps = options.steps ?? DEFAULT_STEPS;
  for (const id of steps) {
    if (!isValidationStepId(id)) {
      throw new Error(`Unknown validation step: ${JSON.stringify(id)}`);
    }
  }
  const keepTemp = options.keepTemp ?? false;

  const startedAt = new Date();
  const workDir = await mkdtemp(path.join(options.tempRoot ?? os.tmpdir(), 'aaf-validate-'));

  try {
    await writeTree(tree, workDir);

    const results = await runValidationSteps({
      cwd: workDir,
      steps,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      stopOnFailure: options.stopOnFailure ?? true,
      maxLogChars: options.maxLogChars ?? DEFAULT_MAX_LOG_CHARS,
    });

    const failed = results.some((step) => step.status === 'failed');
    return {
      ok: !failed,
      steps: results,
      ...(keepTemp ? { workDir } : {}),
      startedAt: startedAt.toISOString(),
      durationMs: Date.now() - startedAt.getTime(),
    };
  } finally {
    if (!keepTemp) {
      await rm(workDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
    }
  }
}
