import {
  normalizeSpec,
  planApp,
  SPEC_LIMITS,
  type FeatureInput,
  type FeaturePriority,
  type StackConstraints,
} from '@aaf/core';
import { LlmError, modelForRole, type LlmConfig, type LlmProvider } from '@aaf/llm';

import { inferCatalogRelations, type TemplateId } from './catalog.js';
import { RulesFeatureExtractor } from './rule-extractor.js';
import type { FeatureExtraction, FeatureExtractor } from './types.js';

const EXTRACTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    templateId: { type: 'string', enum: ['node-api', 'vite-react'] },
    features: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          priority: { type: 'string', enum: ['must', 'should', 'could'] },
          description: { type: 'string' },
        },
        required: ['id', 'title'],
      },
    },
    entities: { type: 'array', items: { type: 'string' } },
    ui: { type: 'boolean' },
    api: { type: 'boolean' },
    constraints: {
      type: 'object',
      additionalProperties: false,
      properties: {
        database: { type: 'string' },
        language: { type: 'string' },
        runtime: { type: 'string' },
      },
    },
  },
  required: ['templateId', 'features', 'entities', 'ui', 'api'],
} as const;

/** Response token limit for intake; override with `AAF_LLM_MAX_TOKENS[_INTAKE]`. */
export const INTAKE_DEFAULT_MAX_TOKENS = 2048;

const SYSTEM_PROMPT = [
  'You extract a structured app intake from a natural-language description.',
  'Reply with one JSON object only (no markdown).',
  'Use PascalCase singular entity names (Task, Comment, Post, User, Note).',
  'templateId must be "vite-react" when a web UI is requested, otherwise "node-api".',
  'Honor negations (без / without / no / не нужны): do not include negated entities or features.',
  'Feature ids: lowercase kebab-case. Priorities: must|should|could.',
].join(' ');

export interface LlmFeatureExtractorOptions {
  provider: LlmProvider;
  config: LlmConfig;
  fallback?: RulesFeatureExtractor;
}

/**
 * LLM-backed intake extractor. On invalid JSON, schema mismatch, or a plan that
 * fails invariants (`planApp` / `checkPlan`), falls back to deterministic rules.
 */
export class ProviderLlmFeatureExtractor implements FeatureExtractor {
  readonly kind = 'llm' as const;
  private readonly provider: LlmProvider;
  private readonly config: LlmConfig;
  private readonly fallback: RulesFeatureExtractor;

  constructor(options: LlmFeatureExtractorOptions) {
    this.provider = options.provider;
    this.config = options.config;
    this.fallback = options.fallback ?? new RulesFeatureExtractor();
  }

  async extract(prompt: string): Promise<FeatureExtraction> {
    const text = prompt.trim();
    if (text === '') return this.fallback.extract(prompt);

    try {
      const model = modelForRole(this.config, 'intake');
      const result = await this.provider.complete({
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: text }],
        model,
        responseFormat: 'json',
        jsonSchema: {
          name: 'feature_extraction',
          schema: EXTRACTION_SCHEMA as unknown as Record<string, unknown>,
          strict: true,
        },
        temperature: 0,
        maxTokens: this.config.maxTokens?.intake ?? INTAKE_DEFAULT_MAX_TOKENS,
        ...(this.config.reasoningEffort !== undefined
          ? { reasoningEffort: this.config.reasoningEffort }
          : {}),
      });

      if (result.truncated) {
        return withFallbackWarning(
          await this.fallback.extract(text),
          `truncated (stop_reason=${result.stopReason ?? 'unknown'})`,
        );
      }

      const parsed = parseExtractionJson(result.text);
      if (parsed === undefined) {
        return withFallbackWarning(await this.fallback.extract(text), 'invalid JSON');
      }

      const normalized = normalizeExtraction(parsed);
      if (normalized === undefined) {
        return withFallbackWarning(await this.fallback.extract(text), 'schema mismatch');
      }

      const planOk = await canBuildValidPlan(text, normalized);
      if (!planOk) {
        return withFallbackWarning(await this.fallback.extract(text), 'checkPlan failed');
      }

      return normalized;
    } catch (error) {
      if (error instanceof LlmError && error.code === 'truncated') {
        return withFallbackWarning(
          await this.fallback.extract(text),
          `truncated (stop_reason=${error.stopReason ?? 'unknown'})`,
        );
      }
      const reason = error instanceof Error ? error.message : String(error);
      return withFallbackWarning(await this.fallback.extract(text), reason);
    }
  }
}

function withFallbackWarning(result: FeatureExtraction, reason: string): FeatureExtraction {
  return {
    ...result,
    source: 'llm',
    warnings: [...result.warnings, `LLM intake fell back to rules (${truncate(reason, 120)}).`],
  };
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function parseExtractionJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  const body = fenced?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return undefined;
  }
}

function normalizeExtraction(value: unknown): FeatureExtraction | undefined {
  if (value === null || typeof value !== 'object') return undefined;
  const obj = value as Record<string, unknown>;
  if (obj.templateId !== 'node-api' && obj.templateId !== 'vite-react') return undefined;
  if (!Array.isArray(obj.features) || !Array.isArray(obj.entities)) return undefined;
  if (typeof obj.ui !== 'boolean' || typeof obj.api !== 'boolean') return undefined;

  const features: FeatureInput[] = [];
  for (const item of obj.features) {
    if (typeof item === 'string') {
      features.push(item);
      continue;
    }
    if (item === null || typeof item !== 'object') return undefined;
    const f = item as Record<string, unknown>;
    if (typeof f.id !== 'string' || typeof f.title !== 'string') return undefined;
    const priority = normalizePriority(f.priority);
    features.push({
      id: f.id,
      title: f.title,
      ...(priority !== undefined ? { priority } : {}),
      ...(typeof f.description === 'string' ? { description: f.description } : {}),
    });
  }

  const entities: string[] = [];
  for (const name of obj.entities) {
    if (typeof name !== 'string' || name.trim() === '') return undefined;
    entities.push(name.trim());
  }

  let constraints: StackConstraints = {};
  if (obj.constraints !== undefined) {
    if (obj.constraints === null || typeof obj.constraints !== 'object') return undefined;
    const c = obj.constraints as Record<string, unknown>;
    constraints = {};
    if (typeof c.database === 'string') constraints.database = c.database;
    if (typeof c.language === 'string') constraints.language = c.language;
    if (typeof c.runtime === 'string') constraints.runtime = c.runtime;
  }

  const hasAuth = features.some((f) => {
    const id = typeof f === 'string' ? f : f.id;
    return id === 'auth' || id === 'login';
  });
  const templateId: TemplateId = obj.templateId;
  const relations = inferCatalogRelations(entities, hasAuth);

  return {
    templateId,
    features,
    entities,
    relations,
    ui: obj.ui,
    api: obj.api,
    constraints,
    source: 'llm',
    warnings: [],
  };
}

function normalizePriority(value: unknown): FeaturePriority | undefined {
  if (value === 'must' || value === 'should' || value === 'could') return value;
  return undefined;
}

async function canBuildValidPlan(
  prompt: string,
  extraction: Omit<FeatureExtraction, 'source' | 'warnings' | 'relations'> & {
    constraints: StackConstraints;
  },
): Promise<boolean> {
  try {
    const name = deriveName(prompt);
    const spec = normalizeSpec({
      name,
      description: prompt,
      features: extraction.features,
      api: extraction.api,
      ui: extraction.ui,
      ...(Object.keys(extraction.constraints).length > 0
        ? { constraints: extraction.constraints }
        : {}),
    });
    await planApp(spec);
    return true;
  } catch {
    return false;
  }
}

function deriveName(description: string): string {
  const firstChunk = description.split(/[\n.!?]/, 1)[0]?.trim() || description;
  const clipped = firstChunk.slice(0, SPEC_LIMITS.nameMax).trim();
  return clipped === '' ? 'App' : clipped;
}
