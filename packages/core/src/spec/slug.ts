/**
 * Lowercase kebab-case from arbitrary text. Non-ASCII letters are dropped
 * (after stripping diacritics), so the result may be empty — callers supply a fallback.
 */
export function slugify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
