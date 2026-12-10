import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createFakeLlmProvider } from './fake.js';

describe('FakeLlmProvider', () => {
  it('serves scripted queue then default', async () => {
    const fake = createFakeLlmProvider({ queue: ['one', 'two'], defaultText: 'fallback' });
    assert.equal((await fake.complete({ messages: [{ role: 'user', content: 'a' }] })).text, 'one');
    assert.equal((await fake.complete({ messages: [{ role: 'user', content: 'b' }] })).text, 'two');
    assert.equal(
      (await fake.complete({ messages: [{ role: 'user', content: 'c' }] })).text,
      'fallback',
    );
  });

  it('matches fixtures by substring', async () => {
    const fake = createFakeLlmProvider({
      fixtures: [{ match: 'todo', text: '{"features":["todos"]}' }],
      defaultText: '{}',
    });
    const hit = await fake.complete({
      messages: [{ role: 'user', content: 'Build a todo API' }],
    });
    assert.equal(hit.text, '{"features":["todos"]}');
    assert.equal(hit.provider, 'fake');
    assert.ok(hit.usage.inputTokens !== undefined);
  });
});
