# T004 — Validator build runner

```yaml
id: T004
title: Validator build runner
agent: claude
status: ready
assignee: null
dependencies: [T001]
owns:
  - packages/validator/**
```

## Goal

Create `@aaf/validator` that writes a `GeneratedTree` to a temp directory and runs allowlisted commands (e.g. `npm install`, `npm run typecheck`, `npm run build`), returning a structured `ValidationReport`.

## Acceptance criteria

- [ ] Package typechecks; workspace entry added if not present  
- [ ] `validate(tree, options) → ValidationReport` with per-step logs + exit codes  
- [ ] Commands are allowlisted (no free-form shell from callers without review)  
- [ ] Temp dirs cleaned up unless `keepTemp: true`  
- [ ] Test with a tiny fixture tree that intentionally passes or fails  

## Out of scope

Repair loops; Docker isolation (document as follow-up).

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:**  
- **Notes for orchestrator:**  
