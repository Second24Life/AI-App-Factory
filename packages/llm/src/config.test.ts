import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  DEFAULT_ANTHROPIC_MODELS,
  DEFAULT_OLLAMA_MODELS,
  loadLlmConfig,
  modelForRole,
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
