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
- [x] Ownership marker `.aaf-output.json`; `--force` clears only marked dirs; `.git` without marker refused
- [x] Refuse dangerous paths via realpath: filesystem/UNC root, home + ancestors, cwd, factory repo root + ancestors, factory `.git`; symlink-into-home refused; `--out` symlink refused
- [x] Atomic replace (temp → rename out aside → rename temp in → delete old) with rollback on failure
- [x] Without `--force`, existing non-empty `outDir` → clear error as today (`Output directory is not empty`)
- [x] outDir existence/overwrite check runs before intake/plan/generate/validate (fail fast)
- [x] Tests cover marker/.git/home-ancestor/symlink/rollback/win32; injectable OutDirOptions; shared `isNonEmptyDir`
- [x] Marker documented in `--help` and CLI/pipeline READMEs
- [x] Task board updated (T001–T006 + T010 done; T011/T012 rows); this task file added
- [x] `npm run ci` and `npm run test:e2e` pass
- [x] Do not touch `packages/generator` or `templates/` (parallel T011)

## Out of scope

Template-based generation (T011); changing CLI flag names; writing outside `packages/pipeline` except the task board.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/14
- **Summary:** Ownership marker `.aaf-output.json`; `--force` only clears marked dirs; realpath safety (home/repo/.git/symlinks/win32); atomic replace with rollback; fail-fast outDir gate.
- **Blocked by:** none (will merge `master` after T011/#15 lands — not yet)
- **Notes for orchestrator:** Review deletion-safety fixes pushed on same branch. `npm ci && npm run ci && npm run test:e2e` green locally.
