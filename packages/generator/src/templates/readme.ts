import type { AppPlan } from '@aaf/core';

import type { CodegenContract } from '../codegen/types.js';

/**
 * Insert Features / Entities / TODO sections from the plan into a template README.
 * Prefers placing them before `## Requirements` (present in both starters).
 */
export function enhanceReadmeWithPlan(
  readme: string,
  plan: AppPlan,
  contract?: CodegenContract,
): string {
  const sections = renderPlanSections(plan, contract);
  if (sections.length === 0) return readme.endsWith('\n') ? readme : `${readme}\n`;

  const block = `${sections.join('\n')}\n`;
  const marker = '\n## Requirements\n';
  if (readme.includes(marker)) {
    return readme.replace(marker, `\n${block}${marker.slice(1)}`);
  }
  const trimmed = readme.replace(/\s+$/, '');
  return `${trimmed}\n\n${block}`;
}

function renderPlanSections(plan: AppPlan, contract?: CodegenContract): string[] {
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
  const todos = contract?.featureTodos ?? [];
  if (todos.length > 0) {
    lines.push('## TODO (ungenerated features)', '');
    for (const todo of todos) {
      lines.push(`- [ ] **${todo.title}** (\`${todo.id}\`): ${todo.note}`);
    }
    lines.push('');
  }
  if (contract && (contract.crudEntities.length > 0 || contract.hasAuth)) {
    lines.push('## Generated code', '');
    if (contract.crudEntities.length > 0) {
      lines.push(`- CRUD for: ${contract.crudEntities.map((entity) => entity.name).join(', ')}`);
    }
    if (contract.hasAuth) {
      lines.push('- Auth stub (register/login or local session)');
    }
    if (contract.hasApi) {
      lines.push('- API surface enabled in the plan');
    }
    lines.push('');
  }
  return lines;
}
