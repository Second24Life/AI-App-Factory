import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  changedFilesFromGit,
  DEFAULT_LIST_PATH,
  findProtectedChanges,
  globToRegExp,
  normalizePath,
  parseProtectedList,
  splitPathList,
  unquoteGitPath,
} from './protected-paths.js';

const LIST = parseProtectedList(readFileSync(DEFAULT_LIST_PATH, 'utf8'));

describe('parseProtectedList', () => {
  it('skips comments and blank lines, trims, handles CRLF', () => {
    const text =
      '# header\r\n\r\nAGENTS.md   # trailing comment\r\n   \r\n  .github/workflows/**\r\n';
    assert.deepEqual(parseProtectedList(text), ['AGENTS.md', '.github/workflows/**']);
  });

  it('repo list contains the initial protected set', () => {
    for (const glob of [
      '.github/workflows/**',
      '.github/protected-paths.txt',
      'scripts/protected-paths.ts',
      'AGENTS.md',
      'CLAUDE.md',
      '.cursor/rules/**',
      'eslint.config.js',
      'tsconfig.json',
      '.prettierrc.json',
    ]) {
      assert.ok(LIST.includes(glob), glob);
    }
  });

  it('does not protect tests', () => {
    assert.deepEqual(findProtectedChanges(['scripts/protected-paths.test.ts'], LIST), []);
  });
});

describe('findProtectedChanges', () => {
  it('matches exact files', () => {
    assert.deepEqual(findProtectedChanges(['AGENTS.md', 'README.md'], LIST), ['AGENTS.md']);
    assert.deepEqual(findProtectedChanges(['tsconfig.json'], LIST), ['tsconfig.json']);
  });

  it('matches `**` globs at any depth', () => {
    assert.deepEqual(
      findProtectedChanges(
        ['.github/workflows/ci.yml', '.cursor/rules/agents.mdc', '.cursor/rules/a/b/c.mdc'],
        LIST,
      ),
      ['.cursor/rules/a/b/c.mdc', '.cursor/rules/agents.mdc', '.github/workflows/ci.yml'],
    );
  });

  it('handles nested paths and leading `**/`', () => {
    const globs = ['**/secrets.json', 'packages/*/package.json'];
    assert.deepEqual(
      findProtectedChanges(
        [
          'secrets.json',
          'a/b/secrets.json',
          'packages/llm/package.json',
          'packages/llm/x/package.json',
        ],
        globs,
      ),
      ['a/b/secrets.json', 'packages/llm/package.json', 'secrets.json'],
    );
  });

  it('normalizes Windows-style separators and leading ./', () => {
    assert.deepEqual(
      findProtectedChanges(['.github\\workflows\\ci.yml', '.\\AGENTS.md', './CLAUDE.md'], LIST),
      ['.github/workflows/ci.yml', 'AGENTS.md', 'CLAUDE.md'],
    );
    assert.deepEqual(findProtectedChanges(['.cursor/rules/x.mdc'], ['.cursor\\rules\\**']), [
      '.cursor/rules/x.mdc',
    ]);
  });

  it('has no false positives on similar names', () => {
    assert.deepEqual(
      findProtectedChanges(
        [
          'AGENTS.md.bak',
          'docs/AGENTS.md',
          'xAGENTS.md',
          'AGENTSXmd',
          'tsconfig.json.orig',
          'packages/core/tsconfig.json',
          '.github/workflows-old/ci.yml',
          '.github/protected-paths.txt.bak',
          'scripts/protected-paths.test.ts',
          '.cursor/rulesX/a.mdc',
          'eslint.config.jsx',
        ],
        LIST,
      ),
      [],
    );
  });

  it('ignores blank entries and de-duplicates', () => {
    assert.deepEqual(findProtectedChanges(['', '  ', 'AGENTS.md', 'AGENTS.md'], LIST), [
      'AGENTS.md',
    ]);
  });

  it('returns nothing when no globs are given', () => {
    assert.deepEqual(findProtectedChanges(['AGENTS.md'], []), []);
  });
});

describe('globToRegExp', () => {
  it('`*` and `?` stay within one segment', () => {
    assert.equal(globToRegExp('docs/*.md').test('docs/a.md'), true);
    assert.equal(globToRegExp('docs/*.md').test('docs/x/a.md'), false);
    assert.equal(globToRegExp('T0??.md').test('T019.md'), true);
    assert.equal(globToRegExp('T0??.md').test('T0/9.md'), false);
  });

  it('`dir/**` matches the directory and everything below it only', () => {
    const re = globToRegExp('.github/workflows/**');
    assert.equal(re.test('.github/workflows'), true);
    assert.equal(re.test('.github/workflows/e2e.yml'), true);
    assert.equal(re.test('.github/workflowsX/e2e.yml'), false);
  });

  it('escapes regex metacharacters', () => {
    assert.equal(globToRegExp('a+b(c).md').test('a+b(c).md'), true);
    assert.equal(globToRegExp('a.md').test('aXmd'), false);
  });
});

describe('normalizePath', () => {
  it('converts to repo-relative POSIX', () => {
    assert.equal(normalizePath('.\\a\\b.ts'), 'a/b.ts');
    assert.equal(normalizePath('/a/b.ts'), 'a/b.ts');
    assert.equal(normalizePath('  a/b.ts  '), 'a/b.ts');
  });
});

describe('path normalization and case', () => {
  it('resolves `//`, `/./` and inner `..`', () => {
    assert.equal(normalizePath('.github//workflows/./ci.yml'), '.github/workflows/ci.yml');
    assert.equal(normalizePath('docs/../AGENTS.md'), 'AGENTS.md');
    assert.equal(normalizePath('a\\b\\..\\c.ts'), 'a/c.ts');
    assert.equal(normalizePath('./'), '');
  });

  it('rejects paths that escape the repository root', () => {
    assert.throws(() => normalizePath('../AGENTS.md'), /escapes the repository root/);
    assert.throws(() => normalizePath('a/../../x'), /escapes the repository root/);
    assert.throws(() => findProtectedChanges(['..'], LIST), /escapes/);
  });

  it('catches obfuscated protected paths', () => {
    assert.deepEqual(
      findProtectedChanges(
        ['docs/../AGENTS.md', '.github//workflows/./e2e.yml', '/tsconfig.json'],
        LIST,
      ),
      ['.github/workflows/e2e.yml', 'AGENTS.md', 'tsconfig.json'],
    );
  });

  it('matches case-insensitively (Windows / macOS file systems)', () => {
    assert.deepEqual(
      findProtectedChanges(['agents.md', '.GitHub/Workflows/CI.yml', 'Package.JSON'], LIST),
      ['.GitHub/Workflows/CI.yml', 'Package.JSON', 'agents.md'],
    );
  });

  it('protects package manifests, golden harness, actions and CODEOWNERS', () => {
    assert.deepEqual(
      findProtectedChanges(
        [
          'package.json',
          'package-lock.json',
          '.npmrc',
          'scripts/golden.ts',
          '.github/actions/setup/action.yml',
          '.github/CODEOWNERS',
          'CODEOWNERS',
          'packages/llm/src/config.ts',
        ],
        LIST,
      ),
      [
        '.github/CODEOWNERS',
        '.github/actions/setup/action.yml',
        '.npmrc',
        'CODEOWNERS',
        'package-lock.json',
        'package.json',
        'scripts/golden.ts',
      ],
    );
  });
});

describe('splitPathList / unquoteGitPath', () => {
  it('splits NUL-separated output verbatim', () => {
    assert.deepEqual(splitPathList('a b.txt\0x\ty"z\0\0', true), ['a b.txt', 'x\ty"z']);
  });

  it('unquotes core.quotePath output in line mode', () => {
    assert.equal(unquoteGitPath('".github/workflows/\\320\\264.yml"'), '.github/workflows/д.yml');
    assert.equal(unquoteGitPath('"a\\"b\\tc"'), 'a"b\tc');
    assert.equal(unquoteGitPath('plain.txt'), 'plain.txt');
    assert.deepEqual(splitPathList('"\\320\\264.md"\r\nREADME.md\n', false), ['д.md', 'README.md']);
  });
});

/**
 * Real git repo built with plumbing (no working-tree files), so names with `"` or a tab
 * work on Windows too. Global/system git config is ignored for a hermetic run.
 */
describe('changedFilesFromGit (real git)', () => {
  let dir = '';
  let env: NodeJS.ProcessEnv = {};

  const git = (args: string[], input?: string): string =>
    // core.protectNTFS=false: Git for Windows refuses `"` / tab in index paths by default;
    // Linux git accepts them, so the test must be able to create them.
    execFileSync('git', ['-c', 'core.protectNTFS=false', ...args], {
      cwd: dir,
      env,
      encoding: 'utf8',
      ...(input !== undefined ? { input } : {}),
    }).trim();

  const blob = (content: string): string => git(['hash-object', '-w', '--stdin'], content);

  /** Apply index changes (`null` = delete) and commit on top of `parent`. */
  const commit = (changes: Record<string, string | null>, parent?: string): string => {
    const zero = '0'.repeat(40);
    const lines = Object.entries(changes).map(([file, sha]) =>
      sha === null ? `0 ${zero}\t${file}\0` : `100644 ${sha}\t${file}\0`,
    );
    git(['update-index', '-z', '--index-info'], lines.join(''));
    const tree = git(['write-tree']);
    const args = ['commit-tree', tree, '-m', 'test'];
    if (parent !== undefined) args.push('-p', parent);
    const sha = git(args);
    git(['update-ref', 'HEAD', sha]);
    return sha;
  };

  let agents = '';
  let ci = '';

  before(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'aaf-pp-'));
    const emptyConfig = path.join(dir, '..', `${path.basename(dir)}.gitconfig`);
    writeFileSync(emptyConfig, '');
    env = {
      ...process.env,
      GIT_CONFIG_GLOBAL: emptyConfig,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
    };
    git(['init', '-q']);
    agents = blob('# rules\n'.repeat(20));
    ci = blob('name: CI\n'.repeat(20));
    const base = commit({
      'AGENTS.md': agents,
      '.github/workflows/ci.yml': ci,
      'README.md': blob('readme\n'),
    });
    git(['update-ref', 'refs/heads/base', base]);
  });

  after(() => {
    rmSync(dir, { recursive: true, force: true });
    rmSync(`${dir}.gitconfig`, { force: true });
  });

  const resetTo = (ref: string): void => {
    git(['update-ref', 'HEAD', git(['rev-parse', ref])]);
    git(['read-tree', 'HEAD']);
  };

  it('reports both sides of a rename (AGENTS.md, workflow moved out)', () => {
    resetTo('base');
    commit(
      {
        'AGENTS.md': null,
        'docs/agents-old.md': agents,
        '.github/workflows/ci.yml': null,
        '.github/ci.yml': ci,
      },
      git(['rev-parse', 'base']),
    );
    const changed = changedFilesFromGit('base', dir);
    assert.ok(changed.includes('AGENTS.md'), changed.join(','));
    assert.ok(changed.includes('docs/agents-old.md'));
    assert.deepEqual(findProtectedChanges(changed, LIST), [
      '.github/workflows/ci.yml',
      'AGENTS.md',
    ]);
  });

  it('keeps Cyrillic, double-quote and tab names intact', () => {
    resetTo('base');
    const content = blob('x\n');
    const names = [
      '.github/workflows/деплой.yml',
      '.github/workflows/a"b.yml',
      '.github/workflows/tab\there.yml',
    ];
    commit(Object.fromEntries(names.map((n) => [n, content])), git(['rev-parse', 'base']));
    const changed = changedFilesFromGit('base', dir);
    assert.deepEqual([...changed].sort(), [...names].sort());
    assert.deepEqual(findProtectedChanges(changed, LIST), [...names].sort());
  });

  it('runs under plain node (no tsx) with --base and --list, exit 1 on a hit', () => {
    const script = fileURLToPath(new URL('./protected-paths.ts', import.meta.url));
    const list = path.resolve(DEFAULT_LIST_PATH);
    const result = spawnSync(process.execPath, [script, '--base', 'base', '--list', list], {
      cwd: dir,
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /workflows\/tab\\there\.yml/);
  });

  it('rejects option-like base refs', () => {
    assert.throws(() => changedFilesFromGit('--output=x', dir), /Invalid base ref/);
  });
});
