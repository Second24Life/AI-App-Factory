import { LlmError, errorMessage } from './errors.js';

export interface RetryOptions {
  maxRetries: number;
  /** Base delay in ms before the first retry. */
  baseDelayMs?: number;
  /** Max delay cap in ms. */
  maxDelayMs?: number;
  signal?: AbortSignal;
  /** Injected sleep for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Run `fn` with exponential backoff on retryable `LlmError`s (429 / 5xx / timeout / network).
 */
export async function withRetries<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const maxRetries = Math.max(0, options.maxRetries);
  const baseDelayMs = options.baseDelayMs ?? 250;
  const maxDelayMs = options.maxDelayMs ?? 8_000;
  const sleep = options.sleep ?? defaultSleep;

  let attempt = 0;
  for (;;) {
    if (options.signal?.aborted) {
      throw new LlmError('Request aborted', { code: 'aborted', cause: options.signal.reason });
    }
    try {
      return await fn(attempt);
    } catch (error) {
      const llmError =
        error instanceof LlmError
          ? error
          : new LlmError(errorMessage(error), { code: 'unknown', cause: error });

      if (!llmError.retryable || attempt >= maxRetries) throw llmError;

      const delay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const jitter = Math.floor(Math.random() * Math.min(100, delay / 4));
      await sleep(delay + jitter);
      attempt += 1;
    }
  }
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
