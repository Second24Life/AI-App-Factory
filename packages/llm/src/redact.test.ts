import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { containsLikelySecret, redactSecrets } from './redact.js';

describe('redactSecrets', () => {
  it('redacts Anthropic and OpenAI-style keys', () => {
    const text = 'failed with sk-ant-api03-ABCDEFGHIJKLMNOP and sk-proj-abcdefghijklmnopqrstuvwxyz';
    const out = redactSecrets(text);
    assert.equal(containsLikelySecret(out), false);
    assert.match(out, /\[REDACTED\]/);
  });

  it('redacts Bearer tokens and env assignments', () => {
    const text =
      'Authorization: Bearer sk-ant-api03-SUPERSECRETKEY123 ANTHROPIC_API_KEY=sk-ant-api03-ABCDEFGHIJK';
    const out = redactSecrets(text);
    assert.equal(containsLikelySecret(out), false);
    assert.doesNotMatch(out, /SUPERSECRET/);
  });
});
