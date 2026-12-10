export { parseSpec, normalizeSpec } from './spec/parse.js';
export { SpecValidationError, formatSpecIssues } from './spec/errors.js';
export { slugify } from './spec/slug.js';
export {
  appSpecInputSchema,
  constraintsInputSchema,
  featureInputSchema,
  featurePrioritySchema,
  FEATURE_PRIORITIES,
  SLUG_PATTERN,
  SPEC_LIMITS,
} from './spec/schema.js';
export type {
  AppSpec,
  AppSpecInput,
  Feature,
  FeatureInput,
  FeaturePriority,
  ParseSpecResult,
  SpecIssue,
  StackConstraints,
} from './spec/types.js';
export * from './planner/index.js';
