/**
 * Documented keyword / rule catalog for deterministic intake feature extraction.
 *
 * Matching is case-insensitive. Patterns cover English and Russian (users often
 * write prompts in Russian). Feature `id` / `title` values are English so the
 * existing planner heuristics (`auth`, CRUD noun extraction, …) keep working —
 * Cyrillic titles would slugify to empty ids.
 *
 * **JS `\b` is ASCII-only** — Cyrillic stems use Unicode letter boundaries:
 * `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])` with the `u` flag (see `uWord`).
 *
 * Capability rules (`api` / `ui` / `database`) set flags or constraints only —
 * they are **not** pushed into `AppSpec.features` (otherwise the planner invents
 * fake entities like `RestApi` / `FrontendUi`).
 *
 * Unknown prompts match nothing → core-only fallback (empty features).
 *
 * **RU case hints** (`ruCase` on patterns) drive coordinated-list negation after
 * «без» / «нет»: after a comma, only **genitive** forms stay in the negated
 * span; **nominative** ends the scope (see `matchesUnnegated`).
 *
 * **Relations** — see `CATALOG_RELATIONS` (re-export of core `DEFAULT_ENTITY_RELATIONS`).
 * Obvious belongs-to pairs (Comment→Post, ownership→User when auth) are inferred
 * from that map when both ends survived negation; never ad-hoc ifs in extractors.
 */

import {
  DEFAULT_ENTITY_RELATIONS,
  inferEntityRelations,
  type DefaultEntityRelation,
  type InferredRelation,
} from '@aaf/core';

/** Starter templates under `templates/` that intake may choose. */
export const TEMPLATE_IDS = ['node-api', 'vite-react'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/**
 * Bound `stem` as a whole Unicode word. Use instead of `\b` for Cyrillic.
 * `stem` may include alternation / optional groups; do not pass user input.
 */
export function uWord(stem: string): RegExp {
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${stem})(?![\\p{L}\\p{N}])`, 'iu');
}

/** RU morphological case of a catalog match (for «без»/«нет» list continuation). */
export type RuMorphCase = 'genitive' | 'nominative' | 'any';

/**
 * A catalog matcher. Plain `RegExp` ≡ `{ re, ruCase: 'any' }` (EN / stems).
 * Split RU nominative vs genitive forms when coordinated-list negation matters.
 */
export type CatalogPattern = RegExp | { re: RegExp; ruCase: RuMorphCase };

export function patternRe(pattern: CatalogPattern): RegExp {
  return pattern instanceof RegExp ? pattern : pattern.re;
}

export function patternRuCase(pattern: CatalogPattern): RuMorphCase {
  return pattern instanceof RegExp ? 'any' : pattern.ruCase;
}

/** How a matched capability rule affects the intake result. */
export type CapabilityEffect =
  /** Emit an `AppSpec` feature (planner module). */
  | 'spec-feature'
  /** Set `api: true` only — do not emit a feature. */
  | 'api-flag'
  /** Set `ui: true` only — do not emit a feature. */
  | 'ui-flag'
  /** Set `constraints.database` only — do not emit a feature. */
  | 'database';

/** A named capability detected from free text. */
export interface FeatureRule {
  /** Stable catalog id (documentation / tests). */
  id: string;
  /**
   * English title when `effect` is `spec-feature`.
   * Capability ids such as `file-upload` / `search` are listed in the planner
   * `NEVER_ENTITY_FEATURE_IDS` set so they stay plain `feature` modules.
   */
  title: string;
  /** Emitted `AppSpec.features[].id` when `effect` is `spec-feature` (defaults to `id`). */
  specId?: string;
  description?: string;
  effect: CapabilityEffect;
  /** RU + EN keyword / phrase matchers (optional `ruCase` for list negation). */
  patterns: readonly CatalogPattern[];
}

/**
 * Obvious domain nouns → CRUD feature the heuristic planner can turn into an entity.
 * Prefer specific nouns over the generic `database` rule when both match.
 */
export interface EntityRule {
  /** PascalCase singular name (e.g. `Todo`). */
  name: string;
  featureId: string;
  featureTitle: string;
  patterns: readonly CatalogPattern[];
}

/**
 * Capability catalog (order is stable for deterministic output).
 *
 * | id | Effect | Examples (EN / RU) |
 * |----|--------|-------------------|
 * | auth | spec-feature | login, signup / вход, регистрация |
 * | rest-api | api-flag | rest api, endpoints / эндпоинт, апи |
 * | frontend-ui | ui-flag | react, frontend / интерфейс, сайт |
 * | file-upload | spec-feature (`file-upload`) | file upload / загрузка файлов |
 * | search | spec-feature | search / поиск, фильтр |
 * | database | database constraint | postgres, sqlite / база данных |
 */
export const FEATURE_RULES: readonly FeatureRule[] = [
  {
    id: 'auth',
    title: 'User login',
    description: 'Authentication and account / session handling',
    effect: 'spec-feature',
    patterns: [
      /\bauth(?:entication|oriz(?:ation|e))?\b/i,
      /\blog\s*-?\s*(?:in|out)\b/i,
      /\bsign\s*-?\s*(?:in|up)\b/i,
      /\bregister(?:ation)?\b/i,
      // Login-context "accounts" only — bare "accounts" matches "bank accounts".
      /\buser\s+accounts?\b/i,
      /\bsign\s*-?\s*up\s+for\s+(?:an\s+)?accounts?\b/i,
      /\bcreate\s+(?:an\s+)?accounts?\b/i,
      /авторизац/i,
      /аутентификац/i,
      uWord('вход(?:е|а|у|ом)?'),
      /регистрац/i,
      /аккаунт/i,
      /учётн\S*\s+запис/i,
      /учетн\S*\s+запис/i,
      /личн\S*\s+кабинет/i,
    ],
  },
  {
    id: 'rest-api',
    title: 'REST API',
    description: 'HTTP / REST API surface',
    effect: 'api-flag',
    patterns: [
      /\brest(?:ful)?(?:\s+api)?\b/i,
      /\bapi\b/i,
      /\bend-?points?\b/i,
      /\bhttp\b/i,
      /\bbackend\b/i,
      /эндпоинт/i,
      /ендпоинт/i,
      // Bound «апи» — otherwise matches inside «капитальный».
      uWord('апи'),
      /бэкенд/i,
      /бекенд/i,
      // Avoid bare «сервер» / «сервис» — too broad for intake.
      /rest[\s-]*сервер/i,
      /http[\s-]*сервер/i,
    ],
  },
  {
    id: 'frontend-ui',
    title: 'Frontend UI',
    description: 'Web user interface / SPA',
    effect: 'ui-flag',
    patterns: [
      /\bui\b/i,
      /\bux\b/i,
      /\bfrontend\b/i,
      /\bfront-?end\b/i,
      /\bspa\b/i,
      /\breact\b/i,
      /\bvite\b/i,
      /\bweb\s*app(?:lication)?\b/i,
      /\bdashboard\b/i,
      /интерфейс/i,
      /фронтенд/i,
      /фронт-?енд/i,
      /веб[\s-]*приложен/i,
      uWord('сайт(?:а|у|е|ом|ы|ов)?'),
      /страниц/i,
      /дашборд/i,
    ],
  },
  {
    id: 'file-upload',
    title: 'File upload',
    description: 'Upload and store user files',
    effect: 'spec-feature',
    patterns: [
      /\bfile\s*uploads?\b/i,
      /\buploads?\b/i,
      /\bmultipart\b/i,
      // `\w` is ASCII-only — use `\S*` so Cyrillic inflections match (загрузкой файлов).
      { re: /загрузк\S*\s+файл/i, ruCase: 'genitive' },
      { re: /загруз\S*\s+файл/i, ruCase: 'any' },
      { re: /файл\S*\s+загруз/i, ruCase: 'any' },
    ],
  },
  {
    id: 'search',
    title: 'Search',
    description: 'Search or filter content',
    effect: 'spec-feature',
    patterns: [
      /\bsearch(?:ing|able)?\b/i,
      /\bfilter(?:ing|s)?\b/i,
      /\bfull[\s-]?text\b/i,
      // Split RU cases so «без …, поиска» stays negated but «…, поиск» does not.
      { re: uWord('поиска'), ruCase: 'genitive' },
      { re: uWord('поисков'), ruCase: 'genitive' },
      { re: uWord('поиск'), ruCase: 'nominative' },
      { re: uWord('поиск(?:ом|у|е)'), ruCase: 'any' },
      /искать/i,
      /фильтр/i,
    ],
  },
  {
    id: 'database',
    title: 'Database',
    description: 'Persistent storage / CRUD data layer',
    effect: 'database',
    patterns: [
      /\bdatabases?\b/i,
      /\bdb\b/i,
      /\bcrud\b/i,
      /\bsqlite\b/i,
      /\bpostgres(?:ql)?\b/i,
      /\bmongo(?:db)?\b/i,
      /\bpersist(?:ence|ent)?\b/i,
      /база\s+данных/i,
      uWord('бд'),
      /хранилищ/i,
      /сущност/i,
    ],
  },
];

/** Entity noun rules (checked independently of FEATURE_RULES). */
export const ENTITY_RULES: readonly EntityRule[] = [
  {
    name: 'Todo',
    featureId: 'manage-todos',
    featureTitle: 'Manage todos',
    patterns: [/\btodos?\b/i, /туду/i, /список\s+дел/i],
  },
  {
    name: 'Task',
    featureId: 'manage-tasks',
    featureTitle: 'Manage tasks',
    // Avoid bare «задач» — «решает задачу» is "solves the problem", not a task list.
    patterns: [
      /\btasks?\b/i,
      // «список» / «списком» / «списке» …
      /списк\S*\s+задач/i,
      /учёт\S*\s+задач/i,
      /учет\S*\s+задач/i,
      uWord('задачи'),
    ],
  },
  {
    name: 'Note',
    featureId: 'manage-notes',
    featureTitle: 'Manage notes',
    patterns: [
      /\bnotes?\b/i,
      { re: /(?<![\p{L}\p{N}])заметок(?![\p{L}\p{N}])/iu, ruCase: 'genitive' },
      { re: /(?<![\p{L}\p{N}])заметк(?:а|и)(?![\p{L}\p{N}])/iu, ruCase: 'nominative' },
      { re: /(?<![\p{L}\p{N}])заметк(?:у|ой|е|ам|ами|ах)(?![\p{L}\p{N}])/iu, ruCase: 'any' },
    ],
  },
  {
    name: 'Post',
    featureId: 'manage-posts',
    featureTitle: 'Manage posts',
    // Note: bare «блог» / "blog" still implies Post even when «постов» is negated
    // (e.g. «Блог без постов»). Documented T010 choice — negation applies per match.
    patterns: [
      /\bposts?\b/i,
      /\bblogs?\b/i,
      uWord('блог(?:а|у|е|ом|и|ов)?'),
      { re: uWord('пост(?:ов|а)'), ruCase: 'genitive' },
      { re: uWord('пост(?:ы)?'), ruCase: 'nominative' },
      { re: uWord('пост(?:ам|ами|ах|у|е|ом)'), ruCase: 'any' },
      { re: uWord('стать(?:ей|ям|ями|ях)'), ruCase: 'any' },
      { re: uWord('стать(?:я|и)'), ruCase: 'nominative' },
      { re: uWord('статью'), ruCase: 'any' },
    ],
  },
  {
    name: 'Comment',
    featureId: 'manage-comments',
    featureTitle: 'Manage comments',
    // Relations: Comment→Post (or Task/Note/Todo) via CATALOG_RELATIONS when both present.
    patterns: [
      /\bcomments?\b/i,
      // EN verb forms — do not use \bcomment\w* (would match "commentary").
      /\bcommenting\b/i,
      /\bcommented\b/i,
      // Nominative: коммент / комментарий / комментарии / комменты
      { re: uWord('коммент(?:арий|арии|ы)?'), ruCase: 'nominative' },
      // Genitive: комментария / комментариев / комментов
      { re: uWord('коммент(?:ария|ариев|ов)'), ruCase: 'genitive' },
      // Other cases + slang singular (коммента / комменту / …)
      {
        re: uWord('коммент(?:арию|арием|ариям|ариями|ариях|ам|ами|ах|а|у|ом|е)'),
        ruCase: 'any',
      },
    ],
  },
  {
    name: 'Product',
    featureId: 'manage-products',
    featureTitle: 'Manage products',
    patterns: [/\bproducts?\b/i, /товар/i, /продукт/i],
  },
  {
    name: 'Book',
    featureId: 'manage-books',
    featureTitle: 'Manage books',
    patterns: [/\bbooks?\b/i, /книг/i],
  },
];

/**
 * Intake-facing name for the default belongs-to map (owned here as the catalog
 * surface; implementation lives in `@aaf/core` so the planner applies the same
 * pairs). Prefer extending this map over adding one-off relation branches.
 */
export const CATALOG_RELATIONS: readonly DefaultEntityRelation[] = DEFAULT_ENTITY_RELATIONS;

export type { DefaultEntityRelation, InferredRelation };

/**
 * Infer relations for entities that survived intake (negated nouns never appear).
 * `hasAuth` should be true when the auth capability matched.
 */
export function inferCatalogRelations(
  entityNames: readonly string[],
  hasAuth: boolean,
): InferredRelation[] {
  const names = hasAuth && !entityNames.includes('User') ? [...entityNames, 'User'] : entityNames;
  return inferEntityRelations(names, { hasAuth, defs: CATALOG_RELATIONS });
}
