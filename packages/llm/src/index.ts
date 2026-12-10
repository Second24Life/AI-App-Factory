export type {
  FetchLike,
  LlmCompleteRequest,
  LlmCompleteResult,
  LlmConfig,
  LlmJsonSchema,
  LlmMessage,
  LlmMessageRole,
  LlmModelRouting,
  LlmProvider,
  LlmProviderId,
  LlmRole,
  LlmUsage,
} from './types.js';

export {
  DEFAULT_ANTHROPIC_MODELS,
  DEFAULT_MAX_RETRIES,
  DEFAULT_OLLAMA_MODELS,
  DEFAULT_OPENAI_COMPAT_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  loadLlmConfig,
  modelForRole,
  parseProviderId,
} from './config.js';
export type { LoadLlmConfigOptions } from './config.js';

export { LlmError, errorMessage, isRetryableCode, mapHttpStatus } from './errors.js';
export type { LlmErrorCode, LlmErrorOptions } from './errors.js';

export { containsLikelySecret, redactSecrets } from './redact.js';
export { MAX_RETRY_AFTER_MS, parseRetryAfterMs, withRetries } from './retry.js';
export type { RetryOptions } from './retry.js';
export { buildMessages, promptFingerprint } from './messages.js';

export { createLlmProvider } from './create-provider.js';
export type { CreateLlmProviderOptions } from './create-provider.js';
export { asLlmPort } from './as-llm-port.js';
export type { AsLlmPortOptions } from './as-llm-port.js';

export { FakeLlmProvider, createFakeLlmProvider, hashPrompt } from './providers/fake.js';
export type { FakeFixture, FakeLlmProviderOptions } from './providers/fake.js';

export { AnthropicLlmProvider, createAnthropicLlmProvider } from './providers/anthropic.js';
export type { AnthropicProviderOptions } from './providers/anthropic.js';

export {
  OpenAiCompatibleLlmProvider,
  createOpenAiCompatibleLlmProvider,
} from './providers/openai-compatible.js';
export type { OpenAiCompatibleProviderOptions } from './providers/openai-compatible.js';
