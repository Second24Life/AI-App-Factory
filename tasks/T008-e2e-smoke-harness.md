# T008 — E2E smoke harness

```yaml
id: T008
title: E2E smoke harness
agent: cursor
status: blocked
assignee: null
dependencies: [T005, T007]
owns:
  - tests/e2e/**
  - .github/workflows/e2e.yml
```

## Goal

Add a smoke test that invokes the CLI/pipeline with a fixture prompt and asserts validation success (or a documented interim assertion while generation is stubbed). Optional CI workflow `e2e.yml` (manual or nightly).

## Acceptance criteria

- [ ] Script or test under `tests/e2e/` runnable via npm script  
- [ ] Fixture prompt checked into repo  
- [ ] Clear skip/fail behavior if pipeline not ready  
- [ ] Docs in `tests/e2e/README.md`  
- [ ] Optional workflow does not block PR CI unless owner opts in  

## Out of scope

Large eval suites; multi-provider benchmarks.

## Unblock criteria

T005 + T007 merged enough to invoke end-to-end.

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:** T005, T007  
- **Notes for orchestrator:**  
