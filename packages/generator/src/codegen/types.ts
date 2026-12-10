/** Typed per-entity codegen contract derived from `AppPlan` (no LLM). */

export type CodegenFieldType = 'id' | 'string' | 'text' | 'number' | 'boolean' | 'date';

export interface CodegenField {
  /** Safe camelCase property name. */
  name: string;
  type: CodegenFieldType;
  required: boolean;
  /** Human label (may contain Cyrillic / punctuation); escape when embedding. */
  label: string;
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
