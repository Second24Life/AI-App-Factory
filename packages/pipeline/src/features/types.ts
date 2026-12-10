import type { FeatureInput, InferredRelation, StackConstraints } from '@aaf/core';
import type { LlmConfig, LlmProvider } from '@aaf/llm';

import type { TemplateId } from './catalog.js';

/** Which extractor produced the result (`llm` may still fall back to rules). */
export type FeatureExtractionSource = 'rules' | 'llm';

/**
 * Result of Spec Intake feature extraction.
 * Always safe to apply: empty `features` means today’s core-only behaviour.
 */
export interface FeatureExtraction {
  /** Starter template under `templates/`. */
  templateId: TemplateId;
  /** Features for `AppSpec.features` (stable English ids/titles). */
  features: FeatureInput[];
  /** Obvious PascalCase entity names (also mirrored as CRUD features). */
  entities: string[];
  /**
   * Belongs-to relations inferred from `CATALOG_RELATIONS` for entities that
   * survived negation. Empty when no pairs match. Planner re-applies the same map.
   */
  relations: InferredRelation[];
  /** Whether the prompt asks for a web UI. */
  ui: boolean;
  /** Whether the prompt asks for an HTTP API (default `true` when ambiguous). */
  api: boolean;
  /** Stack hints derived from the prompt (e.g. database engine). */
  constraints: StackConstraints;
  /** Which extractor path produced this result. */
  source: FeatureExtractionSource;
  /** Non-fatal remarks (e.g. LLM mode fell back to rules). */
  warnings: string[];
}

/**
 * Pluggable extractor seam. Default implementation is deterministic keyword rules.
 * A future LLM-backed extractor can implement the same contract and be selected
 * via `createFeatureExtractor({ mode: 'llm' })` once a provider is wired.
 */
export interface FeatureExtractor {
  readonly kind: 'rules' | 'llm';
  extract(prompt: string): Promise<FeatureExtraction>;
}

export interface CreateFeatureExtractorOptions {
  /**
   * `rules` (default) — offline keyword catalog.
   * `llm` — LLM-backed when `provider` + `config` are set; otherwise offline seam
   * that falls back to rules with a warning.
   */
  mode?: 'rules' | 'llm';
  /** Required with a real LLM intake path (`@aaf/llm`). */
  provider?: LlmProvider;
  config?: LlmConfig;
}
