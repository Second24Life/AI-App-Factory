import { readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  resolveProjectSteps,
  validateProject as defaultValidateProject,
  type ValidateProjectOptions,
  type ValidationReport,
} from '@aaf/validator';

import { applyPatch as defaultApplyPatch } from './apply-patch.js';
import { createDeterministicFixer } from './deterministic-fixer.js';
import { readProjectFiles as defaultReadProjectFiles } from './read-project-files.js';
import { formatFixLoopSummary } from './report.js';
import {
  DEFAULT_MAX_FIX_ITERATIONS,
  type FilePatch,
  type FixAttempt,
  type FixFailure,
  type FixIterationRecord,
  type FixLoopOptions,
  type FixLoopReport,
} from './types.js';

/**
 * Validate `projectDir`; on failure ask the fixer for a patch, apply it, and re-validate.
 * Allows up to `maxIterations` patches and always re-validates after a patch
 * (up to N patches and N+1 validations). Rolls back a patch that reduces the number of
 * passing steps.
 *
 * Inside the loop, dependency install always uses `npm install` (never `npm ci`).
 */
export async function runValidateFixLoop(
  projectDir: string,
  options: FixLoopOptions = {},
): Promise<FixLoopReport> {
  const maxPatches = Math.max(1, options.maxIterations ?? DEFAULT_MAX_FIX_ITERATIONS);
  const fixer = options.fixer ?? createDeterministicFixer();
  const validate = options.validateProject ?? defaultValidateProject;
  const readFiles = options.readProjectFiles ?? defaultReadProjectFiles;
  const apply = options.applyPatch ?? defaultApplyPatch;

  const iterations: FixIterationRecord[] = [];
  let patchesApplied = 0;

  let validation = await validate(
    projectDir,
    await withLoopInstallSteps(projectDir, options.validate),
  );

  while (true) {
    const index = iterations.length + 1;
    const record: FixIterationRecord = { index, validation };
    iterations.push(record);

    if (validation.ok) break;
    if (patchesApplied >= maxPatches) break;

    const failedStep = validation.steps.find((step) => step.status === 'failed');
    const diagnostics = validation.steps.flatMap((step) => step.diagnostics ?? []);
    const previousAttempts: FixAttempt[] = iterations.slice(0, -1).map((item) => ({
      iteration: item.index,
      validation: item.validation,
      ...(item.fix !== undefined ? { fix: item.fix } : {}),
    }));
    const manifest = await readManifest(projectDir, readFiles);
    const failure: FixFailure = {
      validation,
      ...(failedStep !== undefined ? { failedStep } : {}),
      diagnostics,
      iteration: index,
      previousAttempts,
      ...(options.plan !== undefined ? { plan: options.plan } : {}),
      ...(manifest !== undefined ? { manifest } : {}),
    };

    const files = await readFiles(projectDir);
    const patch = await fixer.fix(failure, files);
    if (patch === null || patch.files.length === 0) {
      record.fix = { applied: false, fixerId: fixer.id, reason: 'unfixable' };
      break;
    }

    const snapshot = snapshotPatchedFiles(files, patch.files);
    const beforePassed = countPassed(validation);
    await apply(projectDir, patch.files);
    patchesApplied += 1;

    const after = await validate(
      projectDir,
      await withLoopInstallSteps(projectDir, options.validate),
    );
    const afterPassed = countPassed(after);

    if (afterPassed < beforePassed) {
      await apply(projectDir, snapshot);
      record.fix = {
        applied: false,
        fixerId: fixer.id,
        reason: `rolled back: fewer passing steps (${afterPassed} < ${beforePassed})`,
        files: patch.files.map((file) => file.path),
        rolledBack: true,
      };
      break;
    }

    record.fix = {
      applied: true,
      fixerId: fixer.id,
      reason: patch.reason,
      files: patch.files.map((file) => file.path),
    };
    // Next loop iteration records this post-patch validation (N patches → N+1 validates).
    validation = after;
  }

  const last = iterations[iterations.length - 1];
  const ok = last?.validation.ok === true;
  const report: FixLoopReport = {
    ok,
    maxIterations: maxPatches,
    iterations,
    projectDir,
    summary: '',
  };
  report.summary = formatFixLoopSummary(report);
  return report;
}

async function withLoopInstallSteps(
  projectDir: string,
  base: ValidateProjectOptions | undefined,
): Promise<ValidateProjectOptions> {
  if (base?.steps !== undefined) {
    return {
      ...base,
      steps: base.steps.map((step) => (step === 'ci' ? 'install' : step)),
    };
  }

  let scripts: Record<string, string> | null = null;
  try {
    const raw = await readFile(path.join(projectDir, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { scripts?: Record<string, string> };
    scripts = pkg.scripts ?? {};
  } catch {
    scripts = null;
  }
  const steps = await resolveProjectSteps(projectDir, scripts, { deps: 'install' });
  return { ...(base ?? {}), steps };
}

function countPassed(report: ValidationReport): number {
  return report.steps.filter((step) => step.status === 'passed').length;
}

function snapshotPatchedFiles(
  files: ReadonlyMap<string, string>,
  patches: readonly FilePatch[],
): FilePatch[] {
  return patches.map((patch) => ({
    path: patch.path,
    content: files.get(patch.path.replaceAll('\\', '/')) ?? '',
  }));
}

async function readManifest(
  projectDir: string,
  readFiles: (dir: string) => Promise<Map<string, string>> | Map<string, string>,
): Promise<unknown | undefined> {
  try {
    const map = await readFiles(projectDir);
    const raw = map.get('plan-manifest.json');
    if (raw !== undefined) {
      return JSON.parse(raw) as unknown;
    }
  } catch {
    // fall through
  }
  try {
    const raw = await readFile(path.join(projectDir, 'plan-manifest.json'), 'utf8');
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}
