import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createFeatureExtractor, LlmFeatureExtractor, RulesFeatureExtractor } from './index.js';

describe('RulesFeatureExtractor', () => {
  const extractor = new RulesFeatureExtractor();

  it('extracts multiple features from an English prompt without capability entities', async () => {
    const result = await extractor.extract(
      'A React SPA with user login, a todo list, file upload, and search over a REST API',
    );

    assert.equal(result.templateId, 'vite-react');
    assert.equal(result.ui, true);
    assert.equal(result.api, true);
    assert.equal(result.source, 'rules');
    assert.deepEqual(
      result.features.map((f) => (typeof f === 'string' ? f : f.id)).sort(),
      ['auth', 'file-upload', 'manage-todos', 'search'].sort(),
    );
    assert.deepEqual(result.entities, ['Todo']);
  });

  it('extracts auth and entities from a Russian prompt; UI is a flag only', async () => {
    const result = await extractor.extract(
      'Веб-приложение на React с авторизацией, списком задач и поиском по заметкам',
    );

    assert.equal(result.templateId, 'vite-react');
    assert.equal(result.ui, true);
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'auth'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'search'));
    assert.ok(!result.features.some((f) => typeof f !== 'string' && f.id === 'frontend-ui'));
    assert.ok(result.entities.includes('Task'));
    assert.ok(result.entities.includes('Note'));
  });

  it('falls back to core-only for empty / garbage prompts without throwing', async () => {
    for (const prompt of ['', '   ', '???', 'asdf qwer zxcv', 'просто текст без фич']) {
      const result = await extractor.extract(prompt);
      assert.deepEqual(result, {
        templateId: 'node-api',
        features: [],
        entities: [],
        relations: [],
        ui: false,
        api: true,
        constraints: {},
        source: 'rules',
        warnings: [],
      });
    }
  });

  it('chooses node-api for an API-only prompt; database becomes a constraint', async () => {
    const result = await extractor.extract('A notes API with SQLite database and CRUD');
    assert.equal(result.templateId, 'node-api');
    assert.equal(result.ui, false);
    assert.equal(result.api, true);
    assert.ok(result.entities.includes('Note'));
    assert.equal(result.constraints.database, 'SQLite');
    assert.ok(!result.features.some((f) => typeof f !== 'string' && f.id === 'database'));
    assert.ok(!result.features.some((f) => typeof f !== 'string' && f.id === 'rest-api'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'manage-notes'));
  });

  it('detects file upload keywords in Russian without emitting rest-api as a feature', async () => {
    const result = await extractor.extract('Сервис с загрузкой файлов и REST API');
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'file-upload'));
    assert.ok(!result.features.some((f) => typeof f !== 'string' && f.id === 'store'));
    assert.equal(result.api, true);
    assert.ok(!result.features.some((f) => typeof f !== 'string' && f.id === 'rest-api'));
    assert.equal(result.templateId, 'node-api');
  });

  it('respects simple negation for auth', async () => {
    const result = await extractor.extract('Приложение без авторизации для учёта задач');
    assert.ok(!result.features.some((f) => typeof f !== 'string' && f.id === 'auth'));
    assert.ok(result.entities.includes('Task'));
  });

  it('maps RU comment inflections and slang to Comment', async () => {
    for (const prompt of [
      'нужны комментарии',
      'один комментарий под постом',
      'список комментариев',
      'комменты к статьям',
      'нужен коммент',
      'добавь коммента к посту',
      'ответь на комменту',
      'под постом с комментом',
      'в комменте ошибка',
    ]) {
      const result = await extractor.extract(prompt);
      assert.ok(result.entities.includes('Comment'), prompt);
      assert.ok(
        result.features.some((f) => typeof f !== 'string' && f.id === 'manage-comments'),
        prompt,
      );
    }
  });

  it('maps EN commenting/commented without matching commentary', async () => {
    const commenting = await extractor.extract('A blog with a commenting system');
    assert.ok(commenting.entities.includes('Comment'));
    const commented = await extractor.extract('Users commented under posts');
    assert.ok(commented.entities.includes('Comment'));
    assert.ok(commented.entities.includes('Post'));
    const commentary = await extractor.extract('Write a commentary on books');
    assert.ok(!commentary.entities.includes('Comment'));
    assert.ok(commentary.entities.includes('Book'));
  });
});

describe('RulesFeatureExtractor — match table (true / false positives)', () => {
  const extractor = new RulesFeatureExtractor();

  const cases: Array<{
    prompt: string;
    expectEntities: string[];
    expectAuth?: boolean;
    expectUi?: boolean;
    expectApi?: boolean;
    expectDatabase?: string;
    expectFeatureIds?: string[];
    forbidFeatureIds?: string[];
    note?: string;
  }> = [
    {
      prompt: 'Вход в систему, затем список дел',
      expectEntities: ['Todo'],
      expectAuth: true,
    },
    {
      prompt: 'Приложение для заметок с авторизацией и поиском',
      expectEntities: ['Note'],
      expectAuth: true,
      expectFeatureIds: ['auth', 'search', 'manage-notes'],
    },
    {
      prompt: 'Сайт блога: посты, комментарии',
      expectEntities: ['Post', 'Comment'],
      expectUi: true,
      expectApi: true,
      expectFeatureIds: ['manage-posts', 'manage-comments'],
      forbidFeatureIds: ['frontend-ui', 'rest-api'],
    },
    {
      prompt: 'Blog with posts and comments, with auth',
      expectEntities: ['Post', 'Comment'],
      expectAuth: true,
      expectFeatureIds: ['manage-posts', 'manage-comments', 'auth'],
    },
    {
      prompt: 'Приложение с комментариями к постам',
      expectEntities: ['Post', 'Comment'],
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'Сайт блога без комментариев',
      expectEntities: ['Post'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'A blog with no comments',
      expectEntities: ['Post'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Write a commentary on books',
      expectEntities: ['Book'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Коммерческий калькулятор расходов',
      expectEntities: [],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Нужна страница поиска постов',
      expectEntities: ['Post'],
      expectUi: true,
      expectApi: true,
      expectFeatureIds: ['search', 'manage-posts'],
    },
    {
      prompt: 'Написать сервис для записи клиентов',
      expectEntities: [],
      forbidFeatureIds: ['rest-api', 'auth'],
    },
    {
      prompt: 'Капитальный ремонт: калькулятор',
      expectEntities: [],
      forbidFeatureIds: ['rest-api'],
    },
    {
      prompt: 'Приложение, которое решает задачу учёта расходов',
      expectEntities: [],
      forbidFeatureIds: ['manage-tasks'],
    },
    {
      prompt: 'Bank accounts tracker',
      expectEntities: [],
      expectAuth: false,
      forbidFeatureIds: ['auth'],
    },
    {
      prompt: 'user accounts for the portal',
      expectEntities: [],
      expectAuth: true,
    },
    {
      prompt: 'sign up for an account to save notes',
      expectEntities: ['Note'],
      expectAuth: true,
    },
    {
      prompt: 'Веб-приложение с личным кабинетом',
      expectEntities: [],
      expectAuth: true,
      expectUi: true,
    },
    {
      prompt: 'Приложение без авторизации для учёта задач',
      expectEntities: ['Task'],
      expectAuth: false,
    },
    {
      prompt: 'без всякой авторизации, только заметки',
      expectEntities: ['Note'],
      expectAuth: false,
    },
    {
      prompt: 'A notes app with no user login',
      expectEntities: ['Note'],
      expectAuth: false,
    },
    {
      prompt: 'Notes app without any search',
      expectEntities: ['Note'],
      expectFeatureIds: ['manage-notes'],
      forbidFeatureIds: ['search'],
    },
    {
      prompt: 'Сервис без загрузки файлов, со входом',
      expectEntities: [],
      expectAuth: true,
      forbidFeatureIds: ['file-upload', 'store'],
    },
    {
      prompt: 'A note-taking app without search but with accounts',
      expectEntities: ['Note'],
      expectAuth: false,
      forbidFeatureIds: ['search'],
      expectFeatureIds: ['manage-notes'],
    },
    {
      // Documented choice: bare «блог» still implies Post; «постов» alone is negated.
      prompt: 'Блог без постов',
      expectEntities: ['Post'],
      note: 'bare blog still implies Post',
    },
    {
      prompt: 'Приложение без постов и без статей',
      expectEntities: [],
      forbidFeatureIds: ['manage-posts'],
    },
    {
      prompt: 'React dashboard with file upload and a REST API backed by Postgres',
      expectEntities: [],
      expectUi: true,
      expectApi: true,
      expectDatabase: 'PostgreSQL',
      expectFeatureIds: ['file-upload'],
      forbidFeatureIds: ['store', 'rest-api', 'frontend-ui', 'database'],
    },
    // Coordinated-list negation (shared across entities / features)
    {
      prompt: 'Блог без лайков и комментариев',
      expectEntities: ['Post'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Приложение без лайков, комментариев и поиска',
      expectEntities: [],
      forbidFeatureIds: ['manage-comments', 'search'],
    },
    {
      prompt: 'A blog with no likes or comments',
      expectEntities: ['Post'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Notes app without search and file uploads',
      expectEntities: ['Note'],
      expectFeatureIds: ['manage-notes'],
      forbidFeatureIds: ['search', 'file-upload'],
    },
    {
      prompt: 'Сайт без возможности комментариев',
      expectEntities: [],
      expectUi: true,
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Блог: посты есть, комментариев нет',
      expectEntities: ['Post'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Нужны посты, комментарии не нужны',
      expectEntities: ['Post'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'Blog posts with no need for comments',
      expectEntities: ['Post'],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'API with no file uploads',
      expectEntities: [],
      expectApi: true,
      forbidFeatureIds: ['file-upload'],
    },
    // Clause boundaries reopen scope
    {
      prompt: 'Блог без лайков, но с комментариями',
      expectEntities: ['Post', 'Comment'],
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'Notes without search. Comments are welcome',
      expectEntities: ['Note', 'Comment'],
      expectFeatureIds: ['manage-notes', 'manage-comments'],
      forbidFeatureIds: ['search'],
    },
    // Positive controls — negation must not over-suppress
    {
      prompt: 'Блог с постами и комментариями',
      expectEntities: ['Post', 'Comment'],
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'Notes app with search and file uploads',
      expectEntities: ['Note'],
      expectFeatureIds: ['manage-notes', 'search', 'file-upload'],
    },
    {
      prompt: 'commenting system for posts',
      expectEntities: ['Post', 'Comment'],
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    // Comma ends RU negation when the next item is nominative (not genitive)
    {
      prompt: 'без авторизации, посты и комментарии',
      expectEntities: ['Post', 'Comment'],
      expectAuth: false,
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'без авторизации, комментарии',
      expectEntities: ['Comment'],
      expectAuth: false,
      expectFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'без авторизации, заметки',
      expectEntities: ['Note'],
      expectAuth: false,
      expectFeatureIds: ['manage-notes'],
    },
    {
      prompt: 'Сайт: без лайков, посты, комментарии',
      expectEntities: ['Post', 'Comment'],
      expectUi: true,
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'без поиска, посты и комментарии',
      expectEntities: ['Post', 'Comment'],
      forbidFeatureIds: ['search'],
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'no search, posts and comments',
      expectEntities: ['Post', 'Comment'],
      forbidFeatureIds: ['search'],
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'без постов, комментарии и заметки',
      expectEntities: ['Comment', 'Note'],
      forbidFeatureIds: ['manage-posts'],
      expectFeatureIds: ['manage-comments', 'manage-notes'],
    },
    // Pre-negation «нет X»
    {
      prompt: 'нет комментариев',
      expectEntities: [],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'нет поиска',
      expectEntities: [],
      forbidFeatureIds: ['search'],
    },
    {
      prompt: 'нет проблем с комментариями',
      expectEntities: ['Comment'],
      expectFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'где нет лайков, но есть комментарии',
      expectEntities: ['Comment'],
      expectFeatureIds: ['manage-comments'],
    },
    // Genitive after comma continues only as a direct list item (not «список постов»)
    {
      prompt: 'без авторизации, список постов',
      expectEntities: ['Post'],
      expectAuth: false,
      expectFeatureIds: ['manage-posts'],
    },
    {
      prompt: 'без авторизации, много комментариев',
      expectEntities: ['Comment'],
      expectAuth: false,
      expectFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'без регистрации, учёт заметок',
      expectEntities: ['Note'],
      expectAuth: false,
      expectFeatureIds: ['manage-notes'],
    },
    {
      prompt: 'без авторизации, поиск постов',
      expectEntities: ['Post'],
      expectAuth: false,
      expectFeatureIds: ['search', 'manage-posts'],
    },
    {
      prompt: 'без поиска и постов',
      expectEntities: [],
      forbidFeatureIds: ['search', 'manage-posts'],
    },
    {
      prompt: 'нужен коммент',
      expectEntities: ['Comment'],
      expectFeatureIds: ['manage-comments'],
    },
    // и/или after a non-list head does not keep genitives negated
    {
      prompt: 'без авторизации, список постов и комментариев',
      expectEntities: ['Post', 'Comment'],
      expectAuth: false,
      expectFeatureIds: ['manage-posts', 'manage-comments'],
    },
    {
      prompt: 'без лайков, много постов и заметок',
      expectEntities: ['Post', 'Note'],
      expectFeatureIds: ['manage-posts', 'manage-notes'],
    },
    {
      prompt: 'без авторизации, учёт задач и заметок',
      expectEntities: ['Task', 'Note'],
      expectAuth: false,
      expectFeatureIds: ['manage-tasks', 'manage-notes'],
    },
    {
      prompt: 'без лайков, комментариев, поиска и постов',
      expectEntities: [],
      forbidFeatureIds: ['manage-comments', 'search', 'manage-posts'],
    },
    // «ни X»
    {
      prompt: 'без лайков, ни комментариев',
      expectEntities: [],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'ни комментариев, ни лайков',
      expectEntities: [],
      forbidFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'нижний блок с комментариями',
      expectEntities: ['Comment'],
      expectFeatureIds: ['manage-comments'],
    },
    {
      prompt: 'никто не отменяет комментарии',
      expectEntities: ['Comment'],
      expectFeatureIds: ['manage-comments'],
    },
  ];

  for (const row of cases) {
    it(row.prompt, async () => {
      const result = await extractor.extract(row.prompt);
      assert.deepEqual(result.entities.sort(), [...row.expectEntities].sort());
      if (row.expectAuth !== undefined) {
        const hasAuth = result.features.some((f) => typeof f !== 'string' && f.id === 'auth');
        assert.equal(hasAuth, row.expectAuth, 'auth');
      }
      if (row.expectUi !== undefined) {
        assert.equal(result.ui, row.expectUi, 'ui');
      }
      if (row.expectApi !== undefined) {
        assert.equal(result.api, row.expectApi, 'api');
      }
      if (row.expectDatabase !== undefined) {
        assert.equal(result.constraints.database, row.expectDatabase);
      }
      for (const id of row.expectFeatureIds ?? []) {
        assert.ok(
          result.features.some((f) => typeof f !== 'string' && f.id === id),
          `expected feature ${id}`,
        );
      }
      for (const id of row.forbidFeatureIds ?? []) {
        assert.ok(
          !result.features.some((f) => typeof f !== 'string' && f.id === id),
          `forbidden feature ${id}`,
        );
      }
      // Capability flags must never appear as fake domain entities.
      for (const fake of ['RestApi', 'FrontendUi', 'FileUpload', 'Database', 'Search', 'Store']) {
        assert.ok(!result.entities.includes(fake), `fake entity ${fake}`);
      }
    });
  }

  it('does not set api from false-positive Russian stems', async () => {
    for (const prompt of [
      'Написать сервис для записи клиентов',
      'Капитальный ремонт: калькулятор',
    ]) {
      const result = await extractor.extract(prompt);
      // No rest-api signal → default api true, but template node-api and no rest feature.
      assert.equal(result.templateId, 'node-api');
      assert.equal(result.ui, false);
      assert.deepEqual(result.entities, []);
      assert.deepEqual(
        result.features.map((f) => (typeof f === 'string' ? f : f.id)),
        [],
      );
    }
  });
});

describe('createFeatureExtractor', () => {
  it('defaults to rules and exposes an llm seam that warns on fallback', async () => {
    assert.equal(createFeatureExtractor().kind, 'rules');
    assert.equal(createFeatureExtractor({ mode: 'rules' }).kind, 'rules');

    const llm = createFeatureExtractor({ mode: 'llm' });
    assert.equal(llm.kind, 'llm');
    assert.ok(llm instanceof LlmFeatureExtractor);

    const result = await llm.extract('todo list API with auth');
    assert.equal(result.source, 'llm');
    assert.ok(result.warnings.some((w) => /fell back to deterministic rules/i.test(w)));
    assert.ok(result.entities.includes('Todo'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'auth'));
  });
});

describe('catalog relations (T017)', () => {
  const extractor = new RulesFeatureExtractor();

  it('infers Comment→Post from RU blog prompt', async () => {
    const result = await extractor.extract('блог: посты и комментарии');
    assert.ok(result.entities.includes('Post'));
    assert.ok(result.entities.includes('Comment'));
    assert.ok(
      result.relations.some(
        (relation) =>
          relation.child === 'Comment' && relation.target === 'Post' && relation.field === 'postId',
      ),
    );
    assert.ok(!result.relations.some((relation) => relation.field === 'userId'));
  });

  it('infers Comment→Task from EN tasks with comments', async () => {
    const result = await extractor.extract('tasks with comments');
    assert.ok(result.entities.includes('Task'));
    assert.ok(result.entities.includes('Comment'));
    assert.ok(
      result.relations.some(
        (relation) =>
          relation.child === 'Comment' && relation.target === 'Task' && relation.field === 'taskId',
      ),
    );
  });

  it('does not add user ownership without auth', async () => {
    const result = await extractor.extract('посты и комментарии, без авторизации');
    assert.ok(result.entities.includes('Post'));
    assert.ok(result.entities.includes('Comment'));
    assert.ok(!result.features.some((f) => typeof f !== 'string' && f.id === 'auth'));
    assert.ok(result.relations.some((relation) => relation.field === 'postId'));
    assert.ok(!result.relations.some((relation) => relation.field === 'userId'));
  });

  it('adds user ownership when auth is present', async () => {
    const result = await extractor.extract('notes API with login');
    assert.ok(result.entities.includes('Note'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'auth'));
    assert.ok(
      result.relations.some(
        (relation) =>
          relation.child === 'Note' && relation.target === 'User' && relation.field === 'userId',
      ),
    );
  });

  it('does not relate negated Comment', async () => {
    const result = await extractor.extract('блог с постами без комментариев');
    assert.ok(result.entities.includes('Post'));
    assert.ok(!result.entities.includes('Comment'));
    assert.deepEqual(result.relations, []);
  });
});
