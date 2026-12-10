import type { AppPlan, LlmPort } from '@aaf/core';
import type { GenerateOptions } from '@aaf/generator';
import type { ValidateOptions, ValidateProjectOptions, ValidationReport } from '@aaf/validator';

import type { FeatureExtraction, FeatureExtractor } from './features/types.js';
import type { Fixer, FixLoopReport } from './fix/types.js';
import type { OutDirOptions } from './out-dir.js';

/**
 * Ordered MVP stages.
 * `validate` runs only when `validateAndFix` / CLI `--validate` is enabled (after package).
 */
export const PIPELINE_STAGES = ['intake', 'plan', 'generate', 'package', 'validate'] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export interface PipelineRequest {
  /** Natural-language app description. */
  prompt: string;
  /** Absolute output directory for the generated project. */
  outDir: string;
}

/** Options for the optional post-package validate → fix loop. */
export interface ValidateAndFixOptions {
  /** Max fix iterations. Default: 3. */
  maxIterations?: number;
  /** Fixer implementation. Default: deterministic stub. */
  fixer?: Fixer;
  /** Forwarded to `validateProject`. */
  validate?: ValidateProjectOptions;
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
  /**
   * @deprecated Prefer `validateAndFix`. Still accepted for tests that skip steps via
   * `validate: { steps: [] }` when the legacy in-memory validate path is unused.
   * Ignored unless `validateAndFix` is enabled (then forwarded as project validate opts).
   */
  validate?: ValidateOptions;
  /**
   * When true or an options object, after packaging run validate → fix on `outDir`.
   * Default / omitted: skip validation (CLI: pass `--validate` to enable).
   */
  validateAndFix?: boolean | ValidateAndFixOptions;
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
  /** Stages that ran (or would run), in order. `validate` only when enabled. */
  stages: PipelineStage[];
  /** Stages that completed via a stub / interim implementation. */
  stubStages: PipelineStage[];
  /** Absolute output directory when the package stage wrote files. */
  outDir?: string;
  plan?: AppPlan;
  /** Intake extraction (features, template, entities) when intake succeeded. */
  extraction?: FeatureExtraction;
  /** Last validation report when `--validate` / `validateAndFix` ran. */
  validation?: ValidationReport;
  /** Full validate→fix iteration report when the fix loop ran. */
  fixLoop?: FixLoopReport;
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
