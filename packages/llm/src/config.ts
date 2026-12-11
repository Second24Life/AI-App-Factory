import type { LlmConfig, LlmModelRouting, LlmProviderId, LlmRole } from './types.js';

/**
 * Anthropic 5.5 model ids (confirmed in `@anthropic-ai/sdk` Model union).
 * Override via AAF_LLM_MODEL_* when Anthropic renames aliases.
 */
export const DEFAULT_ANTHROPIC_MODELS: LlmModelRouting = {
  intake: 'claude-haiku-5-5',
  codegen: 'claude-sonnet-5-5',
  fix: 'claude-sonnet-5-5',
  escalate: 'claude-opus-5-5',
};

/** Sensible Ollama defaults for RTX 3080 Ti 12GB (Q4_K_M). */
export const DEFAULT_OLLAMA_MODELS: LlmModelRouting = {
  intake: 'qwen2.5-coder:14b',
  codegen: 'qwen2.5-coder:14b',
  fix: 'qwen2.5-coder:14b',
  escalate: 'qwen3-coder:30b-a3b',
};

export const DEFAULT_OPENAI_COMPAT_BASE_URL = 'http://localhost:11434/v1';
export const DEFAULT_TIMEOUT_MS = 60_000;
export const DEFAULT_MAX_RETRIES = 2;
/** Upper bound for `AAF_LLM_MAX_TOKENS*`; larger values are ignored with a warning. */
export const MAX_TOKENS_LIMIT = 1_000_000;

export interface LoadLlmConfigOptions {
  /** Explicit provider (CLI). Env used when omitted. */
  provider?: LlmProviderId;
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
  /** Receives config warnings (ignored env values). Default: `console.warn` (stderr). */
  onWarning?: (message: string) => void;
}

/** Parse provider id; returns `undefined` for empty / unknown (caller keeps offline default). */
export function parseProviderId(raw: string | undefined): LlmProviderId | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim().toLowerCase();
  if (value === '' || value === 'off' || value === 'none') return undefined;
  if (value === 'fake' || value === 'anthropic' || value === 'openai-compatible') return value;
  throw new Error(`Unknown LLM provider "${raw}". Use fake | anthropic | openai-compatible.`);
}

/**
 * Build runtime LLM config from CLI overrides + env.
 * Does not invent a provider when none is set — caller stays offline.
 */
export function loadLlmConfig(options: LoadLlmConfigOptions = {}): LlmConfig | undefined {
  const env = options.env ?? process.env;
  const fromEnv = parseProviderId(env.AAF_LLM_PROVIDER);
  const provider = options.provider ?? fromEnv;
  if (provider === undefined) return undefined;

  const baseUrl =
    options.baseUrl?.trim() ||
    env.AAF_LLM_BASE_URL?.trim() ||
    (provider === 'openai-compatible' ? DEFAULT_OPENAI_COMPAT_BASE_URL : undefined);

  const models = resolveModels(provider, env);
  const timeoutRaw = env.AAF_LLM_TIMEOUT_MS;
  const timeoutMs =
    timeoutRaw !== undefined && timeoutRaw.trim() !== ''
      ? Math.max(1_000, Number.parseInt(timeoutRaw, 10) || DEFAULT_TIMEOUT_MS)
      : DEFAULT_TIMEOUT_MS;
  const retriesRaw = env.AAF_LLM_MAX_RETRIES;
  const maxRetries =
    retriesRaw !== undefined && retriesRaw.trim() !== ''
      ? Math.max(0, Number.parseInt(retriesRaw, 10) || DEFAULT_MAX_RETRIES)
      : DEFAULT_MAX_RETRIES;

  const config: LlmConfig = {
    provider,
    models,
    timeoutMs,
    maxRetries,
  };
  const maxTokens = resolveMaxTokens(env, options.onWarning ?? ((m) => console.warn(m)));
  if (maxTokens !== undefined) config.maxTokens = maxTokens;
  const reasoningEffort = env.AAF_LLM_REASONING_EFFORT?.trim();
  if (reasoningEffort) config.reasoningEffort = reasoningEffort;
  if (baseUrl !== undefined) config.baseUrl = baseUrl;
  if (env.ANTHROPIC_API_KEY?.trim()) config.anthropicApiKey = env.ANTHROPIC_API_KEY.trim();
  const openaiKey = env.OPENAI_API_KEY?.trim() || env.AAF_LLM_API_KEY?.trim();
  if (openaiKey) config.openaiApiKey = openaiKey;
  return config;
}

export function modelForRole(config: LlmConfig, role: LlmRole): string {
  return config.models[role];
}

/** Positive integer from env, or `undefined` for unset / invalid (caller keeps its default). */
export function parsePositiveInt(raw: string | undefined): number | undefined {
  if (raw === undefined) return undefined;
  const value = raw.trim();
  if (!/^\d+$/.test(value)) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * One `AAF_LLM_MAX_TOKENS*` value: integer in 1..MAX_TOKENS_LIMIT, else `undefined`.
 * A set-but-rejected value produces a warning (never the raw value of other env vars).
 */
function parseTokenLimit(
  name: string,
  raw: string | undefined,
  warn: (message: string) => void,
): number | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const value = parsePositiveInt(raw);
  if (value === undefined) {
    warn(`${name} must be a positive integer; ignoring it and using the default.`);
    return undefined;
  }
  if (value > MAX_TOKENS_LIMIT) {
    warn(`${name}=${value} exceeds ${MAX_TOKENS_LIMIT}; ignoring it and using the default.`);
    return undefined;
  }
  return value;
}

/**
 * Per-role response token limits. Per-role env wins over `AAF_LLM_MAX_TOKENS`.
 * `escalate` is the fix loop's last tier, so it follows the `fix` override.
 */
function resolveMaxTokens(
  env: NodeJS.ProcessEnv,
  warn: (message: string) => void,
): Partial<Record<LlmRole, number>> | undefined {
  const read = (name: string): number | undefined => parseTokenLimit(name, env[name], warn);
  const global = read('AAF_LLM_MAX_TOKENS');
  const fix = read('AAF_LLM_MAX_TOKENS_FIX') ?? global;
  const byRole: Partial<Record<LlmRole, number | undefined>> = {
    intake: read('AAF_LLM_MAX_TOKENS_INTAKE') ?? global,
    codegen: read('AAF_LLM_MAX_TOKENS_CODEGEN') ?? global,
    fix,
    escalate: fix,
  };
  const result: Partial<Record<LlmRole, number>> = {};
  for (const [role, value] of Object.entries(byRole) as Array<[LlmRole, number | undefined]>) {
    if (value !== undefined) result[role] = value;
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

function resolveModels(provider: LlmProviderId, env: NodeJS.ProcessEnv): LlmModelRouting {
  const defaults =
    provider === 'openai-compatible' ? DEFAULT_OLLAMA_MODELS : DEFAULT_ANTHROPIC_MODELS;
  return {
    intake: env.AAF_LLM_MODEL_INTAKE?.trim() || defaults.intake,
    codegen: env.AAF_LLM_MODEL_CODEGEN?.trim() || defaults.codegen,
    fix: env.AAF_LLM_MODEL_FIX?.trim() || defaults.fix,
    escalate: env.AAF_LLM_MODEL_ESCALATE?.trim() || defaults.escalate,
  };
}
