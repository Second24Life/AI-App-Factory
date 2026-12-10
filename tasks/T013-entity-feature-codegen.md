# T013 — Entity / feature codegen into templates

```yaml
id: T013
title: Entity / feature codegen into templates
agent: cursor
status: review
assignee: cursor
dependencies: [T011]
owns:
  - packages/generator/**
  - packages/generator/README.md
  - templates/README.md
  - tests/e2e/**
  - tasks/T013-entity-feature-codegen.md
  - tasks/README.md
```

## Goal

Turn `AppPlan` entities and features into real generated source inside the chosen
starter template (`node-api` / `vite-react`), deterministically, with **no network
LLM calls**. Fake/stub LLM only; a real LLM may land later behind a flag.

## Scope

1. Typed per-entity codegen contract (name, fields; default fields when empty).
2. `node-api`: model, in-memory repository, REST CRUD + validation; auth stub when
   `auth` is present; register routes in the app entry.
3. `vite-react`: typed model, list + create/edit pages, navigation; login stub when
   `auth`; typed API client when `plan.api` is true.
4. Non-entity features (`search`, `file-upload`, …): cheap stubs or README / manifest
   TODOs — do not invent fake entities.
5. Generated apps must install / typecheck / build via `@aaf/validator`; identifiers
   sanitized (Cyrillic → transliteration / safe fallback); strings properly escaped.
6. Unit tests per template + e2e CLI cases from `os.tmpdir()`.
7. Update READMEs and `tasks/README.md`. Keep `run-pipeline.ts` changes minimal
   (parallel T012).

## Acceptance criteria

- [x] Codegen contract + safe identifiers / string escaping
- [x] `node-api` CRUD + optional auth stub
- [x] `vite-react` pages + optional auth + optional API client
- [x] Feature TODOs without fake entities
- [x] Validator install/typecheck/build still passes
- [x] Unit + e2e tests green (`npm run ci`, `npm run test:e2e`)

## Out of scope

Real LLM codegen; editing `packages/pipeline/src/out-dir.ts` (T012); inventing entities
for capability features.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/16
- **Summary:** Deterministic entity/feature codegen overlay for `node-api` and `vite-react`; auth stubs; feature TODOs; no pipeline/`run-pipeline.ts` edits.
- **Blocked by:** none
- **Notes for orchestrator:** Parallel T012 owns `out-dir` / heavy `run-pipeline` changes — this PR left pipeline sources untouched. «комментарии» still not an intake entity (catalog gap). «with users» alone does not enable auth.
