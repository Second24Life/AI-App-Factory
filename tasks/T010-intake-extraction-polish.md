# T010 — Intake extraction polish (T009 follow-up)

```yaml
id: T010
title: Intake extraction polish (T009 follow-up)
agent: cursor
status: review
assignee: cursor
dependencies: [T009]
owns:
  - packages/pipeline/src/features/**
  - packages/pipeline/src/run-pipeline.test.ts
  - packages/core/src/planner/heuristics.ts
  - packages/core/src/planner/plan.test.ts
  - packages/core/src/planner/index.ts
  - tasks/T010-intake-extraction-polish.md
  - tasks/README.md
```

## Goal

Polish deterministic intake feature extraction after the T009 review: explicit non-entity capability ids, smarter `api` defaults when domain entities exist, wider negation (features + entities), and login-context auth keywords — without LLM/network.

## Acceptance criteria

- [x] File-upload feature id is `file-upload` (not `store`); planner never invents FileUpload/Upload/Store entities — non-entity capabilities are explicit (`NEVER_ENTITY_FEATURE_IDS`)
- [x] `plan.modules` contains `file-upload` with kind `feature` when upload is requested
- [x] UI prompts that also mention domain entities default `api: true` (e.g. blog site / search page with posts)
- [x] Negation uses a 2–3 word lookback within the same clause (stop at punctuation / `но` / `but` / `с` / `with`); covers «без всякой авторизации», `no user login`, `without any search`
- [x] Mixed prompts keep working: «Сервис без загрузки файлов, со входом»; `A note-taking app without search but with accounts`
- [x] Entity matches respect negation («Блог без постов» must not take Post from «постов»; bare «блог» may still imply Post — documented)
- [x] Auth keywords restored only in login context (`user accounts`, `sign up for an account`, `личный кабинет`); `Bank accounts tracker` stays auth-free
- [x] Table-driven extract tests + pipeline `plan.entities` tests cover all cases above
- [x] `npm run ci` and `npm run test:e2e` pass; Windows-safe

## Design notes

### Non-entity features

Emit catalog id `file-upload` as the `AppSpec` feature id. Planner exports `NEVER_ENTITY_FEATURE_IDS` (`file-upload`, `search`) so `entityFromFeature` returns null and module kind stays `feature` without relying on accidental `LEADING_VERBS` membership (`store`).

### Entity negation + blog

`matchesUnnegated` applies to `ENTITY_RULES` as well. «Блог без постов»: the «постов» pattern is negated; the bare «блог» pattern may still add `Post`. Documented choice: a blog domain still implies a Post entity unless the whole blog mention is also negated.

### Auth / accounts

Do **not** match bare `accounts`. Prefer login-scoped phrases only (`user accounts`, `sign up for an account`, `личный кабинет`).

### Negation window

Cue (`без` / `without` / `no` / `not`) must sit within the last 1–3 tokens of the same clause; only bridge modifiers (`всякой`, `any`, `user`, …) may fill the gap — so «без авторизации для учёта задач» still yields Task.

## Out of scope

Real LLM extractor; full feature codegen; schema breaking changes beyond compatible planner heuristics.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/13
- **Summary:** Renamed upload id to `file-upload` with planner `NEVER_ENTITY_FEATURE_IDS`; UI+entities default `api:true`; widened same-clause negation (features + entities); login-context auth phrases; extended table-driven + plan.entities tests.
- **Blocked by:** none
- **Notes for orchestrator:** Follow-up to T009 / PR #12. `npm run ci` and `npm run test:e2e` green.
