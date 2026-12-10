import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { containsLikelySecret } from '../redact.js';
import { LlmError } from '../errors.js';
import { createAnthropicLlmProvider } from './anthropic.js';

describe('AnthropicLlmProvider', () => {
  it('POSTs Messages API shape with x-api-key and extracts text + usage', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(
        JSON.stringify({
          content: [{ type: 'text', text: '{"ok":true}' }],
          usage: { input_tokens: 11, output_tokens: 3 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const provider = createAnthropicLlmProvider({
      apiKey: 'sk-ant-api03-TESTKEY123456',
      defaultModel: 'claude-haiku-5-5',
      fetchImpl,
      maxRetries: 0,
    });

    const result = await provider.complete({
      system: 'Be brief',
      messages: [{ role: 'user', content: 'hi' }],
      model: 'claude-haiku-5-5',
      maxTokens: 128,
      temperature: 0,
    });

    assert.equal(result.text, '{"ok":true}');
    assert.equal(result.usage.inputTokens, 11);
    assert.equal(result.usage.outputTokens, 3);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, 'https://api.anthropic.com/v1/messages');
    const headers = calls[0]!.init.headers as Record<string, string>;
    assert.equal(headers['x-api-key'], 'sk-ant-api03-TESTKEY123456');
    assert.equal(headers['anthropic-version'], '2023-06-01');
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    assert.equal(body.model, 'claude-haiku-5-5');
    assert.equal(body.system, 'Be brief');
    assert.equal(body.max_tokens, 128);
    assert.deepEqual(body.messages, [{ role: 'user', content: 'hi' }]);
  });

  it('retries on 429 then succeeds', async () => {
    let n = 0;
    const fetchImpl: typeof fetch = async () => {
      n += 1;
      if (n === 1) {
        return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
          status: 429,
        });
      }
      return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }], usage: {} }), {
        status: 200,
      });
    };

    const provider = createAnthropicLlmProvider({
      apiKey: 'sk-ant-api03-TESTKEY123456',
      defaultModel: 'claude-sonnet-5-5',
      fetchImpl,
      maxRetries: 2,
    });
    const result = await provider.complete({
      messages: [{ role: 'user', content: 'retry' }],
    });
    assert.equal(result.text, 'ok');
    assert.equal(n, 2);
  });

  it('maps 401 to auth error and redacts key from message', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: { message: 'invalid x-api-key sk-ant-api03-LEAKEDSECRET999' },
        }),
        { status: 401 },
      );

    const provider = createAnthropicLlmProvider({
      apiKey: 'sk-ant-api03-TESTKEY123456',
      defaultModel: 'claude-sonnet-5-5',
      fetchImpl,
      maxRetries: 0,
    });

    await assert.rejects(
      () => provider.complete({ messages: [{ role: 'user', content: 'x' }] }),
      (error: unknown) => {
        assert.ok(error instanceof LlmError);
        assert.equal(error.code, 'auth');
        assert.equal(containsLikelySecret(error.message), false);
        return true;
      },
    );
  });

  it('requires api key at construction', () => {
    assert.throws(
      () =>
        createAnthropicLlmProvider({
          apiKey: '  ',
          defaultModel: 'claude-sonnet-5-5',
        }),
      /ANTHROPIC_API_KEY/,
    );
  });

  it('throws truncated when stop_reason is max_tokens', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          content: [{ type: 'text', text: '{"partial":' }],
          stop_reason: 'max_tokens',
          usage: { input_tokens: 1, output_tokens: 2 },
        }),
        { status: 200 },
      );

    const provider = createAnthropicLlmProvider({
      apiKey: 'sk-ant-api03-TESTKEY123456',
      defaultModel: 'claude-haiku-5-5',
      fetchImpl,
      maxRetries: 0,
    });

    await assert.rejects(
      () => provider.complete({ messages: [{ role: 'user', content: 'x' }] }),
      (error: unknown) => {
        assert.ok(error instanceof LlmError);
        assert.equal(error.code, 'truncated');
        assert.equal(error.stopReason, 'max_tokens');
        return true;
      },
    );
  });

  it('attaches Retry-After ms on 429 errors', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: 'slow down' } }), {
        status: 429,
        headers: { 'retry-after': '2' },
      });

    const provider = createAnthropicLlmProvider({
      apiKey: 'sk-ant-api03-TESTKEY123456',
      defaultModel: 'claude-haiku-5-5',
      fetchImpl,
      maxRetries: 0,
    });

    await assert.rejects(
      () => provider.complete({ messages: [{ role: 'user', content: 'x' }] }),
      (error: unknown) => {
        assert.ok(error instanceof LlmError);
        assert.equal(error.code, 'rate_limit');
        assert.equal(error.retryAfterMs, 2_000);
        return true;
      },
    );
  });
});
