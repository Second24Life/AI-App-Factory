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

export interface ResolveProjectStepsOptions {
  /**
   * How to install dependencies.
   * - `auto` (default): `ci` when `package-lock.json` exists, else `install`
   * - `install`: always `npm install` (used by the fix loop)
   * - `ci`: always `npm ci`
   */
  deps?: 'auto' | 'install' | 'ci';
  /**
   * Always attempt typecheck/build even when scripts are missing
   * (so npm's "Missing script" surfaces and the deterministic fixer can add them).
   * Default: `true`.
   */
  requireTypecheckBuild?: boolean;
}

/**
 * Resolve allowlisted steps for an on-disk project:
 * install/ci, then typecheck/build (required by default), then test when present.
 */
export async function resolveProjectSteps(
  projectDir: string,
  packageScripts: PackageScripts | null,
  options: ResolveProjectStepsOptions = {},
): Promise<ValidationStepId[]> {
  const steps: ValidationStepId[] = [];
  const deps = options.deps ?? 'auto';
  if (deps === 'install') {
    steps.push('install');
  } else if (deps === 'ci') {
    steps.push('ci');
  } else {
    const hasLock = await fileExists(path.join(projectDir, 'package-lock.json'));
    steps.push(hasLock ? 'ci' : 'install');
  }

  const requireCore = options.requireTypecheckBuild ?? true;
  if (requireCore || (packageScripts !== null && hasScript(packageScripts, 'typecheck'))) {
    steps.push('typecheck');
  }
  if (requireCore || (packageScripts !== null && hasScript(packageScripts, 'build'))) {
    steps.push('build');
  }
  if (packageScripts !== null && hasScript(packageScripts, 'test')) {
    steps.push('test');
  }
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
