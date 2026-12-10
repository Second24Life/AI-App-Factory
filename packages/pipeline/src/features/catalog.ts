/**
 * Documented keyword / rule catalog for deterministic intake feature extraction.
 *
 * Matching is case-insensitive. Patterns cover English and Russian (users often
 * write prompts in Russian). Feature `id` / `title` values are English so the
 * existing planner heuristics (`auth`, CRUD noun extraction, …) keep working —
 * Cyrillic titles would slugify to empty ids.
 *
 * Unknown prompts match nothing → core-only fallback (empty features).
 */

/** Starter templates under `templates/` that intake may choose. */
export const TEMPLATE_IDS = ['node-api', 'vite-react'] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

/** A named capability detected from free text. */
export interface FeatureRule {
  /** Stable kebab-case id written into `AppSpec.features[].id`. */
  id: string;
  /** English title the planner already understands. */
  title: string;
  description?: string;
  /** RU + EN keyword / phrase matchers. */
  patterns: readonly RegExp[];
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
  patterns: readonly RegExp[];
}

/**
 * Capability catalog (order is stable for deterministic output).
 *
 * | id | Detects | Examples (EN / RU) |
 * |----|---------|-------------------|
 * | auth | Auth / accounts | login, signup / вход, регистрация |
 * | rest-api | HTTP / REST API | rest api, endpoints / эндпоинт, апи |
 * | frontend-ui | Web UI / SPA | react, frontend / интерфейс, фронтенд |
 * | file-upload | Uploads | file upload / загрузка файлов |
 * | search | Search / filter | search / поиск, фильтр |
 * | database | Persistence (generic) | database, crud / база данных |
 */
export const FEATURE_RULES: readonly FeatureRule[] = [
  {
    id: 'auth',
    title: 'User login',
    description: 'Authentication and account / session handling',
    patterns: [
      /\bauth(?:entication|oriz(?:ation|e))?\b/i,
      /\blog\s*-?\s*(?:in|out)\b/i,
      /\bsign\s*-?\s*(?:in|up)\b/i,
      /\bregister(?:ation)?\b/i,
      /\baccounts?\b/i,
      /авторизац/i,
      /аутентификац/i,
      /\bвход(?:е|а|у)?\b/i,
      /регистрац/i,
      /аккаунт/i,
      /учётн\S*\s+запис/i,
      /учетн\S*\s+запис/i,
    ],
  },
  {
    id: 'rest-api',
    title: 'REST API',
    description: 'HTTP / REST API surface',
    patterns: [
      /\brest(?:ful)?(?:\s+api)?\b/i,
      /\bapi\b/i,
      /\bend-?points?\b/i,
      /\bhttp\b/i,
      /\bbackend\b/i,
      /сервер/i,
      /эндпоинт/i,
      /ендпоинт/i,
      /апи/i,
      /бэкенд/i,
      /бекенд/i,
    ],
  },
  {
    id: 'frontend-ui',
    title: 'Frontend UI',
    description: 'Web user interface / SPA',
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
      /\bpages?\b/i,
      /интерфейс/i,
      /фронтенд/i,
      /фронт-?енд/i,
      /веб[\s-]*приложен/i,
      /сайт/i,
      /страниц/i,
      /дашборд/i,
    ],
  },
  {
    id: 'file-upload',
    title: 'File upload',
    description: 'Upload and store user files',
    patterns: [
      /\bfile\s*uploads?\b/i,
      /\buploads?\b/i,
      /\bmultipart\b/i,
      // `\w` is ASCII-only — use `\S*` so Cyrillic inflections match (загрузкой файлов).
      /загрузк\S*\s+файл/i,
      /загруз\S*\s+файл/i,
      /файл\S*\s+загруз/i,
    ],
  },
  {
    id: 'search',
    title: 'Search',
    description: 'Search or filter content',
    patterns: [
      /\bsearch(?:ing|able)?\b/i,
      /\bfilter(?:ing|s)?\b/i,
      /\bfull[\s-]?text\b/i,
      /поиск/i,
      /искать/i,
      /фильтр/i,
    ],
  },
  {
    id: 'database',
    title: 'Database',
    description: 'Persistent storage / CRUD data layer',
    patterns: [
      /\bdatabases?\b/i,
      /\bdb\b/i,
      /\bcrud\b/i,
      /\bsqlite\b/i,
      /\bpostgres(?:ql)?\b/i,
      /\bmongo(?:db)?\b/i,
      /\bpersist(?:ence|ent)?\b/i,
      /база\s+данных/i,
      /(?:^|[^а-яёa-z0-9])бд(?:[^а-яёa-z0-9]|$)/i,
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
    patterns: [/\btasks?\b/i, /задач/i],
  },
  {
    name: 'Note',
    featureId: 'manage-notes',
    featureTitle: 'Manage notes',
    patterns: [/\bnotes?\b/i, /заметк/i],
  },
  {
    name: 'Post',
    featureId: 'manage-posts',
    featureTitle: 'Manage posts',
    patterns: [/\bposts?\b/i, /\bblog\b/i, /стать/i, /\bпост(?:ы|ов|ам|ами|ах)?\b/i],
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
