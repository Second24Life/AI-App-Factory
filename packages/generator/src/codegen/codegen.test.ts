import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { normalizeSpec, planApp, type AppPlan, type PlanEntity } from '@aaf/core';

import { generate, TEMPLATE_GENERATOR_ID } from '../index.js';
import { buildCodegenContract } from './contract.js';
import {
  escapeTsString,
  toPascalIdentifier,
  toSafeIdentifier,
  transliterate,
} from './identifiers.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const templatesRoot = path.join(repoRoot, 'templates');

async function planFrom(
  features: string[],
  extras: Partial<Parameters<typeof normalizeSpec>[0]> = {},
) {
  return planApp(
    normalizeSpec({
      name: 'Demo App',
      description: 'Demo description',
      features,
      ...extras,
    }),
  );
}

describe('identifiers', () => {
  it('transliterates Cyrillic and builds safe identifiers', () => {
    assert.equal(transliterate('Пост'), 'Post');
    assert.equal(toSafeIdentifier('комментарий', 'entity'), 'kommentariy');
    assert.equal(toPascalIdentifier('мой-пост', 'Entity'), 'MoyPost');
    assert.equal(toSafeIdentifier('123bad', 'field'), 'field_123bad');
    assert.equal(toSafeIdentifier('class', 'field'), 'class_');
  });

  it('renames Object.prototype-sensitive names', () => {
    assert.equal(toSafeIdentifier('constructor', 'field'), 'constructor_');
    assert.equal(toSafeIdentifier('__proto__', 'field'), 'proto_');
    assert.equal(toSafeIdentifier('prototype', 'field'), 'prototype_');
    assert.equal(toSafeIdentifier('toString', 'field'), 'toString_');
    assert.equal(toSafeIdentifier('hasOwnProperty', 'field'), 'hasOwnProperty_');
    assert.equal(toSafeIdentifier('valueOf', 'field'), 'valueOf_');
  });

  it('escapes strings without stripping content', () => {
    assert.equal(escapeTsString(`a"b`), '"a\\"b"');
    assert.equal(escapeTsString('линия\n2'), '"линия\\n2"');
  });
});

describe('buildCodegenContract', () => {
  it('maps CRUD entities and auth; records feature TODOs', async () => {
    const plan = await planFrom(['User login', 'Manage posts', 'File upload', 'Search']);
    const contract = buildCodegenContract(plan, { templateId: 'node-api' });
    assert.equal(contract.hasAuth, true);
    assert.equal(contract.hasApi, true);
    assert.ok(contract.crudEntities.some((entity) => entity.name === 'Post'));
    assert.ok(!contract.crudEntities.some((entity) => entity.name === 'User'));
    assert.ok(contract.featureTodos.some((todo) => todo.id === 'file-upload'));
    assert.ok(
      contract.featureTodos.some((todo) => /search/i.test(todo.id) || /search/i.test(todo.title)),
    );
  });

  it('hasApi is false for vite-react alone even when httpFramework is set', async () => {
    const plan = await planFrom(['Manage posts'], { api: true, ui: true });
    assert.notEqual(plan.stack.httpFramework, null);
    assert.equal(buildCodegenContract(plan, { templateId: 'vite-react' }).hasApi, false);
    assert.equal(
      buildCodegenContract(plan, { templateId: 'vite-react', apiCompanion: true }).hasApi,
      true,
    );
    assert.equal(buildCodegenContract(plan, { templateId: 'node-api' }).hasApi, true);
  });

  it('fills default fields when entity.fields is empty', () => {
    const empty: PlanEntity = { name: 'Note', plural: 'notes', fields: [] };
    const plan: AppPlan = {
      version: 1,
      source: 'heuristic',
      app: { name: 'X', slug: 'x', description: 'd' },
      stack: {
        language: 'typescript',
        runtime: 'node',
        packageManager: 'npm',
        httpFramework: 'hono',
        uiFramework: null,
        database: 'memory',
      },
      modules: [
        { id: 'core', title: 'Core', kind: 'core', featureIds: [], entities: [] },
        {
          id: 'notes',
          title: 'Notes',
          kind: 'crud',
          featureIds: ['manage-notes'],
          entities: ['Note'],
        },
      ],
      entities: [empty],
      routes: [],
      files: [],
      warnings: [],
    };
    const contract = buildCodegenContract(plan);
    const note = contract.crudEntities[0]!;
    assert.deepEqual(
      note.fields.map((field) => field.name),
      ['id', 'title', 'createdAt'],
    );
  });

  it('defaults Comment empty fields to body instead of title', () => {
    const empty: PlanEntity = { name: 'Comment', plural: 'comments', fields: [] };
    const plan: AppPlan = {
      version: 1,
      source: 'heuristic',
      app: { name: 'X', slug: 'x', description: 'd' },
      stack: {
        language: 'typescript',
        runtime: 'node',
        packageManager: 'npm',
        httpFramework: 'hono',
        uiFramework: null,
        database: 'memory',
      },
      modules: [
        { id: 'core', title: 'Core', kind: 'core', featureIds: [], entities: [] },
        {
          id: 'comments',
          title: 'Comments',
          kind: 'crud',
          featureIds: ['manage-comments'],
          entities: ['Comment'],
        },
      ],
      entities: [empty],
      routes: [],
      files: [],
      warnings: [],
    };
    const contract = buildCodegenContract(plan);
    assert.deepEqual(
      contract.crudEntities[0]!.fields.map((field) => field.name),
      ['id', 'body', 'createdAt'],
    );
  });
});

describe('node-api codegen', () => {
  it('emits model/repo/routes and keeps output deterministic', async () => {
    const plan = await planFrom(['Manage todos', 'User login'], { api: true, ui: false });
    const withTemplate: AppPlan = { ...plan, templateId: 'node-api' };
    const opts = { templateRoot: templatesRoot, templateId: 'node-api' as const };
    const tree = await generate(withTemplate, opts);
    const again = await generate(withTemplate, opts);

    assert.equal(tree.meta.generator, TEMPLATE_GENERATOR_ID);
    assert.deepEqual(tree.files, again.files);

    assert.ok(tree.files['src/models/todos.ts']);
    assert.ok(tree.files['src/repos/todos-repo.ts']);
    assert.ok(tree.files['src/routes/todos.ts']);
    assert.ok(tree.files['src/auth/routes.ts']);
    assert.ok(tree.files['src/auth/middleware.ts']);
    assert.match(tree.files['src/server.ts'] ?? '', /handleTodoRoutes/);
    assert.match(tree.files['src/server.ts'] ?? '', /handleAuthRoutes/);
    assert.match(tree.files['src/routes/todos.ts'] ?? '', /requireAuth/);
    assert.match(tree.files['README.md'] ?? '', /Generated code/);

    const manifest = JSON.parse(tree.files['plan-manifest.json'] ?? '') as {
      codegen: { crudEntities: Array<{ name: string }>; hasAuth: boolean };
    };
    assert.equal(manifest.codegen.hasAuth, true);
    assert.ok(manifest.codegen.crudEntities.some((entity) => entity.name === 'Todo'));
  });

  it('snapshot-ish: todo CRUD paths and parsers exist', async () => {
    const plan = await planFrom(['Manage todos'], { api: true, ui: false });
    const tree = await generate(
      { ...plan, templateId: 'node-api' },
      { templateRoot: templatesRoot, templateId: 'node-api' },
    );
    const model = tree.files['src/models/todos.ts'] ?? '';
    assert.match(model, /export interface Todo/);
    assert.match(model, /parseTodoCreate/);
    assert.match(tree.files['src/repos/todos-repo.ts'] ?? '', /createTodo/);
    assert.match(tree.files['src/routes/todos.ts'] ?? '', /\/api\/todos/);
  });

  it('guards malformed path encoding and oversized JSON bodies', async () => {
    const plan = await planFrom(['Manage todos', 'User login'], { api: true, ui: false });
    const tree = await generate(
      { ...plan, templateId: 'node-api' },
      { templateRoot: templatesRoot, templateId: 'node-api' },
    );
    const routes = tree.files['src/routes/todos.ts'] ?? '';
    assert.match(routes, /Invalid path encoding/);
    assert.match(routes, /catch \{/);
    assert.match(tree.files['src/http.ts'] ?? '', /MAX_JSON_BODY_BYTES = 1_000_000/);
    assert.match(tree.files['src/http.ts'] ?? '', /status: 413/);
    assert.match(tree.files['src/auth/store.ts'] ?? '', /AUTH STUB — not for production/);
    assert.match(tree.files['src/auth/store.ts'] ?? '', /randomUUID/);
    assert.match(tree.files['README.md'] ?? '', /POST \/api\/auth\/login/);
    assert.match(tree.files['README.md'] ?? '', /GET \/api\/todos/);
    assert.match(tree.files['src/server.test.ts'] ?? '', /without token returns 401/);
    assert.match(tree.files['src/server.test.ts'] ?? '', /with register\/login token/);
    assert.match(tree.files['src/http.ts'] ?? '', /CORS_ORIGIN/);
    assert.match(tree.files['src/http.ts'] ?? '', /handleCorsPreflight/);
    assert.match(tree.files['src/server.ts'] ?? '', /handleCorsPreflight/);
    assert.match(tree.files['src/auth/routes.ts'] ?? '', /409/);
    assert.match(tree.files['src/server.test.ts'] ?? '', /OPTIONS preflight returns 204/);
    assert.match(tree.files['src/server.test.ts'] ?? '', /access-control-allow-origin/);
    assert.match(tree.files['README.md'] ?? '', /CORS_ORIGIN/);
  });

  it('renames constructor field so UpdateInput assign typechecks', async () => {
    const plan = await planFrom(['Manage todos'], { api: true, ui: false });
    const entity = plan.entities.find((item) => item.name === 'Todo');
    assert.ok(entity);
    entity.fields.push({ name: 'constructor', type: 'string', required: false });
    entity.fields.push({ name: '__proto__', type: 'string', required: false });
    const tree = await generate(
      { ...plan, templateId: 'node-api' },
      { templateRoot: templatesRoot, templateId: 'node-api' },
    );
    const model = tree.files['src/models/todos.ts'] ?? '';
    assert.match(model, /constructor_\?:/);
    assert.match(model, /proto_\?:/);
    assert.doesNotMatch(model, /^\s*constructor\?:/m);
    assert.doesNotMatch(model, /^\s*__proto__\??:/m);
  });

  it('builds sample create bodies from required writable fields (no hardcoded title)', async () => {
    const plan = await planFrom(['Manage comments'], { api: true, ui: false });
    const comment = plan.entities.find((item) => item.name === 'Comment');
    assert.ok(comment);
    assert.ok(!comment.fields.some((field) => field.name === 'title'));
    assert.ok(comment.fields.some((field) => field.name === 'body'));

    const tree = await generate(
      { ...plan, templateId: 'node-api' },
      { templateRoot: templatesRoot, templateId: 'node-api' },
    );
    const testSource = tree.files['src/server.test.ts'] ?? '';
    assert.match(testSource, /body:\s*'Hello'/);
    assert.doesNotMatch(testSource, /title:\s*'Hello'/);
    assert.match(tree.files['src/models/comments.ts'] ?? '', /body:/);
  });

  it('sample create body works for an entity that only has text (no title)', async () => {
    const plan = await planFrom(['Manage notes'], { api: true, ui: false });
    const note = plan.entities.find((item) => item.name === 'Note');
    assert.ok(note);
    note.fields = [
      { name: 'id', type: 'id', required: true },
      { name: 'text', type: 'string', required: true },
      { name: 'createdAt', type: 'date', required: true },
    ];
    const tree = await generate(
      { ...plan, templateId: 'node-api' },
      { templateRoot: templatesRoot, templateId: 'node-api' },
    );
    const testSource = tree.files['src/server.test.ts'] ?? '';
    assert.match(testSource, /text:\s*'Hello'/);
    assert.doesNotMatch(testSource, /title:\s*'Hello'/);
  });
});

describe('relations codegen (T017)', () => {
  it('node-api emits FK, nested routes, cascade, and FK tests for Post+Comment', async () => {
    const plan = await planFrom(['Manage posts', 'Manage comments'], { api: true, ui: false });
    const comment = plan.entities.find((entity) => entity.name === 'Comment');
    assert.ok(comment?.fields.some((field) => field.name === 'postId'));

    const tree = await generate(
      { ...plan, templateId: 'node-api' },
      { templateRoot: templatesRoot, templateId: 'node-api' },
    );
    assert.match(tree.files['src/models/comments.ts'] ?? '', /postId:/);
    assert.match(tree.files['src/routes/posts.ts'] ?? '', /\/comments\$/);
    assert.match(tree.files['src/routes/posts.ts'] ?? '', /deleteCommentBy/);
    assert.match(tree.files['src/routes/comments.ts'] ?? '', /getPost/);
    assert.match(tree.files['src/routes/comments.ts'] ?? '', /Post not found/);
    assert.match(tree.files['README.md'] ?? '', /404/);
    assert.match(tree.files['README.md'] ?? '', /cascade/i);
    assert.match(tree.files['src/server.test.ts'] ?? '', /nested \/api\/posts/);
    assert.match(tree.files['src/server.test.ts'] ?? '', /unknownParent/);
  });

  it('vite-react emits parent select, detail page, and seeded mock stores', async () => {
    const plan = await planFrom(['Manage posts', 'Manage comments'], { api: true, ui: true });
    const tree = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react' },
    );
    assert.match(tree.files['src/pages/CommentFormPage.tsx'] ?? '', /<select/);
    assert.match(tree.files['src/pages/CommentFormPage.tsx'] ?? '', /listPost/);
    assert.match(tree.files['src/pages/CommentFormPage.tsx'] ?? '', /\{"Post"\}/);
    assert.doesNotMatch(tree.files['src/pages/CommentFormPage.tsx'] ?? '', /\{\s*"postId"\s*\}/);
    assert.ok(tree.files['src/pages/PostDetailPage.tsx']);
    assert.match(tree.files['src/pages/PostDetailPage.tsx'] ?? '', /Add/);
    assert.match(tree.files['src/mock/posts-store.ts'] ?? '', /Sample Post/);
    assert.match(tree.files['src/mock/comments-store.ts'] ?? '', /postId: '1'/);
    assert.match(tree.files['src/App.tsx'] ?? '', /PostDetailPage/);
  });

  it('node-api with posts+comments+auth typechecks (no duplicate userId in nested tests)', async () => {
    const plan = await planFrom(['User login', 'Manage posts', 'Manage comments'], {
      api: true,
      ui: false,
    });
    const comment = plan.entities.find((entity) => entity.name === 'Comment');
    assert.ok(comment?.fields.some((field) => field.name === 'userId'));
    assert.ok(comment?.fields.some((field) => field.name === 'postId'));

    const tree = await generate(
      { ...plan, templateId: 'node-api' },
      { templateRoot: templatesRoot, templateId: 'node-api' },
    );

    const commentsModel = tree.files['src/models/comments.ts'] ?? '';
    assert.match(commentsModel, /Omit<CommentCreateInput, "userId">/);
    assert.match(commentsModel, /userId: string/);
    assert.doesNotMatch(commentsModel, /userId\?:/);

    const commentsRoutes = tree.files['src/routes/comments.ts'] ?? '';
    assert.match(commentsRoutes, /requireAuthUser/);
    assert.match(commentsRoutes, /auth\.user\.id/);
    assert.match(commentsRoutes, /userId cannot be changed/);
    assert.match(commentsRoutes, /must match the authenticated user/);

    const postsRoutes = tree.files['src/routes/posts.ts'] ?? '';
    assert.match(postsRoutes, /auth\.user\.id/);

    const serverTest = tree.files['src/server.test.ts'] ?? '';
    assert.match(serverTest, /nested \/api\/posts/);
    assert.match(serverTest, /rejects spoofed userId/);
    assert.match(serverTest, /cannot change userId/);
    // No duplicate object keys in nested create bodies (TS1117).
    const nestedBodies = [...serverTest.matchAll(/body: JSON\.stringify\(\{([\s\S]*?)\}\)/g)].map(
      (match) => match[1] ?? '',
    );
    for (const body of nestedBodies) {
      const userIdCount = (body.match(/\buserId\s*:/g) ?? []).length;
      assert.ok(userIdCount <= 1, `duplicate userId in body:\n${body}`);
    }
    // Nested create body must not send client userId (ownership from token).
    assert.match(serverTest, /nestedCreate[\s\S]*?JSON\.stringify\(\{[\s\S]*?body: 'Hello'/);
    assert.doesNotMatch(
      serverTest,
      /nestedCreate[\s\S]*?JSON\.stringify\(\{[\s\S]*?userId:[\s\S]*?\}\)/,
    );
  });

  it('vite-react with posts+comments+auth drops userId input and labels parent entity', async () => {
    const plan = await planFrom(['User login', 'Manage posts', 'Manage comments'], {
      api: true,
      ui: true,
    });
    const tree = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react' },
    );

    const commentForm = tree.files['src/pages/CommentFormPage.tsx'] ?? '';
    assert.match(commentForm, /\{"Post"\}/);
    assert.doesNotMatch(commentForm, /userId/);
    assert.doesNotMatch(commentForm, /\{\s*"postId"\s*\}/);
    assert.match(commentForm, /postId:/);

    const postForm = tree.files['src/pages/PostFormPage.tsx'] ?? '';
    assert.doesNotMatch(postForm, /userId/);

    const commentModel = tree.files['src/models/comments.ts'] ?? '';
    assert.match(commentModel, /export interface CommentInput/);
    assert.match(commentModel, /userId: string/);
    assert.doesNotMatch(commentModel, /export interface CommentInput \{[^}]*userId/s);

    const session = tree.files['src/auth/session.ts'] ?? '';
    assert.match(session, /userId: string/);
    assert.match(session, /userId: '1'/);

    const mockComments = tree.files['src/mock/comments-store.ts'] ?? '';
    assert.match(mockComments, /loadSession/);
    assert.match(mockComments, /session\?\.userId/);
  });
});

describe('vite-react codegen', () => {
  it('vite-only with entities (api:true in plan) still defaults to mock — no remote client', async () => {
    const plan = await planFrom(['User login', 'Manage posts', 'Manage comments'], {
      api: true,
      ui: true,
    });
    assert.notEqual(plan.stack.httpFramework, null);
    const contract = buildCodegenContract(plan, { templateId: 'vite-react' });
    assert.equal(contract.hasApi, false);

    const tree = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react' },
    );

    assert.ok(tree.files['src/models/posts.ts']);
    assert.ok(tree.files['src/pages/PostListPage.tsx']);
    assert.ok(tree.files['src/pages/LoginPage.tsx']);
    assert.ok(tree.files['src/auth/session.ts']);
    assert.equal(tree.files['src/api/client.ts'], undefined);
    assert.doesNotMatch(tree.files['vite.config.ts'] ?? '', /proxy/);
    const data = tree.files['src/data/posts.ts'] ?? '';
    assert.match(data, /return false;/);
    assert.doesNotMatch(data, /base !== 'mock'/);
    assert.match(tree.files['src/pages/LoginPage.tsx'] ?? '', /stubLogin/);
    assert.doesNotMatch(tree.files['src/pages/LoginPage.tsx'] ?? '', /api\.login/);
    assert.match(tree.files['README.md'] ?? '', /vite-react only/);
    assert.match(tree.files['src/pages/PostFormPage.tsx'] ?? '', /blankPostInput/);
  });

  it('vite + apiCompanion emits client and defaults to relative /api proxy', async () => {
    const plan = await planFrom(['User login', 'Manage todos'], {
      api: true,
      ui: true,
    });
    const contract = buildCodegenContract(plan, {
      templateId: 'vite-react',
      apiCompanion: true,
    });
    assert.equal(contract.hasApi, true);

    const tree = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react', apiCompanion: true },
    );

    assert.ok(tree.files['src/api/client.ts']);
    assert.match(tree.files['src/api/client.ts'] ?? '', /listTodo/);
    assert.match(tree.files['src/data/todos.ts'] ?? '', /base !== 'mock'/);
    assert.match(tree.files['vite.config.ts'] ?? '', /VITE_API_PROXY_TARGET/);
    const login = tree.files['src/pages/LoginPage.tsx'] ?? '';
    assert.match(login, /api\.login/);
    assert.match(login, /mode !== 'mock'/);
    assert.match(login, /apiErrorMessage/);
    assert.match(tree.files['README.md'] ?? '', /node-api companion/);
    assert.match(tree.files['README.md'] ?? '', /VITE_API_BASE=mock/);
  });

  it('records feature TODOs without inventing entities', async () => {
    const plan = await planFrom(['File upload', 'Search'], { ui: true, api: false });
    const tree = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react' },
    );
    const manifest = JSON.parse(tree.files['plan-manifest.json'] ?? '') as {
      codegen: { featureTodos: Array<{ id: string }>; crudEntities: unknown[] };
    };
    assert.equal(manifest.codegen.crudEntities.length, 0);
    assert.ok(manifest.codegen.featureTodos.length >= 1);
    assert.match(tree.files['README.md'] ?? '', /TODO \(ungenerated features\)/);
    assert.equal(tree.files['src/pages/LoginPage.tsx'], undefined);
  });

  it('LoginPage stays on stubLogin when vite-only (even with auth)', async () => {
    const plan = await planFrom(['User login'], { api: true, ui: true });
    const tree = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react' },
    );
    const login = tree.files['src/pages/LoginPage.tsx'] ?? '';
    assert.match(login, /stubLogin/);
    assert.doesNotMatch(login, /api\.login/);
    assert.equal(tree.files['src/api/client.ts'], undefined);
  });

  it('useRemoteApi has no unreachable return after mock/companion branches', async () => {
    const plan = await planFrom(['Manage notes'], { api: true, ui: true });
    const alone = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react' },
    );
    const aloneData = alone.files['src/data/notes.ts'] ?? '';
    assert.match(aloneData, /return false;/);
    assert.doesNotMatch(aloneData, /return base !== 'mock';\s*return false/);

    const withApi = await generate(
      { ...plan, templateId: 'vite-react' },
      { templateRoot: templatesRoot, templateId: 'vite-react', apiCompanion: true },
    );
    const withData = withApi.files['src/data/notes.ts'] ?? '';
    assert.match(withData, /return base !== 'mock';/);
    assert.doesNotMatch(withData, /return base !== 'mock';\s*return false/);
  });
});
