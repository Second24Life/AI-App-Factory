/**
 * Safe identifiers and string escaping for generated TypeScript / TSX.
 * Prefer transliteration / fallbacks over stripping characters from display labels.
 */

/** Common Cyrillic → Latin map (lowercase). Multi-letter digraphs first. */
const CYRILLIC: ReadonlyArray<[string, string]> = [
  ['щ', 'shch'],
  ['ш', 'sh'],
  ['ч', 'ch'],
  ['ж', 'zh'],
  ['ю', 'yu'],
  ['я', 'ya'],
  ['ё', 'yo'],
  ['х', 'kh'],
  ['ц', 'ts'],
  ['ъ', ''],
  ['ь', ''],
  ['а', 'a'],
  ['б', 'b'],
  ['в', 'v'],
  ['г', 'g'],
  ['д', 'd'],
  ['е', 'e'],
  ['з', 'z'],
  ['и', 'i'],
  ['й', 'y'],
  ['к', 'k'],
  ['л', 'l'],
  ['м', 'm'],
  ['н', 'n'],
  ['о', 'o'],
  ['п', 'p'],
  ['р', 'r'],
  ['с', 's'],
  ['т', 't'],
  ['у', 'u'],
  ['ф', 'f'],
  ['ы', 'y'],
  ['э', 'e'],
];

const RESERVED = new Set([
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'await',
  'let',
  'static',
  'implements',
  'interface',
  'package',
  'private',
  'protected',
  'public',
  'type',
  'as',
  'from',
  'of',
  // Object.prototype / pollution-sensitive names (break typed `{}` assigns / __proto__).
  'constructor',
  '__proto__',
  'prototype',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
]);

/** Transliterate Cyrillic letters; leave Latin / digits as-is. */
export function transliterate(input: string): string {
  let out = '';
  for (const char of input) {
    const lower = char.toLowerCase();
    const mapped = CYRILLIC.find(([c]) => c === lower);
    if (mapped) {
      const latin = mapped[1];
      out += char !== lower ? latin.charAt(0).toUpperCase() + latin.slice(1) : latin;
      continue;
    }
    out += char;
  }
  return out;
}

/**
 * Build a safe JS/TS identifier from arbitrary text.
 * Keeps the original display value separately via `escapeTsString`.
 */
export function toSafeIdentifier(raw: string, fallback: string): string {
  const latin = transliterate(raw);
  // Detect pollution-sensitive spellings before underscore stripping (e.g. `__proto__` → `proto`).
  const lettersOnly = latin.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  if (lettersOnly === 'proto' && latin.includes('_')) {
    return 'proto_';
  }

  let ident = latin
    .replace(/[^A-Za-z0-9_$]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (ident.length === 0 || !/^[A-Za-z_$]/.test(ident)) {
    ident = `${fallback}_${ident}`.replace(/_+/g, '_').replace(/^_|_$/g, '');
  }
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(ident)) {
    ident = fallback;
  }
  if (RESERVED.has(ident)) {
    ident = `${ident}_`;
  }
  return ident;
}

/** kebab-case file / URL segment from arbitrary text. */
export function toSafeKebab(raw: string, fallback: string): string {
  const latin = transliterate(raw)
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  if (latin.length === 0 || !/^[a-z]/.test(latin)) {
    return fallback;
  }
  return latin;
}

/** PascalCase type name. */
export function toPascalIdentifier(raw: string, fallback: string): string {
  const kebab = toSafeKebab(raw, fallback);
  const pascal = kebab
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
  return toSafeIdentifier(pascal, fallback.charAt(0).toUpperCase() + fallback.slice(1));
}

/** camelCase variable name. */
export function toCamelIdentifier(raw: string, fallback: string): string {
  const pascal = toPascalIdentifier(raw, fallback);
  const camel = pascal.charAt(0).toLowerCase() + pascal.slice(1);
  return toSafeIdentifier(camel, fallback);
}

/** Escape a value for use inside a TypeScript/JS string literal / JSX text via JSON. */
export function escapeTsString(value: string): string {
  return JSON.stringify(value);
}
