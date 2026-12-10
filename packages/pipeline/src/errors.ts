import type { PipelineStage } from './types.js';

/** Typed failure for a single pipeline stage. Includes the stage name for CLI/API mapping. */
export class PipelineStageError extends Error {
  readonly stage: PipelineStage;

  constructor(stage: PipelineStage, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = 'PipelineStageError';
    this.stage = stage;
  }
}
