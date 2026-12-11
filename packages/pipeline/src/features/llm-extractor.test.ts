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
  it('uses the default intake token limit and no reasoning effort when env is unset', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const provider = createFakeLlmProvider({ defaultText: 'NOT JSON' });
    await new ProviderLlmFeatureExtractor({ provider, config }).extract('todo API');
    assert.equal(provider.calls[0]!.maxTokens, 2048);
    assert.equal('reasoningEffort' in provider.calls[0]!, false);
  });

  it('honors AAF_LLM_MAX_TOKENS with per-role intake override winning', async () => {
    const globalOnly = loadLlmConfig({ provider: 'fake', env: { AAF_LLM_MAX_TOKENS: '16000' } })!;
    const p1 = createFakeLlmProvider({ defaultText: 'NOT JSON' });
    await new ProviderLlmFeatureExtractor({ provider: p1, config: globalOnly }).extract('todo API');
    assert.equal(p1.calls[0]!.maxTokens, 16000);

    const perRole = loadLlmConfig({
      provider: 'fake',
      env: {
        AAF_LLM_MAX_TOKENS: '16000',
        AAF_LLM_MAX_TOKENS_INTAKE: '6000',
        AAF_LLM_REASONING_EFFORT: 'none',
      },
    })!;
    const p2 = createFakeLlmProvider({ defaultText: 'NOT JSON' });
    await new ProviderLlmFeatureExtractor({ provider: p2, config: perRole }).extract('todo API');
    assert.equal(p2.calls[0]!.maxTokens, 6000);
    assert.equal(p2.calls[0]!.reasoningEffort, 'none');
  });

  it('falls back to the default limit for an invalid env value', async () => {
    const config = loadLlmConfig({
      provider: 'fake',
      env: { AAF_LLM_MAX_TOKENS_INTAKE: '-1' },
      onWarning: () => {},
    })!;
    const provider = createFakeLlmProvider({ defaultText: 'NOT JSON' });
    await new ProviderLlmFeatureExtractor({ provider, config }).extract('todo API');
    assert.equal(provider.calls[0]!.maxTokens, 2048);
  });
});
