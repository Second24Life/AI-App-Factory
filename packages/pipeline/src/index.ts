export { runPipeline } from './run-pipeline.js';
export { intakeFromPrompt } from './intake.js';
export type { IntakeOptions, IntakeResult } from './intake.js';
export { PipelineStageError } from './errors.js';
export {
  AAF_OUTPUT_GENERATOR,
  AAF_OUTPUT_MARKER,
  assertOutDirReady,
  assertSafeOutDir,
  hasAafOutputMarker,
  isNonEmptyDir,
  readAafOutputMarker,
  resolveRealPath,
  samePath,
  writeAafOutputMarker,
  writePackagedTree,
} from './out-dir.js';
export type { AafOutputMarker, OutDirOptions, PathOps } from './out-dir.js';
export { PIPELINE_STAGES } from './types.js';
export { resolveDefaultTemplateRoot, tryResolveDefaultTemplateRoot } from '@aaf/generator';
export {
  createFeatureExtractor,
  ENTITY_RULES,
  FEATURE_RULES,
  LlmFeatureExtractor,
  RulesFeatureExtractor,
  TEMPLATE_IDS,
  matchesUnnegated,
  uWord,
} from './features/index.js';
export type {
  CapabilityEffect,
  CreateFeatureExtractorOptions,
  EntityRule,
  FeatureExtraction,
  FeatureExtractionSource,
  FeatureExtractor,
  FeatureRule,
  TemplateId,
} from './features/index.js';
export type {
  PipelineOptions,
  PipelineRequest,
  PipelineResult,
  PipelineStage,
  PipelineStageFailure,
  PipelineStatus,
  RunPipeline,
} from './types.js';
