import type { CodegenField, CodegenFieldType } from './types.js';

export function tsTypeFor(type: CodegenFieldType): string {
  switch (type) {
    case 'id':
    case 'string':
    case 'text':
    case 'date':
      return 'string';
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

/** Fields the client may send on create (exclude server-owned id/timestamps). */
export function writableFields(fields: CodegenField[]): CodegenField[] {
  return fields.filter(
    (field) => field.name !== 'id' && field.name !== 'createdAt' && field.name !== 'updatedAt',
  );
}

/**
 * Client-facing writable fields: also excludes auth-user ownership FKs (`userId`),
 * which the server / session sets from the authenticated user.
 */
export function clientWritableFields(fields: CodegenField[]): CodegenField[] {
  return writableFields(fields).filter((field) => field.relation?.targetIsAuthUser !== true);
}

/** Required writable fields, or all writable if none are required (never empty when fields exist). */
export function sampleCreateFields(fields: CodegenField[]): CodegenField[] {
  const writable = clientWritableFields(fields);
  const required = writable.filter((field) => field.required);
  if (required.length > 0) return required;
  if (writable.length > 0) return writable;
  return [{ name: 'title', type: 'string', required: true, label: 'title' }];
}

/** Type-appropriate literal for a generated create/patch body (embedded in source). */
export function sampleValueLiteral(
  field: CodegenField,
  variant: 'create' | 'patch' = 'create',
): string {
  if (field.relation !== undefined) {
    // FK samples assume the parent was created first with id `"1"`.
    return `'1'`;
  }
  switch (field.type) {
    case 'number':
      return variant === 'patch' ? '2' : '1';
    case 'boolean':
      return variant === 'patch' ? 'false' : 'true';
    case 'date':
      return variant === 'patch' ? `'2020-02-02T00:00:00.000Z'` : `'2020-01-01T00:00:00.000Z'`;
    case 'id':
    case 'string':
    case 'text':
    default:
      return variant === 'patch' ? `'Updated'` : `'Hello'`;
  }
}

/** Object literal source for JSON.stringify in generated tests. */
export function renderSampleCreateObject(fields: CodegenField[]): string {
  const sample = sampleCreateFields(fields);
  const lines = sample.map((field) => `    ${field.name}: ${sampleValueLiteral(field, 'create')},`);
  return `{\n${lines.join('\n')}\n  }`;
}

export function renderInterfaceFields(fields: CodegenField[], indent = '  '): string {
  return fields
    .map((field) => {
      const opt = field.required ? '' : '?';
      return `${indent}${field.name}${opt}: ${tsTypeFor(field.type)};`;
    })
    .join('\n');
}
