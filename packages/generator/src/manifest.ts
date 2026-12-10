import type { AppPlan, PlanModule } from '@aaf/core';

import type { CodegenContract } from './codegen/types.js';

/** Shared `plan-manifest.json` body for stub and template generators. */
export function renderPlanManifest(
  plan: AppPlan,
  templateId: string | undefined,
  contract?: CodegenContract,
): string {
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
    codegen: contract
      ? {
          crudEntities: contract.crudEntities.map((entity) => ({
            name: entity.name,
            plural: entity.plural,
            fields: entity.fields.map((field) => field.name),
          })),
          hasAuth: contract.hasAuth,
          hasApi: contract.hasApi,
          hasUi: contract.hasUi,
          featureTodos: contract.featureTodos,
        }
      : null,
  };
  return `${JSON.stringify(manifest, null, 2)}\n`;
}
