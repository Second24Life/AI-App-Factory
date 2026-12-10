import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { safeRelativePath } from '@aaf/validator';

import { applyPatch, assertAllowedRelativePath } from './apply-patch.js';

let tempRoot: string;

before(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-apply-patch-'));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('applyPatch', () => {
  it('writes a normal file inside the project', async () => {
    const dir = path.join(tempRoot, 'normal');
    await mkdir(dir, { recursive: true });
    await applyPatch(dir, [{ path: 'src/hello.ts', content: 'export {};\n' }]);
    assert.equal(await readFile(path.join(dir, 'src', 'hello.ts'), 'utf8'), 'export {};\n');
  });

  it('refuses a symlinked file that points outside', async () => {
    const dir = path.join(tempRoot, 'symlink-file');
    const outside = path.join(tempRoot, 'outside-secret.txt');
    await mkdir(path.join(dir, 'src'), { recursive: true });
    await writeFile(outside, 'keep-me\n', 'utf8');
    await symlink(outside, path.join(dir, 'src', 'link.ts'));

    await assert.rejects(
      () => applyPatch(dir, [{ path: 'src/link.ts', content: 'pwned\n' }]),
      /symlink/i,
    );
    assert.equal(await readFile(outside, 'utf8'), 'keep-me\n');
  });

  it('refuses writing through a symlinked directory', async () => {
    const dir = path.join(tempRoot, 'symlink-dir');
    const outsideDir = path.join(tempRoot, 'outside-dir');
    await mkdir(dir, { recursive: true });
    await mkdir(outsideDir, { recursive: true });
    await writeFile(path.join(outsideDir, 'secret.txt'), 'keep\n', 'utf8');
    await symlink(outsideDir, path.join(dir, 'src'));

    await assert.rejects(
      () => applyPatch(dir, [{ path: 'src/secret.txt', content: 'pwned\n' }]),
      /symlink/i,
    );
    assert.equal(await readFile(path.join(outsideDir, 'secret.txt'), 'utf8'), 'keep\n');
  });

  it('refuses .. and absolute / backslash-escape style paths via safeRelativePath', () => {
    assert.throws(() => safeRelativePath('../x.ts'));
    assert.throws(() => safeRelativePath('/etc/passwd'));
    assert.throws(() => assertAllowedRelativePath('node_modules/lodash/index.js'));
    assert.throws(() => assertAllowedRelativePath('.git/config'));
    assert.throws(() => assertAllowedRelativePath('.aaf-output.json'));
  });

  it('compares denied path names case-insensitively', () => {
    assert.throws(() => assertAllowedRelativePath('Node_Modules/x.js'));
    assert.throws(() => assertAllowedRelativePath('.GIT/config'));
    assert.throws(() => assertAllowedRelativePath('.AaF-Output.json'));
  });

  it('refuses denied project paths', async () => {
    const dir = path.join(tempRoot, 'denied');
    await mkdir(dir, { recursive: true });
    await assert.rejects(
      () => applyPatch(dir, [{ path: '.aaf-output.json', content: '{}\n' }]),
      /denied path/i,
    );
    await assert.rejects(
      () => applyPatch(dir, [{ path: 'node_modules/x.js', content: 'x\n' }]),
      /denied path/i,
    );
    await assert.rejects(
      () => applyPatch(dir, [{ path: '.git/HEAD', content: 'x\n' }]),
      /denied path/i,
    );
    await assert.rejects(
      () => applyPatch(dir, [{ path: 'Node_Modules/x.js', content: 'x\n' }]),
      /denied path/i,
    );
  });
});
