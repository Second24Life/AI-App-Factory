# T008 — E2E smoke harness

```yaml
id: T008
title: E2E smoke harness
agent: cursor
status: review
assignee: cursor
dependencies: [T005, T007]
owns:
  - tests/e2e/**
  - .github/workflows/e2e.yml
```

## Goal

Add a smoke test that invokes the CLI/pipeline with a fixture prompt and asserts validation success (or a documented interim assertion while generation is stubbed). Optional CI workflow `e2e.yml` (manual or nightly).

## Acceptance criteria

- [x] Script or test under `tests/e2e/` runnable via npm script  
- [x] Fixture prompt checked into repo  
- [x] Clear skip/fail behavior if pipeline not ready  
- [x] Docs in `tests/e2e/README.md`  
- [x] Optional workflow does not block PR CI unless owner opts in  

## Out of scope

Large eval suites; multi-provider benchmarks.

## Unblock criteria

T005 + T007 merged enough to invoke end-to-end.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/10
- **Summary:** Added `tests/e2e` CLI smoke (fixture prompt → `aaf` → stub generate + real validate) with skip/fail rules, template copy/substitute/install/typecheck/build checks, `npm run test:e2e`, and optional `.github/workflows/e2e.yml` (workflow_dispatch + nightly only).
- **Blocked by:** none (stacked on T007 branch)
- **Notes for orchestrator:** Merge **after** T007 (#9). Base branch is `cursor/t007-pipeline-orchestrator-ce30`. Root `package.json` gained `test:e2e` only (not wired into `npm run ci`). Smoke requires `--json` `validation` with all steps passed; does **not** assume intake feature extraction / plan entities or routes. Review follow-ups: Windows `npm.cmd`+shell, `childEnv` from `@aaf/validator`, `tests/**/*.ts` in root tsconfig, `permissions: contents: read` on e2e workflow.
