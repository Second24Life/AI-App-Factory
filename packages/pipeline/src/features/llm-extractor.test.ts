import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createFakeLlmProvider, loadLlmConfig } from '@aaf/llm';

import { ProviderLlmFeatureExtractor } from './llm-extractor.js';

describe('ProviderLlmFeatureExtractor', () => {
  it('uses structured LLM output when it validates', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({
      queue: [
        JSON.stringify({
          templateId: 'node-api',
          features: [{ id: 'todos', title: 'Todos', priority: 'must' }],
          entities: ['Todo'],
          ui: false,
          api: true,
          constraints: {},
        }),
      ],
    });
    const extractor = new ProviderLlmFeatureExtractor({ provider, config });
    const result = await extractor.extract('A todo list API');
    assert.equal(result.source, 'llm');
    assert.deepEqual(result.entities, ['Todo']);
    assert.equal(result.warnings.length, 0);
    assert.equal(provider.calls[0]!.model, 'claude-haiku-5-5');
  });

  it('falls back to rules on invalid JSON', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({ defaultText: 'NOT JSON' });
    const extractor = new ProviderLlmFeatureExtractor({ provider, config });
    const result = await extractor.extract('todo list API with auth');
    assert.equal(result.source, 'llm');
    assert.ok(result.warnings.some((w) => /fell back to rules/i.test(w)));
    assert.ok(result.entities.includes('Todo') || result.features.length > 0);
  });
});
