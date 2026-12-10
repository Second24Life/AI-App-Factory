import type { AppPlan, PlanModule } from '@aaf/core';

/** Shared `plan-manifest.json` body for stub and template generators. */
export function renderPlanManifest(plan: AppPlan, templateId: string | undefined): string {
  const manifest = {
    templateId: templateId ?? null,
    app: plan.app,
    modules: plan.modules.map((module: PlanModule) => ({
      id: module.id,
      title: module.title,
      kind: module.kind,
      featureIds: module.featureIds,
      entities: module.entities,
    })),
    entities: plan.entities.map((entity) => ({
      name: entity.name,
      plural: entity.plural,
      fields: entity.fields.map((field) => field.name),
    })),
    routes: plan.routes.map((route) => ({
      kind: route.kind,
      method: route.method,
      path: route.path,
      module: route.module,
      ...(route.entity !== undefined ? { entity: route.entity } : {}),
    })),
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
