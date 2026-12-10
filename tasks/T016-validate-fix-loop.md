# T016 — Generate → validate → fix loop

```yaml
id: T016
title: Generate → validate → fix loop
agent: cursor
status: review
assignee: cursor
dependencies: [T015]
owns:
  - packages/validator/**
  - packages/pipeline/src/fix/**
  - packages/pipeline/src/run-pipeline.ts
  - packages/pipeline/src/run-pipeline.test.ts
  - packages/pipeline/src/types.ts
  - packages/pipeline/src/index.ts
  - packages/pipeline/README.md
  - packages/cli/**
  - tests/e2e/**
  - tasks/T016-validate-fix-loop.md
  - tasks/README.md
```

## Goal

Add an optional **generate → validate → fix** loop for packaged projects. Prototype stays
**offline**: deterministic stub fixer only, behind a clean `Fixer` interface so a real LLM
provider can plug in later. No network LLM calls.

## Scope

1. **Validator:** validate an existing output directory with allowlisted steps that apply to
   the project (`npm ci`/`install`, `typecheck`, `build`, `test` when present), timeouts, and
   structured results including parsed TypeScript diagnostics where feasible.
2. **Loop:** after packaging, when enabled, validate → ask `Fixer` for a patch → apply →
   re-validate; stop after max N iterations (default 3) or when green. Record every iteration
   in a JSON + human summary report.
3. **Deterministic fixer:** small safe rule set (missing known import, TS6133 unused var,
   missing `package.json` script). Most failures may remain unfixable.
4. **CLI:** `--validate` and `--max-fix-iterations`; exit code reflects final validation.
   Without `--validate`, validation/fix does **not** run (default generate+package unchanged
   for callers that omit the flag).
5. **Tests:** unit tests for the loop (fake validator/fixer) and diagnostic parsing; one e2e
   with `--validate` expecting green.
6. **Safety:** outDir marker/realpath/`--force` rules from T012 stay intact; fixer writes only
   inside the output dir.

## Acceptance criteria

- [x] `validateProject(dir)` returns structured step results + diagnostics
- [x] `Fixer.fix(failure, files) → patch | null` + deterministic implementation
- [x] Loop with configurable max iterations and iteration report
- [x] CLI `--validate` / `--max-fix-iterations`; default path skips validation
- [x] Unit + e2e tests; `npm ci && npm run ci && npm run test:e2e` pass
- [x] No edits under `packages/generator/src/codegen/*` or `templates/` (parallel T017)

## Out of scope

Real LLM fixer; Docker isolation; generator relation codegen (T017).

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/19
- **Summary:** Default: temp validate before package. With `--validate`: fix loop on temp copy (typecheck/build failures enter the loop); package fixed tree only if green. Rollback deletes created files; case-insensitive deny paths; `stdoutTail` on failed steps.
- **Blocked by:** none
- **Notes for orchestrator:** After #20 lands, merge `master` into this branch and resolve `tasks/README.md` + `packages/pipeline/README.md`.
