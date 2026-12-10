# T009 — Intake feature extraction (deterministic)

```yaml
id: T009
title: Intake feature extraction (deterministic)
agent: cursor
status: review
assignee: cursor
dependencies: [T007]
owns:
  - packages/pipeline/**
  - packages/cli/src/**
  - packages/generator/src/stub.ts
  - packages/generator/src/generate.test.ts
  - packages/core/src/planner/types.ts
  - tasks/T009-intake-feature-extraction.md
  - tasks/README.md
```

## Goal

Make Spec Intake extract a **template choice**, a **feature list**, and obvious **entity names** from the free-text prompt so the planner and generator see more than a core-only plan. Keep the extractor **deterministic and offline** (no real LLM / network). Leave a clean interface so a real LLM extractor can be plugged in later behind a flag.

## Acceptance criteria

- [x] Documented keyword/rule catalog (RU + EN) covering at least: auth, database/CRUD entities, REST API, frontend UI, file upload, search  
- [x] Deterministic `FeatureExtractor` with a rules implementation; LLM seam exists but is not used by default  
- [x] Unknown / empty / garbage prompts fall back to today’s core-only behaviour (never throw from extraction)  
- [x] Template choice is `node-api` or `vite-react` (matching `templates/`)  
- [x] Extracted features flow through `AppSpec` → `AppPlan` (extend `AppPlan` compatibly if needed)  
- [x] Generator surfaces features in the plan/manifest (no full feature codegen)  
- [x] CLI `--json` includes extracted features  
- [x] Unit tests for the extractor (RU + EN, empty/garbage, multiple features)  
- [x] Pipeline-level test: a feature-rich prompt yields a non-core-only plan  
- [x] `npm run ci` and `npm run test:e2e` pass; Windows-safe (no POSIX-only shell)

## Out of scope

Real LLM calls; full feature codegen (auth routes impl, CRUD handlers, UI pages); template file copying from `templates/`.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/12
- **Summary:** Deterministic intake feature extraction via RU/EN keyword catalog; capability flags (api/ui/database) no longer invent planner entities; Unicode word boundaries + negation; async extractor with `source` / LLM fallback warning; CLI `--json` entities from `plan.entities` only.
- **Blocked by:** none
- **Notes for orchestrator:** Catalog lives in `packages/pipeline/src/features/catalog.ts`. Full template-backed codegen remains a follow-up. Compatible `AppPlan.templateId?: string` added in `@aaf/core`. Review fixes landed on the same PR branch.
