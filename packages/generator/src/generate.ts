import { generateStubTree } from './stub.js';
import type { GeneratedTree, GenerateOptions, GeneratorPlan } from './types.js';

/**
 * Code Generation stage: plan → in-memory file tree. Pure (no disk writes).
 *
 * Async so template loading (from `options.templateRoot`) can be added later
 * without changing the signature. Currently always uses the stub generator.
 */
export async function generate(
  plan: GeneratorPlan,
  options: GenerateOptions = {},
): Promise<GeneratedTree> {
  return generateStubTree(plan, options);
}
