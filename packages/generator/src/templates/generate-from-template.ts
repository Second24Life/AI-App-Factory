import path from 'node:path';

import type { AppPlan } from '@aaf/core';

import { renderPlanManifest } from '../manifest.js';
import type { GeneratedTree } from '../types.js';
import { TEMPLATE_GENERATOR_ID, type KnownTemplateId } from './ids.js';
import { loadTemplateFiles } from './load.js';
import { enhanceReadmeWithPlan } from './readme.js';
import { buildPlaceholders, substitutePlaceholders } from './substitute.js';

/**
 * Copy `templateRoot/templateId/**` into an in-memory tree, substitute placeholders,
 * add plan-manifest.json, and list plan features/entities in README.md.
 */
export async function generateFromTemplate(
  plan: AppPlan,
  templateRoot: string,
  templateId: KnownTemplateId,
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

  if (files['README.md'] !== undefined) {
    files['README.md'] = enhanceReadmeWithPlan(files['README.md'], plan);
  } else {
    files['README.md'] = enhanceReadmeWithPlan(
      `# ${placeholders.appTitle}\n\n${placeholders.appDescription}\n`,
      plan,
    );
  }

  files['plan-manifest.json'] = renderPlanManifest(plan, templateId);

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
