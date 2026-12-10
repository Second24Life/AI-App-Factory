export { generate } from './generate.js';
export { generateStubTree, STUB_GENERATOR_ID } from './stub.js';
export { isSafeTreePath } from './paths.js';
export {
  DEFAULT_TEMPLATE_ID,
  KNOWN_TEMPLATE_IDS,
  TEMPLATE_GENERATOR_ID,
  isKnownTemplateId,
} from './templates/ids.js';
export {
  resolveDefaultTemplateRoot,
  tryResolveDefaultTemplateRoot,
  isTemplatesRoot,
} from './templates/resolve-root.js';
export {
  applyEntityCodegen,
  buildCodegenContract,
  escapeTsString,
  toCamelIdentifier,
  toPascalIdentifier,
  toSafeIdentifier,
  toSafeKebab,
  transliterate,
} from './codegen/index.js';
export type { KnownTemplateId } from './templates/ids.js';
export type { GeneratedTree, GeneratedTreeMeta, GenerateOptions } from './types.js';
export type {
  CodegenContract,
  CodegenEntity,
  CodegenFeatureTodo,
  CodegenField,
  CodegenFieldType,
} from './codegen/index.js';
