import { normalizeSpec, SPEC_LIMITS, type AppSpec } from '@aaf/core';

import { PipelineStageError } from './errors.js';
import {
  createFeatureExtractor,
  type FeatureExtraction,
  type FeatureExtractor,
} from './features/index.js';

export interface IntakeOptions {
  /** Override the default rules extractor (or pass an LLM-seam instance). */
  extractor?: FeatureExtractor;
}

export interface IntakeResult {
  spec: AppSpec;
  extraction: FeatureExtraction;
}

/**
 * Spec Intake: natural-language prompt → canonical `AppSpec` + extraction metadata.
 * Heuristic feature extraction only (no LLM / network by default).
 * Unknown prompts keep core-only features (empty list); never throws from extraction.
 */
export async function intakeFromPrompt(
  prompt: string,
  options: IntakeOptions = {},
): Promise<IntakeResult> {
  const description = prompt.trim();
  if (description === '') {
    throw new PipelineStageError('intake', 'Prompt is empty.');
  }
  if (description.length > SPEC_LIMITS.descriptionMax) {
    throw new PipelineStageError(
      'intake',
      `Prompt must be at most ${SPEC_LIMITS.descriptionMax} characters.`,
    );
  }

  const extractor = options.extractor ?? createFeatureExtractor();
  const extraction = await extractor.extract(description);
  const name = deriveName(description);

  try {
    const spec = normalizeSpec({
      name,
      description,
      features: extraction.features,
      api: extraction.api,
      ui: extraction.ui,
      ...(Object.keys(extraction.constraints).length > 0
        ? { constraints: extraction.constraints }
        : {}),
    });
    return { spec, extraction };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new PipelineStageError('intake', message, { cause: error });
  }
}

/** First sentence / line, truncated to the name limit. */
function deriveName(description: string): string {
  const firstChunk = description.split(/[\n.!?]/, 1)[0]?.trim() || description;
  const clipped = firstChunk.slice(0, SPEC_LIMITS.nameMax).trim();
  return clipped === '' ? 'App' : clipped;
}
