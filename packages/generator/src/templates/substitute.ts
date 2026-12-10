/**
 * Placeholder substitution for starter templates (`templates/README.md`).
 *
 * Values are inserted into JSON, HTML, and JS/TS string literals with the same
 * text, so characters that would break those contexts are stripped.
 */

const FORBIDDEN = /["'\\<>{}]/g;

export interface TemplatePlaceholders {
  appName: string;
  appTitle: string;
  appDescription: string;
}

/** Strip characters unsafe in JSON / HTML / JS string literals; collapse newlines. */
export function sanitizePlaceholderValue(value: string, fallback: string): string {
  const cleaned = value
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(FORBIDDEN, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

export function buildPlaceholders(input: {
  slug: string;
  name: string;
  description: string;
}): TemplatePlaceholders {
  const appName = sanitizePlaceholderValue(input.slug, 'app');
  return {
    appName,
    appTitle: sanitizePlaceholderValue(input.name, appName),
    appDescription: sanitizePlaceholderValue(input.description, appName),
  };
}

/** Replace every `{{key}}` occurrence; throws if any `{{…}}` token remains. */
export function substitutePlaceholders(content: string, values: TemplatePlaceholders): string {
  let next = content;
  for (const [key, value] of Object.entries(values) as Array<
    [keyof TemplatePlaceholders, string]
  >) {
    next = next.split(`{{${key}}}`).join(value);
  }
  if (/\{\{[a-zA-Z0-9_]+\}\}/.test(next)) {
    throw new Error('Template still contains unsubstituted {{placeholders}} after substitution.');
  }
  return next;
}
