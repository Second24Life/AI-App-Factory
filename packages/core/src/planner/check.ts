import type { SpecIssue } from '../spec/types.js';
import type { AppPlan } from './types.js';

/** Same shape as spec issues: `path` like `routes[3].module`, plus a message. */
export type PlanIssue = SpecIssue;

/**
 * Check cross-reference invariants that the TypeScript type cannot express
 * (unique ids, references resolve, safe relative file paths). Empty array = valid.
 */
export function checkPlan(plan: AppPlan): PlanIssue[] {
  const issues: PlanIssue[] = [];
  const issue = (path: string, message: string) => issues.push({ path, message });

  const moduleIds = new Set<string>();
  plan.modules.forEach((module, i) => {
    if (moduleIds.has(module.id)) issue(`modules[${i}].id`, `duplicate module id "${module.id}"`);
    moduleIds.add(module.id);
  });

  const entityNames = new Set<string>();
  plan.entities.forEach((entity, i) => {
    if (entityNames.has(entity.name))
      issue(`entities[${i}].name`, `duplicate entity "${entity.name}"`);
    entityNames.add(entity.name);
    const fieldNames = new Set<string>();
    entity.fields.forEach((field, j) => {
      if (fieldNames.has(field.name))
        issue(`entities[${i}].fields[${j}].name`, `duplicate field "${field.name}"`);
      fieldNames.add(field.name);
    });
    if (!entity.fields.some((field) => field.type === 'id'))
      issue(`entities[${i}].fields`, `entity "${entity.name}" has no id field`);

    const relationFields = new Set<string>();
    (entity.relations ?? []).forEach((relation, j) => {
      if (relation.kind !== 'belongs-to') {
        issue(
          `entities[${i}].relations[${j}].kind`,
          `unsupported relation kind "${relation.kind}"`,
        );
      }
      if (relation.target === entity.name) {
        issue(
          `entities[${i}].relations[${j}].target`,
          `entity "${entity.name}" cannot belong to itself`,
        );
      }
      if (relationFields.has(relation.field)) {
        issue(
          `entities[${i}].relations[${j}].field`,
          `duplicate relation field "${relation.field}"`,
        );
      }
      relationFields.add(relation.field);
      if (!fieldNames.has(relation.field)) {
        issue(
          `entities[${i}].relations[${j}].field`,
          `relation field "${relation.field}" is missing from fields`,
        );
      } else {
        const fkField = entity.fields.find((field) => field.name === relation.field);
        if (fkField && fkField.type !== 'string' && fkField.type !== 'id') {
          issue(
            `entities[${i}].fields`,
            `relation field "${relation.field}" must be type "string" or "id", got "${fkField.type}"`,
          );
        }
      }
      if (relation.onDelete !== 'cascade' && relation.onDelete !== 'restrict') {
        issue(
          `entities[${i}].relations[${j}].onDelete`,
          `onDelete must be "cascade" or "restrict"`,
        );
      }
    });
  });

  plan.entities.forEach((entity, i) => {
    (entity.relations ?? []).forEach((relation, j) => {
      if (!entityNames.has(relation.target)) {
        issue(
          `entities[${i}].relations[${j}].target`,
          `unknown relation target "${relation.target}"`,
        );
      }
    });
  });

  plan.modules.forEach((module, i) =>
    module.entities.forEach((name, j) => {
      if (!entityNames.has(name)) issue(`modules[${i}].entities[${j}]`, `unknown entity "${name}"`);
    }),
  );

  const routeKeys = new Set<string>();
  plan.routes.forEach((route, i) => {
    if (!moduleIds.has(route.module))
      issue(`routes[${i}].module`, `unknown module "${route.module}"`);
    if (route.entity !== undefined && !entityNames.has(route.entity))
      issue(`routes[${i}].entity`, `unknown entity "${route.entity}"`);
    if (!route.path.startsWith('/')) issue(`routes[${i}].path`, 'route path must start with "/"');
    const key = `${route.kind} ${route.method} ${route.path}`;
    if (routeKeys.has(key)) issue(`routes[${i}]`, `duplicate route ${key}`);
    routeKeys.add(key);
  });

  const filePaths = new Set<string>();
  plan.files.forEach((file, i) => {
    if (!isSafeRelativePath(file.path))
      issue(`files[${i}].path`, `"${file.path}" must be a relative POSIX path inside the project`);
    if (filePaths.has(file.path)) issue(`files[${i}].path`, `duplicate file "${file.path}"`);
    filePaths.add(file.path);
    if (file.module !== undefined && !moduleIds.has(file.module))
      issue(`files[${i}].module`, `unknown module "${file.module}"`);
  });

  return issues;
}

function isSafeRelativePath(path: string): boolean {
  if (path === '' || path.startsWith('/') || path.includes('\\') || /^[a-zA-Z]:/.test(path))
    return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}
