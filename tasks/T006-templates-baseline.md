# T006 — Baseline app templates

```yaml
id: T006
title: Baseline app templates
agent: cursor
status: ready
assignee: null
dependencies: []
owns:
  - templates/**
```

## Goal

Add 1–2 minimal TypeScript templates under `templates/` that a generator can copy/substitute (e.g. `templates/node-api` and optionally `templates/vite-react`). Include package.json scripts: `typecheck`, `build`, `start` (or `dev`).

## Acceptance criteria

- [ ] At least one template builds in isolation after `npm install`  
- [ ] `templates/README.md` documents template IDs and expected placeholders (`{{appName}}`, etc.)  
- [ ] No secrets; dependencies pinned to sensible modern ranges  
- [ ] Template stays small (MVP-quality, not a full product)  

## Out of scope

Generator integration (T003/T007); fancy UI design.

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:**  
- **Notes for orchestrator:**  
