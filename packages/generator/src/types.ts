import type { AppSpec } from '@aaf/core';

/**
 * The subset of the spec the generator reads.
 * Kept as a `Pick` so any `AppSpec` (and any plan carrying one) fits.
 */
export type GeneratorSpec = Pick<
  AppSpec,
  'name' | 'slug' | 'description' | 'features' | 'ui' | 'api'
>;

/**
 * Minimal structural contract the generator needs from a plan.
 *
 * `AppPlan` (T002, `@aaf/core`) is expected to satisfy this shape; until it lands,
 * callers can pass `{ spec }` directly. Extra plan fields are ignored by the stub.
 */
export interface GeneratorPlan {
  spec: GeneratorSpec;
}

export interface GenerateOptions {
  /**
   * Directory containing starter templates (e.g. the repo's `templates/`).
   * Hook only: the stub generator does not read from disk.
   */
  templateRoot?: string;
  /** Template id inside `templateRoot` (e.g. `node-api`). Hook only for now. */
  templateId?: string;
}

/**
 * In-memory project tree produced by the generator.
 *
 * Keys of `files` are POSIX-style paths relative to the project root
 * (no leading `/`, no `.` / `..` segments); values are UTF-8 file contents.
 */
export interface GeneratedTree {
  files: Record<string, string>;
  meta: GeneratedTreeMeta;
}

export interface GeneratedTreeMeta {
  /** Which generator produced the tree (`stub` for now). */
  generator: string;
  /** Project slug, usable as the output directory name. */
  slug: string;
  /** Template id used, when one was requested. */
  templateId?: string;
}
