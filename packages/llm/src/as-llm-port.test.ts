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
});
