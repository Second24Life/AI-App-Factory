# T001 — Spec schema & intake types

```yaml
id: T001
title: Spec schema & intake types
agent: claude
status: review
assignee: claude
dependencies: []
owns:
  - packages/core/**
  - packages/core/package.json
```

## Goal

Create `packages/core` with typed `AppSpec` (and related intake types), Zod (or equivalent) validation, and a pure `parseSpec` / `normalizeSpec` API used by later stages.

## Acceptance criteria

- [x] npm workspace package `@aaf/core` exists and builds/typechecks  
- [x] `AppSpec` covers: name, description, features[], constraints (stack hints), and optional UI/API flags  
- [x] Invalid input fails with clear errors  
- [x] Unit tests for happy path + validation failures  
- [x] README section in package explaining exports  

## Out of scope

Planner logic, LLM calls, CLI flags parsing beyond types.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/2  
- **Summary:** `@aaf/core` adds `AppSpec` / `AppSpecInput` types, Zod schemas, and `parseSpec` (result object) / `normalizeSpec` (throws `SpecValidationError`). Errors carry readable paths such as `features[2].priority`. 16 unit tests.  
- **Blocked by:** none  
- **Notes for orchestrator:**
  - Root `npm test` only globs `src/**/*.test.ts`, so CI does not run `packages/core` tests yet (root lint and typecheck do cover them). Suggest a follow-up task that changes root `package.json` `test` to also run workspace tests (e.g. `npm test --workspaces --if-present`).
  - `package-lock.json` changed only because the new workspace and `zod` were added (unavoidable for a new workspace package).
  - Stack hints are free-form strings until the HTTP framework, UI and database decisions in `docs/architecture-mvp.md` are made.
  - Suggested next: T002 (planner skeleton), T003, and T004 can now start from `@aaf/core`.  
