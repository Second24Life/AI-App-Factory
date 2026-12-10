import type { AppPlan, PlanEntity, PlanField, PlanFieldType } from '@aaf/core';

import {
  toCamelIdentifier,
  toPascalIdentifier,
  toSafeIdentifier,
  toSafeKebab,
} from './identifiers.js';
import type {
  CodegenContract,
  CodegenEntity,
  CodegenFeatureTodo,
  CodegenField,
  CodegenFieldType,
} from './types.js';

const DEFAULT_FIELDS: ReadonlyArray<{ name: string; type: PlanFieldType; required: boolean }> = [
  { name: 'id', type: 'id', required: true },
  { name: 'title', type: 'string', required: true },
  { name: 'createdAt', type: 'date', required: true },
];

/**
 * Build a deterministic codegen contract from an `AppPlan`.
 * Empty entity fields get id / title / createdAt defaults.
 * Capability modules (`kind: 'feature'`) become TODOs — never fake entities.
 */
export function buildCodegenContract(plan: AppPlan): CodegenContract {
  const hasAuth = plan.modules.some((module) => module.kind === 'auth');
  const hasApi = plan.stack.httpFramework !== null;
  const hasUi = plan.stack.uiFramework !== null;

  const crudNames = new Set(
    plan.modules.filter((module) => module.kind === 'crud').flatMap((module) => module.entities),
  );

  const usedNames = new Set<string>();
  const usedPlurals = new Set<string>();
  const crudEntities: CodegenEntity[] = [];

  for (const entity of plan.entities) {
    if (!crudNames.has(entity.name)) continue;
    crudEntities.push(toCodegenEntity(entity, usedNames, usedPlurals));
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

function toCodegenEntity(
  entity: PlanEntity,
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
    entity.fields.length > 0 ? ensureCoreFields(entity.fields) : defaultPlanFields();
  const usedFieldNames = new Set<string>();
  const fields = sourceFields.map((field) => toCodegenField(field, usedFieldNames));

  return {
    name,
    plural,
    varName,
    pluralVar,
    label: entity.name,
    pluralLabel: entity.plural,
    fields,
  };
}

function toCodegenField(field: PlanField, used: Set<string>): CodegenField {
  const base = toSafeIdentifier(field.name, 'field');
  const name = uniquify(base, used);
  used.add(name);
  return {
    name,
    type: toFieldType(field.type),
    required: field.required,
    label: field.name,
  };
}

function defaultPlanFields(): PlanField[] {
  return DEFAULT_FIELDS.map((field) => ({ ...field }));
}

/** Ensure id / title / createdAt exist even when the plan lists a partial field set. */
function ensureCoreFields(fields: PlanField[]): PlanField[] {
  const names = new Set(fields.map((field) => field.name));
  const merged = [...fields];
  for (const core of DEFAULT_FIELDS) {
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
