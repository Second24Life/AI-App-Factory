import { redactSecrets } from './redact.js';

export type LlmErrorCode =
  | 'auth'
  | 'rate_limit'
  | 'timeout'
  | 'aborted'
  | 'bad_request'
  | 'server'
  | 'network'
  | 'invalid_response'
  | 'config'
  | 'unknown';

export interface LlmErrorOptions {
  code: LlmErrorCode;
  status?: number;
  provider?: string;
  cause?: unknown;
  retryable?: boolean;
}

/** Typed provider error with secrets already redacted in `message`. */
export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly status?: number;
  readonly provider?: string;
  readonly retryable: boolean;

  constructor(message: string, options: LlmErrorOptions) {
    super(redactSecrets(message));
    this.name = 'LlmError';
    this.code = options.code;
    this.retryable = options.retryable ?? isRetryableCode(options.code);
    if (options.status !== undefined) this.status = options.status;
    if (options.provider !== undefined) this.provider = options.provider;
    if (options.cause !== undefined) this.cause = options.cause;
  }
}

export function isRetryableCode(code: LlmErrorCode): boolean {
  return code === 'rate_limit' || code === 'server' || code === 'timeout' || code === 'network';
}

export function mapHttpStatus(status: number): LlmErrorCode {
  if (status === 401 || status === 403) return 'auth';
  if (status === 408) return 'timeout';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  if (status >= 400) return 'bad_request';
  return 'unknown';
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return redactSecrets(error.message);
  return redactSecrets(String(error));
}
