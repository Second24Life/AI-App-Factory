import type { PlanEntity, PlanOnDelete, PlanRelation, PlanRelationKind } from './types.js';

/**
 * Default belongs-to pairs applied by the heuristic planner when both ends exist.
 * Intake catalog re-exports this as `CATALOG_RELATIONS` — keep that name as the
 * documented intake map (do not scatter ad-hoc relation ifs elsewhere).
 *
 * `exclusiveGroup`: at most one matching def in the group is applied (array order).
 * `requiresAuth`: only when a `User` entity / auth module is present.
 */
export interface DefaultEntityRelation {
  child: string;
  parent: string;
  field: string;
  kind: PlanRelationKind;
  onDelete: PlanOnDelete;
  requiresAuth?: boolean;
  exclusiveGroup?: string;
}

/**
 * Canonical relation map (Comment→Post/Task/…, ownership → User when auth).
 * Order within an `exclusiveGroup` is priority (Post before Task, …).
 */
export const DEFAULT_ENTITY_RELATIONS: readonly DefaultEntityRelation[] = [
  {
    child: 'Comment',
    parent: 'Post',
    field: 'postId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    exclusiveGroup: 'comment-target',
  },
  {
    child: 'Comment',
    parent: 'Task',
    field: 'taskId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    exclusiveGroup: 'comment-target',
  },
  {
    child: 'Comment',
    parent: 'Note',
    field: 'noteId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    exclusiveGroup: 'comment-target',
  },
  {
    child: 'Comment',
    parent: 'Todo',
    field: 'todoId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    exclusiveGroup: 'comment-target',
  },
  {
    child: 'Comment',
    parent: 'User',
    field: 'userId',
    kind: 'belongs-to',
    onDelete: 'restrict',
    requiresAuth: true,
  },
  {
    child: 'Note',
    parent: 'User',
    field: 'userId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    requiresAuth: true,
  },
  {
    child: 'Post',
    parent: 'User',
    field: 'userId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    requiresAuth: true,
  },
  {
    child: 'Task',
    parent: 'User',
    field: 'userId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    requiresAuth: true,
  },
  {
    child: 'Todo',
    parent: 'User',
    field: 'userId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    requiresAuth: true,
  },
  {
    child: 'Product',
    parent: 'User',
    field: 'userId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    requiresAuth: true,
  },
  {
    child: 'Book',
    parent: 'User',
    field: 'userId',
    kind: 'belongs-to',
    onDelete: 'cascade',
    requiresAuth: true,
  },
];

export interface InferRelationsOptions {
  /** True when auth / User is part of the plan. */
  hasAuth: boolean;
  /** Relation table (defaults to `DEFAULT_ENTITY_RELATIONS`). */
  defs?: readonly DefaultEntityRelation[];
}

/** Flat inferred link including the child entity name (intake / tests). */
export interface InferredRelation extends PlanRelation {
  child: string;
}

/**
 * Infer belongs-to relations for a set of entity names (deterministic).
 * Negated / absent entities never appear in `entityNames`, so they create no relations.
 */
export function inferEntityRelations(
  entityNames: readonly string[],
  options: InferRelationsOptions,
): InferredRelation[] {
  const present = new Set(entityNames);
  const hasAuth = options.hasAuth && present.has('User');
  const defs = options.defs ?? DEFAULT_ENTITY_RELATIONS;
  const usedGroups = new Set<string>();
  const out: InferredRelation[] = [];

  for (const def of defs) {
    if (!present.has(def.child) || !present.has(def.parent)) continue;
    if (def.requiresAuth && !hasAuth) continue;
    if (def.exclusiveGroup !== undefined) {
      if (usedGroups.has(def.exclusiveGroup)) continue;
      usedGroups.add(def.exclusiveGroup);
    }
    out.push({
      child: def.child,
      kind: def.kind,
      field: def.field,
      target: def.parent,
      onDelete: def.onDelete,
    });
  }

  return out;
}

/**
 * Attach inferred relations to entities and ensure FK string fields exist.
 * Returns a new array (does not mutate). Entities without matches stay unchanged
 * aside from stable cloning of matched ones.
 */
export function attachEntityRelations(
  entities: readonly PlanEntity[],
  options: InferRelationsOptions,
): PlanEntity[] {
  const names = entities.map((entity) => entity.name);
  const defs = options.defs ?? DEFAULT_ENTITY_RELATIONS;
  const present = new Set(names);
  const hasAuth = options.hasAuth && present.has('User');
  const usedGroups = new Set<string>();
  const childRelations = new Map<string, PlanRelation[]>();

  for (const def of defs) {
    if (!present.has(def.child) || !present.has(def.parent)) continue;
    if (def.requiresAuth && !hasAuth) continue;
    if (def.exclusiveGroup !== undefined) {
      if (usedGroups.has(def.exclusiveGroup)) continue;
      usedGroups.add(def.exclusiveGroup);
    }
    const relation: PlanRelation = {
      kind: def.kind,
      field: def.field,
      target: def.parent,
      onDelete: def.onDelete,
    };
    const list = childRelations.get(def.child) ?? [];
    list.push(relation);
    childRelations.set(def.child, list);
  }

  if (childRelations.size === 0) {
    return entities.map((entity) => cloneEntity(entity));
  }

  return entities.map((entity) => {
    const relations = childRelations.get(entity.name);
    if (relations === undefined || relations.length === 0) {
      return cloneEntity(entity);
    }
    return ensureRelationFields({ ...cloneEntity(entity), relations });
  });
}

/** Ensure each relation FK exists as a required string field. */
export function ensureRelationFields(entity: PlanEntity): PlanEntity {
  const relations = entity.relations ?? [];
  if (relations.length === 0) return entity;
  const fields = [...entity.fields];
  const names = new Set(fields.map((field) => field.name));
  for (const relation of relations) {
    if (!names.has(relation.field)) {
      fields.push({ name: relation.field, type: 'string', required: true });
      names.add(relation.field);
    }
  }
  return { ...entity, fields, relations };
}

function cloneEntity(entity: PlanEntity): PlanEntity {
  return {
    name: entity.name,
    plural: entity.plural,
    fields: entity.fields.map((field) => ({ ...field })),
    ...(entity.relations !== undefined
      ? { relations: entity.relations.map((relation) => ({ ...relation })) }
      : {}),
  };
}
