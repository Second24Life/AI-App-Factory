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
  ProviderLlmFeatureExtractor,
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
  LlmFeatureExtractorOptions,
  TemplateId,
} from './features/index.js';
export {
  DETERMINISTIC_FIXER_ID,
  DeterministicFixer,
  createDeterministicFixer,
  DEFAULT_MAX_FIX_ITERATIONS,
  LLM_ESCALATE_FIXER_ID,
  LLM_FIXER_ID,
  LLM_PATCH_MAX_FILE_BYTES,
  LLM_PATCH_MAX_FILES,
  LLM_PATCH_MAX_TOTAL_BYTES,
  LlmFixer,
  createLlmFixer,
  formatFixLoopSummary,
  isLlmPatchablePath,
  parseSafePatch,
  runValidateFixLoop,
  toFixLoopJson,
  validateAndFixTree,
} from './fix/index.js';
export type {
  FilePatch,
  FixAttempt,
  FixFailure,
  Fixer,
  FixIterationRecord,
  FixLoopOptions,
  FixLoopReport,
  FixPatch,
  LlmFixerOptions,
  ProjectFiles,
  ValidateFixTreeOptions,
  ValidateFixTreeResult,
} from './fix/index.js';
export type {
  PipelineOptions,
  PipelineRequest,
  PipelineResult,
  PipelineStage,
  PipelineStageFailure,
  PipelineStatus,
  RunPipeline,
  ValidateAndFixOptions,
} from './types.js';
