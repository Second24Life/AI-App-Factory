import { LlmError } from '../errors.js';
import { postJson } from '../http.js';
import { buildMessages } from '../messages.js';
import { withRetries } from '../retry.js';
import type {
  FetchLike,
  LlmCompleteRequest,
  LlmCompleteResult,
  LlmMessage,
  LlmProvider,
  LlmUsage,
} from '../types.js';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

export interface AnthropicProviderOptions {
  apiKey: string;
  defaultModel: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: FetchLike;
  /** Override API URL (tests). */
  apiUrl?: string;
}

/**
 * Anthropic Messages API over `fetch` (no SDK).
 * Auth: `x-api-key` + `anthropic-version` (public HTTP API).
 */
export class AnthropicLlmProvider implements LlmProvider {
  readonly id = 'anthropic';
  private readonly apiKey: string;
  private readonly defaultModel: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl?: FetchLike;
  private readonly apiUrl: string;

  constructor(options: AnthropicProviderOptions) {
    if (!options.apiKey.trim()) {
      throw new LlmError('ANTHROPIC_API_KEY is required for the anthropic provider', {
        code: 'config',
        provider: 'anthropic',
      });
    }
    this.apiKey = options.apiKey;
    this.defaultModel = options.defaultModel;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.maxRetries = options.maxRetries ?? 2;
    this.apiUrl = options.apiUrl ?? ANTHROPIC_URL;
    if (options.fetchImpl !== undefined) this.fetchImpl = options.fetchImpl;
  }

  async complete(request: LlmCompleteRequest): Promise<LlmCompleteResult> {
    const started = Date.now();
    const model = request.model ?? this.defaultModel;
    const messages = buildMessages(request);
    const { system, chat } = splitSystem(messages);
    const body: Record<string, unknown> = {
      model,
      max_tokens: request.maxTokens ?? 4096,
      messages: chat.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
    };
    if (system !== undefined) body.system = system;
    if (request.temperature !== undefined) body.temperature = request.temperature;
    if (request.jsonSchema !== undefined) {
      body.output_config = {
        format: {
          type: 'json_schema',
          schema: request.jsonSchema.schema,
        },
      };
    } else if (request.responseFormat === 'json') {
      // Soft JSON mode via system nudge when schema is absent.
      body.system = [system, 'Reply with one JSON object only, no markdown.']
        .filter(Boolean)
        .join('\n');
    }

    const json = await withRetries(
      async () => {
        const result = await postJson({
          url: this.apiUrl,
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.apiKey,
            'anthropic-version': ANTHROPIC_VERSION,
          },
          body,
          timeoutMs: request.timeoutMs ?? this.timeoutMs,
          ...(request.signal !== undefined ? { signal: request.signal } : {}),
          ...(this.fetchImpl !== undefined ? { fetchImpl: this.fetchImpl } : {}),
          provider: this.id,
        });
        return result.json;
      },
      {
        maxRetries: this.maxRetries,
        ...(request.signal !== undefined ? { signal: request.signal } : {}),
      },
    );

    const text = extractAnthropicText(json);
    const usage = extractAnthropicUsage(json);
    const stopReason = extractAnthropicStopReason(json);
    const truncated = stopReason === 'max_tokens';
    if (truncated) {
      throw new LlmError(`Anthropic response truncated (stop_reason=${stopReason})`, {
        code: 'truncated',
        provider: this.id,
        stopReason,
        retryable: false,
      });
    }
    return {
      text,
      model,
      usage,
      provider: this.id,
      latencyMs: Math.max(0, Date.now() - started),
      ...(stopReason !== undefined ? { stopReason } : {}),
      truncated: false,
    };
  }
}

export function createAnthropicLlmProvider(
  options: AnthropicProviderOptions,
): AnthropicLlmProvider {
  return new AnthropicLlmProvider(options);
}

function splitSystem(messages: LlmMessage[]): { system?: string; chat: LlmMessage[] } {
  const systemParts: string[] = [];
  const chat: LlmMessage[] = [];
  for (const message of messages) {
    if (message.role === 'system') systemParts.push(message.content);
    else chat.push(message);
  }
  if (chat.length === 0) {
    throw new LlmError('Anthropic request requires at least one user message', {
      code: 'bad_request',
      provider: 'anthropic',
    });
  }
  // Anthropic requires alternating user/assistant; merge consecutive same-role.
  const merged = mergeAdjacent(chat);
  if (merged[0]?.role !== 'user') {
    merged.unshift({ role: 'user', content: '(continue)' });
  }
  const system = systemParts.length > 0 ? systemParts.join('\n') : undefined;
  return system !== undefined ? { system, chat: merged } : { chat: merged };
}

function mergeAdjacent(messages: LlmMessage[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  for (const message of messages) {
    const last = out[out.length - 1];
    if (last && last.role === message.role) {
      last.content = `${last.content}\n${message.content}`;
    } else {
      out.push({ ...message });
    }
  }
  return out;
}

function extractAnthropicText(json: unknown): string {
  if (json === null || typeof json !== 'object') {
    throw new LlmError('Anthropic response was not JSON', {
      code: 'invalid_response',
      provider: 'anthropic',
    });
  }
  const content = (json as { content?: unknown }).content;
  if (!Array.isArray(content)) {
    throw new LlmError('Anthropic response missing content[]', {
      code: 'invalid_response',
      provider: 'anthropic',
    });
  }
  const texts: string[] = [];
  for (const block of content) {
    if (
      block !== null &&
      typeof block === 'object' &&
      (block as { type?: string }).type === 'text'
    ) {
      const text = (block as { text?: unknown }).text;
      if (typeof text === 'string') texts.push(text);
    }
  }
  if (texts.length === 0) {
    throw new LlmError('Anthropic response had no text blocks', {
      code: 'invalid_response',
      provider: 'anthropic',
    });
  }
  return texts.join('\n');
}

function extractAnthropicUsage(json: unknown): LlmUsage {
  if (json === null || typeof json !== 'object') return {};
  const usage = (json as { usage?: Record<string, unknown> }).usage;
  if (usage === undefined) return {};
  const input = typeof usage.input_tokens === 'number' ? usage.input_tokens : undefined;
  const output = typeof usage.output_tokens === 'number' ? usage.output_tokens : undefined;
  const result: LlmUsage = {};
  if (input !== undefined) result.inputTokens = input;
  if (output !== undefined) result.outputTokens = output;
  if (input !== undefined || output !== undefined) {
    result.totalTokens = (input ?? 0) + (output ?? 0);
  }
  return result;
}

function extractAnthropicStopReason(json: unknown): string | undefined {
  if (json === null || typeof json !== 'object') return undefined;
  const reason = (json as { stop_reason?: unknown }).stop_reason;
  return typeof reason === 'string' ? reason : undefined;
}
