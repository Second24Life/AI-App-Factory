import type { AppPlan, LlmPort } from '@aaf/core';
import type { GenerateOptions } from '@aaf/generator';
import type { ValidateOptions, ValidationReport } from '@aaf/validator';

/** Ordered MVP stages. */
export const PIPELINE_STAGES = ['intake', 'plan', 'generate', 'validate', 'package'] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export interface PipelineRequest {
  /** Natural-language app description. */
  prompt: string;
  /** Absolute output directory for the generated project. */
  outDir: string;
}

export interface PipelineOptions {
  /**
   * Optional model port for the planner. Omitted by default so the pipeline stays
   * fully offline (heuristic planner only). Real providers land later behind a flag.
   */
  llm?: LlmPort;
  /** Forwarded to the generator (template hooks). */
  generate?: GenerateOptions;
  /** Forwarded to the validator. */
  validate?: ValidateOptions;
  /**
   * Allow writing into a non-empty `outDir`. Default `false` — package fails if the
   * directory already has entries.
   */
  overwrite?: boolean;
  signal?: AbortSignal;
}

export type PipelineStatus = 'ok' | 'stub' | 'failed';

export interface PipelineStageFailure {
  stage: PipelineStage;
  message: string;
}

export interface PipelineResult {
  status: PipelineStatus;
  message: string;
  /** Stages that would / did run, in order. */
  stages: PipelineStage[];
  /** Stages that completed via a stub / interim implementation. */
  stubStages: PipelineStage[];
  /** Absolute output directory when the package stage wrote files. */
  outDir?: string;
  plan?: AppPlan;
  validation?: ValidationReport;
  /** Present when `status` is `failed`. */
  error?: PipelineStageFailure;
}

export type RunPipeline = (
  request: PipelineRequest,
  options?: PipelineOptions,
) => Promise<PipelineResult>;
