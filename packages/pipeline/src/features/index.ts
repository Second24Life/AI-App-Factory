export {
  CATALOG_RELATIONS,
  ENTITY_RULES,
  FEATURE_RULES,
  TEMPLATE_IDS,
  inferCatalogRelations,
  patternRe,
  patternRuCase,
  uWord,
  type CapabilityEffect,
  type CatalogPattern,
  type DefaultEntityRelation,
  type EntityRule,
  type FeatureRule,
  type InferredRelation,
  type RuMorphCase,
  type TemplateId,
} from './catalog.js';
export { createFeatureExtractor } from './create-extractor.js';
export { ProviderLlmFeatureExtractor } from './llm-extractor.js';
export type { LlmFeatureExtractorOptions } from './llm-extractor.js';
export { LlmFeatureExtractor, RulesFeatureExtractor, matchesUnnegated } from './rule-extractor.js';
export type {
  CreateFeatureExtractorOptions,
  FeatureExtraction,
  FeatureExtractionSource,
  FeatureExtractor,
} from './types.js';
