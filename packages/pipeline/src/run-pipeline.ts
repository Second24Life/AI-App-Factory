import { planApp, PlanInvariantError, SpecValidationError, type AppPlan } from '@aaf/core';
import {
  generate,
  STUB_GENERATOR_ID,
  tryResolveDefaultTemplateRoot,
  type GeneratedTree,
} from '@aaf/generator';
import { validate, type ValidationReport } from '@aaf/validator';

import { PipelineStageError } from './errors.js';
import { createFeatureExtractor, type FeatureExtraction } from './features/index.js';
import { validateAndFixTree, type FixLoopReport } from './fix/index.js';
import { intakeFromPrompt } from './intake.js';
import { assertOutDirReady, writePackagedTree } from './out-dir.js';
import {
  PIPELINE_STAGES,
  type PipelineOptions,
  type PipelineStage,
  type RunPipeline,
  type ValidateAndFixOptions,
} from './types.js';

/**
 * Runs Spec Intake → Planner → Generate → Validate → Package.
 * No LLM is used unless `options.llm` is injected (prototype = offline / fake only).
 *
 * Default: temp-dir `validate(tree)` before package (broken trees are not written).
 * With `validateAndFix` / CLI `--validate`: run the fix loop on a temp copy **instead of**
 * plain validation; package the **fixed** tree only if the loop ends green (single
 * install/build, no post-package re-validate).
 */
export const runPipeline: RunPipeline = async (request, options = {}) => {
  const validateAndFix = resolveValidateAndFix(options);
  const stages: PipelineStage[] = [...PIPELINE_STAGES];
  const stubStages: PipelineStage[] = [];
  let currentStage: PipelineStage = 'intake';
  let plan: AppPlan | undefined;
  let extraction: FeatureExtraction | undefined;
  let tree: GeneratedTree | undefined;
  let validation: ValidationReport | undefined;
  let fixLoop: FixLoopReport | undefined;

  try {
    const prompt = request.prompt.trim();
    if (prompt === '') {
      throw new PipelineStageError('intake', 'Prompt is empty.');
    }
    if (request.outDir.trim() === '') {
      currentStage = 'package';
      throw new PipelineStageError('package', 'Output directory is empty.');
    }

    // Fail fast on outDir conflicts / unsafe destinations before expensive stages.
    currentStage = 'package';
    await assertOutDirReady(request.outDir, options.overwrite === true, options.outDir);

    currentStage = 'intake';
    const intake = await intakeFromPrompt(prompt, {
      extractor: resolveFeatureExtractor(options),
    });
    extraction = intake.extraction;

    currentStage = 'plan';
    try {
      plan = await planApp(intake.spec, {
        ...(options.llm !== undefined ? { llm: options.llm } : {}),
        ...(options.signal !== undefined ? { signal: options.signal } : {}),
      });
      plan = { ...plan, templateId: extraction.templateId };
    } catch (error) {
      throw wrapStageError('plan', error);
    }

    currentStage = 'generate';
    try {
      const generateOpts = options.generate ?? {};
      const templateId = generateOpts.templateId ?? plan.templateId;
      const templateRoot =
        generateOpts.templateRoot ?? tryResolveDefaultTemplateRoot() ?? undefined;
      tree = await generate(plan, {
        ...generateOpts,
        ...(templateRoot !== undefined ? { templateRoot } : {}),
        ...(templateId !== undefined ? { templateId } : {}),
      });
    } catch (error) {
      throw wrapStageError('generate', error);
    }
    if (tree.meta.generator === STUB_GENERATOR_ID) {
      stubStages.push('generate');
    }
    const warnings = [...(tree.meta.warnings ?? [])];
    const generator = tree.meta.generator;

    currentStage = 'validate';
    if (validateAndFix) {
      try {
        const fixed = await validateAndFixTree(tree, {
          ...(validateAndFix.maxIterations !== undefined
            ? { maxIterations: validateAndFix.maxIterations }
            : {}),
          ...(validateAndFix.fixer !== undefined ? { fixer: validateAndFix.fixer } : {}),
          ...(validateAndFix.escalate !== undefined ? { escalate: validateAndFix.escalate } : {}),
          ...(validateAndFix.escalateFixer !== undefined
            ? { escalateFixer: validateAndFix.escalateFixer }
            : {}),
          validate: {
            ...pickProjectValidateOptions(options.validate),
            ...(validateAndFix.validate ?? {}),
          },
          plan,
          ...(options.validate?.tempRoot !== undefined
            ? { tempRoot: options.validate.tempRoot }
            : {}),
        });
        fixLoop = fixed.fixLoop;
        validation = fixLoop.iterations[fixLoop.iterations.length - 1]?.validation;

        if (!fixed.ok || fixed.tree === undefined) {
          const failed = validation?.steps.find((step) => step.status === 'failed');
          const detail = failed
            ? `step "${failed.id}" exited ${failed.exitCode ?? 'null'}${failed.error ? ` (${failed.error})` : ''}`
            : 'one or more steps failed';
          return {
            status: 'failed',
            message: `Validation failed: ${detail}.`,
            stages,
            stubStages,
            plan,
            ...(extraction !== undefined ? { extraction } : {}),
            ...(validation !== undefined ? { validation } : {}),
            fixLoop,
            generator,
            ...(warnings.length > 0 ? { warnings } : {}),
            error: { stage: 'validate', message: `Validation failed: ${detail}.` },
          };
        }

        tree = fixed.tree;
      } catch (error) {
        throw wrapStageError('validate', error);
      }
    } else {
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
          ...(extraction !== undefined ? { extraction } : {}),
          validation,
          generator,
          ...(warnings.length > 0 ? { warnings } : {}),
          error: { stage: 'validate', message: `Validation failed: ${detail}.` },
        };
      }
    }

    currentStage = 'package';
    try {
      await writePackagedTree(tree, request.outDir, options.overwrite === true, options.outDir);
    } catch (error) {
      throw wrapStageError('package', error);
    }

    if (stubStages.length > 0) {
      const stubReason =
        warnings[0] ?? 'Generation used the stub fallback instead of a starter template.';
      return {
        status: 'stub',
        message: `Pipeline completed with stub stages: ${stubReason}`,
        stages,
        stubStages,
        outDir: request.outDir,
        plan,
        ...(extraction !== undefined ? { extraction } : {}),
        ...(validation !== undefined ? { validation } : {}),
        ...(fixLoop !== undefined ? { fixLoop } : {}),
        generator,
        warnings,
      };
    }

    return {
      status: 'ok',
      message: 'Pipeline completed successfully.',
      stages,
      stubStages,
      outDir: request.outDir,
      plan,
      ...(extraction !== undefined ? { extraction } : {}),
      ...(validation !== undefined ? { validation } : {}),
      ...(fixLoop !== undefined ? { fixLoop } : {}),
      generator,
      ...(warnings.length > 0 ? { warnings } : {}),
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
      ...(extraction !== undefined ? { extraction } : {}),
      ...(validation !== undefined ? { validation } : {}),
      ...(fixLoop !== undefined ? { fixLoop } : {}),
      ...(tree !== undefined
        ? {
            generator: tree.meta.generator,
            ...(tree.meta.warnings !== undefined && tree.meta.warnings.length > 0
              ? { warnings: tree.meta.warnings }
              : {}),
          }
        : {}),
      error: { stage: stageError.stage, message: stageError.message },
    };
  }
};

function resolveValidateAndFix(options: PipelineOptions): ValidateAndFixOptions | null {
  const value = options.validateAndFix;
  if (value === undefined || value === false) return null;
  if (value === true) return {};
  return value;
}

/** Map temp `ValidateOptions` fields that apply to on-disk project validation. */
function pickProjectValidateOptions(
  options: PipelineOptions['validate'],
): ValidateAndFixOptions['validate'] {
  if (options === undefined) return {};
  return {
    ...(options.steps !== undefined ? { steps: options.steps } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.stopOnFailure !== undefined ? { stopOnFailure: options.stopOnFailure } : {}),
    ...(options.maxLogChars !== undefined ? { maxLogChars: options.maxLogChars } : {}),
  };
}

function resolveFeatureExtractor(options: PipelineOptions) {
  const choice = options.featureExtractor;
  if (choice === undefined || choice === 'rules') {
    return createFeatureExtractor({ mode: 'rules' });
  }
  if (choice === 'llm') {
    // Offline seam unless the CLI injected a concrete FeatureExtractor instance.
    return createFeatureExtractor({ mode: 'llm' });
  }
  return choice;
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
