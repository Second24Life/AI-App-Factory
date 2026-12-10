import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { normalizeSpec, SpecValidationError, type AppSpec } from '../index.js';
import { minimalSpecInput, todoSpecInput } from './fixtures.js';
import {
  checkPlan,
  entityFromFeature,
  planApp,
  type AppPlan,
  type LlmPort,
  type LlmRequest,
} from './index.js';

const todoSpec = normalizeSpec(todoSpecInput);
const minimalSpec = normalizeSpec(minimalSpecInput);

function fakeLlm(reply: string | Error): LlmPort & { calls: LlmRequest[] } {
  const calls: LlmRequest[] = [];
  return {
    name: 'fake',
    calls,
    async complete(request) {
      calls.push(request);
      if (reply instanceof Error) throw reply;
      return { text: reply };
    },
  };
}

describe('planApp — heuristic mode', () => {
  it('plans the todo fixture', async () => {
    const plan = await planApp(todoSpec);

    assert.equal(plan.version, 1);
    assert.equal(plan.source, 'heuristic');
    assert.deepEqual(plan.app, {
      name: 'Todo App',
      slug: 'todo-app',
      description: 'A simple todo list with due dates and user accounts.',
    });
    assert.deepEqual(plan.stack, {
      language: 'typescript',
      runtime: 'node',
      packageManager: 'npm',
      httpFramework: 'hono',
      uiFramework: 'react',
      database: 'SQLite',
    });
    assert.deepEqual(plan.modules, [
      { id: 'core', title: 'Core', kind: 'core', featureIds: [], entities: [] },
      {
        id: 'auth',
        title: 'Authentication',
        kind: 'auth',
        featureIds: ['user-login'],
        entities: ['User'],
      },
      {
        id: 'todos',
        title: 'Manage todos',
        kind: 'crud',
        featureIds: ['manage-todos', 'delete-todo'],
        entities: ['Todo'],
      },
      { id: 'search', title: 'Search', kind: 'feature', featureIds: ['search'], entities: [] },
    ]);
    assert.deepEqual(
      plan.entities.map((e) => [e.name, e.plural, e.fields.map((f) => f.name)]),
      [
        ['User', 'users', ['id', 'email', 'passwordHash', 'createdAt']],
        ['Todo', 'todos', ['id', 'title', 'createdAt', 'updatedAt', 'userId']],
      ],
    );
    const todo = plan.entities.find((entity) => entity.name === 'Todo');
    assert.ok(todo?.relations?.some((relation) => relation.field === 'userId'));
    assert.deepEqual(
      plan.routes.map((r) => `${r.kind} ${r.method} ${r.path} [${r.module}]`),
      [
        'api GET /api/health [core]',
        'page GET / [core]',
        'api POST /api/auth/register [auth]',
        'api POST /api/auth/login [auth]',
        'api POST /api/auth/logout [auth]',
        'api GET /api/auth/me [auth]',
        'page GET /login [auth]',
        'api GET /api/todos [todos]',
        'api POST /api/todos [todos]',
        'api GET /api/todos/:id [todos]',
        'api PATCH /api/todos/:id [todos]',
        'api DELETE /api/todos/:id [todos]',
        'page GET /todos [todos]',
        'page GET /todos/:id [todos]',
      ],
    );
    assert.deepEqual(
      plan.files.map((f) => f.path),
      [
        '.gitignore',
        'README.md',
        'index.html',
        'package.json',
        'src/db.ts',
        'src/entities/todos.ts',
        'src/entities/users.ts',
        'src/modules/auth/routes.ts',
        'src/modules/search/routes.ts',
        'src/modules/todos/routes.ts',
        'src/server.ts',
        'test/api.test.ts',
        'tsconfig.json',
        'vite.config.ts',
        'web/main.tsx',
        'web/pages/AuthPage.tsx',
        'web/pages/TodosPage.tsx',
      ],
    );
    assert.deepEqual(plan.warnings, []);
    assert.deepEqual(checkPlan(plan), []);
  });

  it('plans a minimal spec as a core-only API', async () => {
    const plan = await planApp(minimalSpec);
    assert.deepEqual(
      plan.modules.map((m) => m.id),
      ['core'],
    );
    assert.deepEqual(plan.entities, []);
    assert.deepEqual(
      plan.routes.map((r) => r.path),
      ['/api/health'],
    );
    assert.equal(plan.stack.uiFramework, null);
    assert.ok(plan.files.some((f) => f.path === 'src/server.ts'));
    assert.ok(!plan.files.some((f) => f.path === 'src/db.ts'));
  });

  it('omits API routes and server when api is false', async () => {
    const plan = await planApp({ ...todoSpec, api: false, ui: false });
    assert.equal(plan.stack.httpFramework, null);
    assert.deepEqual(plan.routes, []);
    assert.ok(plan.files.some((f) => f.path === 'src/index.ts'));
    assert.ok(plan.files.some((f) => f.path === 'src/modules/todos/index.ts'));
    assert.ok(!plan.files.some((f) => f.path === 'src/server.ts'));
    assert.deepEqual(checkPlan(plan), []);
  });

  it('is deterministic', async () => {
    assert.deepEqual(await planApp(todoSpec), await planApp(todoSpec));
  });

  it('rejects an invalid spec', async () => {
    await assert.rejects(planApp({ name: '' } as AppSpec), SpecValidationError);
  });
});

describe('entityFromFeature', () => {
  const entityOf = (id: string) => entityFromFeature({ id, title: id, priority: 'must' });

  it('strips verbs and stop words, singularizes the head noun', () => {
    assert.equal(entityOf('manage-todos'), 'todo');
    assert.equal(entityOf('track-due-dates'), 'due-date');
    assert.equal(entityOf('add-new-categories-with-colors'), 'category');
    assert.equal(entityOf('search'), null);
  });

  it('treats explicit never-entity capability ids as non-entities', () => {
    assert.equal(entityOf('file-upload'), null);
    assert.equal(entityOf('search'), null);
  });
});

describe('planApp — never-entity capability modules', () => {
  it('plans file-upload as a feature module without FileUpload/Upload/Store entities', async () => {
    const spec = normalizeSpec({
      name: 'Upload App',
      description: 'Upload files',
      features: [{ id: 'file-upload', title: 'File upload' }],
      api: true,
      ui: false,
    });
    const plan = await planApp(spec);
    const upload = plan.modules.find((module) => module.id === 'file-upload');
    assert.ok(upload);
    assert.equal(upload?.kind, 'feature');
    assert.deepEqual(
      plan.entities.map((entity) => entity.name),
      [],
    );
  });
});

describe('planApp — Comment entity defaults', () => {
  it('uses body instead of title for Comment; other entities keep title', async () => {
    const spec = normalizeSpec({
      name: 'Blog',
      description: 'Posts and comments',
      features: [
        { id: 'manage-posts', title: 'Manage posts' },
        { id: 'manage-comments', title: 'Manage comments' },
      ],
      api: true,
      ui: false,
    });
    const plan = await planApp(spec);
    const post = plan.entities.find((entity) => entity.name === 'Post');
    const comment = plan.entities.find((entity) => entity.name === 'Comment');
    assert.ok(post);
    assert.ok(comment);
    assert.deepEqual(
      post.fields.map((field) => field.name),
      ['id', 'title', 'createdAt', 'updatedAt'],
    );
    assert.deepEqual(
      comment.fields.map((field) => field.name),
      ['id', 'body', 'createdAt', 'updatedAt', 'postId'],
    );
    assert.equal(comment.fields.find((field) => field.name === 'body')?.type, 'string');
    assert.ok(comment.relations?.some((relation) => relation.field === 'postId'));
  });
});

describe('planApp — LlmPort injection', () => {
  const fields = {
    entities: [
      {
        name: 'Todo',
        fields: [
          { name: 'title', type: 'string', required: true },
          { name: 'dueDate', type: 'date', required: false },
          { name: 'done', type: 'boolean', required: true },
        ],
      },
      { name: 'Ghost', fields: [{ name: 'id', type: 'id', required: true }] },
    ],
  };

  it('merges valid entity fields from the model', async () => {
    const llm = fakeLlm(JSON.stringify(fields));
    const plan = await planApp(todoSpec, { llm });

    assert.equal(llm.calls.length, 1);
    assert.equal(llm.calls[0]!.responseFormat, 'json');
    assert.match(llm.calls[0]!.prompt, /"Todo"/);
    assert.equal(plan.source, 'llm-assisted');
    const todo = plan.entities.find((e) => e.name === 'Todo')!;
    assert.deepEqual(
      todo.fields.map((f) => f.name),
      ['id', 'title', 'dueDate', 'done', 'userId'],
    );
    assert.ok(todo.relations?.some((relation) => relation.field === 'userId'));
    const user = plan.entities.find((e) => e.name === 'User')!;
    assert.deepEqual(
      user.fields.map((f) => f.name),
      ['id', 'email', 'passwordHash', 'createdAt'],
    );
    assert.deepEqual(plan.warnings, ['fake: ignored fields for unknown entity "Ghost"']);
    assert.deepEqual(checkPlan(plan), []);
  });

  it('falls back to heuristics on malformed output', async () => {
    const plan = await planApp(todoSpec, { llm: fakeLlm('not json') });
    const heuristic = await planApp(todoSpec);
    assert.equal(plan.source, 'heuristic');
    assert.deepEqual(plan.entities, heuristic.entities);
    assert.equal(plan.warnings.length, 1);
    assert.match(plan.warnings[0]!, /did not match/);
  });

  it('falls back to heuristics when the provider throws', async () => {
    const plan = await planApp(todoSpec, { llm: fakeLlm(new Error('rate limited')) });
    assert.equal(plan.source, 'heuristic');
    assert.match(plan.warnings[0]!, /request failed \(rate limited\)/);
  });

  it('does not call the model when there are no entities', async () => {
    const llm = fakeLlm(JSON.stringify(fields));
    await planApp(minimalSpec, { llm });
    assert.equal(llm.calls.length, 0);
  });
});

describe('checkPlan', () => {
  it('reports broken references and unsafe paths', async () => {
    const plan: AppPlan = structuredClone(await planApp(todoSpec));
    plan.routes[0]!.module = 'nope';
    plan.files.push({ path: '../escape.ts', kind: 'source', purpose: 'x' });
    plan.modules[1]!.entities.push('Missing');

    const paths = checkPlan(plan).map((i) => i.path);
    assert.ok(paths.includes('routes[0].module'));
    assert.ok(paths.includes(`files[${plan.files.length - 1}].path`));
    assert.ok(paths.includes('modules[1].entities[1]'));
  });
});

describe('entity relations (T017)', () => {
  it('adds Comment.postId and nested routes when Post+Comment are planned', async () => {
    const plan = await planApp(
      normalizeSpec({
        name: 'Blog',
        description: 'Posts and comments',
        features: ['Manage posts', 'Manage comments'],
        api: true,
        ui: false,
      }),
    );
    const comment = plan.entities.find((entity) => entity.name === 'Comment');
    assert.ok(comment);
    assert.ok(comment.fields.some((field) => field.name === 'postId'));
    assert.ok(
      comment.relations?.some(
        (relation) => relation.target === 'Post' && relation.field === 'postId',
      ),
    );
    assert.ok(
      plan.routes.some(
        (route) => route.method === 'GET' && route.path === '/api/posts/:postId/comments',
      ),
    );
    assert.ok(
      plan.routes.some(
        (route) => route.method === 'POST' && route.path === '/api/posts/:postId/comments',
      ),
    );
    assert.deepEqual(checkPlan(plan), []);
  });

  it('skips userId ownership when auth is absent', async () => {
    const plan = await planApp(
      normalizeSpec({
        name: 'Notes',
        description: 'Notes only',
        features: ['Manage notes'],
        api: true,
        ui: false,
      }),
    );
    const note = plan.entities.find((entity) => entity.name === 'Note');
    assert.ok(note);
    assert.ok(!note.fields.some((field) => field.name === 'userId'));
    assert.equal(note.relations?.length ?? 0, 0);
  });

  it('checkPlan rejects non-string FK field types', async () => {
    const plan: AppPlan = structuredClone(
      await planApp(
        normalizeSpec({
          name: 'Blog',
          description: 'Posts and comments',
          features: ['Manage posts', 'Manage comments'],
          api: true,
          ui: false,
        }),
      ),
    );
    const comment = plan.entities.find((entity) => entity.name === 'Comment');
    assert.ok(comment);
    const fk = comment.fields.find((field) => field.name === 'postId');
    assert.ok(fk);
    fk.type = 'number';
    const issues = checkPlan(plan);
    assert.ok(
      issues.some(
        (issue) =>
          issue.message.includes('postId') &&
          issue.message.includes('string') &&
          issue.message.includes('number'),
      ),
      `expected FK type issue, got: ${JSON.stringify(issues)}`,
    );
  });
});
