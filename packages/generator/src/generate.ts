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
 * the templates root cannot be resolved — and records a warning on `meta.warnings`.
 */
export async function generate(
  plan: AppPlan,
  options: GenerateOptions = {},
): Promise<GeneratedTree> {
  const templateId = options.templateId ?? plan.templateId ?? DEFAULT_TEMPLATE_ID;

  if (options.forceStub === true) {
    return withStubWarning(
      generateStubTree(plan, { ...options, templateId }),
      'Forced stub generator (GenerateOptions.forceStub=true).',
    );
  }

  if (!isKnownTemplateId(templateId)) {
    return withStubWarning(
      generateStubTree(plan, { ...options, templateId }),
      `Unknown templateId ${JSON.stringify(templateId)}; falling back to stub generator.`,
    );
  }

  const templateRoot = options.templateRoot ?? tryResolveDefaultTemplateRoot();
  if (templateRoot === undefined) {
    return withStubWarning(
      generateStubTree(plan, { ...options, templateId }),
      'Could not resolve templates/ directory; falling back to stub generator. ' +
        'Pass GenerateOptions.templateRoot or run from the AI App Factory checkout.',
    );
  }

  return generateFromTemplate(plan, templateRoot, templateId, {
    ...(options.apiCompanion !== undefined ? { apiCompanion: options.apiCompanion } : {}),
  });
}

function withStubWarning(tree: GeneratedTree, warning: string): GeneratedTree {
  return {
    files: tree.files,
    meta: {
      ...tree.meta,
      warnings: [...(tree.meta.warnings ?? []), warning],
    },
  };
}
