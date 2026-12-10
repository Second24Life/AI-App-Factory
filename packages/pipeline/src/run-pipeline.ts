import { mkdir, readdir } from 'node:fs/promises';

import { planApp, PlanInvariantError, SpecValidationError, type AppPlan } from '@aaf/core';
import { generate, STUB_GENERATOR_ID, type GeneratedTree } from '@aaf/generator';
import { validate, writeTree, type ValidationReport } from '@aaf/validator';

import { PipelineStageError } from './errors.js';
import { intakeFromPrompt } from './intake.js';
import { PIPELINE_STAGES, type PipelineStage, type RunPipeline } from './types.js';

/**
 * Runs Spec Intake → Planner → Generate → Validate → Package.
 * No LLM is used unless `options.llm` is injected (prototype = offline / fake only).
 */
export const runPipeline: RunPipeline = async (request, options = {}) => {
  const stages = [...PIPELINE_STAGES];
  const stubStages: PipelineStage[] = [];
  let currentStage: PipelineStage = 'intake';
  let plan: AppPlan | undefined;
  let tree: GeneratedTree | undefined;
  let validation: ValidationReport | undefined;

  try {
    const prompt = request.prompt.trim();
    if (prompt === '') {
      throw new PipelineStageError('intake', 'Prompt is empty.');
    }
    if (request.outDir.trim() === '') {
      currentStage = 'package';
      throw new PipelineStageError('package', 'Output directory is empty.');
    }

    currentStage = 'intake';
    const spec = intakeFromPrompt(prompt);

    currentStage = 'plan';
    try {
      plan = await planApp(spec, {
        ...(options.llm !== undefined ? { llm: options.llm } : {}),
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
    } catch (error) {
      throw wrapStageError('plan', error);
    }

    currentStage = 'generate';
    try {
      tree = await generate(plan, options.generate ?? {});
    } catch (error) {
      throw wrapStageError('generate', error);
    }
    if (tree.meta.generator === STUB_GENERATOR_ID) {
      stubStages.push('generate');
    }

    currentStage = 'validate';
    try {
      validation = await validate(tree, options.validate ?? {});
    } catch (error) {
      throw wrapStageError('validate', error);
    }

    if (!validation.ok) {
      const failed = validation.steps.find((step) => step.status === 'failed');
      const detail = failed
        ? `step "${failed.id}" exited ${failed.exitCode ?? 'null'}${failed.error ? ` (${failed.error})` : ''}`
        : 'one or more steps failed';
      return {
        status: 'failed',
        message: `Validation failed: ${detail}.`,
        stages,
        stubStages,
        plan,
        validation,
        error: { stage: 'validate', message: `Validation failed: ${detail}.` },
      };
    }

    currentStage = 'package';
    try {
      await ensureOutDir(request.outDir, options.overwrite === true);
      await writeTree(tree, request.outDir);
    } catch (error) {
      throw wrapStageError('package', error);
    }

    if (stubStages.length > 0) {
      return {
        status: 'stub',
        message:
          'Pipeline completed with stub stages; output was written but generation is not fully implemented.',
        stages,
        stubStages,
        outDir: request.outDir,
        plan,
        validation,
      };
    }

    return {
      status: 'ok',
      message: 'Pipeline completed successfully.',
      stages,
      stubStages,
      outDir: request.outDir,
      plan,
      validation,
    };
  } catch (error) {
    const stageError =
      error instanceof PipelineStageError
        ? error
        : new PipelineStageError(currentStage, errorMessage(error), { cause: error });
    return {
      status: 'failed',
      message: stageError.message,
      stages,
      stubStages,
      ...(plan !== undefined ? { plan } : {}),
      ...(validation !== undefined ? { validation } : {}),
      error: { stage: stageError.stage, message: stageError.message },
    };
  }
};

/** Create `outDir` if missing; refuse a non-empty directory unless `overwrite` is set. */
async function ensureOutDir(outDir: string, overwrite: boolean): Promise<void> {
  try {
    const entries = await readdir(outDir);
    if (entries.length > 0 && !overwrite) {
      throw new PipelineStageError('package', `Output directory is not empty: ${outDir}`);
    }
  } catch (error) {
    if (error instanceof PipelineStageError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw error;
  }
  await mkdir(outDir, { recursive: true });
}

function wrapStageError(stage: PipelineStage, error: unknown): PipelineStageError {
  if (error instanceof PipelineStageError) return error;
  if (error instanceof SpecValidationError || error instanceof PlanInvariantError) {
    return new PipelineStageError(stage, error.message, { cause: error });
  }
  return new PipelineStageError(stage, errorMessage(error), { cause: error });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
