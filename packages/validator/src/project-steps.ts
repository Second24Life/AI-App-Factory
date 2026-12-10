import { access } from 'node:fs/promises';
import path from 'node:path';

import type { ValidationStepId } from './steps.js';

export interface PackageScripts {
  typecheck?: string;
  build?: string;
  lint?: string;
  test?: string;
  [key: string]: string | undefined;
}

/**
 * Resolve allowlisted steps for an on-disk project:
 * install or ci (lockfile), then typecheck/build/test when the script exists.
 */
export async function resolveProjectSteps(
  projectDir: string,
  packageScripts: PackageScripts | null,
): Promise<ValidationStepId[]> {
  const steps: ValidationStepId[] = [];
  const hasLock = await fileExists(path.join(projectDir, 'package-lock.json'));
  steps.push(hasLock ? 'ci' : 'install');

  if (packageScripts === null) return steps;
  if (hasScript(packageScripts, 'typecheck')) steps.push('typecheck');
  if (hasScript(packageScripts, 'build')) steps.push('build');
  if (hasScript(packageScripts, 'test')) steps.push('test');
  return steps;
}

export function hasScript(scripts: PackageScripts, name: string): boolean {
  const value = scripts[name];
  return typeof value === 'string' && value.trim() !== '';
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}
