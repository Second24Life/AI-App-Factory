# T015 — Polish codegen + intake leftovers (T013/T014)

```yaml
id: T015
title: Polish codegen + intake leftovers (T013/T014)
agent: cursor
status: review
assignee: cursor
dependencies: [T013, T014]
owns:
  - packages/generator/**
  - packages/pipeline/src/features/**
  - packages/pipeline/README.md
  - packages/core/src/planner/**
  - packages/core/src/planner/README.md
  - tasks/T015-polish-codegen-intake.md
  - tasks/README.md
```

## Goal

Polish leftovers from T013 (entity codegen) and T014 (Comment intake), both merged
into `master` at `64a723c`. Stay offline (no network LLM calls).

## Scope

1. **vite-react LoginPage:** when `VITE_API_BASE` is set, call `api.login` (and
   `register` if present) and store the real token; keep `stubLogin` for mock mode.
2. **node-api `server.test.ts`:** build sample create bodies from each entity’s
   required writable fields (type-appropriate values), not `{ title: 'Hello' }`.
3. **Comment intake:** RU slang singular (коммента/комменту/комментом/комменте);
   EN `commenting`/`commented` without matching `commentary`.
4. **Shared negation:** coordinated lists, «без возможности», post-negation,
   `no file uploads`, clause boundaries (deterministic + positive controls).
5. **Comment defaults:** planner/codegen use `body` (string) instead of `title`.
6. Task board + README updates for changed behavior.

## Acceptance criteria

- [x] Remote vs stub login paths covered by generator tests
- [x] Sample create body works for entities without `title` (Comment / text-only)
- [x] Comment catalog + negation unit tests (incl. positive controls)
- [x] Planner Comment → `body`; other entities unchanged
- [x] `tasks/README.md` marks T013/T014 done and lists T015
- [x] `npm ci && npm run ci && npm run test:e2e` pass

## Out of scope

Real LLM; Comment↔Post relations (`postId`); merging this PR.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/18
- **Summary:** Remote LoginPage tokens; dynamic sample create bodies; Comment slang + body defaults; shared list/post-negation.
- **Blocked by:** none
- **Notes for orchestrator:** Do not merge until CI green. Local `npm ci && npm run ci && npm run test:e2e` passed.
