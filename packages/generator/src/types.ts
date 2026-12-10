/**
 * Generator input is the Planner stage's `AppPlan` from `@aaf/core`; this module
 * only defines the generator's options and output.
 */

export interface GenerateOptions {
  /**
   * Directory containing starter templates (e.g. the repo's `templates/`).
   * When omitted, the generator resolves the monorepo `templates/` folder
   * (works from the repo root and when the CLI runs from `packages/cli`).
   */
  templateRoot?: string;
  /**
   * Template id inside `templateRoot` (e.g. `node-api`, `vite-react`).
   * Defaults to `plan.templateId`, then `node-api`.
   */
  templateId?: string;
  /**
   * Force the deterministic stub tree even when a known template id is available.
   */
  forceStub?: boolean;
  /**
   * When generating `vite-react`, set true if a `node-api` tree is also emitted
   * (API companion). Enables relative `/api` + Vite proxy by default.
   * Vite-only runs leave this unset → mock store by default.
   */
  apiCompanion?: boolean;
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
  /** Which generator produced the tree (`template` or `stub`). */
  generator: string;
  /** Project slug (`plan.app.slug`), usable as the output directory name. */
  slug: string;
  /** Template id used or requested. */
  templateId?: string;
  /**
   * Human-readable notices (e.g. why generation fell back to the stub).
   * Empty / omitted for a normal template run.
   */
  warnings?: string[];
}
