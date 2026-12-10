import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import { resolveProjectSteps, type PackageScripts } from './project-steps.js';
import { DEFAULT_MAX_LOG_CHARS, DEFAULT_TIMEOUT_MS, runValidationSteps } from './run-steps.js';
import type { ValidateProjectOptions, ValidationReport } from './types.js';

/**
 * Runs allowlisted validation steps inside an existing project directory.
 * Does not copy files; intended for packaged `outDir` validate → fix loops.
 */
export async function validateProject(
  projectDir: string,
  options: ValidateProjectOptions = {},
): Promise<ValidationReport> {
  const startedAt = new Date();
  const resolved = path.resolve(projectDir);

  const info = await stat(resolved).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') {
      throw new Error(`Project directory does not exist: ${resolved}`);
    }
    throw error;
  });
  if (!info.isDirectory()) {
    throw new Error(`Project path is not a directory: ${resolved}`);
  }

  const realDir = await realpath(resolved);
  const scripts = await readPackageScripts(realDir);
  const steps = options.steps ?? (await resolveProjectSteps(realDir, scripts));

  const stepResults = await runValidationSteps({
    cwd: realDir,
    steps,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    stopOnFailure: options.stopOnFailure ?? true,
    maxLogChars: options.maxLogChars ?? DEFAULT_MAX_LOG_CHARS,
  });

  const ok = stepResults.every((step) => step.status !== 'failed');
  return {
    ok,
    steps: stepResults,
    workDir: realDir,
    startedAt: startedAt.toISOString(),
    durationMs: Date.now() - startedAt.getTime(),
  };
}

async function readPackageScripts(projectDir: string): Promise<PackageScripts | null> {
  try {
    const raw = await readFile(path.join(projectDir, 'package.json'), 'utf8');
    const pkg = JSON.parse(raw) as { scripts?: PackageScripts };
    return pkg.scripts ?? {};
  } catch {
    return null;
  }
}
