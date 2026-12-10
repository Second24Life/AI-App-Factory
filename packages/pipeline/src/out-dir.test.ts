import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { PipelineStageError } from './errors.js';
import { assertOutDirReady, assertSafeOutDir, clearOutDir, prepareOutDir } from './out-dir.js';

let tempRoot: string;

before(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-outdir-test-'));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

describe('assertSafeOutDir', () => {
  it('allows a normal directory under the working tree or temp', () => {
    assert.doesNotThrow(() => assertSafeOutDir(path.join(tempRoot, 'app-out'), tempRoot));
    assert.doesNotThrow(() => assertSafeOutDir(path.join(tempRoot, 'nested', 'out'), tempRoot));
  });

  it('refuses the filesystem root', () => {
    const root = path.parse(tempRoot).root;
    assert.throws(
      () => assertSafeOutDir(root, tempRoot),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.equal(error.stage, 'package');
        assert.match(error.message, /filesystem root/i);
        return true;
      },
    );
  });

  it('refuses the home directory', () => {
    assert.throws(
      () => assertSafeOutDir(os.homedir(), tempRoot),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /home directory/i);
        return true;
      },
    );
  });

  it('refuses the current working directory', () => {
    assert.throws(
      () => assertSafeOutDir(tempRoot, tempRoot),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /current working directory/i);
        return true;
      },
    );
  });

  it('refuses an ancestor of the working directory', () => {
    const parent = path.dirname(tempRoot);
    assert.throws(
      () => assertSafeOutDir(parent, tempRoot),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /ancestor of the working directory/i);
        return true;
      },
    );
  });
});

describe('assertOutDirReady', () => {
  it('accepts a missing directory', async () => {
    await assertOutDirReady(path.join(tempRoot, 'missing-out'), false, { cwd: tempRoot });
  });

  it('accepts an empty directory without overwrite', async () => {
    const outDir = path.join(tempRoot, 'empty-out');
    await mkdir(outDir, { recursive: true });
    await assertOutDirReady(outDir, false, { cwd: tempRoot });
  });

  it('refuses a non-empty directory without overwrite', async () => {
    const outDir = path.join(tempRoot, 'occupied-ready');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep.txt'), 'x\n', 'utf8');

    await assert.rejects(
      () => assertOutDirReady(outDir, false, { cwd: tempRoot }),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /Output directory is not empty/);
        return true;
      },
    );
  });

  it('allows a non-empty directory when overwrite is set', async () => {
    const outDir = path.join(tempRoot, 'occupied-force-ready');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep.txt'), 'x\n', 'utf8');
    await assertOutDirReady(outDir, true, { cwd: tempRoot });
  });
});

describe('prepareOutDir / clearOutDir', () => {
  it('removes stale files when overwrite is set', async () => {
    const outDir = path.join(tempRoot, 'stale-clean');
    await mkdir(path.join(outDir, 'old-subdir'), { recursive: true });
    await writeFile(path.join(outDir, 'stale.txt'), 'old\n', 'utf8');
    await writeFile(path.join(outDir, 'old-subdir', 'nested.txt'), 'nested\n', 'utf8');

    await prepareOutDir(outDir, true, { cwd: tempRoot });

    assert.deepEqual(await readdir(outDir), []);
  });

  it('creates a missing directory', async () => {
    const outDir = path.join(tempRoot, 'created-out');
    await prepareOutDir(outDir, false, { cwd: tempRoot });
    assert.deepEqual(await readdir(outDir), []);
  });

  it('refuses to clear the working directory even with overwrite', async () => {
    await assert.rejects(
      () => clearOutDir(tempRoot, { cwd: tempRoot }),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /current working directory/i);
        return true;
      },
    );
    // Sanity: tempRoot still exists after refusal.
    assert.ok((await readdir(tempRoot)).length >= 0);
  });

  it('leaves an occupied directory untouched without overwrite', async () => {
    const outDir = path.join(tempRoot, 'no-touch');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep-me.txt'), 'existing\n', 'utf8');

    await assert.rejects(
      () => prepareOutDir(outDir, false, { cwd: tempRoot }),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /Output directory is not empty/);
        return true;
      },
    );
    assert.equal(await readFile(path.join(outDir, 'keep-me.txt'), 'utf8'), 'existing\n');
  });
});
