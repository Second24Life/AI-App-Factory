import type { AppPlan, LlmPort } from '@aaf/core';
import type { GenerateOptions } from '@aaf/generator';
import type { ValidateOptions, ValidationReport } from '@aaf/validator';

import type { FeatureExtraction, FeatureExtractor } from './features/types.js';
import type { OutDirOptions } from './out-dir.js';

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
  /**
   * Intake feature extraction mode. Default `rules` (deterministic catalog).
   * `llm` selects the LLM seam (currently falls back to rules — offline).
   * Pass a custom `FeatureExtractor` to override entirely.
   */
  featureExtractor?: 'rules' | 'llm' | FeatureExtractor;
  /** Forwarded to the generator (template hooks). */
  generate?: GenerateOptions;
  /** Forwarded to the validator. */
  validate?: ValidateOptions;
  /**
   * Allow writing into a non-empty `outDir` that was previously created by aaf
   * (contains `.aaf-output.json`). Default `false` — fails fast if the directory
   * already has entries. When `true`, package atomically replaces the directory
   * so only the new tree remains. Dangerous / unmarked paths are refused.
   */
  overwrite?: boolean;
  /** Safety / IO overrides for the outDir gate and atomic package write (tests). */
  outDir?: OutDirOptions;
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
  /** Intake extraction (features, template, entities) when intake succeeded. */
  extraction?: FeatureExtraction;
  validation?: ValidationReport;
  /** `GeneratedTree.meta.generator` (`template` or `stub`) when generate ran. */
  generator?: string;
  /** Notices from stages (e.g. stub fallback reason). */
  warnings?: string[];
  /** Present when `status` is `failed`. */
  error?: PipelineStageFailure;
}

export type RunPipeline = (
  request: PipelineRequest,
  options?: PipelineOptions,
) => Promise<PipelineResult>;
