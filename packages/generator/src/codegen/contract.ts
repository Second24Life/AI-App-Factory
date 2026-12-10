import type { AppPlan, PlanEntity, PlanField, PlanFieldType, PlanRelation } from '@aaf/core';

import type { KnownTemplateId } from '../templates/ids.js';
import {
  toCamelIdentifier,
  toPascalIdentifier,
  toSafeIdentifier,
  toSafeKebab,
} from './identifiers.js';
import type {
  CodegenBelongsTo,
  CodegenChildCollection,
  CodegenContract,
  CodegenEntity,
  CodegenFeatureTodo,
  CodegenField,
  CodegenFieldType,
} from './types.js';

/** Options that describe what this generate run actually emits. */
export interface BuildCodegenContractOptions {
  /** Template being written in this run (`node-api` | `vite-react`). */
  templateId?: KnownTemplateId;
  /**
   * True when a `node-api` tree is emitted alongside a `vite-react` tree.
   * Single-template vite runs leave this false so the UI defaults to mock.
   */
  apiCompanion?: boolean;
}

const DEFAULT_FIELDS: ReadonlyArray<{ name: string; type: PlanFieldType; required: boolean }> = [
  { name: 'id', type: 'id', required: true },
  { name: 'title', type: 'string', required: true },
  { name: 'createdAt', type: 'date', required: true },
];

const COMMENT_DEFAULT_FIELDS: ReadonlyArray<{
  name: string;
  type: PlanFieldType;
  required: boolean;
}> = [
  { name: 'id', type: 'id', required: true },
  { name: 'body', type: 'string', required: true },
  { name: 'createdAt', type: 'date', required: true },
];

/**
 * Build a deterministic codegen contract from an `AppPlan`.
 * Empty entity fields get id / title / createdAt defaults (Comment → body).
 * Capability modules (`kind: 'feature'`) become TODOs — never fake entities.
 * Belongs-to relations from the plan become FK metadata + inverse children.
 *
 * `hasApi` means an **API companion is actually emitted** (this run is `node-api`,
 * or `apiCompanion` was set for a dual vite+api emit) — not merely
 * `plan.stack.httpFramework !== null` (intake sets `api:true` whenever entities exist).
 */
export function buildCodegenContract(
  plan: AppPlan,
  options: BuildCodegenContractOptions = {},
): CodegenContract {
  const hasAuth = plan.modules.some((module) => module.kind === 'auth');
  const hasApi = resolveHasApiCompanion(options);
  const hasUi = plan.stack.uiFramework !== null;

  const crudNames = new Set(
    plan.modules.filter((module) => module.kind === 'crud').flatMap((module) => module.entities),
  );

  const usedNames = new Set<string>();
  const usedPlurals = new Set<string>();
  const crudEntities: CodegenEntity[] = [];

  for (const entity of plan.entities) {
    if (!crudNames.has(entity.name)) continue;
    crudEntities.push(toCodegenEntity(entity, plan, hasAuth, usedNames, usedPlurals));
  }

  // Wire inverse children now that all CRUD entities exist.
  const byName = new Map(crudEntities.map((entity) => [entity.name, entity]));
  for (const entity of crudEntities) {
    for (const field of entity.fields) {
      const relation = field.relation;
      if (!relation || relation.targetIsAuthUser) continue;
      const parent = byName.get(relation.target);
      if (!parent) continue;
      const childMeta: CodegenChildCollection = {
        name: entity.name,
        plural: entity.plural,
        varName: entity.varName,
        pluralVar: entity.pluralVar,
        foreignKey: field.name,
        onDelete: relation.onDelete,
        label: entity.label,
        pluralLabel: entity.pluralLabel,
      };
      if (!parent.children.some((child) => child.name === childMeta.name)) {
        parent.children.push(childMeta);
      }
    }
  }

  const featureTodos = plan.modules
    .filter((module) => module.kind === 'feature')
    .map((module): CodegenFeatureTodo => ({
      id: module.id,
      title: module.title,
      note: `Feature "${module.title}" has no entity mapping; implement manually.`,
    }));

  return { crudEntities, hasAuth, hasApi, hasUi, featureTodos };
}

/**
 * API client / remote defaults only when a node-api output exists in this generation.
 * A vite-react-only tree stays mock even if the plan’s HTTP stack is non-null.
 */
function resolveHasApiCompanion(options: BuildCodegenContractOptions): boolean {
  if (options.apiCompanion === true) return true;
  if (options.templateId === 'node-api') return true;
  return false;
}

function toCodegenEntity(
  entity: PlanEntity,
  plan: AppPlan,
  hasAuth: boolean,
  usedNames: Set<string>,
  usedPlurals: Set<string>,
): CodegenEntity {
  const baseName = toPascalIdentifier(entity.name, 'Entity');
  const name = uniquify(baseName, usedNames);
  usedNames.add(name);

  const basePlural = toSafeKebab(entity.plural || `${entity.name}s`, 'items');
  const plural = uniquify(basePlural, usedPlurals);
  usedPlurals.add(plural);

  const varName = toCamelIdentifier(name, 'entity');
  const pluralVar = toCamelIdentifier(plural.replace(/-/g, '_'), `${varName}s`);

  const sourceFields =
    entity.fields.length > 0 ? ensureCoreFields(entity.fields, name) : defaultPlanFields(name);
  const usedFieldNames = new Set<string>();
  const relationByField = new Map(
    (entity.relations ?? []).map((relation) => [relation.field, relation]),
  );

  const fields = sourceFields.map((field) =>
    toCodegenField(field, usedFieldNames, relationByField.get(field.name), plan, hasAuth),
  );

  const relations = fields
    .map((field) => field.relation)
    .filter((relation): relation is CodegenBelongsTo => relation !== undefined);

  return {
    name,
    plural,
    varName,
    pluralVar,
    label: entity.name,
    pluralLabel: entity.plural,
    fields,
    relations,
    children: [],
  };
}

function toCodegenField(
  field: PlanField,
  used: Set<string>,
  relation: PlanRelation | undefined,
  plan: AppPlan,
  hasAuth: boolean,
): CodegenField {
  const base = toSafeIdentifier(field.name, 'field');
  const name = uniquify(base, used);
  used.add(name);
  const codegenField: CodegenField = {
    name,
    type: toFieldType(field.type),
    required: field.required,
    label: field.name,
  };
  if (relation !== undefined) {
    codegenField.relation = toCodegenBelongsTo(relation, plan, hasAuth);
  }
  return codegenField;
}

function toCodegenBelongsTo(
  relation: PlanRelation,
  plan: AppPlan,
  hasAuth: boolean,
): CodegenBelongsTo {
  const targetIsAuthUser = relation.target === 'User' && hasAuth;
  const parent = plan.entities.find((entity) => entity.name === relation.target);
  const targetPlural = targetIsAuthUser
    ? 'users'
    : toSafeKebab(parent?.plural ?? `${relation.target}s`, 'items');
  const targetVar = toCamelIdentifier(relation.target, 'parent');
  return {
    kind: 'belongs-to',
    target: relation.target,
    targetPlural,
    targetVar,
    onDelete: relation.onDelete,
    targetIsAuthUser,
  };
}

function defaultPlanFields(entityName: string): PlanField[] {
  const defaults = entityName === 'Comment' ? COMMENT_DEFAULT_FIELDS : DEFAULT_FIELDS;
  return defaults.map((field) => ({ ...field }));
}

/**
 * Ensure id / content / createdAt exist even when the plan lists a partial field set.
 * Content may be `title`, `body`, or `text` — do not force-add `title` when another is present.
 */
function ensureCoreFields(fields: PlanField[], entityName: string): PlanField[] {
  const names = new Set(fields.map((field) => field.name));
  const merged = [...fields];
  const hasContent = names.has('title') || names.has('body') || names.has('text');
  const defaults = entityName === 'Comment' ? COMMENT_DEFAULT_FIELDS : DEFAULT_FIELDS;
  for (const core of defaults) {
    if (core.name === 'title' && hasContent) continue;
    if (core.name === 'body' && hasContent) continue;
    if (!names.has(core.name)) {
      merged.push({ ...core });
    }
  }
  return merged;
}

function toFieldType(type: PlanFieldType): CodegenFieldType {
  switch (type) {
    case 'id':
    case 'string':
    case 'text':
    case 'number':
    case 'boolean':
    case 'date':
      return type;
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

function uniquify(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  for (let n = 2; n < 10_000; n++) {
    const next = `${base}${n}`;
    if (!used.has(next)) return next;
  }
  return `${base}_${used.size}`;
}
