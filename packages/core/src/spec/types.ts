import type { z } from 'zod';

import type { constraintsInputSchema, FEATURE_PRIORITIES } from './schema.js';

export type FeaturePriority = (typeof FEATURE_PRIORITIES)[number];

/** Stack hints (language, runtime, frameworks, database, …). */
export type StackConstraints = z.output<typeof constraintsInputSchema>;

/** A feature as accepted at intake: a bare title, or an object. */
export type FeatureInput =
  | string
  | {
      /** Optional explicit kebab-case id; generated from the title when omitted. */
      id?: string | undefined;
      title: string;
      description?: string | undefined;
      /** Defaults to `must`. */
      priority?: FeaturePriority | undefined;
    };

/** Loose intake shape accepted by `parseSpec` / `normalizeSpec`. */
export interface AppSpecInput {
  name: string;
  /** Defaults to a kebab-case form of `name` (or `app`). */
  slug?: string | undefined;
  description: string;
  features?: FeatureInput[] | undefined;
  constraints?: StackConstraints | undefined;
  /** Defaults to `false`. */
  ui?: boolean | undefined;
  /** Defaults to `true`. */
  api?: boolean | undefined;
}

export interface Feature {
  /** Stable kebab-case id, unique within the spec. */
  id: string;
  title: string;
  description?: string;
  priority: FeaturePriority;
}

/** Canonical, validated spec consumed by the planner and later stages. */
export interface AppSpec {
  name: string;
  /** Kebab-case identifier usable as a package / directory name. */
  slug: string;
  description: string;
  features: Feature[];
  constraints: StackConstraints;
  /** Generate a web UI. Defaults to `false`. */
  ui: boolean;
  /** Generate an HTTP API. Defaults to `true`. */
  api: boolean;
}

export interface SpecIssue {
  /** Human-readable location, e.g. `features[2].title`; `(root)` for the whole input. */
  path: string;
  message: string;
}

export type ParseSpecResult = { ok: true; spec: AppSpec } | { ok: false; issues: SpecIssue[] };
