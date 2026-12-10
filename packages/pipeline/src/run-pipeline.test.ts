import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { planApp } from '@aaf/core';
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
  it('builds a canonical AppSpec from a prompt and extracts features', async () => {
    const { spec, extraction } = await intakeFromPrompt('A todo list API with tags');
    assert.equal(spec.description, 'A todo list API with tags');
    assert.equal(spec.api, true);
    assert.equal(spec.ui, false);
    assert.ok(spec.name.length > 0);
    assert.ok(spec.slug.length > 0);
    assert.ok(spec.features.some((f) => f.id === 'manage-todos'));
    // REST API is an api-flag — not an AppSpec feature (avoids RestApi entity).
    assert.ok(!spec.features.some((f) => f.id === 'rest-api'));
    assert.equal(extraction.templateId, 'node-api');
    assert.deepEqual(extraction.entities, ['Todo']);
  });

  it('keeps core-only features for a vague prompt', async () => {
    const { spec, extraction } = await intakeFromPrompt('A small helper utility');
    assert.deepEqual(spec.features, []);
    assert.equal(spec.api, true);
    assert.equal(spec.ui, false);
    assert.deepEqual(extraction.features, []);
  });

  it('rejects an empty prompt', async () => {
    await assert.rejects(
      () => intakeFromPrompt('   '),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.equal(error.stage, 'intake');
        return true;
      },
    );
  });
});

describe('intake → planApp entity contract', () => {
  async function planEntities(prompt: string): Promise<string[]> {
    const { spec } = await intakeFromPrompt(prompt);
    const plan = await planApp(spec);
    return plan.entities.map((entity) => entity.name).sort();
  }

  it('React/Postgres capability prompt has no fake capability entities', async () => {
    const names = await planEntities(
      'React dashboard with file upload and a REST API backed by Postgres',
    );
    assert.equal(names.length, 0);
    for (const fake of ['RestApi', 'FrontendUi', 'FileUpload', 'Database']) {
      assert.equal(names.includes(fake), false, fake);
    }
  });

  it('blog site prompt yields Post', async () => {
    const names = await planEntities('Сайт блога: посты, комментарии');
    assert.ok(names.includes('Post'));
    assert.ok(!names.includes('FrontendUi'));
  });

  it('notes + auth prompt yields Note and User', async () => {
    const names = await planEntities('Приложение для заметок с авторизацией и поиском');
    assert.ok(names.includes('Note'));
    assert.ok(names.includes('User'));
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
    assert.equal(result.extraction?.templateId, 'node-api');
    assert.equal(result.plan?.templateId, 'node-api');

    const pkg = JSON.parse(await readFile(path.join(outDir, 'package.json'), 'utf8')) as {
      name: string;
    };
    assert.equal(pkg.name, result.plan?.app.slug);

    const index = await readFile(path.join(outDir, 'src', 'index.ts'), 'utf8');
    assert.match(index, /is running/);
    assert.equal(result.plan?.source, 'heuristic');
  });

  it('yields a non-core-only plan for a feature-rich prompt', async () => {
    const outDir = path.join(tempRoot, 'feature-rich');
    const result = await runPipeline(
      {
        prompt: 'React app with auth, todo list, search and file upload over a REST API',
        outDir,
      },
      { validate: { steps: [], tempRoot } },
    );

    assert.equal(result.status, 'stub');
    assert.ok(result.plan);
    assert.ok(result.extraction);
    assert.equal(result.extraction?.templateId, 'vite-react');
    assert.equal(result.plan?.templateId, 'vite-react');
    assert.ok((result.extraction?.features.length ?? 0) > 0);

    const nonCore = (result.plan?.modules ?? []).filter((module) => module.kind !== 'core');
    assert.ok(nonCore.length > 0, 'expected modules beyond core');
    assert.ok(nonCore.some((module) => module.kind === 'auth'));
    assert.ok(nonCore.some((module) => module.kind === 'crud'));
    assert.ok(nonCore.some((module) => module.kind === 'feature'));
    assert.ok((result.plan?.entities.length ?? 0) > 0);
    assert.ok(result.plan?.entities.some((entity) => entity.name === 'Todo'));
    assert.ok(result.plan?.entities.some((entity) => entity.name === 'User'));
    assert.ok(!result.plan?.entities.some((entity) => entity.name === 'RestApi'));
    assert.ok(!result.plan?.entities.some((entity) => entity.name === 'FileUpload'));
    assert.ok(!result.plan?.entities.some((entity) => entity.name === 'Upload'));

    const manifest = JSON.parse(
      await readFile(path.join(outDir, 'plan-manifest.json'), 'utf8'),
    ) as {
      templateId: string;
      modules: Array<{ kind: string }>;
      entities: Array<{ name: string }>;
    };
    assert.equal(manifest.templateId, 'vite-react');
    assert.ok(manifest.modules.some((module) => module.kind !== 'core'));
    assert.ok(manifest.entities.some((entity) => entity.name === 'Todo'));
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
