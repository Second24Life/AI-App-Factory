import assert from 'node:assert/strict';
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { PipelineStageError } from './errors.js';
import {
  AAF_OUTPUT_MARKER,
  assertOutDirReady,
  assertSafeOutDir,
  hasAafOutputMarker,
  isNonEmptyDir,
  resolveRealPath,
  writeAafOutputMarker,
  writePackagedTree,
  type OutDirOptions,
} from './out-dir.js';

let tempRoot: string;

before(async () => {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'aaf-outdir-test-'));
});

after(async () => {
  await rm(tempRoot, { recursive: true, force: true });
});

function baseOpts(overrides: OutDirOptions = {}): OutDirOptions {
  return {
    // Separate zone parents so dirname(cwd|home|repo) are not ancestors of each other.
    cwd: path.join(tempRoot, 'zone-cwd', 'proj'),
    home: path.join(tempRoot, 'zone-home', 'user'),
    repoRoot: path.join(tempRoot, 'zone-repo', 'factory'),
    realpath,
    ...overrides,
  };
}

async function seedSafetyLayout(): Promise<{ home: string; repo: string; cwd: string }> {
  const home = path.join(tempRoot, 'zone-home', 'user');
  const repo = path.join(tempRoot, 'zone-repo', 'factory');
  const cwd = path.join(tempRoot, 'zone-cwd', 'proj');
  await mkdir(path.join(home, 'Documents'), { recursive: true });
  await mkdir(path.join(repo, '.git'), { recursive: true });
  await mkdir(cwd, { recursive: true });
  await mkdir(path.join(tempRoot, 'work'), { recursive: true });
  return { home, repo, cwd };
}

describe('isNonEmptyDir', () => {
  it('is shared for empty vs non-empty', async () => {
    const empty = path.join(tempRoot, 'empty-shared');
    const full = path.join(tempRoot, 'full-shared');
    await mkdir(empty, { recursive: true });
    await mkdir(full, { recursive: true });
    await writeFile(path.join(full, 'x.txt'), 'x\n', 'utf8');
    assert.equal(await isNonEmptyDir(empty), false);
    assert.equal(await isNonEmptyDir(full), true);
  });
});

describe('assertSafeOutDir', () => {
  it('allows a normal directory under the sandbox', async () => {
    await seedSafetyLayout();
    const opts = baseOpts();
    await assertSafeOutDir(path.join(tempRoot, 'app-out'), opts);
    await assertSafeOutDir(path.join(tempRoot, 'nested', 'out'), opts);
  });

  it('refuses the filesystem root', async () => {
    await seedSafetyLayout();
    const root = path.parse(tempRoot).root;
    await assert.rejects(
      () => assertSafeOutDir(root, baseOpts()),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /filesystem root/i);
        return true;
      },
    );
  });

  it('refuses home and ancestors of home', async () => {
    const { home } = await seedSafetyLayout();
    const opts = baseOpts({ home });
    await assert.rejects(() => assertSafeOutDir(home, opts), /home directory/i);
    await assert.rejects(
      () => assertSafeOutDir(path.dirname(home), opts),
      /ancestor of the home directory/i,
    );
  });

  it('refuses cwd and ancestors of cwd', async () => {
    const { cwd } = await seedSafetyLayout();
    const opts = baseOpts({ cwd });
    await assert.rejects(() => assertSafeOutDir(cwd, opts), /current working directory/i);
    await assert.rejects(
      () => assertSafeOutDir(path.dirname(cwd), opts),
      /ancestor of the working directory/i,
    );
  });

  it('refuses factory repo root, its ancestors, and paths inside .git', async () => {
    const { repo } = await seedSafetyLayout();
    const opts = baseOpts({ repoRoot: repo });
    await assert.rejects(() => assertSafeOutDir(repo, opts), /factory repository root/i);
    await assert.rejects(
      () => assertSafeOutDir(path.dirname(repo), opts),
      /ancestor of the factory repository/i,
    );
    await assert.rejects(
      () => assertSafeOutDir(path.join(repo, '.git', 'objects'), opts),
      /inside the factory repository \.git/i,
    );
  });

  it('refuses a path that resolves into home via a symlink (homelink/sub)', async () => {
    const { home } = await seedSafetyLayout();
    const music = path.join(home, 'Music');
    await mkdir(music, { recursive: true });
    await writeFile(path.join(music, 'song.txt'), 'la\n', 'utf8');

    const homelink = path.join(tempRoot, 'homelink');
    await symlink(home, homelink);

    const opts = baseOpts({ home });
    await assert.rejects(
      () => assertSafeOutDir(path.join(homelink, 'Music'), opts),
      /resolves into the home directory via a symlink/i,
    );
  });

  it('win32: refuses drive roots, UNC roots, and compares case-insensitively', async () => {
    const win = path.win32;
    const home = 'C:\\Users\\x';
    const cwd = 'C:\\Users\\x\\proj';
    const repo = 'C:\\Users\\x\\proj';

    const opts: OutDirOptions = {
      platform: 'win32',
      path: win,
      home,
      cwd,
      repoRoot: repo,
      realpath: async (p) => p,
    };

    await assert.rejects(() => assertSafeOutDir('C:\\', opts), /filesystem root/i);
    await assert.rejects(() => assertSafeOutDir('\\\\server\\share\\', opts), /filesystem root/i);

    // Case-insensitive: logical outDir equals cwd / home despite casing.
    await assert.rejects(
      () => assertSafeOutDir('c:\\users\\x\\proj', opts),
      /current working directory/i,
    );
    await assert.rejects(() => assertSafeOutDir('c:\\users\\x', opts), /home directory/i);

    await assertSafeOutDir('C:\\Users\\x\\proj\\out', opts);
  });
});

describe('assertOutDirReady / ownership marker', () => {
  it('accepts missing and empty directories', async () => {
    await seedSafetyLayout();
    const opts = baseOpts();
    await assertOutDirReady(path.join(tempRoot, 'missing-out'), false, opts);

    const empty = path.join(tempRoot, 'empty-out');
    await mkdir(empty, { recursive: true });
    await assertOutDirReady(empty, false, opts);
  });

  it('refuses a non-empty directory without overwrite', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'occupied-ready');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep.txt'), 'x\n', 'utf8');

    await assert.rejects(
      () => assertOutDirReady(outDir, false, baseOpts()),
      /Output directory is not empty/,
    );
  });

  it('refuses overwrite when the ownership marker is missing', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'no-marker');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep.txt'), 'x\n', 'utf8');

    await assert.rejects(() => assertOutDirReady(outDir, true, baseOpts()), /not created by aaf/i);
  });

  it('refuses a directory that contains .git without a marker', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'sibling-repo');
    await mkdir(path.join(outDir, '.git'), { recursive: true });
    await writeFile(path.join(outDir, 'README.md'), 'repo\n', 'utf8');

    await assert.rejects(() => assertOutDirReady(outDir, true, baseOpts()), /contains \.git/i);
  });

  it('refuses a directory that contains .git even when the aaf marker is present', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'marked-with-git');
    await mkdir(path.join(outDir, '.git'), { recursive: true });
    await writeAafOutputMarker(outDir, baseOpts());
    await assert.rejects(
      () => assertOutDirReady(outDir, true, baseOpts()),
      /contains \.git.*Remove \.git or choose another --out/i,
    );
  });

  it('allows overwrite when the aaf marker is present and there is no .git', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'marked-ok');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'old.txt'), 'x\n', 'utf8');
    await writeAafOutputMarker(outDir, baseOpts());
    await assertOutDirReady(outDir, true, baseOpts());
  });

  it('refuses when outDir itself is a symbolic link', async () => {
    await seedSafetyLayout();
    const real = path.join(tempRoot, 'real-target');
    const link = path.join(tempRoot, 'out-link');
    await mkdir(real, { recursive: true });
    await writeAafOutputMarker(real, baseOpts());
    await symlink(real, link);

    await assert.rejects(() => assertOutDirReady(link, true, baseOpts()), /symbolic link/i);
  });
});

describe('writePackagedTree', () => {
  const tinyTree = {
    files: [{ path: 'hello.txt', content: 'hello\n' }],
  };

  it('writes the tree and ownership marker into a new directory', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'fresh-package');
    await writePackagedTree(tinyTree, outDir, false, baseOpts());

    assert.equal(await readFile(path.join(outDir, 'hello.txt'), 'utf8'), 'hello\n');
    assert.equal(await hasAafOutputMarker(outDir, baseOpts()), true);
    const marker = JSON.parse(await readFile(path.join(outDir, AAF_OUTPUT_MARKER), 'utf8')) as {
      generator: string;
    };
    assert.equal(marker.generator, 'aaf');
  });

  it('atomically replaces a marked directory and drops stale files', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'stale-package');
    await mkdir(path.join(outDir, 'legacy'), { recursive: true });
    await writeFile(path.join(outDir, 'stale.txt'), 'old\n', 'utf8');
    await writeAafOutputMarker(outDir, baseOpts());

    await writePackagedTree(
      { files: [{ path: 'src/app.ts', content: 'export {}\n' }] },
      outDir,
      true,
      baseOpts(),
    );

    assert.equal(await readFile(path.join(outDir, 'src', 'app.ts'), 'utf8'), 'export {}\n');
    assert.equal(await hasAafOutputMarker(outDir, baseOpts()), true);
    await assert.rejects(() => readFile(path.join(outDir, 'stale.txt'), 'utf8'), {
      code: 'ENOENT',
    });
    await assert.rejects(() => readFile(path.join(outDir, 'legacy', 'x'), 'utf8'), {
      code: 'ENOENT',
    });
  });

  it('rolls back and keeps old contents when the final rename fails', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'rollback-package');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep-me.txt'), 'precious\n', 'utf8');
    await writeAafOutputMarker(outDir, baseOpts());

    let renameCount = 0;
    const opts = baseOpts({
      rename: async (from, to) => {
        renameCount += 1;
        // First rename: outDir → old (ok). Second: tmp → outDir (fail).
        if (renameCount === 2) {
          throw new Error('simulated rename failure');
        }
        await import('node:fs/promises').then((fs) => fs.rename(from, to));
      },
    });

    await assert.rejects(
      () => writePackagedTree(tinyTree, outDir, true, opts),
      /simulated rename failure/,
    );

    assert.equal(await readFile(path.join(outDir, 'keep-me.txt'), 'utf8'), 'precious\n');
    assert.equal(await hasAafOutputMarker(outDir, baseOpts()), true);
    // No leftover temp dirs next to outDir.
    const siblings = await readdir(tempRoot);
    assert.equal(
      siblings.some((name) => name.startsWith('rollback-package.aaf-tmp-')),
      false,
    );
  });

  it('refuses unmarked overwrite without deleting contents', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'unmarked-package');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'keep-me.txt'), 'existing\n', 'utf8');

    await assert.rejects(
      () => writePackagedTree(tinyTree, outDir, true, baseOpts()),
      /not created by aaf/i,
    );
    assert.equal(await readFile(path.join(outDir, 'keep-me.txt'), 'utf8'), 'existing\n');
  });

  it('warns instead of failing when deleting the old dir after a successful swap fails', async () => {
    await seedSafetyLayout();
    const outDir = path.join(tempRoot, 'warn-old-rm');
    await mkdir(outDir, { recursive: true });
    await writeFile(path.join(outDir, 'old.txt'), 'old\n', 'utf8');
    await writeAafOutputMarker(outDir, baseOpts());

    const warnings: string[] = [];
    await writePackagedTree(tinyTree, outDir, true, {
      ...baseOpts(),
      rm: async (target, opts) => {
        if (String(target).includes('.aaf-old-')) {
          throw new Error('simulated old-dir cleanup failure');
        }
        await import('node:fs/promises').then((fs) => fs.rm(target, opts));
      },
      warn: (message) => {
        warnings.push(message);
      },
    });

    assert.equal(await readFile(path.join(outDir, 'hello.txt'), 'utf8'), 'hello\n');
    assert.equal(await hasAafOutputMarker(outDir, baseOpts()), true);
    assert.ok(warnings.some((w) => /failed to remove previous output directory/i.test(w)));
  });
});

describe('resolveRealPath', () => {
  it('treats ENOTDIR like ENOENT so paths under a file component still resolve', async () => {
    await seedSafetyLayout();
    const filePath = path.join(tempRoot, 'not-a-dir');
    await writeFile(filePath, 'gitdir: ../somewhere\n', 'utf8');
    const nested = path.join(filePath, 'objects', 'pack');

    const calls: string[] = [];
    const real = await resolveRealPath(nested, async (candidate) => {
      calls.push(candidate);
      if (candidate === nested || candidate.endsWith(`${path.sep}objects`)) {
        const err = new Error('not a directory') as NodeJS.ErrnoException;
        err.code = 'ENOTDIR';
        throw err;
      }
      return realpath(candidate);
    });

    assert.equal(real, path.join(await realpath(filePath), 'objects', 'pack'));
    assert.ok(calls.some((c) => c === nested || c.endsWith(`${path.sep}objects`)));
  });

  it('lets assertSafeOutDir refuse factory/.git/x without a raw ENOTDIR', async () => {
    const { repo } = await seedSafetyLayout();
    // Simulate a worktree-style `.git` *file* so nested paths yield ENOTDIR.
    await rm(path.join(repo, '.git'), { recursive: true, force: true });
    await writeFile(path.join(repo, '.git'), 'gitdir: /tmp/fake\n', 'utf8');

    await assert.rejects(
      () => assertSafeOutDir(path.join(repo, '.git', 'x'), baseOpts({ repoRoot: repo })),
      (error: unknown) => {
        assert.ok(error instanceof PipelineStageError);
        assert.match(error.message, /inside the factory repository \.git/i);
        assert.doesNotMatch(error.message, /ENOTDIR/);
        return true;
      },
    );
  });
});
