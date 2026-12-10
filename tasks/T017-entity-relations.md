# T017 — Entity relations in intake and codegen

```yaml
id: T017
title: Entity relations in intake and codegen
agent: cursor
status: review
assignee: cursor
dependencies: [T015]
owns:
  - packages/core/src/planner/**
  - packages/core/src/planner/README.md
  - packages/pipeline/src/features/**
  - packages/pipeline/README.md
  - packages/generator/src/codegen/**
  - packages/generator/README.md
  - tests/e2e/**
  - tasks/T017-entity-relations.md
  - tasks/README.md
```

## Goal

Add **belongs-to / one-to-many** relations between entities end-to-end: catalog defaults →
plan schema → node-api + vite-react codegen. Stay **offline** (rule-based intake only; no
network LLM calls). Output must stay deterministic.

## Scope

1. **Model:** extend plan/entity schema with typed relations (`belongs-to`); FK fields
   (e.g. `Comment.postId` → `Post`, `Note.userId` when auth exists). Validate in
   `checkPlan`. Plans without `relations` stay valid (backward compatible).
2. **Intake / catalog:** infer obvious relations from a **default map in the catalog**
   (not ad-hoc scattered code). Comment→Post when both present; ownership by `User`
   when auth is enabled. Negated entities (T015) must not create relations. Tests with
   RU/EN prompts (e.g. «блог: посты и комментарии», `tasks with comments`,
   «посты и комментарии, без авторизации»).
3. **node-api:** FK in models + validation (`400` if missing/invalid type; `404` if
   parent does not exist — documented); nested routes
   `GET|POST /api/{parent}/:id/{children}` alongside flat CRUD; **cascade** on parent
   delete (documented + tested). Keep CORS, auth stub, 400/413, RESERVED names.
4. **vite-react:** parent selector (dropdown) on child create/edit; parent detail page
   lists children + add-child form; mock and API modes; seed mock store with related
   sample records.
5. **Tests:** generator unit tests (both templates + relation); generated `npm test`
   covers nested routes + FK; e2e blog (posts + comments) install/typecheck/build/test
   green.

## Acceptance criteria

- [x] `PlanEntity.relations?` typed + `checkPlan` validates targets / FK fields
- [x] Catalog default relation map; negation skips relations; RU/EN intake tests
- [x] node-api: FK, nested routes, cascade delete, 400 vs 404 documented
- [x] vite-react: parent dropdown, detail+children, mock seed; mock + API modes
- [x] Generator + e2e tests green; `npm ci && npm run ci && npm run test:e2e`
- [x] Task board updated; PR opened (do not merge)

## Out of scope

Real LLM; CLI flags; validation/fix-loop package work (T016); merging this PR.

## Design notes

| Decision | Choice |
|----------|--------|
| Parent missing on create/update | **404** `{ error: '… not found' }` |
| Missing / wrong-type FK | **400** (same as other field validation) |
| Parent delete | **cascade** — delete children that reference the parent |
| Relation kinds (MVP) | `belongs-to` on the child (implies one-to-many on the parent) |

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/20
- **Summary:** Belongs-to relations via `CATALOG_RELATIONS` / planner; node-api FK+nested+cascade; vite parent select + detail children + mock seed. Follow-up: ownership `userId` from auth token (reject spoof / PATCH owner change); nested test bodies no longer duplicate `userId`; vite drops manual `userId` input (stub session supplies it); FK form labels use parent entity name; `checkPlan` rejects non-string FK types.
- **Blocked by:** none
- **Notes for orchestrator:** Parallel T016 (#19) should rebase onto this after merge. Example prompts: `блог: посты и комментарии`; `Blog API with posts and comments and login`.
