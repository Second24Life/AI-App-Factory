# T002 — Planner module skeleton

```yaml
id: T002
title: Planner module skeleton
agent: claude
status: ready
assignee: null
dependencies: [T001]
owns:
  - packages/core/src/planner/**
```

## Goal

Add an `AppPlan` type and a `planApp(spec): Promise<AppPlan>` skeleton inside `@aaf/core` that turns a validated spec into a structured plan (modules, entities, routes, file manifest). Use a deterministic stub/heuristics first; define an `LlmPort` interface for future model calls without wiring a real provider.

## Acceptance criteria

- [ ] `AppPlan` type documented and exported  
- [ ] `planApp` returns a valid plan for at least one fixture spec  
- [ ] `LlmPort` interface defined; planner accepts optional injection  
- [ ] No network calls in default/stub mode  
- [ ] Tests with fixture spec → expected shape  

## Out of scope

Real LLM provider implementation; writing files to disk.

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:**  
- **Notes for orchestrator:**  
