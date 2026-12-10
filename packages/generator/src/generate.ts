import type { AppPlan } from '@aaf/core';

import { generateStubTree } from './stub.js';
import type { GeneratedTree, GenerateOptions } from './types.js';

/**
 * Code Generation stage: `AppPlan` → in-memory file tree. Pure (no disk writes).
 *
 * Async so template loading (from `options.templateRoot`) can be added later
 * without changing the signature. Currently always uses the stub generator.
 */
export async function generate(
  plan: AppPlan,
  options: GenerateOptions = {},
): Promise<GeneratedTree> {
  return generateStubTree(plan, options);
}
