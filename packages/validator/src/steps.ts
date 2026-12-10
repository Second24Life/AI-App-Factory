/**
 * The command allowlist. Callers select steps by id only; they can never pass a
 * command or arguments. Adding a step here is a reviewed code change.
 */
export const VALIDATION_STEPS = {
  // --ignore-scripts: dependency lifecycle scripts are not run during install.
  install: ['npm', 'install', '--no-audit', '--no-fund', '--ignore-scripts'],
  ci: ['npm', 'ci', '--no-audit', '--no-fund', '--ignore-scripts'],
  typecheck: ['npm', 'run', 'typecheck'],
  lint: ['npm', 'run', 'lint'],
  build: ['npm', 'run', 'build'],
  test: ['npm', 'test'],
} as const satisfies Record<string, readonly [string, ...string[]]>;

export type ValidationStepId = keyof typeof VALIDATION_STEPS;

export const DEFAULT_STEPS: readonly ValidationStepId[] = ['install', 'typecheck', 'build'];

export function isValidationStepId(value: unknown): value is ValidationStepId {
  return typeof value === 'string' && Object.hasOwn(VALIDATION_STEPS, value);
}
