/** Starter template ids under `templates/`. */
export const KNOWN_TEMPLATE_IDS = ['node-api', 'vite-react'] as const;
export type KnownTemplateId = (typeof KNOWN_TEMPLATE_IDS)[number];

export const DEFAULT_TEMPLATE_ID: KnownTemplateId = 'node-api';

/** Value of `meta.generator` when files come from a starter template. */
export const TEMPLATE_GENERATOR_ID = 'template';

export function isKnownTemplateId(value: string): value is KnownTemplateId {
  return (KNOWN_TEMPLATE_IDS as readonly string[]).includes(value);
}
