/** Typed per-entity codegen contract derived from `AppPlan` (no LLM). */

export type CodegenFieldType = 'id' | 'string' | 'text' | 'number' | 'boolean' | 'date';

export interface CodegenField {
  /** Safe camelCase property name. */
  name: string;
  type: CodegenFieldType;
  required: boolean;
  /** Human label (may contain Cyrillic / punctuation); escape when embedding. */
  label: string;
  /**
   * When set, this field is a belongs-to FK (`postId` → Post).
   * Validation: 400 if missing/invalid type; 404 if parent row is missing.
   */
  relation?: CodegenBelongsTo;
}

export interface CodegenBelongsTo {
  kind: 'belongs-to';
  /** Parent entity PascalCase name (`Post` / `User`). */
  target: string;
  /** Parent kebab plural (`posts` / `users`). */
  targetPlural: string;
  /** Safe camelCase parent variable (`post`). */
  targetVar: string;
  /** Parent delete behaviour for this FK. */
  onDelete: 'cascade' | 'restrict';
  /** Parent is the auth `User` store, not a CRUD entity. */
  targetIsAuthUser: boolean;
}

/** Inverse of belongs-to: children that point at this entity. */
export interface CodegenChildCollection {
  /** Child entity PascalCase name. */
  name: string;
  plural: string;
  varName: string;
  pluralVar: string;
  /** FK field on the child (`postId`). */
  foreignKey: string;
  onDelete: 'cascade' | 'restrict';
  label: string;
  pluralLabel: string;
}

export interface CodegenEntity {
  /** Safe PascalCase type name. */
  name: string;
  /** Safe kebab-case plural (URLs, file bases). */
  plural: string;
  /** camelCase singular variable. */
  varName: string;
  /** camelCase plural variable. */
  pluralVar: string;
  /** Original display name from the plan. */
  label: string;
  /** Display plural label. */
  pluralLabel: string;
  fields: CodegenField[];
  /** Belongs-to relations from this entity (may be empty). */
  relations: CodegenBelongsTo[];
  /** Child collections (one-to-many) pointing at this entity. */
  children: CodegenChildCollection[];
}

export interface CodegenFeatureTodo {
  id: string;
  title: string;
  note: string;
}

export interface CodegenContract {
  /** Entities that receive CRUD model / repo / routes / pages. */
  crudEntities: CodegenEntity[];
  /** Auth module present → register/login stub. */
  hasAuth: boolean;
  /** Spec/plan wants an HTTP API surface. */
  hasApi: boolean;
  /** Spec/plan wants a UI surface. */
  hasUi: boolean;
  /** Capability / unclassified features → README / manifest TODOs. */
  featureTodos: CodegenFeatureTodo[];
}
