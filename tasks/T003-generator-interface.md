# T003 — Generator package interface

```yaml
id: T003
title: Generator package interface
agent: claude
status: review
assignee: claude
dependencies: [T001]
owns:
  - packages/generator/**
```

## Goal

Create `@aaf/generator` with a clear interface `generate(plan, options) → GeneratedTree` (in-memory file map). Include a stub implementation that emits a minimal placeholder tree so pipeline/CLI can integrate before templates mature.

## Acceptance criteria

- [x] Package typechecks and is wired in workspaces  
- [x] Exported types: `GeneratedTree`, `GenerateOptions`, `generate`  
- [x] Stub generator produces ≥3 files including a README  
- [x] Unit test asserts file paths/content presence  
- [x] Package README describes how templates will plug in later  

## Out of scope

Full template engine; reading from `templates/` (Cursor T006) — only define hooks/options for template root path.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/4
- **Summary:** Added `@aaf/generator`: async `generate(plan, options) → GeneratedTree` (in-memory `files` map + `meta`), `GenerateOptions` with `templateRoot`/`templateId` hooks, stub emitting README/package.json/tsconfig/src/index.ts/.gitignore, `isSafeTreePath` helper, unit tests, README on template plug-in.
- **Blocked by:** none
- **Notes for orchestrator:** After merging master (T002), `generate` takes the planner's `AppPlan` from `@aaf/core` directly (the interim `GeneratorPlan`/`GeneratorSpec` types were removed); the stub reads `plan.app` and `plan.modules` and ignores routes/entities/files for now. `@aaf/core` root now re-exports the planner (owner-approved change outside `owns:`). Suggested next: T007 can call `generate(await planApp(spec))`.
