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

export function renderInterfaceFields(fields: CodegenField[], indent = '  '): string {
  return fields
    .map((field) => {
      const opt = field.required ? '' : '?';
      return `${indent}${field.name}${opt}: ${tsTypeFor(field.type)};`;
    })
    .join('\n');
}
