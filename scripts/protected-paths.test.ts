import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import {
  DEFAULT_LIST_PATH,
  findProtectedChanges,
  globToRegExp,
  normalizePath,
  parseProtectedList,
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
