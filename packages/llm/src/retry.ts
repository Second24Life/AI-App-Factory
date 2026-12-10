import { LlmError, errorMessage } from './errors.js';

/** Hard cap for Retry-After (and backoff) so a hostile header cannot stall forever. */
export const MAX_RETRY_AFTER_MS = 60_000;

export interface RetryOptions {
  maxRetries: number;
  /** Base delay in ms before the first retry. */
  baseDelayMs?: number;
  /** Max delay cap in ms (also caps Retry-After). */
  maxDelayMs?: number;
  signal?: AbortSignal;
  /** Injected sleep for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Run `fn` with exponential backoff on retryable `LlmError`s (429 / 5xx / timeout / network).
 * When the error carries `retryAfterMs` (from `Retry-After`), that delay is preferred
 * (still capped by `maxDelayMs` / {@link MAX_RETRY_AFTER_MS}).
 */
export async function withRetries<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const maxRetries = Math.max(0, options.maxRetries);
  const baseDelayMs = options.baseDelayMs ?? 250;
  const maxDelayMs = Math.min(options.maxDelayMs ?? 8_000, MAX_RETRY_AFTER_MS);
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

      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt);
      const fromHeader =
        llmError.retryAfterMs !== undefined
          ? Math.min(maxDelayMs, Math.max(0, llmError.retryAfterMs))
          : undefined;
      const delay = fromHeader !== undefined ? Math.max(fromHeader, 0) : backoff;
      const jitter =
        fromHeader !== undefined ? 0 : Math.floor(Math.random() * Math.min(100, delay / 4 || 1));
      await sleep(delay + jitter);
      attempt += 1;
    }
  }
}

/**
 * Parse `Retry-After` as delta-seconds or HTTP-date.
 * Returns ms, or `undefined` when the header is missing / unusable.
 */
export function parseRetryAfterMs(
  value: string | null | undefined,
  nowMs: number = Date.now(),
): number | undefined {
  if (value === undefined || value === null) return undefined;
  const trimmed = value.trim();
  if (trimmed === '') return undefined;

  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10);
    if (!Number.isFinite(seconds) || seconds < 0) return undefined;
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }

  const when = Date.parse(trimmed);
  if (!Number.isFinite(when)) return undefined;
  const delta = when - nowMs;
  if (delta <= 0) return 0;
  return Math.min(delta, MAX_RETRY_AFTER_MS);
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
