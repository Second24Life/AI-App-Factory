import { LlmFeatureExtractor, RulesFeatureExtractor } from './rule-extractor.js';
import type { CreateFeatureExtractorOptions, FeatureExtractor } from './types.js';

/**
 * Build a feature extractor. Default is the deterministic rules catalog.
 * Pass `{ mode: 'llm' }` to select the LLM seam (currently falls back to rules
 * so the pipeline stays offline until a real provider is wired).
 */
export function createFeatureExtractor(
  options: CreateFeatureExtractorOptions = {},
): FeatureExtractor {
  if (options.mode === 'llm') {
    return new LlmFeatureExtractor();
  }
  return new RulesFeatureExtractor();
}
