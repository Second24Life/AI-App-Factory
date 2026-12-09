import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  normalizeSpec,
  parseSpec,
  slugify,
  SpecValidationError,
  type AppSpecInput,
  type SpecIssue,
} from '../index.js';

const minimal: AppSpecInput = {
  name: 'Todo App',
  description: 'A simple todo list with due dates.',
};

function issuesOf(input: unknown): SpecIssue[] {
  const result = parseSpec(input);
  assert.equal(result.ok, false, 'expected validation to fail');
  return result.ok ? [] : result.issues;
}

function hasIssue(issues: SpecIssue[], path: string, message: RegExp): boolean {
  return issues.some((issue) => issue.path === path && message.test(issue.message));
}

describe('parseSpec — happy path', () => {
  it('applies defaults to a minimal spec', () => {
    const result = parseSpec(minimal);
    assert.ok(result.ok);
    assert.deepEqual(result.spec, {
      name: 'Todo App',
      slug: 'todo-app',
      description: 'A simple todo list with due dates.',
      features: [],
      constraints: {},
      ui: false,
      api: true,
    });
  });

  it('normalizes a full spec', () => {
    const result = parseSpec({
      name: '  Recipe   Box ',
      slug: 'recipes',
      description: ' Store and search recipes. ',
      features: [
        'User login',
        { title: 'Search', description: 'Full-text search', priority: 'should' },
        { id: 'custom-id', title: 'Tags', priority: 'could' },
      ],
      constraints: {
        language: 'TypeScript',
        httpFramework: 'Hono',
        database: 'SQLite',
        notes: ['no external services'],
      },
      ui: true,
      api: false,
    });
    assert.ok(result.ok);
    assert.equal(result.spec.name, 'Recipe   Box');
    assert.equal(result.spec.slug, 'recipes');
    assert.equal(result.spec.description, 'Store and search recipes.');
    assert.deepEqual(result.spec.features, [
      { id: 'user-login', title: 'User login', priority: 'must' },
      { id: 'search', title: 'Search', description: 'Full-text search', priority: 'should' },
      { id: 'custom-id', title: 'Tags', priority: 'could' },
    ]);
    assert.deepEqual(result.spec.constraints, {
      language: 'TypeScript',
      httpFramework: 'Hono',
      database: 'SQLite',
      notes: ['no external services'],
    });
    assert.equal(result.spec.ui, true);
    assert.equal(result.spec.api, false);
  });

  it('generates unique feature ids without clobbering explicit ones', () => {
    const spec = normalizeSpec({
      ...minimal,
      features: ['User login', 'User-login!', { id: 'search', title: 'Find' }, 'Search', '日本語'],
    });
    assert.deepEqual(
      spec.features.map((f) => f.id),
      ['user-login', 'user-login-2', 'search', 'search-2', 'feature-5'],
    );
  });

  it('falls back to "app" when the name has no ASCII letters', () => {
    assert.equal(normalizeSpec({ ...minimal, name: 'Приложение' }).slug, 'app');
  });

  it('is idempotent on its own output', () => {
    const once = normalizeSpec({
      ...minimal,
      features: ['A', 'b', { title: 'C', priority: 'could' }],
    });
    assert.deepEqual(normalizeSpec(once), once);
  });
});

describe('parseSpec — validation failures', () => {
  it('rejects non-object input', () => {
    for (const input of [null, undefined, 'todo app', 42, []]) {
      assert.deepEqual(issuesOf(input), [
        { path: '(root)', message: 'spec must be a JSON object' },
      ]);
    }
  });

  it('reports missing required fields', () => {
    const issues = issuesOf({});
    assert.deepEqual(issues, [
      { path: 'name', message: 'name is required' },
      { path: 'description', message: 'description is required' },
    ]);
  });

  it('rejects blank strings after trimming', () => {
    const issues = issuesOf({ name: '   ', description: '' });
    assert.ok(hasIssue(issues, 'name', /must not be empty/));
    assert.ok(hasIssue(issues, 'description', /must not be empty/));
  });

  it('enforces length limits', () => {
    const issues = issuesOf({ ...minimal, name: 'x'.repeat(101) });
    assert.ok(hasIssue(issues, 'name', /at most 100 characters/));
  });

  it('rejects unknown keys (catches typos)', () => {
    const issues = issuesOf({ ...minimal, featurs: ['x'] });
    assert.deepEqual(issues, [{ path: '(root)', message: 'Unrecognized key: "featurs"' }]);
  });

  it('rejects an invalid slug', () => {
    const issues = issuesOf({ ...minimal, slug: 'Not A Slug' });
    assert.ok(hasIssue(issues, 'slug', /kebab-case/));
  });

  it('points at the offending feature', () => {
    const issues = issuesOf({
      ...minimal,
      features: [
        'ok',
        42,
        { title: 'Search', priority: 'urgent' },
        { description: 'no title' },
        '  ',
        { title: 'X', id: 'Bad Id', color: 'red' },
      ],
    });
    assert.deepEqual(issues, [
      { path: 'features[1]', message: 'feature must be a string or an object with a "title"' },
      { path: 'features[2].priority', message: 'priority must be one of: must, should, could' },
      { path: 'features[3].title', message: 'feature title is required' },
      { path: 'features[4].title', message: 'feature title must not be empty' },
      {
        path: 'features[5].id',
        message: 'feature id must be lowercase kebab-case (a-z, 0-9, single dashes)',
      },
      { path: 'features[5]', message: 'Unrecognized key: "color"' },
    ]);
  });

  it('rejects duplicate feature titles and ids', () => {
    const issues = issuesOf({
      ...minimal,
      features: ['Login', 'login', { id: 'x', title: 'A' }, { id: 'x', title: 'B' }],
    });
    assert.ok(hasIssue(issues, 'features[1]', /duplicate feature "login".*features\[0\]/));
    assert.ok(hasIssue(issues, 'features[3].id', /duplicate feature id "x"/));
  });

  it('validates constraints and UI/API flags', () => {
    const issues = issuesOf({
      ...minimal,
      constraints: { database: '', orm: 'prisma' },
      ui: 'yes',
      api: 1,
    });
    assert.ok(hasIssue(issues, 'constraints.database', /must not be empty/));
    assert.ok(issues.some((i) => i.path === 'constraints' && /orm/.test(i.message)));
    assert.ok(hasIssue(issues, 'ui', /ui must be a boolean/));
    assert.ok(hasIssue(issues, 'api', /api must be a boolean/));
  });
});

describe('normalizeSpec', () => {
  it('throws SpecValidationError listing every issue', () => {
    assert.throws(
      () => normalizeSpec({ name: '', ui: 'no' }),
      (error: unknown) => {
        assert.ok(error instanceof SpecValidationError);
        assert.ok(error.issues.length >= 3);
        assert.match(error.message, /^Invalid app spec:\n/);
        assert.match(error.message, /- name: name must not be empty/);
        assert.match(error.message, /- description: /);
        assert.match(error.message, /- ui: ui must be a boolean/);
        return true;
      },
    );
  });
});

describe('slugify', () => {
  it('produces kebab-case ASCII', () => {
    assert.equal(slugify('  Café Über App!! v2 '), 'cafe-uber-app-v2');
    assert.equal(slugify('---'), '');
  });
});
