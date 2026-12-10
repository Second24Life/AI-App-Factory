import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { resolveProjectSteps } from './project-steps.js';
import { validateProject } from './validate-project.js';

let tempRoot: string;

before(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-validate-project-'));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('resolveProjectSteps', () => {
  it('prefers ci when package-lock.json exists and includes script steps', async () => {
    const dir = path.join(tempRoot, 'with-lock');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'package-lock.json'), '{}\n', 'utf8');
    const steps = await resolveProjectSteps(dir, {
      typecheck: 'tsc --noEmit',
      build: 'tsc -p tsconfig.build.json',
      test: 'node --test',
    });
    assert.deepEqual(steps, ['ci', 'typecheck', 'build', 'test']);
  });

  it('uses install without a lockfile and still requires typecheck/build', async () => {
    const dir = path.join(tempRoot, 'no-lock');
    await mkdir(dir, { recursive: true });
    const steps = await resolveProjectSteps(dir, { build: 'node build.js' });
    assert.deepEqual(steps, ['install', 'typecheck', 'build']);
  });

  it('can force install even when a lockfile exists', async () => {
    const dir = path.join(tempRoot, 'force-install');
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'package-lock.json'), '{}\n', 'utf8');
    const steps = await resolveProjectSteps(
      dir,
      { typecheck: 'tsc', build: 'tsc' },
      {
        deps: 'install',
      },
    );
    assert.equal(steps[0], 'install');
  });
});

describe('validateProject', { timeout: 120_000 }, () => {
  it('validates an on-disk fixture and reports workDir', async () => {
    const dir = path.join(tempRoot, 'ok-project');
    await mkdir(dir, { recursive: true });
    await writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'ok-project',
        private: true,
        scripts: {
          typecheck: 'node check.js',
          build: 'node build.js',
        },
      }),
      'utf8',
    );
    await writeFile(path.join(dir, 'check.js'), "console.log('typecheck ok');\n", 'utf8');
    await writeFile(path.join(dir, 'build.js'), "console.log('build ok');\n", 'utf8');

    const report = await validateProject(dir, { steps: ['typecheck', 'build'] });
    assert.equal(report.ok, true);
    assert.equal(report.workDir, await pathResolved(dir));
    assert.deepEqual(
      report.steps.map((step) => [step.id, step.status, step.exitCode]),
      [
        ['typecheck', 'passed', 0],
        ['build', 'passed', 0],
      ],
    );
  });

  it('rejects a missing directory', async () => {
    await assert.rejects(
      () => validateProject(path.join(tempRoot, 'missing-dir')),
      /does not exist/,
    );
  });
});

async function pathResolved(dir: string): Promise<string> {
  const { realpath } = await import('node:fs/promises');
  return realpath(path.resolve(dir));
}
