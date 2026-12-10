# T002 — Planner module skeleton

```yaml
id: T002
title: Planner module skeleton
agent: claude
status: review
assignee: claude
dependencies: [T001]
owns:
  - packages/core/src/planner/**
```

## Goal

Add an `AppPlan` type and a `planApp(spec): Promise<AppPlan>` skeleton inside `@aaf/core` that turns a validated spec into a structured plan (modules, entities, routes, file manifest). Use a deterministic stub/heuristics first; define an `LlmPort` interface for future model calls without wiring a real provider.

## Acceptance criteria

- [x] `AppPlan` type documented and exported (from `packages/core/src/planner/index.ts`; root re-export pending — see Report)  
- [x] `planApp` returns a valid plan for at least one fixture spec  
- [x] `LlmPort` interface defined; planner accepts optional injection  
- [x] No network calls in default/stub mode  
- [x] Tests with fixture spec → expected shape  

## Out of scope

Real LLM provider implementation; writing files to disk.

## Report

- **PR:** (see PR titled "[T002] Planner skeleton: AppPlan, planApp, LlmPort")  
- **Summary:** `packages/core/src/planner/` — documented `AppPlan` type; deterministic heuristic `planApp(spec, { llm? })` (modules, entities, API/page routes, sorted file manifest); `LlmPort` interface with optional entity-field refinement that falls back to heuristics on error; `checkPlan` invariants; 11 tests on fixture specs.  
- **Blocked by:** none  
- **Notes for orchestrator:** Planner is not re-exported from the `@aaf/core` root because `packages/core/src/index.ts` is outside T002's `owns:`. Suggested follow-up: add `export * from './planner/index.js';` to that file plus a row in `packages/core/README.md`. `DEFAULT_STACK` assumes `hono` + `memory` (open decisions 3 and 5). Suggested next: T007 can consume `planApp` once re-exported.  
