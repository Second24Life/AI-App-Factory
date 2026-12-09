import { z } from 'zod';

/** Limits keep intake payloads bounded before they reach the planner / LLM prompts. */
export const SPEC_LIMITS = {
  nameMax: 100,
  descriptionMax: 10_000,
  featuresMax: 100,
  featureTitleMax: 200,
  featureDescriptionMax: 2_000,
  hintMax: 100,
  notesMax: 20,
  noteMax: 500,
} as const;

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const FEATURE_PRIORITIES = ['must', 'should', 'could'] as const;

const text = (field: string, max: number) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined ? `${field} is required` : `${field} must be a string`,
    })
    .trim()
    .min(1, { error: `${field} must not be empty` })
    .max(max, { error: `${field} must be at most ${max} characters` });

const slug = (field: string) =>
  z
    .string({ error: `${field} must be a string` })
    .regex(SLUG_PATTERN, {
      error: `${field} must be lowercase kebab-case (a-z, 0-9, single dashes)`,
    })
    .max(SPEC_LIMITS.nameMax, {
      error: `${field} must be at most ${SPEC_LIMITS.nameMax} characters`,
    });

export const featurePrioritySchema = z.enum(FEATURE_PRIORITIES, {
  error: `priority must be one of: ${FEATURE_PRIORITIES.join(', ')}`,
});

const featureObjectSchema = z.strictObject(
  {
    id: slug('feature id').optional(),
    title: text('feature title', SPEC_LIMITS.featureTitleMax),
    description: text('feature description', SPEC_LIMITS.featureDescriptionMax).optional(),
    priority: featurePrioritySchema.optional(),
  },
  {
    error: (issue) =>
      issue.code === 'invalid_type'
        ? 'feature must be a string or an object with a "title"'
        : undefined,
  },
);

/**
 * A feature is either a bare title string or an object. Strings are lifted to
 * `{ title }` before validation so object-field errors (e.g. bad `priority`) stay precise.
 */
export const featureInputSchema = z.preprocess(
  (value) => (typeof value === 'string' ? { title: value } : value),
  featureObjectSchema,
);

/** Stack hints. All optional; the planner treats them as preferences, not guarantees. */
export const constraintsInputSchema = z.strictObject({
  language: text('constraints.language', SPEC_LIMITS.hintMax).optional(),
  runtime: text('constraints.runtime', SPEC_LIMITS.hintMax).optional(),
  httpFramework: text('constraints.httpFramework', SPEC_LIMITS.hintMax).optional(),
  uiFramework: text('constraints.uiFramework', SPEC_LIMITS.hintMax).optional(),
  database: text('constraints.database', SPEC_LIMITS.hintMax).optional(),
  packageManager: text('constraints.packageManager', SPEC_LIMITS.hintMax).optional(),
  notes: z
    .array(text('constraints note', SPEC_LIMITS.noteMax))
    .max(SPEC_LIMITS.notesMax, { error: `at most ${SPEC_LIMITS.notesMax} notes are allowed` })
    .optional(),
});

/**
 * Raw intake shape (what CLI / API / LLM extraction hands to `parseSpec`).
 * Unknown keys are rejected so typos surface as errors instead of being silently dropped.
 */
export const appSpecInputSchema = z
  .strictObject(
    {
      name: text('name', SPEC_LIMITS.nameMax),
      slug: slug('slug').optional(),
      description: text('description', SPEC_LIMITS.descriptionMax),
      features: z
        .array(featureInputSchema, { error: 'features must be an array' })
        .max(SPEC_LIMITS.featuresMax, {
          error: `at most ${SPEC_LIMITS.featuresMax} features are allowed`,
        })
        .optional(),
      constraints: constraintsInputSchema.optional(),
      ui: z.boolean({ error: 'ui must be a boolean' }).optional(),
      api: z.boolean({ error: 'api must be a boolean' }).optional(),
    },
    {
      error: (issue) => (issue.code === 'invalid_type' ? 'spec must be a JSON object' : undefined),
    },
  )
  .superRefine((spec, ctx) => {
    const titles = new Map<string, number>();
    const ids = new Map<string, number>();
    spec.features?.forEach((feature, index) => {
      const titleKey = feature.title.toLowerCase();
      const firstTitle = titles.get(titleKey);
      if (firstTitle === undefined) titles.set(titleKey, index);
      else
        ctx.addIssue({
          code: 'custom',
          path: ['features', index],
          message: `duplicate feature "${feature.title}" (same as features[${firstTitle}])`,
        });

      if (feature.id === undefined) return;
      const firstId = ids.get(feature.id);
      if (firstId === undefined) ids.set(feature.id, index);
      else
        ctx.addIssue({
          code: 'custom',
          path: ['features', index, 'id'],
          message: `duplicate feature id "${feature.id}" (same as features[${firstId}])`,
        });
    });
  });
