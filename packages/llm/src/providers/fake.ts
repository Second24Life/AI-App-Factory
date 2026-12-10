import { createHash } from 'node:crypto';

import { LlmError } from '../errors.js';
import { buildMessages, promptFingerprint } from '../messages.js';
import type { LlmCompleteRequest, LlmCompleteResult, LlmProvider } from '../types.js';

export interface FakeFixture {
  /** Match by exact fingerprint, substring of user content, or custom predicate. */
  match?: string | RegExp | ((request: LlmCompleteRequest, fingerprint: string) => boolean);
  /** Exact fingerprint key (alternative to `match`). */
  fingerprint?: string;
  text: string;
  model?: string;
  usage?: LlmCompleteResult['usage'];
}

export interface FakeLlmProviderOptions {
  /** Ordered scripted responses (consumed FIFO when no fixture matches). */
  queue?: string[];
  /** Named fixtures keyed by fingerprint or matched via `match`. */
  fixtures?: readonly FakeFixture[];
  /** Default text when nothing matches. */
  defaultText?: string;
  defaultModel?: string;
}

/**
 * Deterministic provider for tests/CI. Never touches the network.
 * Resolution order: fingerprint fixture → match fixture → scripted queue → defaultText.
 */
export class FakeLlmProvider implements LlmProvider {
  readonly id = 'fake';
  private readonly queue: string[];
  private readonly fixtures: readonly FakeFixture[];
  private readonly defaultText: string;
  private readonly defaultModel: string;
  /** Recorded requests (tests). */
  readonly calls: LlmCompleteRequest[] = [];

  constructor(options: FakeLlmProviderOptions = {}) {
    this.queue = [...(options.queue ?? [])];
    this.fixtures = options.fixtures ?? [];
    this.defaultText = options.defaultText ?? '{"ok":true}';
    this.defaultModel = options.defaultModel ?? 'fake-model';
  }

  async complete(request: LlmCompleteRequest): Promise<LlmCompleteResult> {
    const started = Date.now();
    this.calls.push(request);
    if (request.signal?.aborted) {
      throw new LlmError('Request aborted', { code: 'aborted', provider: this.id });
    }

    const fingerprint = promptFingerprint(request);
    const fromFixture = this.resolveFixture(request, fingerprint);
    const text =
      fromFixture?.text ?? (this.queue.length > 0 ? this.queue.shift()! : this.defaultText);
    const model = request.model ?? fromFixture?.model ?? this.defaultModel;

    return {
      text,
      model,
      usage: fromFixture?.usage ?? {
        inputTokens: estimateTokens(buildMessages(request)),
        outputTokens: estimateTokensText(text),
        totalTokens: 0,
      },
      provider: this.id,
      latencyMs: Math.max(0, Date.now() - started),
    };
  }

  private resolveFixture(
    request: LlmCompleteRequest,
    fingerprint: string,
  ): FakeFixture | undefined {
    for (const fixture of this.fixtures) {
      if (fixture.fingerprint !== undefined && fixture.fingerprint === fingerprint) {
        return fixture;
      }
      if (fixture.match === undefined) continue;
      if (typeof fixture.match === 'string') {
        const blob = JSON.stringify(buildMessages(request));
        if (blob.includes(fixture.match) || fingerprint === fixture.match) return fixture;
        continue;
      }
      if (fixture.match instanceof RegExp) {
        const blob = JSON.stringify(buildMessages(request));
        if (fixture.match.test(blob)) return fixture;
        continue;
      }
      if (fixture.match(request, fingerprint)) return fixture;
    }
    return undefined;
  }
}

export function createFakeLlmProvider(options?: FakeLlmProviderOptions): FakeLlmProvider {
  return new FakeLlmProvider(options);
}

/** SHA-256 hex of the fingerprint input (stable fixture keys for golden). */
export function hashPrompt(request: LlmCompleteRequest): string {
  return createHash('sha256').update(promptFingerprint(request)).digest('hex').slice(0, 16);
}

function estimateTokens(messages: { content: string }[]): number {
  return estimateTokensText(messages.map((m) => m.content).join('\n'));
}

function estimateTokensText(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}
