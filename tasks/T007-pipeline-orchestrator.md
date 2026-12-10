# T007 — Pipeline orchestrator wiring

```yaml
id: T007
title: Pipeline orchestrator wiring
agent: cursor
status: review
assignee: cursor
dependencies: [T001, T002, T003, T004]
owns:
  - packages/pipeline/**
```

## Goal

Create `@aaf/pipeline` that runs Spec Intake → Planner → Generate → Validate → Package and returns a single result object. CLI (T005) should call this package. Use stubs if some packages only expose interfaces.

## Acceptance criteria

- [x] `runPipeline(input) → PipelineResult` implemented  
- [x] Stage errors are typed and include stage name  
- [x] Successful path writes output directory via options  
- [x] Unit/integration test with stubbed stages OR real stubs from T002–T004  
- [x] Package README sequence diagram / step list  

## Out of scope

LLM repair loops; hosted API.

## Unblock criteria

Merge (or land draft packages for) T001–T004 so imports resolve.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/9
- **Summary:** Added `@aaf/pipeline` orchestrating intake → plan → generate → validate → package offline (heuristic planner, stub generator). Moved pipeline types out of CLI; CLI calls real `runPipeline` and exits `3` on stub stages. Restricted validator child env to an allowlist (case-insensitive). Package refuses non-empty `outDir` unless `overwrite` / CLI `--force`. JSON summaries include compact `validation` steps. Catch-all errors use the current stage; failed validation returns `plan`.
- **Blocked by:** none
- **Notes for orchestrator:** Owner-approved CLI wiring + validator env allowlist included. Prototype stays on fake/stub LLM only (no provider). **Follow-up:** intake currently maps the whole prompt to `description`/`name` and does **not** extract features from free text — leave feature extraction for a later task. Also: real generator + optional LLM behind a flag. Stack T008 on this branch.
