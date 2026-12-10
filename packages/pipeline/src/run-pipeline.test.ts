import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { STUB_GENERATOR_ID } from '@aaf/generator';

import { intakeFromPrompt } from './intake.js';
import { PipelineStageError } from './errors.js';
import { runPipeline } from './run-pipeline.js';
import { PIPELINE_STAGES } from './types.js';

let tempRoot: string;

before(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-pipeline-test-'));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('intakeFromPrompt', () => {
  it('builds a canonical AppSpec from a prompt', () => {
    const spec = intakeFromPrompt('A todo list API with tags');
    assert.equal(spec.description, 'A todo list API with tags');
    assert.equal(spec.api, true);
    assert.equal(spec.ui, false);
    assert.ok(spec.name.length > 0);
    assert.ok(spec.slug.length > 0);
  });

  it('rejects an empty prompt', () => {
    assert.throws(
      () => intakeFromPrompt('   '),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.equal(error.stage, 'intake');
        return true;
      },
    );
  });
});

describe('runPipeline', { timeout: 180_000 }, () => {
  it('runs all stages, writes output, and reports the stub generator', async () => {
    const outDir = path.join(tempRoot, 'habit-tracker');
    const result = await runPipeline({
      prompt: 'A habit tracker API',
      outDir,
    });

    assert.equal(result.status, 'stub');
    assert.deepEqual(result.stages, [...PIPELINE_STAGES]);
    assert.deepEqual(result.stubStages, ['generate']);
    assert.equal(result.outDir, outDir);
    assert.ok(result.plan);
    assert.equal(result.plan?.app.slug.length > 0, true);
    assert.ok(result.validation?.ok);
    assert.equal(result.error, undefined);

    const pkg = JSON.parse(await readFile(path.join(outDir, 'package.json'), 'utf8')) as {
      name: string;
    };
    assert.equal(pkg.name, result.plan?.app.slug);

    const index = await readFile(path.join(outDir, 'src', 'index.ts'), 'utf8');
    assert.match(index, /is running/);
    assert.equal(result.plan?.source, 'heuristic');
  });

  it('returns a typed validate failure with plan and without writing output', async () => {
    const outDir = path.join(tempRoot, 'should-not-exist');
    // 1ms timeout makes `npm install` fail deterministically (even if `tsc` is on PATH).
    const result = await runPipeline(
      { prompt: 'Broken build app', outDir },
      { validate: { steps: ['install'], timeoutMs: 1, tempRoot } },
    );

    assert.equal(result.status, 'failed');
    assert.equal(result.error?.stage, 'validate');
    assert.match(result.message, /Validation failed/);
    assert.equal(result.outDir, undefined);
    assert.ok(result.plan);
    assert.ok(result.validation);
    assert.equal(result.validation?.ok, false);
    assert.deepEqual(result.stubStages, ['generate']);
  });

  it('refuses a non-empty outDir unless overwrite is set', async () => {
    const outDir = path.join(tempRoot, 'occupied');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep-me.txt'), 'existing\n', 'utf8');

    const blocked = await runPipeline(
      { prompt: 'Occupied out dir', outDir },
      { validate: { steps: [], tempRoot } },
    );
    assert.equal(blocked.status, 'failed');
    assert.equal(blocked.error?.stage, 'package');
    assert.match(blocked.message, /Output directory is not empty/);
    assert.equal(await readFile(path.join(outDir, 'keep-me.txt'), 'utf8'), 'existing\n');

    const overwritten = await runPipeline(
      { prompt: 'Occupied out dir', outDir },
      { overwrite: true, validate: { steps: [], tempRoot } },
    );
    assert.equal(overwritten.status, 'stub');
    assert.equal(overwritten.outDir, outDir);
    await accessGenerated(outDir);
  });

  it('fails intake on empty prompt', async () => {
    const result = await runPipeline({ prompt: '  ', outDir: path.join(tempRoot, 'empty') });
    assert.equal(result.status, 'failed');
    assert.equal(result.error?.stage, 'intake');
  });

  it('records stub generator id from @aaf/generator', async () => {
    assert.equal(STUB_GENERATOR_ID, 'stub');
  });
});

async function accessGenerated(outDir: string): Promise<void> {
  await readFile(path.join(outDir, 'package.json'), 'utf8');
  await readFile(path.join(outDir, 'src', 'index.ts'), 'utf8');
}
