# T001 — Spec schema & intake types

```yaml
id: T001
title: Spec schema & intake types
agent: claude
status: in_progress
assignee: claude
dependencies: []
owns:
  - packages/core/**
  - packages/core/package.json
```

## Goal

Create `packages/core` with typed `AppSpec` (and related intake types), Zod (or equivalent) validation, and a pure `parseSpec` / `normalizeSpec` API used by later stages.

## Acceptance criteria

- [ ] npm workspace package `@aaf/core` exists and builds/typechecks  
- [ ] `AppSpec` covers: name, description, features[], constraints (stack hints), and optional UI/API flags  
- [ ] Invalid input fails with clear errors  
- [ ] Unit tests for happy path + validation failures  
- [ ] README section in package explaining exports  

## Out of scope

Planner logic, LLM calls, CLI flags parsing beyond types.

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:**  
- **Notes for orchestrator:**  
