import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { containsLikelySecret } from '../redact.js';
import { LlmError } from '../errors.js';
import { createOpenAiCompatibleLlmProvider } from './openai-compatible.js';

describe('OpenAiCompatibleLlmProvider', () => {
  it('POSTs chat completions to baseUrl with optional bearer', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      calls.push({ url: String(input), init: init ?? {} });
      return new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: '{"a":1}' } }],
          usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
        }),
        { status: 200 },
      );
    };

    const provider = createOpenAiCompatibleLlmProvider({
      baseUrl: 'http://localhost:11434/v1/',
      defaultModel: 'qwen2.5-coder:14b',
      apiKey: 'sk-local-secret-key-abcdefgh',
      fetchImpl,
      maxRetries: 0,
    });

    const result = await provider.complete({
      messages: [
        { role: 'system', content: 'json' },
        { role: 'user', content: 'hi' },
      ],
      responseFormat: 'json',
      temperature: 0.2,
    });

    assert.equal(result.text, '{"a":1}');
    assert.equal(result.usage.totalTokens, 7);
    assert.equal(calls[0]!.url, 'http://localhost:11434/v1/chat/completions');
    const headers = calls[0]!.init.headers as Record<string, string>;
    assert.equal(headers.authorization, 'Bearer sk-local-secret-key-abcdefgh');
    const body = JSON.parse(String(calls[0]!.init.body)) as Record<string, unknown>;
    assert.equal(body.model, 'qwen2.5-coder:14b');
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.equal(body.temperature, 0.2);
  });

  it('retries on 503', async () => {
    let n = 0;
    const fetchImpl: typeof fetch = async () => {
      n += 1;
      if (n < 3) return new Response('busy', { status: 503 });
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'done' } }],
          usage: {},
        }),
        { status: 200 },
      );
    };

    const provider = createOpenAiCompatibleLlmProvider({
      baseUrl: 'http://127.0.0.1:9/v1',
      defaultModel: 'm',
      fetchImpl,
      maxRetries: 3,
    });
    assert.equal(
      (await provider.complete({ messages: [{ role: 'user', content: 'x' }] })).text,
      'done',
    );
    assert.equal(n, 3);
  });

  it('redacts bearer token in error messages', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: { message: 'bad Authorization: Bearer sk-local-secret-key-abcdefgh' },
        }),
        { status: 401 },
      );

    const provider = createOpenAiCompatibleLlmProvider({
      baseUrl: 'http://localhost:11434/v1',
      defaultModel: 'm',
      apiKey: 'sk-local-secret-key-abcdefgh',
      fetchImpl,
      maxRetries: 0,
    });

    await assert.rejects(
      () => provider.complete({ messages: [{ role: 'user', content: 'x' }] }),
      (error: unknown) => {
        assert.ok(error instanceof LlmError);
        assert.equal(containsLikelySecret(error.message), false);
        return true;
      },
    );
  });

  it('throws truncated when finish_reason is length', async () => {
    const fetchImpl: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"partial":' }, finish_reason: 'length' }],
          usage: {},
        }),
        { status: 200 },
      );

    const provider = createOpenAiCompatibleLlmProvider({
      baseUrl: 'http://localhost:11434/v1',
      defaultModel: 'm',
      fetchImpl,
      maxRetries: 0,
    });

    await assert.rejects(
      () => provider.complete({ messages: [{ role: 'user', content: 'x' }] }),
      (error: unknown) => {
        assert.ok(error instanceof LlmError);
        assert.equal(error.code, 'truncated');
        assert.equal(error.stopReason, 'length');
        return true;
      },
    );
  });
  it('sends reasoning_effort only when set', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl: typeof fetch = async (_input, init) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
      });
    };
    const provider = createOpenAiCompatibleLlmProvider({
      baseUrl: 'http://localhost:11434/v1',
      defaultModel: 'm',
      fetchImpl,
      maxRetries: 0,
    });

    await provider.complete({ messages: [{ role: 'user', content: 'x' }] });
    await provider.complete({
      messages: [{ role: 'user', content: 'x' }],
      reasoningEffort: 'none',
    });
    await provider.complete({ messages: [{ role: 'user', content: 'x' }], reasoningEffort: ' ' });

    assert.equal('reasoning_effort' in bodies[0]!, false);
    assert.deepEqual(Object.keys(bodies[0]!), ['model', 'messages', 'max_tokens']);
    assert.equal(bodies[0]!.max_tokens, 4096);
    assert.equal(bodies[1]!.reasoning_effort, 'none');
    assert.equal('reasoning_effort' in bodies[2]!, false);
  });

  it('passes maxTokens through as max_tokens', async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (_input, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), {
        status: 200,
      });
    };
    const provider = createOpenAiCompatibleLlmProvider({
      baseUrl: 'http://localhost:11434/v1',
      defaultModel: 'm',
      fetchImpl,
      maxRetries: 0,
    });
    await provider.complete({ messages: [{ role: 'user', content: 'x' }], maxTokens: 16000 });
    assert.equal(body.max_tokens, 16000);
  });
});
