/**
 * Placeholder entry for the factory repo toolchain.
 * Real packages will live under packages/* (see docs/architecture-mvp.md).
 */
export const FACTORY_NAME = 'ai-app-factory' as const;

export function getFactoryBanner(): string {
  return `${FACTORY_NAME} — foundation ready`;
}
