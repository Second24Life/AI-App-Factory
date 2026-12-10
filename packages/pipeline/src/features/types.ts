import type { FeatureInput } from '@aaf/core';

import type { TemplateId } from './catalog.js';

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
  /** Whether the prompt asks for a web UI. */
  ui: boolean;
  /** Whether the prompt asks for an HTTP API (default `true` when ambiguous). */
  api: boolean;
}

/**
 * Pluggable extractor seam. Default implementation is deterministic keyword rules.
 * A future LLM-backed extractor can implement the same contract and be selected
 * via `createFeatureExtractor({ mode: 'llm' })` once a provider is wired.
 */
export interface FeatureExtractor {
  readonly kind: 'rules' | 'llm';
  extract(prompt: string): FeatureExtraction;
}

export interface CreateFeatureExtractorOptions {
  /**
   * `rules` (default) — offline keyword catalog.
   * `llm` — reserved; falls back to rules until a real provider is injected.
   */
  mode?: 'rules' | 'llm';
}
