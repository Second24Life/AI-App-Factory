# T007 — Pipeline orchestrator wiring

```yaml
id: T007
title: Pipeline orchestrator wiring
agent: cursor
status: blocked
assignee: null
dependencies: [T001, T002, T003, T004]
owns:
  - packages/pipeline/**
```

## Goal

Create `@aaf/pipeline` that runs Spec Intake → Planner → Generate → Validate → Package and returns a single result object. CLI (T005) should call this package. Use stubs if some packages only expose interfaces.

## Acceptance criteria

- [ ] `runPipeline(input) → PipelineResult` implemented  
- [ ] Stage errors are typed and include stage name  
- [ ] Successful path writes output directory via options  
- [ ] Unit/integration test with stubbed stages OR real stubs from T002–T004  
- [ ] Package README sequence diagram / step list  

## Out of scope

LLM repair loops; hosted API.

## Unblock criteria

Merge (or land draft packages for) T001–T004 so imports resolve.

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:** T001–T004  
- **Notes for orchestrator:**  
