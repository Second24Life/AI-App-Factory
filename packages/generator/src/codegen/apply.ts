import type { AppPlan } from '@aaf/core';

import type { KnownTemplateId } from '../templates/ids.js';
import { buildCodegenContract } from './contract.js';
import { applyNodeApiCodegen } from './node-api.js';
import type { CodegenContract } from './types.js';
import { applyViteReactCodegen } from './vite-react.js';

export interface ApplyEntityCodegenOptions {
  /** True when a node-api tree is emitted alongside this vite-react tree. */
  apiCompanion?: boolean;
}

/** Run template-specific entity/feature codegen over an in-memory file tree. */
export function applyEntityCodegen(
  plan: AppPlan,
  templateId: KnownTemplateId,
  files: Record<string, string>,
  options: ApplyEntityCodegenOptions = {},
): CodegenContract {
  const contract = buildCodegenContract(plan, {
    templateId,
    ...(options.apiCompanion !== undefined ? { apiCompanion: options.apiCompanion } : {}),
  });
  if (templateId === 'node-api') {
    applyNodeApiCodegen(files, contract, { name: plan.app.name, slug: plan.app.slug });
  } else if (templateId === 'vite-react') {
    applyViteReactCodegen(files, contract, {
      name: plan.app.name,
      description: plan.app.description,
    });
  }
  return contract;
}
