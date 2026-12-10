import { normalizeSpec } from '../spec/parse.js';
import type { AppSpec } from '../spec/types.js';
import { checkPlan } from './check.js';
import { buildHeuristicPlan } from './heuristics.js';
import type { LlmPort } from './llm-port.js';
import { refineEntityFields } from './llm-refine.js';
import { attachEntityRelations } from './relations.js';
import type { AppPlan } from './types.js';

export interface PlanAppOptions {
  /**
   * Optional model port. Without it the planner is fully deterministic and makes no
   * network calls. With it, the model may refine entity fields; failures fall back
   * to heuristics and are reported in `plan.warnings`.
   */
  llm?: LlmPort;
  signal?: AbortSignal;
}

export class PlanInvariantError extends Error {
  readonly issues: ReturnType<typeof checkPlan>;

  constructor(issues: ReturnType<typeof checkPlan>) {
    super(
      `Planner produced an invalid plan:\n${issues.map((i) => `- ${i.path}: ${i.message}`).join('\n')}`,
    );
    this.name = 'PlanInvariantError';
    this.issues = issues;
  }
}

/**
 * Planner stage: `AppSpec` → `AppPlan`.
 * The spec is re-normalized first (idempotent), so a hand-built object is accepted too;
 * invalid specs throw `SpecValidationError`. A plan that breaks invariants throws
 * `PlanInvariantError` (a planner bug, not a user error).
 */
export async function planApp(spec: AppSpec, options: PlanAppOptions = {}): Promise<AppPlan> {
  const normalized = normalizeSpec(spec);
  let plan = buildHeuristicPlan(normalized);
  if (options.llm) plan = await refineEntityFields(plan, normalized, options.llm, options.signal);

  // Re-attach catalog relations after LLM field refine so FK fields / relations survive.
  const hasAuth = plan.modules.some((module) => module.kind === 'auth');
  plan = {
    ...plan,
    entities: attachEntityRelations(plan.entities, { hasAuth }),
  };

  const issues = checkPlan(plan);
  if (issues.length > 0) throw new PlanInvariantError(issues);
  return plan;
}
