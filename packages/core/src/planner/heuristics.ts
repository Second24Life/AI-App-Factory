import type { AppSpec, Feature } from '../spec/types.js';
import { pascalCase, pluralize, singularize } from './naming.js';
import { attachEntityRelations } from './relations.js';
import {
  APP_PLAN_VERSION,
  type AppPlan,
  type PlanEntity,
  type PlanFile,
  type PlanModule,
  type PlanRoute,
  type PlanStack,
} from './types.js';

/** Factory defaults applied where the spec gives no stack constraint. */
export const DEFAULT_STACK = {
  language: 'typescript',
  runtime: 'node',
  packageManager: 'npm',
  httpFramework: 'hono',
  uiFramework: 'react',
  database: 'memory',
} as const;

export const CORE_MODULE_ID = 'core';

const AUTH_WORDS = new Set([
  'auth',
  'authentication',
  'login',
  'logout',
  'signin',
  'signup',
  'register',
  'registration',
  'account',
  'accounts',
]);
/**
 * Capability feature ids that must never become CRUD entities / modules.
 * Keep in sync with pipeline catalog `spec-feature` ids that are not domain nouns
 * (`file-upload`, `search`). Auth is handled separately via `isAuthFeature`.
 */
export const NEVER_ENTITY_FEATURE_IDS = new Set(['file-upload', 'search']);
const LEADING_VERBS = new Set([
  'manage',
  'create',
  'add',
  'list',
  'view',
  'edit',
  'update',
  'delete',
  'remove',
  'track',
  'browse',
  'show',
  'organize',
  'store',
  'save',
  'share',
  'search',
  'filter',
]);
const STOP_WORDS = new Set(['a', 'an', 'the', 'my', 'your', 'all', 'new']);
const SPLIT_WORDS = new Set(['and', 'with', 'by', 'for', 'of', 'to', 'in', 'on']);

/**
 * Deterministic, offline planner: maps each spec feature to a module using keyword
 * heuristics. Features naming the same entity (e.g. "Add todos", "Delete todos")
 * share one CRUD module. No I/O.
 */
export function buildHeuristicPlan(spec: AppSpec): AppPlan {
  const modules: PlanModule[] = [
    { id: CORE_MODULE_ID, title: 'Core', kind: 'core', featureIds: [], entities: [] },
  ];
  const entities = new Map<string, PlanEntity>();
  const moduleIds = new Set([CORE_MODULE_ID]);

  for (const feature of spec.features) {
    if (isAuthFeature(feature)) {
      addEntity(entities, userEntity());
      mergeInto(modules, moduleIds, 'auth', 'Authentication', 'auth', feature, 'User');
      continue;
    }
    const entityKebab = entityFromFeature(feature);
    if (entityKebab === null) {
      mergeInto(modules, moduleIds, feature.id, feature.title, 'feature', feature, null);
      continue;
    }
    const entity = crudEntity(entityKebab);
    addEntity(entities, entity);
    mergeInto(modules, moduleIds, entity.plural, feature.title, 'crud', feature, entity.name);
  }

  const hasAuth = modules.some((module) => module.kind === 'auth');
  const entityList = attachEntityRelations([...entities.values()], { hasAuth });
  const entityMap = new Map(entityList.map((entity) => [entity.name, entity]));
  const stack = resolveStack(spec);
  const routes = modules.flatMap((module) => routesFor(module, entityMap, spec));
  return {
    version: APP_PLAN_VERSION,
    source: 'heuristic',
    app: { name: spec.name, slug: spec.slug, description: spec.description },
    stack,
    modules,
    entities: entityList,
    routes,
    files: filesFor(modules, entityList, spec),
    warnings: [],
  };
}

function resolveStack(spec: AppSpec): PlanStack {
  const c = spec.constraints;
  return {
    language: c.language ?? DEFAULT_STACK.language,
    runtime: c.runtime ?? DEFAULT_STACK.runtime,
    packageManager: c.packageManager ?? DEFAULT_STACK.packageManager,
    httpFramework: spec.api ? (c.httpFramework ?? DEFAULT_STACK.httpFramework) : null,
    uiFramework: spec.ui ? (c.uiFramework ?? DEFAULT_STACK.uiFramework) : null,
    database: c.database ?? DEFAULT_STACK.database,
  };
}

function isAuthFeature(feature: Feature): boolean {
  const words = feature.id.split('-');
  return (
    words.some((word) => AUTH_WORDS.has(word)) ||
    /\bsign[ -]?(in|up)\b|\blog[ -]?(in|out)\b/i.test(feature.title)
  );
}

/** "Manage todo items with due dates" → `todo-item`; `null` if no noun remains. */
export function entityFromFeature(feature: Feature): string | null {
  if (NEVER_ENTITY_FEATURE_IDS.has(feature.id)) return null;
  const words = feature.id.split('-');
  let start = 0;
  while (
    start < words.length &&
    (LEADING_VERBS.has(words[start]!) || STOP_WORDS.has(words[start]!))
  )
    start++;
  const noun: string[] = [];
  for (const word of words.slice(start)) {
    if (SPLIT_WORDS.has(word)) break;
    if (!STOP_WORDS.has(word) && /^[a-z]/.test(word)) noun.push(word);
  }
  if (noun.length === 0) return null;
  noun[noun.length - 1] = singularize(noun[noun.length - 1]!);
  return noun.join('-');
}

function crudEntity(kebab: string): PlanEntity {
  const name = pascalCase(kebab);
  // Comment uses body (string) instead of title; other entities stay unchanged.
  const contentField =
    name === 'Comment'
      ? { name: 'body', type: 'string' as const, required: true }
      : { name: 'title', type: 'string' as const, required: true };
  return {
    name,
    plural: pluralize(kebab),
    fields: [
      { name: 'id', type: 'id', required: true },
      contentField,
      { name: 'createdAt', type: 'date', required: true },
      { name: 'updatedAt', type: 'date', required: true },
    ],
  };
}

function userEntity(): PlanEntity {
  return {
    name: 'User',
    plural: 'users',
    fields: [
      { name: 'id', type: 'id', required: true },
      { name: 'email', type: 'string', required: true },
      { name: 'passwordHash', type: 'string', required: true },
      { name: 'createdAt', type: 'date', required: true },
    ],
  };
}

function addEntity(entities: Map<string, PlanEntity>, entity: PlanEntity): void {
  if (!entities.has(entity.name)) entities.set(entity.name, entity);
}

function mergeInto(
  modules: PlanModule[],
  moduleIds: Set<string>,
  id: string,
  title: string,
  kind: PlanModule['kind'],
  feature: Feature,
  entity: string | null,
): void {
  // auth and per-entity CRUD modules absorb repeat features; generic features never merge.
  const existing =
    kind === 'feature'
      ? undefined
      : modules.find((m) => m.kind === kind && (kind === 'auth' || m.entities[0] === entity));
  if (existing) {
    existing.featureIds.push(feature.id);
    return;
  }
  let uniqueId = id;
  for (let n = 2; moduleIds.has(uniqueId); n++) uniqueId = `${id}-${n}`;
  moduleIds.add(uniqueId);
  modules.push({
    id: uniqueId,
    title,
    kind,
    featureIds: [feature.id],
    entities: entity === null ? [] : [entity],
  });
}

function routesFor(
  module: PlanModule,
  entities: ReadonlyMap<string, PlanEntity>,
  spec: AppSpec,
): PlanRoute[] {
  const api = (method: PlanRoute['method'], path: string, summary: string, entity?: string) =>
    route('api', method, path, module.id, summary, entity);
  const page = (path: string, summary: string, entity?: string) =>
    route('page', 'GET', path, module.id, summary, entity);
  const routes: PlanRoute[] = [];

  if (module.kind === 'core') {
    if (spec.api) routes.push(api('GET', '/api/health', 'Health check'));
    if (spec.ui) routes.push(page('/', 'Home page'));
  } else if (module.kind === 'auth') {
    if (spec.api) {
      routes.push(api('POST', '/api/auth/register', 'Create an account', 'User'));
      routes.push(api('POST', '/api/auth/login', 'Start a session', 'User'));
      routes.push(api('POST', '/api/auth/logout', 'End the session'));
      routes.push(api('GET', '/api/auth/me', 'Current user', 'User'));
    }
    if (spec.ui) routes.push(page('/login', 'Login page'));
  } else if (module.kind === 'crud') {
    const entity = entities.get(module.entities[0]!)!;
    const base = `/api/${entity.plural}`;
    if (spec.api) {
      routes.push(api('GET', base, `List ${entity.plural}`, entity.name));
      routes.push(api('POST', base, `Create a ${entity.name}`, entity.name));
      routes.push(api('GET', `${base}/:id`, `Get a ${entity.name}`, entity.name));
      routes.push(api('PATCH', `${base}/:id`, `Update a ${entity.name}`, entity.name));
      routes.push(api('DELETE', `${base}/:id`, `Delete a ${entity.name}`, entity.name));
      // Nested child collection routes when this entity is a CRUD parent of belongs-to children.
      for (const child of entities.values()) {
        for (const relation of child.relations ?? []) {
          if (relation.target !== entity.name) continue;
          const param = `${entity.name.charAt(0).toLowerCase()}${entity.name.slice(1)}Id`;
          const nested = `${base}/:${param}/${child.plural}`;
          routes.push(api('GET', nested, `List ${child.plural} for a ${entity.name}`, child.name));
          routes.push(
            api('POST', nested, `Create a ${child.name} under a ${entity.name}`, child.name),
          );
        }
      }
    }
    if (spec.ui) {
      routes.push(page(`/${entity.plural}`, `${entity.name} list page`, entity.name));
      routes.push(page(`/${entity.plural}/:id`, `${entity.name} detail page`, entity.name));
    }
  }
  return routes;
}

function route(
  kind: PlanRoute['kind'],
  method: PlanRoute['method'],
  path: string,
  module: string,
  summary: string,
  entity?: string,
): PlanRoute {
  const r: PlanRoute = { kind, method, path, module, summary };
  if (entity !== undefined) r.entity = entity;
  return r;
}

function filesFor(modules: PlanModule[], entities: PlanEntity[], spec: AppSpec): PlanFile[] {
  const files: PlanFile[] = [
    { path: 'package.json', kind: 'config', purpose: 'Package manifest and npm scripts' },
    { path: 'tsconfig.json', kind: 'config', purpose: 'TypeScript compiler options' },
    { path: '.gitignore', kind: 'config', purpose: 'Ignore node_modules, build output, env' },
    { path: 'README.md', kind: 'doc', purpose: 'What the app does and how to run it' },
  ];
  const core = (path: string, kind: PlanFile['kind'], purpose: string) =>
    files.push({ path, kind, module: CORE_MODULE_ID, purpose });

  if (spec.api) {
    core('src/server.ts', 'source', 'HTTP server entry; mounts module routers');
    core('test/api.test.ts', 'test', 'Smoke test: server starts and /api/health responds');
  } else {
    core('src/index.ts', 'source', 'Application entry point');
  }
  if (entities.length > 0) core('src/db.ts', 'source', 'Data store setup');
  for (const entity of entities) {
    files.push({
      path: `src/entities/${entity.plural}.ts`,
      kind: 'source',
      purpose: `${entity.name} type, validation and repository`,
    });
  }
  for (const module of modules) {
    if (module.kind === 'core') continue;
    const purpose = spec.api ? `${module.title} HTTP handlers` : `${module.title} logic`;
    const file = spec.api ? 'routes.ts' : 'index.ts';
    files.push({
      path: `src/modules/${module.id}/${file}`,
      kind: 'source',
      module: module.id,
      purpose,
    });
  }
  if (spec.ui) {
    core('index.html', 'source', 'UI HTML shell');
    core('vite.config.ts', 'config', 'UI bundler config');
    core('web/main.tsx', 'source', 'UI entry: router and layout');
    for (const module of modules) {
      if (module.kind === 'core' || module.kind === 'feature') continue;
      files.push({
        path: `web/pages/${pascalCase(module.id)}Page.tsx`,
        kind: 'source',
        module: module.id,
        purpose: `${module.title} UI page(s)`,
      });
    }
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
