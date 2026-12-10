import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import {
  InvalidTreeError,
  safeRelativePath,
  validate,
  type ValidationStepId,
  type ValidatorTree,
} from './index.js';

/** A tiny dependency-free project; `build` fails when `failBuild` is set. */
function fixtureTree(opts: { failBuild?: boolean } = {}): ValidatorTree {
  return {
    files: [
      {
        path: 'package.json',
        content: JSON.stringify({
          name: 'fixture-app',
          version: '0.0.0',
          private: true,
          scripts: {
            typecheck: 'node scripts/check.js',
            build: 'node scripts/build.js',
          },
        }),
      },
      { path: 'scripts/check.js', content: "console.log('typecheck ok');\n" },
      {
        path: 'scripts/build.js',
        content: opts.failBuild
          ? "console.error('build broke'); process.exit(3);\n"
          : "console.log('build ok');\n",
      },
    ],
  };
}

let tempRoot: string;

before(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-validator-test-'));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('validate', { timeout: 120_000 }, () => {
  it('passes a valid fixture and records per-step logs and exit codes', async () => {
    const report = await validate(fixtureTree(), { tempRoot });

    assert.equal(report.ok, true);
    assert.deepEqual(
      report.steps.map((s) => [s.id, s.status, s.exitCode]),
      [
        ['install', 'passed', 0],
        ['typecheck', 'passed', 0],
        ['build', 'passed', 0],
      ],
    );
    assert.match(report.steps[1]?.stdout ?? '', /typecheck ok/);
    assert.match(report.steps[2]?.stdout ?? '', /build ok/);
    assert.equal(report.steps[2]?.command, 'npm run build');
    assert.equal(report.workDir, undefined);
    assert.deepEqual(await readdir(tempRoot), [], 'temp dir should be removed');
  });

  it('reports a failing step and skips the rest', async () => {
    const steps: ValidationStepId[] = ['build', 'typecheck'];
    const report = await validate(fixtureTree({ failBuild: true }), { tempRoot, steps });

    assert.equal(report.ok, false);
    const [build, typecheck] = report.steps;
    assert.equal(build?.status, 'failed');
    assert.equal(build?.exitCode, 3);
    assert.match(build?.stderr ?? '', /build broke/);
    assert.equal(typecheck?.status, 'skipped');
    assert.equal(typecheck?.exitCode, null);
    assert.deepEqual(await readdir(tempRoot), []);
  });

  it('continues after a failure when stopOnFailure is false', async () => {
    const report = await validate(fixtureTree({ failBuild: true }), {
      tempRoot,
      steps: ['build', 'typecheck'],
      stopOnFailure: false,
    });
    assert.equal(report.ok, false);
    assert.deepEqual(
      report.steps.map((s) => s.status),
      ['failed', 'passed'],
    );
  });

  it('keeps the temp dir when keepTemp is true', async () => {
    const tree: ValidatorTree = { files: { 'package.json': '{}', 'src/a.txt': 'hello' } };
    const report = await validate(tree, { tempRoot, steps: [], keepTemp: true });

    assert.equal(report.ok, true);
    assert.ok(report.workDir);
    assert.equal(path.dirname(report.workDir), tempRoot);
    assert.equal(await readFile(path.join(report.workDir, 'src', 'a.txt'), 'utf8'), 'hello');
    await rm(report.workDir, { recursive: true, force: true });
  });

  it('accepts a Map-based tree', async () => {
    const tree: ValidatorTree = { files: new Map([['package.json', '{}']]) };
    const report = await validate(tree, { tempRoot, steps: [], keepTemp: true });
    assert.ok(report.workDir && existsSync(path.join(report.workDir, 'package.json')));
    await rm(report.workDir, { recursive: true, force: true });
  });

  it('fails a step that exceeds the timeout', async () => {
    const tree: ValidatorTree = {
      files: {
        'package.json': JSON.stringify({ scripts: { build: 'node hang.js' } }),
        'hang.js': 'setTimeout(() => {}, 60_000);\n',
      },
    };
    const report = await validate(tree, { tempRoot, steps: ['build'], timeoutMs: 1_500 });

    assert.equal(report.ok, false);
    assert.equal(report.steps[0]?.status, 'failed');
    assert.equal(report.steps[0]?.timedOut, true);
    assert.match(report.steps[0]?.error ?? '', /Timed out/);
    assert.deepEqual(await readdir(tempRoot), []);
  });

  it('rejects unknown (non-allowlisted) steps', async () => {
    await assert.rejects(
      validate(fixtureTree(), {
        tempRoot,
        steps: ['rm -rf /' as ValidationStepId],
      }),
      /Unknown validation step/,
    );
  });

  it('rejects paths that escape the work dir and cleans up', async () => {
    const tree: ValidatorTree = { files: { '../evil.txt': 'x' } };
    await assert.rejects(validate(tree, { tempRoot, steps: [] }), InvalidTreeError);
    assert.deepEqual(await readdir(tempRoot), []);
  });
});

describe('safeRelativePath', () => {
  it('normalizes backslashes', () => {
    assert.equal(safeRelativePath('src\\index.ts'), 'src/index.ts');
  });

  for (const bad of ['', '/etc/passwd', 'C:/x', 'a/../../b', './a', 'a//b', '..', 'a\0b']) {
    it(`rejects ${JSON.stringify(bad)}`, () => {
      assert.throws(() => safeRelativePath(bad), InvalidTreeError);
    });
  }
});
