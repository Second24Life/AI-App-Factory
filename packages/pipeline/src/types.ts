import type { AppPlan, LlmPort } from '@aaf/core';
import type { GenerateOptions } from '@aaf/generator';
import type { ValidateOptions, ValidateProjectOptions, ValidationReport } from '@aaf/validator';

import type { FeatureExtraction, FeatureExtractor } from './features/types.js';
import type { Fixer, FixLoopReport } from './fix/types.js';
import type { OutDirOptions } from './out-dir.js';

/** Ordered MVP stages. Validate (temp tree) always runs before package. */
export const PIPELINE_STAGES = ['intake', 'plan', 'generate', 'validate', 'package'] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

export interface PipelineRequest {
  /** Natural-language app description. */
  prompt: string;
  /** Absolute output directory for the generated project. */
  outDir: string;
}

/** Options for the optional post-package on-disk validate → fix loop (`--validate`). */
export interface ValidateAndFixOptions {
  /** Max fix patches. Default: 3 (up to N+1 validations). */
  maxIterations?: number;
  /** Fixer implementation. Default: deterministic stub. */
  fixer?: Fixer;
  /** One extra escalate-model attempt after maxIterations (requires escalateFixer). */
  escalate?: boolean;
  escalateFixer?: Fixer;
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
   * Forwarded to the pre-package temp-dir `validate(tree)`.
   * Use `{ steps: [] }` in tests to skip the expensive install.
   */
  validate?: ValidateOptions;
  /**
   * When true or an options object, run the validate→fix loop on a temp copy of the
   * generated tree **instead of** plain temp validation (CLI `--validate`). Packages the
   * fixed tree only if the loop ends green. Default (omitted): plain temp validate, no fix.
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
  /** Stages that ran (or would run), in order. */
  stages: PipelineStage[];
  /** Stages that completed via a stub / interim implementation. */
  stubStages: PipelineStage[];
  /** Absolute output directory when the package stage wrote files. */
  outDir?: string;
  plan?: AppPlan;
  /** Intake extraction (features, template, entities) when intake succeeded. */
  extraction?: FeatureExtraction;
  /** Temp validation report (plain validate, or last fix-loop iteration when `--validate`). */
  validation?: ValidationReport;
  /** Validate→fix iteration report when `--validate` / `validateAndFix` ran (temp copy). */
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
