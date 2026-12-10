import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { normalizeSpec, planApp, type AppPlan } from '@aaf/core';

import {
  DEFAULT_TEMPLATE_ID,
  generate,
  generateStubTree,
  isSafeTreePath,
  resolveDefaultTemplateRoot,
  STUB_GENERATOR_ID,
  TEMPLATE_GENERATOR_ID,
  type GeneratedTree,
} from './index.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const templatesRoot = path.join(repoRoot, 'templates');

const spec = normalizeSpec({
  name: 'Todo Pro',
  description: 'A tiny todo tracker.',
  features: ['Add tasks', { title: 'Share lists', priority: 'could' }],
});
const plan: AppPlan = await planApp(spec);

const quotedSpec = normalizeSpec({
  name: 'Todo "Pro"',
  description: 'A tiny todo tracker.',
  features: ['Add tasks'],
});
const quotedPlan: AppPlan = await planApp(quotedSpec);

describe('generate (planner contract)', () => {
  it('accepts planApp output directly and produces a README', async () => {
    const tree: GeneratedTree = await generate(await planApp(spec), {
      templateRoot: templatesRoot,
    });

    assert.ok(tree.files['README.md']?.includes('# Todo Pro'));
    assert.equal(tree.meta.slug, plan.app.slug);
  });
});

describe('generate (template)', () => {
  it('loads node-api, substitutes placeholders, and stays deterministic', async () => {
    const opts = { templateRoot: templatesRoot, templateId: 'node-api' as const };
    const tree = await generate(plan, opts);
    const again = await generate(plan, opts);

    assert.equal(tree.meta.generator, TEMPLATE_GENERATOR_ID);
    assert.equal(tree.meta.templateId, 'node-api');
    assert.deepEqual(tree, again);

    const pkg = JSON.parse(tree.files['package.json'] ?? '') as {
      name: string;
      description: string;
      scripts: Record<string, string>;
    };
    assert.equal(pkg.name, plan.app.slug);
    assert.equal(pkg.description, plan.app.description);
    assert.ok(pkg.scripts.typecheck);
    assert.ok(pkg.scripts.build);

    assert.equal(tree.files['template.json'], undefined);
    for (const content of Object.values(tree.files)) {
      assert.doesNotMatch(content, /\{\{/);
    }

    const readme = tree.files['README.md'] ?? '';
    assert.ok(readme.includes('# Todo Pro'));
    assert.ok(readme.includes('## Features'));
    for (const module of plan.modules) {
      assert.ok(readme.includes(`- **${module.title}** (${module.kind})`), module.title);
    }
    assert.ok(tree.files['plan-manifest.json']);
    assert.ok(tree.files['src/server.ts']?.includes(plan.app.slug));
  });

  it('loads vite-react and substitutes placeholders', async () => {
    const tree = await generate(plan, {
      templateRoot: templatesRoot,
      templateId: 'vite-react',
    });

    assert.equal(tree.meta.generator, TEMPLATE_GENERATOR_ID);
    assert.equal(tree.meta.templateId, 'vite-react');
    assert.ok(tree.files['index.html']?.includes('Todo Pro'));
    assert.ok(tree.files['src/App.tsx']?.includes('Todo Pro'));
    assert.ok(tree.files['src/App.tsx']?.includes('A tiny todo tracker.'));
    assert.doesNotMatch(tree.files['src/App.tsx'] ?? '', /\{\{/);
    assert.equal(tree.files['template.json'], undefined);
    assert.ok(tree.files['plan-manifest.json']);
    assert.match(tree.files['README.md'] ?? '', /## Features/);
  });

  it('defaults templateId to node-api and resolves templateRoot from the repo', async () => {
    const tree = await generate(plan);
    assert.equal(tree.meta.generator, TEMPLATE_GENERATOR_ID);
    assert.equal(tree.meta.templateId, DEFAULT_TEMPLATE_ID);
    assert.ok(tree.files['src/server.ts']);
  });

  it('uses plan.templateId when options omit templateId', async () => {
    const withUi: AppPlan = { ...plan, templateId: 'vite-react' };
    const tree = await generate(withUi, { templateRoot: templatesRoot });
    assert.equal(tree.meta.templateId, 'vite-react');
    assert.ok(tree.files['vite.config.ts']);
  });

  it('sanitizes unsafe characters in placeholder values', async () => {
    const tree = await generate(quotedPlan, {
      templateRoot: templatesRoot,
      templateId: 'node-api',
    });
    const readme = tree.files['README.md'] ?? '';
    assert.ok(readme.includes('# Todo Pro'));
    assert.ok(!readme.includes('Todo "Pro"'));
    assert.ok(
      tree.files['src/server.ts']?.includes(JSON.stringify(quotedPlan.app.slug)) ||
        tree.files['src/server.ts']?.includes(`'${quotedPlan.app.slug}'`),
    );
    assert.doesNotMatch(Object.values(tree.files).join('\n'), /\{\{/);
  });

  it('uses only safe relative paths', async () => {
    const tree = await generate(plan, { templateRoot: templatesRoot });
    for (const filePath of Object.keys(tree.files)) {
      assert.ok(isSafeTreePath(filePath), `unsafe path ${filePath}`);
    }
  });

  it('emits plan-manifest.json with modules and entities from the plan', async () => {
    const withTemplate: AppPlan = { ...plan, templateId: 'vite-react' };
    const { files, meta } = await generate(withTemplate, { templateRoot: templatesRoot });
    assert.equal(meta.templateId, 'vite-react');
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
});

describe('generate (stub fallback)', () => {
  it('forceStub keeps the stub tree and records a warning', async () => {
    const tree = await generate(quotedPlan, { forceStub: true });
    assert.equal(tree.meta.generator, STUB_GENERATOR_ID);
    assert.ok(tree.files['src/index.ts']?.includes('const appName = "Todo \\"Pro\\"";'));
    assert.ok(tree.meta.warnings?.some((w) => /forceStub/i.test(w)));
  });

  it('unknown templateId falls back to stub with a warning', async () => {
    const tree = await generate(plan, {
      templateRoot: templatesRoot,
      templateId: 'not-a-real-template',
    });
    assert.equal(tree.meta.generator, STUB_GENERATOR_ID);
    assert.equal(tree.meta.templateId, 'not-a-real-template');
    assert.ok(tree.files['src/index.ts']);
    assert.ok(tree.meta.warnings?.some((w) => /Unknown templateId/i.test(w)));
  });

  it('generateStubTree remains exported and deterministic', () => {
    assert.deepEqual(generateStubTree(plan), generateStubTree(plan));
    assert.equal(generateStubTree(plan).meta.generator, STUB_GENERATOR_ID);
  });
});

describe('resolveDefaultTemplateRoot', () => {
  it('finds templates by walking up from the module directory', () => {
    const resolved = resolveDefaultTemplateRoot();
    assert.equal(path.resolve(resolved), path.resolve(templatesRoot));
  });

  it('still finds templates when cwd is outside the repo', () => {
    const resolved = resolveDefaultTemplateRoot(os.tmpdir());
    assert.equal(path.resolve(resolved), path.resolve(templatesRoot));
  });
});

describe('isSafeTreePath', () => {
  it('accepts relative POSIX paths', () => {
    assert.ok(isSafeTreePath('README.md'));
    assert.ok(isSafeTreePath('src/index.ts'));
    assert.ok(isSafeTreePath('.gitignore'));
  });

  it('rejects absolute, traversal and malformed paths', () => {
    for (const filePath of [
      '',
      '/etc/passwd',
      '../x',
      'a/../b',
      './a',
      'a//b',
      'a\\b',
      'C:/x',
      'a/',
    ]) {
      assert.equal(isSafeTreePath(filePath), false, filePath);
    }
  });
});
