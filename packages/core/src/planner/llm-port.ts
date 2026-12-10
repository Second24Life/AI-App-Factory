/**
 * Provider-agnostic port for model calls. The core package defines the contract only;
 * concrete adapters (Anthropic, OpenAI, local, …) live outside core and are injected.
 */

export interface LlmRequest {
  /** System / instruction prompt. */
  system?: string;
  /** User prompt. */
  prompt: string;
  /** `json` asks the provider for a single JSON document as the response text. */
  responseFormat?: 'text' | 'json';
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface LlmResponse {
  /** Raw model output. Callers must validate it; it is untrusted. */
  text: string;
}

export interface LlmPort {
  /** Adapter identifier for logs / plan warnings, e.g. `anthropic:<model>`. */
  readonly name: string;
  complete(request: LlmRequest): Promise<LlmResponse>;
}
