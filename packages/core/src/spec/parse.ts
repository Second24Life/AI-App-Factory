import { appSpecInputSchema } from './schema.js';
import { SpecValidationError, toSpecIssues } from './errors.js';
import { slugify } from './slug.js';
import type { AppSpec, Feature, FeatureInput, ParseSpecResult } from './types.js';

const DEFAULT_APP_SLUG = 'app';

/**
 * Validate unknown intake input and normalize it into a canonical `AppSpec`.
 * Never throws for invalid input — inspect `result.ok`.
 */
export function parseSpec(input: unknown): ParseSpecResult {
  const parsed = appSpecInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, issues: toSpecIssues(parsed.error) };
  }

  const data = parsed.data;
  const spec: AppSpec = {
    name: data.name,
    slug: data.slug ?? (slugify(data.name) || DEFAULT_APP_SLUG),
    description: data.description,
    features: normalizeFeatures(data.features ?? []),
    constraints: data.constraints ?? {},
    ui: data.ui ?? false,
    api: data.api ?? true,
  };
  return { ok: true, spec };
}

/**
 * Like `parseSpec`, but returns the `AppSpec` directly and throws
 * `SpecValidationError` (listing every issue) on invalid input.
 * Idempotent: an `AppSpec` is itself valid input and normalizes to an equal value.
 */
export function normalizeSpec(input: unknown): AppSpec {
  const result = parseSpec(input);
  if (!result.ok) throw new SpecValidationError(result.issues);
  return result.spec;
}

type ParsedFeature = Exclude<FeatureInput, string>;

function normalizeFeatures(items: readonly ParsedFeature[]): Feature[] {
  // Reserve explicit ids first so generated ids never collide with them.
  const usedIds = new Set(items.flatMap((item) => (item.id === undefined ? [] : [item.id])));

  return items.map((item, index) => {
    const id = item.id ?? uniqueId(slugify(item.title) || `feature-${index + 1}`, usedIds);
    const feature: Feature = { id, title: item.title, priority: item.priority ?? 'must' };
    if (item.description !== undefined) feature.description = item.description;
    return feature;
  });
}

function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}
