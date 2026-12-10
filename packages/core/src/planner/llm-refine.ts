import { z } from 'zod';

import type { AppSpec } from '../spec/types.js';
import type { LlmPort } from './llm-port.js';
import type { AppPlan, PlanEntity, PlanField } from './types.js';

const FIELD_TYPES = ['id', 'string', 'text', 'number', 'boolean', 'date'] as const;

/** Shape the model must return. Kept small so it maps to structured-output modes. */
export const entityFieldsResponseSchema = z.object({
  entities: z
    .array(
      z.object({
        name: z.string(),
        fields: z
          .array(
            z.object({
              name: z.string().regex(/^[a-z][A-Za-z0-9]*$/),
              type: z.enum(FIELD_TYPES),
              required: z.boolean(),
            }),
          )
          .min(1)
          .max(50),
      }),
    )
    .max(100),
});

const SYSTEM_PROMPT =
  'You design data models for small web apps. Reply with one JSON object only, no prose.';

export function buildEntityFieldsPrompt(spec: AppSpec, plan: AppPlan): string {
  return [
    `App: ${spec.name}`,
    `Description: ${spec.description}`,
    `Features: ${JSON.stringify(spec.features.map((f) => f.title))}`,
    `Entities: ${JSON.stringify(plan.entities.map((e) => e.name))}`,
    '',
    'For each entity, propose its fields. Use camelCase names and types from:',
    FIELD_TYPES.join(', '),
    'Respond as {"entities":[{"name":"<Entity>","fields":[{"name":"id","type":"id","required":true}]}]}.',
  ].join('\n');
}

/**
 * Ask the model for entity fields and merge them into a heuristic plan.
 * Never throws: provider errors or invalid output leave the plan unchanged and add a warning.
 * Only fields of entities already in the plan are replaced; structure stays heuristic.
 */
export async function refineEntityFields(
  plan: AppPlan,
  spec: AppSpec,
  llm: LlmPort,
  signal?: AbortSignal,
): Promise<AppPlan> {
  if (plan.entities.length === 0) return plan;

  let raw: string;
  try {
    const request = {
      system: SYSTEM_PROMPT,
      prompt: buildEntityFieldsPrompt(spec, plan),
      responseFormat: 'json' as const,
      ...(signal ? { signal } : {}),
    };
    raw = (await llm.complete(request)).text;
  } catch (error) {
    if (signal?.aborted) throw error;
    return withWarning(
      plan,
      `${llm.name}: request failed (${errorMessage(error)}); kept heuristic fields`,
    );
  }

  const parsed = entityFieldsResponseSchema.safeParse(safeJson(raw));
  if (!parsed.success) {
    return withWarning(
      plan,
      `${llm.name}: response did not match the expected JSON shape; kept heuristic fields`,
    );
  }

  const suggested = new Map(parsed.data.entities.map((e) => [e.name, e.fields]));
  const warnings = [...plan.warnings];
  for (const name of suggested.keys()) {
    if (!plan.entities.some((e) => e.name === name))
      warnings.push(`${llm.name}: ignored fields for unknown entity "${name}"`);
  }
  const entities = plan.entities.map((entity): PlanEntity => {
    const fields = suggested.get(entity.name);
    return fields ? { ...entity, fields: withIdField(dedupeFields(fields)) } : entity;
  });
  return { ...plan, source: 'llm-assisted', entities, warnings };
}

function withIdField(fields: PlanField[]): PlanField[] {
  if (fields.some((f) => f.type === 'id')) return fields;
  return [{ name: 'id', type: 'id', required: true }, ...fields.filter((f) => f.name !== 'id')];
}

function dedupeFields(fields: PlanField[]): PlanField[] {
  const seen = new Set<string>();
  return fields.filter((f) => !seen.has(f.name) && seen.add(f.name));
}

function withWarning(plan: AppPlan, warning: string): AppPlan {
  return { ...plan, warnings: [...plan.warnings, warning] };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
