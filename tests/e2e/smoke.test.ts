import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';

import {
  cliBin,
  fixturePromptPath,
  isPipelineReady,
  skipReason,
  type CliJsonResult,
} from './helpers.js';

const execFileAsync = promisify(execFile);

const EXIT_OK = 0;
const EXIT_STUB = 3;

let ready = false;
let workRoot = '';

before(async () => {
  ready = await isPipelineReady();
  if (ready) {
    workRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-e2e-smoke-'));
  }
});

after(async () => {
  if (workRoot !== '') {
    await rm(workRoot, { recursive: true, force: true });
  }
});

describe('e2e CLI smoke', { timeout: 300_000 }, () => {
  it('runs aaf end-to-end with the fixture prompt through stub generation + validation', async (t) => {
    if (!ready) {
      t.skip(String(skipReason(false)));
      return;
    }

    const outDir = path.join(workRoot, 'notes-api');
    const prompt = (await readFile(fixturePromptPath, 'utf8')).trim();
    assert.ok(prompt.length > 0, 'fixture prompt must not be empty');

    const { exitCode, stdout, stderr } = await runCli([
      '--json',
      '--prompt-file',
      fixturePromptPath,
      '--out',
      outDir,
    ]);

    assert.equal(stderr, '', `CLI stderr should be empty, got: ${stderr}`);
    assert.ok(
      exitCode === EXIT_OK || exitCode === EXIT_STUB,
      `expected exit 0 (ok) or 3 (stub), got ${exitCode}; stdout=${stdout}`,
    );

    const result = JSON.parse(stdout) as CliJsonResult;
    assert.equal(result.ok, true, `pipeline failed: ${stdout}`);
    if (!result.ok) return;

    assert.ok(result.status === 'ok' || result.status === 'stub');
    assert.equal(result.prompt, prompt);
    assert.equal(result.outDir, outDir);
    assert.deepEqual(result.stages, ['intake', 'plan', 'generate', 'validate', 'package']);

    // Interim assertion while generation is stubbed: exit 3 + stubStages is expected.
    if (result.status === 'stub') {
      assert.equal(exitCode, EXIT_STUB);
      assert.ok(result.stubStages.includes('generate'));
    } else {
      assert.equal(exitCode, EXIT_OK);
      assert.deepEqual(result.stubStages, []);
    }

    // Fixture prompt may yield extracted features; smoke only requires a successful validate.
    // CLI --json always includes validation after a completed pipeline run.
    assert.ok(result.validation, 'CLI --json must include a validation summary');
    assert.equal(result.validation.ok, true);
    assert.ok(result.validation.steps.length > 0);
    for (const step of result.validation.steps) {
      assert.equal(step.status, 'passed', `step ${step.id} should pass`);
    }

    await access(path.join(outDir, 'package.json'));
    await access(path.join(outDir, 'src', 'index.ts'));
    await access(path.join(outDir, 'README.md'));

    const pkg = JSON.parse(await readFile(path.join(outDir, 'package.json'), 'utf8')) as {
      name: string;
      scripts?: Record<string, string>;
    };
    assert.ok(pkg.name.length > 0);
    assert.ok(pkg.scripts?.build, 'generated package must expose a build script');
  });
});

async function runCli(
  args: string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  try {
    const completed = await execFileAsync(process.execPath, [cliBin, ...args], {
      cwd: path.dirname(fixturePromptPath),
      timeout: 280_000,
      maxBuffer: 2 * 1024 * 1024,
    });
    return { exitCode: EXIT_OK, stdout: completed.stdout, stderr: completed.stderr };
  } catch (error) {
    const failed = error as {
      code?: number | string;
      stdout?: string;
      stderr?: string;
    };
    const exitCode = typeof failed.code === 'number' ? failed.code : 1;
    return {
      exitCode,
      stdout: failed.stdout ?? '',
      stderr: failed.stderr ?? '',
    };
  }
}
