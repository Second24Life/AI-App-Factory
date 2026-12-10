import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runCommand } from './run-command.js';
import { DEFAULT_STEPS, isValidationStepId, VALIDATION_STEPS } from './steps.js';
import { writeTree } from './tree.js';
import type { StepResult, ValidateOptions, ValidationReport, ValidatorTree } from './types.js';

const DEFAULT_TIMEOUT_MS = 5 * 60_000;
const DEFAULT_MAX_LOG_CHARS = 64_000;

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
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxLogChars = options.maxLogChars ?? DEFAULT_MAX_LOG_CHARS;
  const stopOnFailure = options.stopOnFailure ?? true;
  const keepTemp = options.keepTemp ?? false;

  const startedAt = new Date();
  const workDir = await mkdtemp(path.join(options.tempRoot ?? os.tmpdir(), 'aaf-validate-'));

  try {
    await writeTree(tree, workDir);

    const results: StepResult[] = [];
    let failed = false;
    for (const id of steps) {
      const argv = VALIDATION_STEPS[id];
      const command = argv.join(' ');
      if (failed && stopOnFailure) {
        results.push({
          id,
          command,
          status: 'skipped',
          exitCode: null,
          timedOut: false,
          durationMs: 0,
          stdout: '',
          stderr: '',
        });
        continue;
      }
      const run = await runCommand(argv, { cwd: workDir, timeoutMs, maxLogChars });
      const passed = run.exitCode === 0 && !run.timedOut;
      if (!passed) failed = true;
      results.push({ id, command, status: passed ? 'passed' : 'failed', ...run });
    }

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
