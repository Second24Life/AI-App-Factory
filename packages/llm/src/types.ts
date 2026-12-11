/** Chat roles accepted by all providers. */
export type LlmMessageRole = 'system' | 'user' | 'assistant';

export interface LlmMessage {
  role: LlmMessageRole;
  content: string;
}

/** Optional JSON Schema for structured / JSON-mode output. */
export interface LlmJsonSchema {
  name: string;
  description?: string;
  schema: Record<string, unknown>;
  strict?: boolean;
}

export interface LlmCompleteRequest {
  /** Chat messages (system may also be passed via `system`). */
  messages?: readonly LlmMessage[];
  /** Convenience system prompt merged ahead of `messages`. */
  system?: string;
  /** Model id. When omitted, the caller / router supplies a role default. */
  model?: string;
  maxTokens?: number;
  temperature?: number;
  /** When set, ask the provider for a single JSON document matching this schema. */
  jsonSchema?: LlmJsonSchema;
  /** Soft hint for providers without schema support: reply with JSON. */
  responseFormat?: 'text' | 'json';
  /**
   * Reasoning effort hint (`none`, `low`, `medium`, `high`, …). Sent as `reasoning_effort`
   * by the openai-compatible provider only when set; ignored by anthropic / fake.
   */
  reasoningEffort?: string;
  /** Per-request timeout in ms (overrides provider default). */
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface LlmUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface LlmCompleteResult {
  text: string;
  model: string;
  usage: LlmUsage;
  /** Raw provider id for logs (`fake`, `anthropic`, …). */
  provider: string;
  latencyMs: number;
  /** Provider stop / finish reason (`end_turn`, `max_tokens`, `stop`, `length`, …). */
  stopReason?: string;
  /** True when generation stopped because of a token limit (truncated). */
  truncated?: boolean;
}

/**
 * Provider-agnostic completion port.
 * Implementations must never log API keys and must redact them in thrown errors.
 */
export interface LlmProvider {
  readonly id: string;
  complete(request: LlmCompleteRequest): Promise<LlmCompleteResult>;
}

/** Pipeline roles with separate model routing. */
export type LlmRole = 'intake' | 'codegen' | 'fix' | 'escalate';

export type LlmProviderId = 'fake' | 'anthropic' | 'openai-compatible';

export interface LlmModelRouting {
  intake: string;
  codegen: string;
  fix: string;
  escalate: string;
}

export interface LlmConfig {
  provider: LlmProviderId;
  /** OpenAI-compatible base URL (ignored by anthropic/fake). */
  baseUrl?: string;
  /** Anthropic API key (from env). Never logged. */
  anthropicApiKey?: string;
  /** Optional bearer for openai-compatible endpoints. */
  openaiApiKey?: string;
  models: LlmModelRouting;
  /** Default request timeout in ms. */
  timeoutMs: number;
  /** Max retries for 429 / 5xx. */
  maxRetries: number;
  /**
   * Response token limit per role, resolved from `AAF_LLM_MAX_TOKENS[_ROLE]`.
   * Absent role → caller keeps its built-in default.
   */
  maxTokens?: Partial<Record<LlmRole, number>>;
  /** `AAF_LLM_REASONING_EFFORT`; forwarded per request when set. */
  reasoningEffort?: string;
}

export type FetchLike = typeof fetch;
