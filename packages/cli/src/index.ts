export { parseCliArgs, DEFAULT_OUT_DIR } from './args.js';
export type { ParsedArgs, PromptSource } from './args.js';
export {
  runCli,
  defaultIo,
  EXIT_OK,
  EXIT_RUNTIME_ERROR,
  EXIT_USAGE_ERROR,
  EXIT_STUB,
} from './run.js';
export type { CliIo, CliJsonResult, CliValidationSummary } from './run.js';
export { runPipeline, PIPELINE_STAGES, PipelineStageError, intakeFromPrompt } from '@aaf/pipeline';
export type {
  PipelineRequest,
  PipelineResult,
  PipelineStage,
  PipelineOptions,
  PipelineStatus,
  RunPipeline,
} from '@aaf/pipeline';
export { CLI_NAME, CLI_VERSION } from './version.js';
