import { LlmError, errorMessage, mapHttpStatus } from './errors.js';
import { redactSecrets } from './redact.js';
import { parseRetryAfterMs } from './retry.js';
import type { FetchLike } from './types.js';

export interface HttpJsonOptions {
  url: string;
  method?: string;
  headers: Record<string, string>;
  body: unknown;
  timeoutMs: number;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
  provider: string;
}

export interface HttpJsonResult {
  status: number;
  json: unknown;
  text: string;
  headers: Headers;
}

/** POST JSON with timeout; maps non-2xx to typed `LlmError` (message redacted). */
export async function postJson(options: HttpJsonOptions): Promise<HttpJsonResult> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new LlmError('fetch is not available in this runtime', {
      code: 'config',
      provider: options.provider,
    });
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort(options.signal?.reason);
  if (options.signal) {
    if (options.signal.aborted) onAbort();
    else options.signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(new Error('timeout')), options.timeoutMs);

  try {
    let response: Response;
    try {
      response = await fetchImpl(options.url, {
        method: options.method ?? 'POST',
        headers: options.headers,
        body: JSON.stringify(options.body),
        signal: controller.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) {
        throw new LlmError('Request aborted', {
          code: 'aborted',
          provider: options.provider,
          cause: error,
        });
      }
      const msg = redactSecrets(errorMessage(error));
      const code = /timeout|aborted/i.test(msg) ? 'timeout' : 'network';
      throw new LlmError(redactSecrets(`${options.provider} request failed: ${msg}`), {
        code,
        provider: options.provider,
        cause: error,
        retryable: true,
      });
    }

    const text = await response.text();
    let json: unknown;
    try {
      json = text === '' ? undefined : JSON.parse(text);
    } catch {
      json = undefined;
    }

    if (!response.ok) {
      const code = mapHttpStatus(response.status);
      const detail = extractErrorDetail(json) ?? redactSecrets(text.slice(0, 400));
      const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));
      throw new LlmError(redactSecrets(`${options.provider} HTTP ${response.status}: ${detail}`), {
        code,
        status: response.status,
        provider: options.provider,
        retryable: code === 'rate_limit' || code === 'server' || code === 'timeout',
        ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      });
    }

    return { status: response.status, json, text, headers: response.headers };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onAbort);
  }
}

function extractErrorDetail(json: unknown): string | undefined {
  if (json === null || typeof json !== 'object') return undefined;
  const obj = json as Record<string, unknown>;
  if (typeof obj.error === 'string') return redactSecrets(obj.error);
  if (obj.error !== null && typeof obj.error === 'object') {
    const err = obj.error as Record<string, unknown>;
    if (typeof err.message === 'string') return redactSecrets(err.message);
  }
  if (typeof obj.message === 'string') return redactSecrets(obj.message);
  return undefined;
}
