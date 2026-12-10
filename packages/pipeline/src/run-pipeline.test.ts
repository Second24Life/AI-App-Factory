import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { planApp } from '@aaf/core';
import { STUB_GENERATOR_ID, TEMPLATE_GENERATOR_ID } from '@aaf/generator';

import { intakeFromPrompt } from './intake.js';
import { PipelineStageError } from './errors.js';
import { AAF_OUTPUT_MARKER, writeAafOutputMarker } from './out-dir.js';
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
  async function planFromPrompt(prompt: string) {
    const { spec, extraction } = await intakeFromPrompt(prompt);
    const plan = await planApp(spec);
    return { spec, extraction, plan };
  }

  async function planEntities(prompt: string): Promise<string[]> {
    const { plan } = await planFromPrompt(prompt);
    return plan.entities.map((entity) => entity.name).sort();
  }

  it('React/Postgres capability prompt has file-upload feature module and no fake entities', async () => {
    const { plan, extraction } = await planFromPrompt(
      'React dashboard with file upload and a REST API backed by Postgres',
    );
    const names = plan.entities.map((entity) => entity.name).sort();
    assert.equal(names.length, 0);
    for (const fake of ['RestApi', 'FrontendUi', 'FileUpload', 'Upload', 'Store', 'Database']) {
      assert.equal(names.includes(fake), false, fake);
    }
    assert.ok(extraction.features.some((f) => typeof f !== 'string' && f.id === 'file-upload'));
    const upload = plan.modules.find((module) => module.id === 'file-upload');
    assert.ok(upload, 'expected file-upload module');
    assert.equal(upload?.kind, 'feature');
  });

  it('blog site prompt yields Post + Comment and defaults api true despite UI', async () => {
    const { plan, extraction } = await planFromPrompt(
      'Сайт блога: посты, комментарии, с авторизацией',
    );
    assert.ok(plan.entities.some((entity) => entity.name === 'Post'));
    assert.ok(plan.entities.some((entity) => entity.name === 'Comment'));
    assert.ok(plan.entities.some((entity) => entity.name === 'User'));
    assert.ok(!plan.entities.some((entity) => entity.name === 'FrontendUi'));
    assert.ok(extraction.entities.includes('Comment'));
    assert.ok(extraction.features.some((f) => typeof f !== 'string' && f.id === 'manage-comments'));
    assert.equal(extraction.ui, true);
    assert.equal(extraction.api, true);
    assert.equal(plan.stack.httpFramework !== null, true);
  });

  it('negated comments do not produce a Comment entity', async () => {
    const names = await planEntities('Сайт блога без комментариев');
    assert.ok(names.includes('Post'));
    assert.ok(!names.includes('Comment'));
  });

  it('search page with posts defaults api true', async () => {
    const { extraction, plan } = await planFromPrompt('Нужна страница поиска постов');
    assert.equal(extraction.ui, true);
    assert.equal(extraction.api, true);
    assert.ok(plan.entities.some((entity) => entity.name === 'Post'));
    assert.ok(plan.modules.some((module) => module.id === 'search' && module.kind === 'feature'));
  });

  it('notes + auth prompt yields Note and User', async () => {
    const names = await planEntities('Приложение для заметок с авторизацией и поиском');
    assert.ok(names.includes('Note'));
    assert.ok(names.includes('User'));
  });

  it('negated upload keeps auth; note app without search stays auth-free for bare accounts', async () => {
    const uploadOff = await planFromPrompt('Сервис без загрузки файлов, со входом');
    assert.ok(uploadOff.plan.entities.some((entity) => entity.name === 'User'));
    assert.ok(!uploadOff.plan.modules.some((module) => module.id === 'file-upload'));
    assert.ok(!uploadOff.plan.entities.some((entity) => entity.name === 'FileUpload'));

    const notes = await planFromPrompt('A note-taking app without search but with accounts');
    assert.ok(notes.plan.entities.some((entity) => entity.name === 'Note'));
    assert.ok(!notes.plan.modules.some((module) => module.id === 'search'));
    assert.ok(!notes.plan.entities.some((entity) => entity.name === 'User'));
  });

  it('entity negation: app without posts has no Post; bare blog may still imply Post', async () => {
    const noPosts = await planEntities('Приложение без постов и без статей');
    assert.ok(!noPosts.includes('Post'));

    // Documented choice: «блог» still matches the Post entity rule.
    const blogNoPosts = await planEntities('Блог без постов');
    assert.ok(blogNoPosts.includes('Post'));
  });

  it('login-context accounts enable auth; bank accounts do not', async () => {
    const login = await planEntities('sign up for an account to save notes');
    assert.ok(login.includes('User'));
    assert.ok(login.includes('Note'));

    const bank = await planEntities('Bank accounts tracker');
    assert.ok(!bank.includes('User'));
  });
});

describe('runPipeline', { timeout: 180_000 }, () => {
  it('runs all stages, writes a node-api template app, and reports ok', async () => {
    const outDir = path.join(tempRoot, 'habit-tracker');
    const result = await runPipeline({
      prompt: 'A habit tracker API',
      outDir,
    });

    assert.equal(result.status, 'ok');
    assert.deepEqual(result.stages, [...PIPELINE_STAGES]);
    assert.deepEqual(result.stubStages, []);
    assert.equal(result.generator, TEMPLATE_GENERATOR_ID);
    assert.equal(result.warnings, undefined);
    assert.equal(result.outDir, outDir);
    assert.ok(result.plan);
    assert.equal(result.plan?.app.slug.length > 0, true);
    assert.ok(result.validation?.ok);
    assert.equal(result.fixLoop, undefined);
    assert.equal(result.error, undefined);
    assert.equal(result.extraction?.templateId, 'node-api');
    assert.equal(result.plan?.templateId, 'node-api');

    const pkg = JSON.parse(await readFile(path.join(outDir, 'package.json'), 'utf8')) as {
      name: string;
    };
    assert.equal(pkg.name, result.plan?.app.slug);

    const server = await readFile(path.join(outDir, 'src', 'server.ts'), 'utf8');
    assert.ok(server.includes(result.plan!.app.slug));
    assert.doesNotMatch(server, /\{\{/);
    assert.equal(result.plan?.source, 'heuristic');
  });

  it('validateAndFix runs the fix loop on a temp copy then packages', async () => {
    const outDir = path.join(tempRoot, 'habit-tracker-validated');
    const result = await runPipeline(
      { prompt: 'A habit tracker API', outDir },
      { validateAndFix: true },
    );

    assert.equal(result.status, 'ok');
    assert.deepEqual(result.stages, [...PIPELINE_STAGES]);
    assert.ok(result.validation?.ok);
    assert.ok(result.fixLoop?.ok);
    // Green on first try → single validation (no post-package second install).
    assert.equal(result.fixLoop?.iterations.length, 1);
    assert.equal(result.outDir, outDir);
    await access(path.join(outDir, 'package.json'));
  });

  it('yields a vite-react template for a feature-rich UI prompt', async () => {
    const outDir = path.join(tempRoot, 'feature-rich');
    const result = await runPipeline(
      {
        prompt: 'React app with auth, todo list, search and file upload over a REST API',
        outDir,
      },
      { validate: { steps: [], tempRoot } },
    );

    assert.equal(result.status, 'ok');
    assert.deepEqual(result.stubStages, []);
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

    await access(path.join(outDir, 'index.html'));
    await access(path.join(outDir, 'src', 'App.tsx'));
    const readme = await readFile(path.join(outDir, 'README.md'), 'utf8');
    assert.match(readme, /## Features/);
    assert.match(readme, /## Entities/);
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
    assert.deepEqual(result.stubStages, []);
  });

  it('refuses a non-empty outDir unless overwrite is set (fail-fast before plan)', async () => {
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
    // Fail-fast: expensive stages must not have run.
    assert.equal(blocked.plan, undefined);
    assert.equal(blocked.extraction, undefined);
    assert.equal(blocked.validation, undefined);
    assert.equal(await readFile(path.join(outDir, 'keep-me.txt'), 'utf8'), 'existing\n');

    // Overwrite without an aaf marker must also fail fast (do not wipe foreign dirs).
    const unmarked = await runPipeline(
      { prompt: 'Occupied out dir', outDir },
      { overwrite: true, validate: { steps: [], tempRoot } },
    );
    assert.equal(unmarked.status, 'failed');
    assert.equal(unmarked.error?.stage, 'package');
    assert.match(unmarked.message, /not created by aaf/i);
    assert.equal(unmarked.plan, undefined);
    assert.equal(await readFile(path.join(outDir, 'keep-me.txt'), 'utf8'), 'existing\n');

    await writeAafOutputMarker(outDir);
    const overwritten = await runPipeline(
      { prompt: 'Occupied out dir', outDir },
      { overwrite: true, validate: { steps: [], tempRoot } },
    );
    assert.equal(overwritten.status, 'ok');
    assert.equal(overwritten.outDir, outDir);
    await accessGenerated(outDir);
  });

  it('with overwrite and marker, removes stale files so outDir matches the new tree', async () => {
    const outDir = path.join(tempRoot, 'stale-overwrite');
    await mkdir(path.join(outDir, 'legacy'), { recursive: true });
    await writeFile(path.join(outDir, 'stale.txt'), 'should-be-gone\n', 'utf8');
    await writeFile(path.join(outDir, 'legacy', 'old.txt'), 'legacy\n', 'utf8');
    await writeAafOutputMarker(outDir);

    const result = await runPipeline(
      { prompt: 'Fresh overwrite app', outDir },
      { overwrite: true, validate: { steps: [], tempRoot } },
    );

    assert.equal(result.status, 'ok');
    assert.equal(result.outDir, outDir);
    await accessGenerated(outDir);

    await assert.rejects(() => readFile(path.join(outDir, 'stale.txt'), 'utf8'), {
      code: 'ENOENT',
    });
    await assert.rejects(() => readFile(path.join(outDir, 'legacy', 'old.txt'), 'utf8'), {
      code: 'ENOENT',
    });
  });

  it('refuses dangerous outDir targets even with overwrite (fail-fast)', async () => {
    const cases: Array<{ outDir: string; pattern: RegExp }> = [
      { outDir: path.parse(tempRoot).root, pattern: /filesystem root/i },
      { outDir: os.homedir(), pattern: /home directory/i },
      { outDir: process.cwd(), pattern: /current working directory/i },
      { outDir: path.dirname(process.cwd()), pattern: /ancestor of the working directory/i },
    ];

    for (const { outDir, pattern } of cases) {
      const result = await runPipeline(
        { prompt: 'Dangerous out dir', outDir },
        { overwrite: true, validate: { steps: [], tempRoot } },
      );
      assert.equal(result.status, 'failed', outDir);
      assert.equal(result.error?.stage, 'package', outDir);
      assert.match(result.message, pattern, outDir);
      assert.equal(result.plan, undefined, `must fail before plan for ${outDir}`);
      assert.equal(result.extraction, undefined, `must fail before intake for ${outDir}`);
    }
  });

  it('can still force the stub generator via generate.forceStub', async () => {
    const outDir = path.join(tempRoot, 'forced-stub');
    const result = await runPipeline(
      { prompt: 'Forced stub app', outDir },
      { generate: { forceStub: true }, validate: { steps: [], tempRoot } },
    );
    assert.equal(result.status, 'stub');
    assert.deepEqual(result.stubStages, ['generate']);
    assert.equal(result.generator, STUB_GENERATOR_ID);
    assert.ok(result.warnings?.some((w) => /forceStub/i.test(w)));
    assert.match(result.message, /stub stages/i);
    const index = await readFile(path.join(outDir, 'src', 'index.ts'), 'utf8');
    assert.match(index, /is running/);
    await readFile(path.join(outDir, AAF_OUTPUT_MARKER), 'utf8');
  });

  it('fails intake on empty prompt', async () => {
    const result = await runPipeline({ prompt: '  ', outDir: path.join(tempRoot, 'empty') });
    assert.equal(result.status, 'failed');
    assert.equal(result.error?.stage, 'intake');
  });

  it('records generator ids from @aaf/generator', async () => {
    assert.equal(STUB_GENERATOR_ID, 'stub');
    assert.equal(TEMPLATE_GENERATOR_ID, 'template');
  });
});

async function accessGenerated(outDir: string): Promise<void> {
  await readFile(path.join(outDir, 'package.json'), 'utf8');
  await readFile(path.join(outDir, AAF_OUTPUT_MARKER), 'utf8');
  // node-api → src/server.ts; stub fallback → src/index.ts; vite-react → src/App.tsx
  const candidates = [
    path.join(outDir, 'src', 'server.ts'),
    path.join(outDir, 'src', 'index.ts'),
    path.join(outDir, 'src', 'App.tsx'),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate, 'utf8');
      return;
    } catch {
      // try next
    }
  }
  assert.fail(`expected a generated entrypoint under ${path.join(outDir, 'src')}`);
}
