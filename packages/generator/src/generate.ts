import type { AppPlan } from '@aaf/core';

import { generateStubTree } from './stub.js';
import { generateFromTemplate } from './templates/generate-from-template.js';
import { DEFAULT_TEMPLATE_ID, isKnownTemplateId } from './templates/ids.js';
import { tryResolveDefaultTemplateRoot } from './templates/resolve-root.js';
import type { GeneratedTree, GenerateOptions } from './types.js';

/**
 * Code Generation stage: `AppPlan` → in-memory file tree. Pure aside from reading
 * template files under `options.templateRoot` (no writes).
 *
 * Uses a starter template when `templateId` is known (`node-api` | `vite-react`).
 * Falls back to `generateStubTree` when `forceStub` is set, the id is unknown, or
 * the templates root cannot be resolved.
 */
export async function generate(
  plan: AppPlan,
  options: GenerateOptions = {},
): Promise<GeneratedTree> {
  const templateId = options.templateId ?? plan.templateId ?? DEFAULT_TEMPLATE_ID;

  if (options.forceStub === true || !isKnownTemplateId(templateId)) {
    return generateStubTree(plan, { ...options, templateId });
  }

  const templateRoot = options.templateRoot ?? tryResolveDefaultTemplateRoot();
  if (templateRoot === undefined) {
    return generateStubTree(plan, { ...options, templateId });
  }

  return generateFromTemplate(plan, templateRoot, templateId);
}
