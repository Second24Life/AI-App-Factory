import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { normalizeSpec } from '@aaf/core';

import { generate, isSafeTreePath, STUB_GENERATOR_ID } from './index.js';

const spec = normalizeSpec({
  name: 'Todo "Pro"',
  description: 'A tiny todo tracker.',
  features: ['Add tasks', { title: 'Share lists', priority: 'could' }],
});

describe('generate (stub)', () => {
  it('emits at least 3 files including a README', async () => {
    const tree = await generate({ spec });
    const paths = Object.keys(tree.files);

    assert.ok(paths.length >= 3);
    for (const path of ['README.md', 'package.json', 'src/index.ts', 'tsconfig.json']) {
      assert.ok(paths.includes(path), `missing ${path}`);
    }
  });

  it('uses only safe relative paths', async () => {
    const tree = await generate({ spec });
    for (const path of Object.keys(tree.files)) {
      assert.ok(isSafeTreePath(path), `unsafe path ${path}`);
    }
  });

  it('fills README from the spec', async () => {
    const { files } = await generate({ spec });
    const readme = files['README.md'] ?? '';

    assert.match(readme, /^# Todo "Pro"\n/);
    assert.ok(readme.includes('A tiny todo tracker.'));
    assert.ok(readme.includes('- **Add tasks** (must)'));
    assert.ok(readme.includes('- **Share lists** (could)'));
  });

  it('emits a valid package.json with build scripts', async () => {
    const { files } = await generate({ spec });
    const pkg = JSON.parse(files['package.json'] ?? '') as {
      name: string;
      scripts: Record<string, string>;
    };

    assert.equal(pkg.name, spec.slug);
    assert.deepEqual(Object.keys(pkg.scripts).sort(), ['build', 'start', 'typecheck']);
  });

  it('safely embeds the app name in source', async () => {
    const { files } = await generate({ spec });
    assert.ok(files['src/index.ts']?.includes('const appName = "Todo \\"Pro\\"";'));
  });

  it('records generator meta and template hook options', async () => {
    const plain = await generate({ spec });
    assert.deepEqual(plain.meta, { generator: STUB_GENERATOR_ID, slug: spec.slug });

    const templated = await generate(
      { spec },
      { templateRoot: '/nonexistent/templates', templateId: 'node-api' },
    );
    assert.equal(templated.meta.templateId, 'node-api');
  });

  it('is deterministic', async () => {
    assert.deepEqual(await generate({ spec }), await generate({ spec }));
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
