import type { LlmConfig, LlmProvider } from '@aaf/llm';

import { ProviderLlmFeatureExtractor } from './llm-extractor.js';
import { LlmFeatureExtractor, RulesFeatureExtractor } from './rule-extractor.js';
import type { CreateFeatureExtractorOptions, FeatureExtractor } from './types.js';

/**
 * Build a feature extractor. Default is the deterministic rules catalog.
 * Pass `{ mode: 'llm', provider, config }` for a real LLM-backed extractor
 * (falls back to rules on invalid output). `{ mode: 'llm' }` without a provider
 * keeps the offline seam that warns and delegates to rules.
 */
export function createFeatureExtractor(
  options: CreateFeatureExtractorOptions = {},
): FeatureExtractor {
  if (options.mode === 'llm') {
    if (options.provider !== undefined && options.config !== undefined) {
      return new ProviderLlmFeatureExtractor({
        provider: options.provider,
        config: options.config,
      });
    }
    return new LlmFeatureExtractor();
  }
  return new RulesFeatureExtractor();
}

export type { LlmConfig, LlmProvider };
