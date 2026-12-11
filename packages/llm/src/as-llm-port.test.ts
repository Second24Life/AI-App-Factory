import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { asLlmPort } from './as-llm-port.js';
import { loadLlmConfig } from './config.js';
import { createFakeLlmProvider } from './providers/fake.js';

describe('asLlmPort', () => {
  it('adapts provider complete to core LlmPort', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const fake = createFakeLlmProvider({ queue: ['{"entities":[]}'] });
    const port = asLlmPort({ provider: fake, config, role: 'intake' });
    assert.match(port.name, /^fake:claude-haiku-5-5$/);
    const res = await port.complete({
      system: 'sys',
      prompt: 'user prompt',
      responseFormat: 'json',
    });
    assert.equal(res.text, '{"entities":[]}');
    assert.equal(fake.calls.length, 1);
    assert.equal(fake.calls[0]!.model, 'claude-haiku-5-5');
  });
  it('does not add maxTokens / reasoningEffort when env is unset', async () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    const fake = createFakeLlmProvider({ queue: ['{}'] });
    await asLlmPort({ provider: fake, config }).complete({ prompt: 'p' });
    assert.equal('maxTokens' in fake.calls[0]!, false);
    assert.equal('reasoningEffort' in fake.calls[0]!, false);
  });

  it('applies the role token limit and reasoning effort from config', async () => {
    const config = loadLlmConfig({
      provider: 'fake',
      env: {
        AAF_LLM_MAX_TOKENS: '9000',
        AAF_LLM_MAX_TOKENS_CODEGEN: '12000',
        AAF_LLM_REASONING_EFFORT: 'low',
      },
    })!;
    const fake = createFakeLlmProvider({ queue: ['{}', '{}'] });
    await asLlmPort({ provider: fake, config }).complete({ prompt: 'p', maxTokens: 100 });
    await asLlmPort({ provider: fake, config, role: 'intake' }).complete({ prompt: 'p' });
    assert.equal(fake.calls[0]!.maxTokens, 12000);
    assert.equal(fake.calls[0]!.reasoningEffort, 'low');
    assert.equal(fake.calls[1]!.maxTokens, 9000);
  });
});
