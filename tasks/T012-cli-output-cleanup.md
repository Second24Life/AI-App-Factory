# T012 — CLI output cleanup (`--force` + fail-fast outDir)

```yaml
id: T012
title: CLI output cleanup (--force clears stale files; fail-fast outDir check)
agent: cursor
status: review
assignee: cursor
dependencies: [T007, T008]
owns:
  - packages/pipeline/src/out-dir.ts
  - packages/pipeline/src/out-dir.test.ts
  - packages/pipeline/src/run-pipeline.ts
  - packages/pipeline/src/run-pipeline.test.ts
  - packages/pipeline/src/types.ts
  - packages/pipeline/src/index.ts
  - packages/pipeline/README.md
  - tasks/T012-cli-output-cleanup.md
  - tasks/README.md
```

## Goal

Make `--force` / `overwrite` leave `outDir` containing **exactly** the newly generated tree (remove stale files), refuse dangerous clean targets with a clear error, and move the outDir existence/overwrite check **before** expensive pipeline stages (fail fast) without changing successful-run output.

## Acceptance criteria

- [x] With `overwrite` / CLI `--force`, stale files already present in `outDir` are removed; result matches the new generated tree
- [x] Refuse to clear/use dangerous paths: filesystem root, home directory, cwd / repo root, ancestors of cwd; clear error message
- [x] Without `--force`, existing non-empty `outDir` → clear error as today (`Output directory is not empty`)
- [x] outDir existence/overwrite check runs before intake/plan/generate/validate (fail fast); successful-run output unchanged
- [x] Tests cover: stale removal, refusal cases, fail-fast ordering; Windows-compatible path checks
- [x] Task board updated (T001–T006 + T010 done; T011/T012 rows); this task file added
- [x] `npm run ci` and `npm run test:e2e` pass
- [x] Do not touch `packages/generator` or `templates/` (parallel T011)

## Out of scope

Template-based generation (T011); changing CLI flag names; writing outside `packages/pipeline` except the task board.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/14
- **Summary:** Added safe `outDir` helpers; fail-fast check before expensive stages; `--force` clears stale tree after successful validation.
- **Blocked by:** none
- **Notes for orchestrator:** T011 may land in parallel; this PR only touches pipeline + tasks board. `npm run ci` and `npm run test:e2e` green locally.
