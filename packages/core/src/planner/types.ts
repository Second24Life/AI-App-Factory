/**
 * `AppPlan` — output of the Planner stage, input to Code Generation.
 *
 * A plan is a pure data description of the app to build: which stack to use, which
 * modules / entities / routes exist, and which files the generator is expected to emit.
 * It carries no file contents; the generator decides how each manifest entry is rendered.
 */

/** Bumped when the plan shape changes incompatibly. */
export const APP_PLAN_VERSION = 1;

/** How the plan was produced. */
export type PlanSource = 'heuristic' | 'llm-assisted';

/** Resolved stack choices (spec constraints filled in with factory defaults). */
export interface PlanStack {
  language: string;
  runtime: string;
  packageManager: string;
  /** HTTP framework; `null` when the spec has `api: false`. */
  httpFramework: string | null;
  /** UI framework; `null` when the spec has `ui: false`. */
  uiFramework: string | null;
  /** Persistence; `memory` means an in-process store. */
  database: string;
}

export type PlanFieldType = 'id' | 'string' | 'text' | 'number' | 'boolean' | 'date';

export interface PlanField {
  /** camelCase field name. */
  name: string;
  type: PlanFieldType;
  required: boolean;
}

/**
 * Child → parent link (MVP: `belongs-to` only).
 * Implies a one-to-many from the parent side. Omitted on plans without relations.
 */
export type PlanRelationKind = 'belongs-to';

/** What happens to child rows when the parent is deleted. */
export type PlanOnDelete = 'cascade' | 'restrict';

export interface PlanRelation {
  kind: PlanRelationKind;
  /** FK field on this (child) entity, e.g. `postId`. */
  field: string;
  /** Parent entity PascalCase name, e.g. `Post` or `User`. */
  target: string;
  /** Parent-delete behaviour. Default in catalog: `cascade`. */
  onDelete: PlanOnDelete;
}

/** A persisted domain object, e.g. `Todo`. */
export interface PlanEntity {
  /** PascalCase singular type name, unique within the plan. */
  name: string;
  /** kebab-case plural used for URLs and table / collection names. */
  plural: string;
  fields: PlanField[];
  /**
   * Optional belongs-to relations (backward compatible when omitted / empty).
   * FK fields named in `relations[].field` must also appear in `fields`.
   */
  relations?: PlanRelation[];
}

/**
 * - `core`: always present; app entry, health check, shared setup.
 * - `auth`: account / session handling around the `User` entity.
 * - `crud`: list/create/read/update/delete for one entity.
 * - `feature`: anything the planner could not classify; generator emits a stub.
 */
export type PlanModuleKind = 'core' | 'auth' | 'crud' | 'feature';

/** A cohesive slice of the app, usually derived from one spec feature. */
export interface PlanModule {
  /** kebab-case id, unique within the plan. */
  id: string;
  title: string;
  kind: PlanModuleKind;
  /** Spec feature ids this module implements (empty for the `core` module). */
  featureIds: string[];
  /** Names of `PlanEntity` items this module works with (may be shared across modules). */
  entities: string[];
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** An HTTP endpoint (`kind: 'api'`) or a UI page (`kind: 'page'`, `method: 'GET'`). */
export interface PlanRoute {
  kind: 'api' | 'page';
  method: HttpMethod;
  /** Express/Hono-style path, e.g. `/api/todos/:id`. */
  path: string;
  /** Owning `PlanModule.id`. */
  module: string;
  /** Entity this route operates on, if any. */
  entity?: string;
  summary: string;
}

export type PlanFileKind = 'config' | 'source' | 'test' | 'doc';

/** One entry of the file manifest the generator must produce. */
export interface PlanFile {
  /** POSIX path relative to the generated project root. Unique within the plan. */
  path: string;
  kind: PlanFileKind;
  /** Owning `PlanModule.id`, when the file belongs to a module. */
  module?: string;
  /** What the file is for (hint for templates / LLM fills). */
  purpose: string;
}

export interface AppPlan {
  version: typeof APP_PLAN_VERSION;
  source: PlanSource;
  app: {
    name: string;
    slug: string;
    description: string;
  };
  stack: PlanStack;
  modules: PlanModule[];
  entities: PlanEntity[];
  routes: PlanRoute[];
  /** Sorted by `path`. */
  files: PlanFile[];
  /** Non-fatal planner remarks (e.g. ignored LLM output). */
  warnings: string[];
  /**
   * Preferred starter template id from intake (`node-api` | `vite-react`).
   * Optional for backward compatibility with hand-built plans.
   */
  templateId?: string;
}
