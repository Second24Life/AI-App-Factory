# T014 — Comments entity mapping (intake)

```yaml
id: T014
title: Comments entity mapping (intake)
agent: cursor
status: review
assignee: cursor
dependencies: [T010]
owns:
  - packages/pipeline/src/features/**
  - packages/pipeline/src/run-pipeline.test.ts
  - packages/pipeline/README.md
  - tasks/T014-comments-entity-mapping.md
```

## Goal

Map Russian and English «comments» keywords in Spec Intake to a `Comment` entity /
`manage-comments` feature so prompts like «Сайт блога: посты, комментарии, с авторизацией»
yield both `Post` and `Comment` (not only `Post`). Keep extraction deterministic and offline.

## Acceptance criteria

- [x] `ENTITY_RULES` includes `Comment` with RU forms (комментарий / комментарии / комментариев / комменты …) and EN `comment` / `comments`, using Unicode word boundaries (`uWord`)
- [x] Negation works: «без комментариев», `no comments` do not emit `Comment` / `manage-comments`
- [x] No false positives on unrelated stems (`commentary`, «коммерческий», …)
- [x] Unit tests cover RU + EN positive matches, negation, and false positives
- [x] Pipeline intake→plan test: blog prompt with comments yields `Comment` (and auth when requested)
- [x] Task file added; `tasks/README.md` left to a separate PR
- [x] `packages/generator` and `run-pipeline.ts` untouched
- [x] `npm ci && npm run ci && npm run test:e2e` pass

## Design notes

### Standalone Comment (no `postId`)

Intake only emits PascalCase entity **names**; the heuristic planner builds every CRUD
entity with fixed fields (`id`, `title`, `createdAt`, `updatedAt`). `PlanFieldType` has
no relation/reference variant, so wiring `postId` when `Post` is also present would
require a planner/schema change outside this task. **Comment stays standalone**; a
follow-up can add relations once the field model supports them.

### Catalog conventions

Follow existing entity rules: English `featureId` / `featureTitle`, RU+EN patterns,
`matchesUnnegated` for negation, no LLM/network.

## Out of scope

Generator / template codegen for comments; planner relation fields; editing `tasks/README.md`;
real LLM extractor.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/17
- **Summary:** Added `Comment` / `manage-comments` to intake `ENTITY_RULES` with RU/EN forms, negation, and tests; documented standalone (no `postId`) choice.
- **Blocked by:** none
- **Notes for orchestrator:** Do not merge until CI green. Another PR owns the `tasks/README.md` T014 row. Local `npm ci && npm run ci && npm run test:e2e` passed.
