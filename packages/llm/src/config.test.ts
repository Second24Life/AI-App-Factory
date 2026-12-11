import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_ANTHROPIC_MODELS,
  DEFAULT_OLLAMA_MODELS,
  loadLlmConfig,
  MAX_TOKENS_LIMIT,
  modelForRole,
  parsePositiveInt,
  parseProviderId,
} from './config.js';

describe('loadLlmConfig', () => {
  it('returns undefined when no provider is set (offline default)', () => {
    assert.equal(loadLlmConfig({ env: {} }), undefined);
  });

  it('reads AAF_LLM_PROVIDER and Anthropic model defaults', () => {
    const config = loadLlmConfig({
      env: { AAF_LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'sk-ant-test' },
    });
    assert.ok(config);
    assert.equal(config!.provider, 'anthropic');
    assert.deepEqual(config!.models, DEFAULT_ANTHROPIC_MODELS);
    assert.equal(modelForRole(config!, 'intake'), 'claude-haiku-5-5');
    assert.equal(modelForRole(config!, 'fix'), 'claude-sonnet-5-5');
    assert.equal(modelForRole(config!, 'escalate'), 'claude-opus-5-5');
  });

  it('uses Ollama defaults for openai-compatible', () => {
    const config = loadLlmConfig({
      provider: 'openai-compatible',
      env: {},
    });
    assert.ok(config);
    assert.equal(config!.baseUrl, 'http://localhost:11434/v1');
    assert.deepEqual(config!.models, DEFAULT_OLLAMA_MODELS);
  });

  it('allows CLI provider to override env', () => {
    const config = loadLlmConfig({
      provider: 'fake',
      env: { AAF_LLM_PROVIDER: 'anthropic' },
    });
    assert.equal(config?.provider, 'fake');
  });

  it('parseProviderId rejects unknown values', () => {
    assert.throws(() => parseProviderId('watson'), /Unknown LLM provider/);
    assert.equal(parseProviderId('off'), undefined);
    assert.equal(parseProviderId('fake'), 'fake');
  });
});

describe('loadLlmConfig max tokens / reasoning effort', () => {
  it('leaves maxTokens and reasoningEffort unset by default', () => {
    const config = loadLlmConfig({ provider: 'fake', env: {} })!;
    assert.equal(config.maxTokens, undefined);
    assert.equal(config.reasoningEffort, undefined);
    assert.equal('maxTokens' in config, false);
    assert.equal('reasoningEffort' in config, false);
  });

  it('applies AAF_LLM_MAX_TOKENS to every role', () => {
    const config = loadLlmConfig({ provider: 'fake', env: { AAF_LLM_MAX_TOKENS: '16000' } })!;
    assert.deepEqual(config.maxTokens, {
      intake: 16000,
      codegen: 16000,
      fix: 16000,
      escalate: 16000,
    });
  });

  it('per-role overrides win over the global one; escalate follows fix', () => {
    const config = loadLlmConfig({
      provider: 'fake',
      env: {
        AAF_LLM_MAX_TOKENS: '16000',
        AAF_LLM_MAX_TOKENS_INTAKE: '4000',
        AAF_LLM_MAX_TOKENS_CODEGEN: '12000',
        AAF_LLM_MAX_TOKENS_FIX: '32000',
      },
    })!;
    assert.deepEqual(config.maxTokens, {
      intake: 4000,
      codegen: 12000,
      fix: 32000,
      escalate: 32000,
    });
  });

  it('sets only the roles that have an override', () => {
    const config = loadLlmConfig({
      provider: 'fake',
      env: { AAF_LLM_MAX_TOKENS_INTAKE: '3000' },
    })!;
    assert.deepEqual(config.maxTokens, { intake: 3000 });
  });

  it('invalid values fall back to defaults without throwing', () => {
    for (const bad of ['0', '-5', 'abc', '1.5', '', '   ', '12abc', '1e4']) {
      const warnings: string[] = [];
      const config = loadLlmConfig({
        provider: 'fake',
        env: { AAF_LLM_MAX_TOKENS: bad, AAF_LLM_MAX_TOKENS_FIX: bad },
        onWarning: (m) => warnings.push(m),
      })!;
      assert.equal(config.maxTokens, undefined, `value ${JSON.stringify(bad)}`);
      assert.equal(warnings.length, bad.trim() === '' ? 0 : 2, `value ${JSON.stringify(bad)}`);
    }
  });

  it('values above MAX_TOKENS_LIMIT fall back with a warning', () => {
    const warnings: string[] = [];
    const config = loadLlmConfig({
      provider: 'fake',
      env: {
        AAF_LLM_MAX_TOKENS: String(MAX_TOKENS_LIMIT + 1),
        AAF_LLM_MAX_TOKENS_INTAKE: String(MAX_TOKENS_LIMIT),
      },
      onWarning: (m) => warnings.push(m),
    })!;
    assert.deepEqual(config.maxTokens, { intake: MAX_TOKENS_LIMIT });
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /AAF_LLM_MAX_TOKENS=1000001 exceeds 1000000/);
  });

  it('does not warn when nothing is set', () => {
    const warnings: string[] = [];
    loadLlmConfig({ provider: 'fake', env: {}, onWarning: (m) => warnings.push(m) });
    assert.deepEqual(warnings, []);
  });

  it('invalid per-role value falls back to the global override', () => {
    const config = loadLlmConfig({
      provider: 'fake',
      env: { AAF_LLM_MAX_TOKENS: '9000', AAF_LLM_MAX_TOKENS_INTAKE: 'nope' },
      onWarning: () => {},
    })!;
    assert.equal(config.maxTokens?.intake, 9000);
  });

  it('reads AAF_LLM_REASONING_EFFORT (trimmed, empty ignored)', () => {
    assert.equal(
      loadLlmConfig({ provider: 'fake', env: { AAF_LLM_REASONING_EFFORT: ' none ' } })!
        .reasoningEffort,
      'none',
    );
    assert.equal(
      loadLlmConfig({ provider: 'fake', env: { AAF_LLM_REASONING_EFFORT: '  ' } })!.reasoningEffort,
      undefined,
    );
  });
});

describe('parsePositiveInt', () => {
  it('accepts positive integers only', () => {
    assert.equal(parsePositiveInt('42'), 42);
    assert.equal(parsePositiveInt(' 7 '), 7);
    assert.equal(parsePositiveInt(undefined), undefined);
    assert.equal(parsePositiveInt('0'), undefined);
    assert.equal(parsePositiveInt('-1'), undefined);
    assert.equal(parsePositiveInt('2.5'), undefined);
    assert.equal(parsePositiveInt('99999999999999999999'), undefined);
  });
});
