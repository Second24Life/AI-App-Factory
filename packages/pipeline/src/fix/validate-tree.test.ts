import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import type { GeneratedTree } from '@aaf/generator';

import { writePackagedTree } from '../out-dir.js';
import { validateAndFixTree } from './validate-tree.js';

let tempRoot: string;

before(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-validate-tree-'));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

/** Minimal TS project: wrong import path that DeterministicFixer can rewrite. */
function fixableBrokenImportTree(): GeneratedTree {
  return {
    files: {
      'package.json': JSON.stringify({
        name: 'fixable-import',
        private: true,
        type: 'module',
        scripts: {
          typecheck: 'tsc --noEmit',
          build: 'tsc --noEmit',
        },
        devDependencies: {
          typescript: '^5.9.3',
        },
      }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
          // Match templates/node-api so DeterministicFixer can keep `.ts` imports.
          allowImportingTsExtensions: true,
          skipLibCheck: true,
        },
        include: ['src/**/*.ts'],
      }),
      // Wrong relative path — file lives under src/lib/
      'src/index.ts': "import { value } from './util.ts';\nexport const out = value;\n",
      'src/lib/util.ts': 'export const value = 42;\n',
    },
    meta: { generator: 'test', slug: 'fixable-import' },
  };
}

function unfixableTree(): GeneratedTree {
  return {
    files: {
      'package.json': JSON.stringify({
        name: 'unfixable',
        private: true,
        type: 'module',
        scripts: {
          typecheck: 'tsc --noEmit',
          build: 'tsc --noEmit',
        },
        devDependencies: {
          typescript: '^5.9.3',
        },
      }),
      'tsconfig.json': JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          strict: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          skipLibCheck: true,
        },
        include: ['src/**/*.ts'],
      }),
      // Syntax error — deterministic fixer cannot repair.
      'src/index.ts': 'export const broken = ;\n',
    },
    meta: { generator: 'test', slug: 'unfixable' },
  };
}

describe('validateAndFixTree', { timeout: 180_000 }, () => {
  it('repairs a moved import: ok with 2 validations and fixed tree', async () => {
    const result = await validateAndFixTree(fixableBrokenImportTree(), {
      maxIterations: 2,
      tempRoot,
      validate: { steps: ['install', 'typecheck'] },
    });

    assert.equal(result.ok, true);
    assert.equal(result.fixLoop.ok, true);
    assert.equal(result.fixLoop.iterations.length, 2);
    assert.equal(result.fixLoop.iterations[0]?.validation.ok, false);
    assert.equal(result.fixLoop.iterations[0]?.fix?.applied, true);
    assert.equal(result.fixLoop.iterations[1]?.validation.ok, true);
    assert.ok(result.tree);
    assert.match(result.tree!.files['src/index.ts'] ?? '', /\.\/lib\/util\.ts/);

    const outDir = path.join(tempRoot, 'packaged-fixed');
    await writePackagedTree(result.tree!, outDir, false, { repoRoot: null });
    const packaged = await readFile(path.join(outDir, 'src', 'index.ts'), 'utf8');
    assert.match(packaged, /\.\/lib\/util\.ts/);
  });

  it('unfixable failure: reports fixLoop and does not leave a packaged outDir', async () => {
    const outDir = path.join(tempRoot, 'should-not-package');
    const result = await validateAndFixTree(unfixableTree(), {
      maxIterations: 2,
      tempRoot,
      validate: { steps: ['install', 'typecheck'] },
    });

    assert.equal(result.ok, false);
    assert.equal(result.fixLoop.ok, false);
    assert.ok(result.fixLoop.iterations.length >= 1);
    assert.equal(result.tree, undefined);
    // Caller must not package — outDir must not exist.
    await assert.rejects(() => access(outDir), { code: 'ENOENT' });
  });
});
