# T003 — Generator package interface

```yaml
id: T003
title: Generator package interface
agent: claude
status: ready
assignee: null
dependencies: [T001]
owns:
  - packages/generator/**
```

## Goal

Create `@aaf/generator` with a clear interface `generate(plan, options) → GeneratedTree` (in-memory file map). Include a stub implementation that emits a minimal placeholder tree so pipeline/CLI can integrate before templates mature.

## Acceptance criteria

- [ ] Package typechecks and is wired in workspaces  
- [ ] Exported types: `GeneratedTree`, `GenerateOptions`, `generate`  
- [ ] Stub generator produces ≥3 files including a README  
- [ ] Unit test asserts file paths/content presence  
- [ ] Package README describes how templates will plug in later  

## Out of scope

Full template engine; reading from `templates/` (Cursor T006) — only define hooks/options for template root path.

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:**  
- **Notes for orchestrator:**  
