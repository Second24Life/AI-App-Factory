import { normalizeSpec, SPEC_LIMITS, type AppSpec } from '@aaf/core';

import { PipelineStageError } from './errors.js';

/**
 * Spec Intake: natural-language prompt → canonical `AppSpec`.
 * Heuristic only (no LLM / network). Features are left empty; the planner adds a core module.
 */
export function intakeFromPrompt(prompt: string): AppSpec {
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

  const name = deriveName(description);
  try {
    return normalizeSpec({
      name,
      description,
      api: true,
      ui: false,
    });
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
