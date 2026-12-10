import { validateProject as defaultValidateProject } from '@aaf/validator';

import { applyPatch as defaultApplyPatch } from './apply-patch.js';
import { createDeterministicFixer } from './deterministic-fixer.js';
import { readProjectFiles as defaultReadProjectFiles } from './read-project-files.js';
import { formatFixLoopSummary } from './report.js';
import {
  DEFAULT_MAX_FIX_ITERATIONS,
  type FixFailure,
  type FixIterationRecord,
  type FixLoopOptions,
  type FixLoopReport,
} from './types.js';

/**
 * Validate `projectDir`; on failure ask the fixer for a patch, apply it, and retry.
 * Stops when green, when the fixer returns null, or after `maxIterations`.
 */
export async function runValidateFixLoop(
  projectDir: string,
  options: FixLoopOptions = {},
): Promise<FixLoopReport> {
  const maxIterations = Math.max(1, options.maxIterations ?? DEFAULT_MAX_FIX_ITERATIONS);
  const fixer = options.fixer ?? createDeterministicFixer();
  const validate = options.validateProject ?? defaultValidateProject;
  const readFiles = options.readProjectFiles ?? defaultReadProjectFiles;
  const apply = options.applyPatch ?? defaultApplyPatch;

  const iterations: FixIterationRecord[] = [];

  for (let index = 1; index <= maxIterations; index += 1) {
    const validation = await validate(projectDir, options.validate);
    const record: FixIterationRecord = { index, validation };
    iterations.push(record);

    if (validation.ok) {
      break;
    }

    const failedStep = validation.steps.find((step) => step.status === 'failed');
    const diagnostics = validation.steps.flatMap((step) => step.diagnostics ?? []);
    const failure: FixFailure = {
      validation,
      ...(failedStep !== undefined ? { failedStep } : {}),
      diagnostics,
    };

    const files = await readFiles(projectDir);
    const patch = await fixer.fix(failure, files);

    if (patch === null || patch.files.length === 0) {
      record.fix = {
        applied: false,
        fixerId: fixer.id,
        reason: 'unfixable',
      };
      break;
    }

    await apply(projectDir, patch.files);
    record.fix = {
      applied: true,
      fixerId: fixer.id,
      reason: patch.reason,
      files: patch.files.map((file) => file.path),
    };
  }

  const last = iterations[iterations.length - 1];
  const ok = last?.validation.ok === true;
  const report: FixLoopReport = {
    ok,
    maxIterations,
    iterations,
    projectDir,
    summary: '',
  };
  report.summary = formatFixLoopSummary(report);
  return report;
}
