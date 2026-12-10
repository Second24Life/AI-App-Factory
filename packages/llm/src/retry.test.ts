import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LlmError } from './errors.js';
import { MAX_RETRY_AFTER_MS, parseRetryAfterMs, withRetries } from './retry.js';

describe('parseRetryAfterMs', () => {
  it('parses delta-seconds', () => {
    assert.equal(parseRetryAfterMs('2'), 2_000);
    assert.equal(parseRetryAfterMs('0'), 0);
    assert.equal(parseRetryAfterMs('20'), 20_000);
  });

  it('parses HTTP-date relative to now', () => {
    const now = Date.parse('Wed, 21 Oct 2015 07:28:00 GMT');
    const header = 'Wed, 21 Oct 2015 07:28:05 GMT';
    assert.equal(parseRetryAfterMs(header, now), 5_000);
  });

  it('caps huge integer seconds at 60s', () => {
    assert.equal(parseRetryAfterMs(String(MAX_RETRY_AFTER_MS / 1000 + 100)), MAX_RETRY_AFTER_MS);
    assert.equal(parseRetryAfterMs('120'), MAX_RETRY_AFTER_MS);
  });

  it('rejects non-integer / negative numeric lookalikes (no Date.parse fallback)', () => {
    assert.equal(parseRetryAfterMs('1.5'), undefined);
    assert.equal(parseRetryAfterMs('-5'), undefined);
    assert.equal(parseRetryAfterMs('+3'), undefined);
    assert.equal(parseRetryAfterMs('1e3'), undefined);
    assert.equal(parseRetryAfterMs('2.0'), undefined);
  });

  it('returns undefined for missing / garbage', () => {
    assert.equal(parseRetryAfterMs(undefined), undefined);
    assert.equal(parseRetryAfterMs(''), undefined);
    assert.equal(parseRetryAfterMs('not-a-date'), undefined);
  });
});

describe('withRetries + Retry-After', () => {
  it('honors retry-after 20s even when maxDelayMs backoff is 8s', async () => {
    const sleeps: number[] = [];
    let n = 0;
    await withRetries(
      async () => {
        n += 1;
        if (n === 1) {
          throw new LlmError('rate limited', {
            code: 'rate_limit',
            status: 429,
            retryAfterMs: 20_000,
          });
        }
        return 'ok';
      },
      {
        maxRetries: 2,
        baseDelayMs: 250,
        maxDelayMs: 8_000,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    assert.equal(n, 2);
    assert.deepEqual(sleeps, [20_000]);
  });

  it('clamps Retry-After 120s to MAX_RETRY_AFTER_MS (60s)', async () => {
    const sleeps: number[] = [];
    let n = 0;
    await withRetries(
      async () => {
        n += 1;
        if (n === 1) {
          throw new LlmError('rate limited', {
            code: 'rate_limit',
            status: 429,
            retryAfterMs: 120_000,
          });
        }
        return 'ok';
      },
      {
        maxRetries: 2,
        baseDelayMs: 250,
        maxDelayMs: 8_000,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    assert.equal(n, 2);
    assert.deepEqual(sleeps, [MAX_RETRY_AFTER_MS]);
  });

  it('falls back to exponential backoff when Retry-After is absent', async () => {
    const sleeps: number[] = [];
    let n = 0;
    await withRetries(
      async () => {
        n += 1;
        if (n === 1) {
          throw new LlmError('server', { code: 'server', status: 503 });
        }
        return 'ok';
      },
      {
        maxRetries: 2,
        baseDelayMs: 250,
        maxDelayMs: 8_000,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    assert.equal(n, 2);
    assert.equal(sleeps.length, 1);
    // backoff 250 + jitter [0, 62]
    assert.ok(sleeps[0]! >= 250 && sleeps[0]! < 400);
  });
});
