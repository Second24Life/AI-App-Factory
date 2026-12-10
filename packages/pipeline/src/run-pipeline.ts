import { mkdir } from 'node:fs/promises';

import { planApp, PlanInvariantError, SpecValidationError } from '@aaf/core';
import { generate, STUB_GENERATOR_ID } from '@aaf/generator';
import { validate, writeTree } from '@aaf/validator';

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

  try {
    const prompt = request.prompt.trim();
    if (prompt === '') {
      throw new PipelineStageError('intake', 'Prompt is empty.');
    }
    if (request.outDir.trim() === '') {
      throw new PipelineStageError('package', 'Output directory is empty.');
    }

    const spec = intakeFromPrompt(prompt);

    let plan;
    try {
      plan = await planApp(spec, {
        ...(options.llm !== undefined ? { llm: options.llm } : {}),
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
    } catch (error) {
      throw wrapStageError('plan', error);
    }

    let tree;
    try {
      tree = await generate(plan, options.generate ?? {});
    } catch (error) {
      throw wrapStageError('generate', error);
    }
    if (tree.meta.generator === STUB_GENERATOR_ID) {
      stubStages.push('generate');
    }

    let validation;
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
        validation,
        error: { stage: 'validate', message: `Validation failed: ${detail}.` },
      };
    }

    try {
      await mkdir(request.outDir, { recursive: true });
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
        : new PipelineStageError('intake', errorMessage(error), { cause: error });
    return {
      status: 'failed',
      message: stageError.message,
      stages,
      stubStages,
      error: { stage: stageError.stage, message: stageError.message },
    };
  }
};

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
