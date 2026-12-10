import type { AppPlan } from '@aaf/core';

/**
 * Insert Features / Entities sections from the plan into a template README.
 * Prefers placing them before `## Requirements` (present in both starters).
 */
export function enhanceReadmeWithPlan(readme: string, plan: AppPlan): string {
  const sections = renderPlanSections(plan);
  if (sections.length === 0) return readme.endsWith('\n') ? readme : `${readme}\n`;

  const block = `${sections.join('\n')}\n`;
  const marker = '\n## Requirements\n';
  if (readme.includes(marker)) {
    return readme.replace(marker, `\n${block}${marker.slice(1)}`);
  }
  const trimmed = readme.replace(/\s+$/, '');
  return `${trimmed}\n\n${block}`;
}

function renderPlanSections(plan: AppPlan): string[] {
  const lines: string[] = [];
  if (plan.modules.length > 0) {
    lines.push('## Features', '');
    for (const module of plan.modules) {
      lines.push(`- **${module.title}** (${module.kind})`);
    }
    lines.push('');
  }
  if (plan.entities.length > 0) {
    lines.push('## Entities', '');
    for (const entity of plan.entities) {
      lines.push(`- **${entity.name}** (\`${entity.plural}\`)`);
    }
    lines.push('');
  }
  return lines;
}
