/**
 * Generator input is the Planner stage's `AppPlan` from `@aaf/core`; this module
 * only defines the generator's options and output.
 */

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
  /** Project slug (`plan.app.slug`), usable as the output directory name. */
  slug: string;
  /** Template id used, when one was requested. */
  templateId?: string;
}
