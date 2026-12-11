import { LlmError } from '../errors.js';
import { postJson } from '../http.js';
import { buildMessages } from '../messages.js';
import { withRetries } from '../retry.js';
import type {
  FetchLike,
  LlmCompleteRequest,
  LlmCompleteResult,
  LlmProvider,
  LlmUsage,
} from '../types.js';

export interface OpenAiCompatibleProviderOptions {
  baseUrl: string;
  defaultModel: string;
  apiKey?: string;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: FetchLike;
}

/**
 * OpenAI-compatible Chat Completions (`/v1/chat/completions`).
 * Default base URL targets local Ollama.
 */
export class OpenAiCompatibleLlmProvider implements LlmProvider {
  readonly id = 'openai-compatible';
  private readonly baseUrl: string;
  private readonly defaultModel: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl?: FetchLike;

  constructor(options: OpenAiCompatibleProviderOptions) {
    const base = options.baseUrl.trim().replace(/\/+$/, '');
    if (base === '') {
      throw new LlmError('baseUrl is required for openai-compatible provider', {
        code: 'config',
        provider: 'openai-compatible',
      });
    }
    this.baseUrl = base;
    this.defaultModel = options.defaultModel;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.maxRetries = options.maxRetries ?? 2;
    if (options.apiKey !== undefined && options.apiKey.trim() !== '') {
      this.apiKey = options.apiKey.trim();
    }
    if (options.fetchImpl !== undefined) this.fetchImpl = options.fetchImpl;
  }

  async complete(request: LlmCompleteRequest): Promise<LlmCompleteResult> {
    const started = Date.now();
    const model = request.model ?? this.defaultModel;
    const messages = buildMessages(request);
    if (messages.length === 0) {
      throw new LlmError('openai-compatible request requires messages', {
        code: 'bad_request',
        provider: this.id,
      });
    }

    const body: Record<string, unknown> = {
      model,
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      max_tokens: request.maxTokens ?? 4096,
    };
    if (request.temperature !== undefined) body.temperature = request.temperature;
    // Only when explicitly configured: e.g. `none` turns off thinking in Ollama.
    const reasoningEffort = request.reasoningEffort?.trim();
    if (reasoningEffort) body.reasoning_effort = reasoningEffort;
    if (request.jsonSchema !== undefined) {
      body.response_format = {
        type: 'json_schema',
        json_schema: {
          name: request.jsonSchema.name,
          ...(request.jsonSchema.description !== undefined
            ? { description: request.jsonSchema.description }
            : {}),
          schema: request.jsonSchema.schema,
          strict: request.jsonSchema.strict ?? true,
        },
      };
    } else if (request.responseFormat === 'json') {
      body.response_format = { type: 'json_object' };
    }

    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (this.apiKey !== undefined) headers.authorization = `Bearer ${this.apiKey}`;

    const json = await withRetries(
      async () => {
        const result = await postJson({
          url: `${this.baseUrl}/chat/completions`,
          headers,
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

    const { text, finishReason } = extractOpenAiChoice(json);
    const usage = extractOpenAiUsage(json);
    const truncated = finishReason === 'length';
    if (truncated) {
      throw new LlmError(`openai-compatible response truncated (finish_reason=${finishReason})`, {
        code: 'truncated',
        provider: this.id,
        stopReason: finishReason,
        retryable: false,
      });
    }
    return {
      text,
      model,
      usage,
      provider: this.id,
      latencyMs: Math.max(0, Date.now() - started),
      ...(finishReason !== undefined ? { stopReason: finishReason } : {}),
      truncated: false,
    };
  }
}

export function createOpenAiCompatibleLlmProvider(
  options: OpenAiCompatibleProviderOptions,
): OpenAiCompatibleLlmProvider {
  return new OpenAiCompatibleLlmProvider(options);
}

function extractOpenAiChoice(json: unknown): { text: string; finishReason?: string } {
  if (json === null || typeof json !== 'object') {
    throw new LlmError('openai-compatible response was not JSON', {
      code: 'invalid_response',
      provider: 'openai-compatible',
    });
  }
  const choices = (json as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new LlmError('openai-compatible response missing choices', {
      code: 'invalid_response',
      provider: 'openai-compatible',
    });
  }
  const first = choices[0] as {
    message?: { content?: unknown };
    finish_reason?: unknown;
  };
  const content = first?.message?.content;
  if (typeof content !== 'string') {
    throw new LlmError('openai-compatible response missing message.content', {
      code: 'invalid_response',
      provider: 'openai-compatible',
    });
  }
  const finishReason = typeof first.finish_reason === 'string' ? first.finish_reason : undefined;
  return finishReason !== undefined ? { text: content, finishReason } : { text: content };
}

function extractOpenAiUsage(json: unknown): LlmUsage {
  if (json === null || typeof json !== 'object') return {};
  const usage = (json as { usage?: Record<string, unknown> }).usage;
  if (usage === undefined) return {};
  const input = typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : undefined;
  const output = typeof usage.completion_tokens === 'number' ? usage.completion_tokens : undefined;
  const total = typeof usage.total_tokens === 'number' ? usage.total_tokens : undefined;
  const result: LlmUsage = {};
  if (input !== undefined) result.inputTokens = input;
  if (output !== undefined) result.outputTokens = output;
  if (total !== undefined) result.totalTokens = total;
  else if (input !== undefined || output !== undefined) {
    result.totalTokens = (input ?? 0) + (output ?? 0);
  }
  return result;
}
