# T004 — Validator build runner

```yaml
id: T004
title: Validator build runner
agent: claude
status: review
assignee: claude
dependencies: [T001]
owns:
  - packages/validator/**
```

## Goal

Create `@aaf/validator` that writes a `GeneratedTree` to a temp directory and runs allowlisted commands (e.g. `npm install`, `npm run typecheck`, `npm run build`), returning a structured `ValidationReport`.

## Acceptance criteria

- [x] Package typechecks; workspace entry added if not present  
- [x] `validate(tree, options) → ValidationReport` with per-step logs + exit codes  
- [x] Commands are allowlisted (no free-form shell from callers without review)  
- [x] Temp dirs cleaned up unless `keepTemp: true`  
- [x] Test with a tiny fixture tree that intentionally passes or fails  

## Out of scope

Repair loops; Docker isolation (document as follow-up).

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/5
- **Summary:** Added `@aaf/validator`: `validate(tree, options)` writes the tree to a temp dir, runs allowlisted npm steps (`install`/`typecheck`/`lint`/`build`/`test`), and returns a `ValidationReport` with per-step logs, exit codes, timeouts and skipped steps. Also guards against path traversal and cleans up the temp dir unless `keepTemp`. 17 tests.
- **Blocked by:** none
- **Notes for orchestrator:** Accepts a structural `ValidatorTree` until T003's `GeneratedTree` lands, so check that they line up when T003 merges. `package-lock.json` gained a workspace link entry (needed for `npm ci`); T003 will touch the same spot. Follow-ups: Docker/sandbox isolation and scrubbing secrets from the child env.
