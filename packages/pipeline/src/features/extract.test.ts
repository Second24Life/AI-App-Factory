import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createFeatureExtractor, LlmFeatureExtractor, RulesFeatureExtractor } from './index.js';

describe('RulesFeatureExtractor', () => {
  const extractor = new RulesFeatureExtractor();

  it('extracts multiple features from an English prompt', () => {
    const result = extractor.extract(
      'A React SPA with user login, a todo list, file upload, and search over a REST API',
    );

    assert.equal(result.templateId, 'vite-react');
    assert.equal(result.ui, true);
    assert.equal(result.api, true);
    assert.deepEqual(
      result.features.map((f) => (typeof f === 'string' ? f : f.id)).sort(),
      ['auth', 'file-upload', 'frontend-ui', 'manage-todos', 'rest-api', 'search'].sort(),
    );
    assert.deepEqual(result.entities, ['Todo']);
  });

  it('extracts auth, API, and entities from a Russian prompt', () => {
    const result = extractor.extract(
      'Веб-приложение на React с авторизацией, списком задач и поиском по заметкам',
    );

    assert.equal(result.templateId, 'vite-react');
    assert.equal(result.ui, true);
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'auth'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'search'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'frontend-ui'));
    assert.ok(result.entities.includes('Task'));
    assert.ok(result.entities.includes('Note'));
  });

  it('falls back to core-only for empty / garbage prompts without throwing', () => {
    for (const prompt of ['', '   ', '???', 'asdf qwer zxcv', 'просто текст без фич']) {
      const result = extractor.extract(prompt);
      assert.deepEqual(result, {
        templateId: 'node-api',
        features: [],
        entities: [],
        ui: false,
        api: true,
      });
    }
  });

  it('chooses node-api for an API-only prompt and detects notes + database', () => {
    const result = extractor.extract('A notes API with SQLite database and CRUD');
    assert.equal(result.templateId, 'node-api');
    assert.equal(result.ui, false);
    assert.equal(result.api, true);
    assert.ok(result.entities.includes('Note'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'database'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'rest-api'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'manage-notes'));
  });

  it('detects file upload keywords in Russian', () => {
    const result = extractor.extract('Сервис с загрузкой файлов и REST API');
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'file-upload'));
    assert.ok(result.features.some((f) => typeof f !== 'string' && f.id === 'rest-api'));
    assert.equal(result.templateId, 'node-api');
  });
});

describe('createFeatureExtractor', () => {
  it('defaults to rules and exposes an llm seam that stays offline', () => {
    assert.equal(createFeatureExtractor().kind, 'rules');
    assert.equal(createFeatureExtractor({ mode: 'rules' }).kind, 'rules');

    const llm = createFeatureExtractor({ mode: 'llm' });
    assert.equal(llm.kind, 'llm');
    assert.ok(llm instanceof LlmFeatureExtractor);
    // Seam falls back to rules — same deterministic output, no network.
    assert.deepEqual(
      llm.extract('todo list API with auth'),
      new RulesFeatureExtractor().extract('todo list API with auth'),
    );
  });
});
