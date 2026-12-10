# T006 — Baseline app templates

```yaml
id: T006
title: Baseline app templates
agent: cursor
status: review
assignee: claude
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

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/8
- **Summary:** Added `templates/node-api` (node:http, zero runtime deps, scripts `dev`/`typecheck`/`test`/`build`/`start`) and `templates/vite-react` (React 19 + Vite 8, scripts `dev`/`typecheck`/`build`/`start`). Each has a `template.json` manifest (id, placeholders, commands). `templates/README.md` documents IDs, placeholders (`{{appName}}`, `{{appTitle}}`, `{{appDescription}}`), substitution/escaping rules and AppSpec mapping. Both templates verified in isolation on Node 24 (copy → substitute → `npm install` → typecheck → build; node-api tests pass).
- **Blocked by:** none
- **Notes for orchestrator:** Task was `agent: cursor` but was executed by Claude per owner instruction. Templates pin `typescript ^5.9.3` (matches root) although TS 7 is out. No lockfiles committed in templates. Templates are not in CI; T008 (e2e smoke) could build them. Suggested next: T003/T007 consume `template.json`.
