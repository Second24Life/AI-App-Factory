import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { normalizeSpec, planApp, type AppPlan } from '@aaf/core';

import { generate, isSafeTreePath, STUB_GENERATOR_ID, type GeneratedTree } from './index.js';

const spec = normalizeSpec({
  name: 'Todo "Pro"',
  description: 'A tiny todo tracker.',
  features: ['Add tasks', { title: 'Share lists', priority: 'could' }],
});
const plan: AppPlan = await planApp(spec);

describe('generate (planner contract)', () => {
  it('accepts planApp output directly and produces a README', async () => {
    // Typechecks only if `generate` takes the planner's AppPlan as-is.
    const tree: GeneratedTree = await generate(await planApp(spec));

    assert.ok(tree.files['README.md']?.startsWith('# Todo "Pro"\n'));
    assert.equal(tree.meta.slug, plan.app.slug);
  });
});

describe('generate (stub)', () => {
  it('emits at least 3 files including a README', async () => {
    const tree = await generate(plan);
    const paths = Object.keys(tree.files);

    assert.ok(paths.length >= 3);
    for (const path of ['README.md', 'package.json', 'src/index.ts', 'tsconfig.json']) {
      assert.ok(paths.includes(path), `missing ${path}`);
    }
  });

  it('uses only safe relative paths', async () => {
    const tree = await generate(plan);
    for (const path of Object.keys(tree.files)) {
      assert.ok(isSafeTreePath(path), `unsafe path ${path}`);
    }
  });

  it('fills README from plan.app and plan.modules', async () => {
    const { files } = await generate(plan);
    const readme = files['README.md'] ?? '';

    assert.match(readme, /^# Todo "Pro"\n/);
    assert.ok(readme.includes('A tiny todo tracker.'));
    for (const module of plan.modules) {
      assert.ok(readme.includes(`- **${module.title}** (${module.kind})`), module.title);
    }
    assert.ok(readme.includes('- **Add tasks**'));
    assert.ok(readme.includes('- **Share lists**'));
  });

  it('emits a valid package.json with build scripts', async () => {
    const { files } = await generate(plan);
    const pkg = JSON.parse(files['package.json'] ?? '') as {
      name: string;
      scripts: Record<string, string>;
    };

    assert.equal(pkg.name, plan.app.slug);
    assert.deepEqual(Object.keys(pkg.scripts).sort(), ['build', 'start', 'typecheck']);
  });

  it('safely embeds the app name in source', async () => {
    const { files } = await generate(plan);
    assert.ok(files['src/index.ts']?.includes('const appName = "Todo \\"Pro\\"";'));
  });

  it('records generator meta and template hook options', async () => {
    const plain = await generate(plan);
    assert.deepEqual(plain.meta, { generator: STUB_GENERATOR_ID, slug: plan.app.slug });

    const templated = await generate(plan, {
      templateRoot: '/nonexistent/templates',
      templateId: 'node-api',
    });
    assert.equal(templated.meta.templateId, 'node-api');
  });

  it('emits plan-manifest.json with modules and entities from the plan', async () => {
    const withTemplate: AppPlan = { ...plan, templateId: 'vite-react' };
    const { files, meta } = await generate(withTemplate);
    assert.equal(meta.templateId, 'vite-react');
    assert.ok(files['plan-manifest.json']);
    const manifest = JSON.parse(files['plan-manifest.json'] ?? '') as {
      templateId: string;
      modules: Array<{ kind: string; title: string }>;
      entities: Array<{ name: string }>;
    };
    assert.equal(manifest.templateId, 'vite-react');
    assert.ok(manifest.modules.some((module) => module.kind !== 'core'));
    assert.ok(manifest.entities.length > 0);
    assert.match(files['README.md'] ?? '', /## Entities/);
  });

  it('is deterministic', async () => {
    assert.deepEqual(await generate(plan), await generate(plan));
  });
});

describe('isSafeTreePath', () => {
  it('accepts relative POSIX paths', () => {
    assert.ok(isSafeTreePath('README.md'));
    assert.ok(isSafeTreePath('src/index.ts'));
    assert.ok(isSafeTreePath('.gitignore'));
  });

  it('rejects absolute, traversal and malformed paths', () => {
    for (const path of ['', '/etc/passwd', '../x', 'a/../b', './a', 'a//b', 'a\\b', 'C:/x', 'a/']) {
      assert.equal(isSafeTreePath(path), false, path);
    }
  });
});
