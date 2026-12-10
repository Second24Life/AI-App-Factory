import path from 'node:path';

import type { AppPlan } from '@aaf/core';

import { applyEntityCodegen } from '../codegen/apply.js';
import { renderPlanManifest } from '../manifest.js';
import type { GeneratedTree } from '../types.js';
import { TEMPLATE_GENERATOR_ID, type KnownTemplateId } from './ids.js';
import { loadTemplateFiles } from './load.js';
import { enhanceReadmeWithPlan } from './readme.js';
import { buildPlaceholders, substitutePlaceholders } from './substitute.js';

export interface GenerateFromTemplateOptions {
  /** True when a node-api tree is emitted alongside this vite-react tree. */
  apiCompanion?: boolean;
}

/**
 * Copy `templateRoot/templateId/**` into an in-memory tree, substitute placeholders,
 * emit entity/feature codegen, add plan-manifest.json, and list plan features in README.
 */
export async function generateFromTemplate(
  plan: AppPlan,
  templateRoot: string,
  templateId: KnownTemplateId,
  options: GenerateFromTemplateOptions = {},
): Promise<GeneratedTree> {
  const templateDir = path.join(templateRoot, templateId);
  const rawFiles = await loadTemplateFiles(templateDir);
  const placeholders = buildPlaceholders({
    slug: plan.app.slug,
    name: plan.app.name,
    description: plan.app.description,
  });

  const files: Record<string, string> = {};
  for (const rel of Object.keys(rawFiles).sort()) {
    files[rel] = substitutePlaceholders(rawFiles[rel]!, placeholders);
  }

  const contract = applyEntityCodegen(plan, templateId, files, {
    ...(options.apiCompanion !== undefined ? { apiCompanion: options.apiCompanion } : {}),
  });

  if (files['README.md'] !== undefined) {
    files['README.md'] = enhanceReadmeWithPlan(files['README.md'], plan, contract);
  } else {
    files['README.md'] = enhanceReadmeWithPlan(
      `# ${placeholders.appTitle}\n\n${placeholders.appDescription}\n`,
      plan,
      contract,
    );
  }

  files['plan-manifest.json'] = renderPlanManifest(plan, templateId, contract);

  // Re-insert in sorted key order for a stable `Object.keys` / JSON shape.
  const ordered: Record<string, string> = {};
  for (const key of Object.keys(files).sort()) {
    ordered[key] = files[key]!;
  }

  return {
    files: ordered,
    meta: {
      generator: TEMPLATE_GENERATOR_ID,
      slug: plan.app.slug,
      templateId,
    },
  };
}
