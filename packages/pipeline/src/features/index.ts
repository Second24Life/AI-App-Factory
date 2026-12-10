export {
  ENTITY_RULES,
  FEATURE_RULES,
  TEMPLATE_IDS,
  patternRe,
  patternRuCase,
  uWord,
  type CapabilityEffect,
  type CatalogPattern,
  type EntityRule,
  type FeatureRule,
  type RuMorphCase,
  type TemplateId,
} from './catalog.js';
export { createFeatureExtractor } from './create-extractor.js';
export { LlmFeatureExtractor, RulesFeatureExtractor, matchesUnnegated } from './rule-extractor.js';
export type {
  CreateFeatureExtractorOptions,
  FeatureExtraction,
  FeatureExtractionSource,
  FeatureExtractor,
} from './types.js';
