import { LlmError } from './errors.js';
import type { LlmConfig } from './types.js';
import { createAnthropicLlmProvider } from './providers/anthropic.js';
import { createFakeLlmProvider, type FakeLlmProviderOptions } from './providers/fake.js';
import { createOpenAiCompatibleLlmProvider } from './providers/openai-compatible.js';
import type { FetchLike, LlmProvider } from './types.js';
import { DEFAULT_OPENAI_COMPAT_BASE_URL } from './config.js';

export interface CreateLlmProviderOptions {
  config: LlmConfig;
  /** Fake-only options (ignored by other providers). */
  fake?: FakeLlmProviderOptions;
  fetchImpl?: FetchLike;
}

/** Build a concrete provider from resolved config. */
export function createLlmProvider(options: CreateLlmProviderOptions): LlmProvider {
  const { config } = options;
  switch (config.provider) {
    case 'fake':
      return createFakeLlmProvider({
        ...(options.fake ?? {}),
        defaultModel: options.fake?.defaultModel ?? config.models.intake,
      });
    case 'anthropic': {
      const apiKey = config.anthropicApiKey;
      if (apiKey === undefined || apiKey === '') {
        throw new LlmError('ANTHROPIC_API_KEY is required when --llm anthropic', {
          code: 'config',
          provider: 'anthropic',
        });
      }
      return createAnthropicLlmProvider({
        apiKey,
        defaultModel: config.models.codegen,
        timeoutMs: config.timeoutMs,
        maxRetries: config.maxRetries,
        ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
      });
    }
    case 'openai-compatible':
      return createOpenAiCompatibleLlmProvider({
        baseUrl: config.baseUrl ?? DEFAULT_OPENAI_COMPAT_BASE_URL,
        defaultModel: config.models.codegen,
        ...(config.openaiApiKey !== undefined ? { apiKey: config.openaiApiKey } : {}),
        timeoutMs: config.timeoutMs,
        maxRetries: config.maxRetries,
        ...(options.fetchImpl !== undefined ? { fetchImpl: options.fetchImpl } : {}),
      });
    default: {
      const _exhaustive: never = config.provider;
      throw new LlmError(`Unsupported provider: ${String(_exhaustive)}`, {
        code: 'config',
      });
    }
  }
}
