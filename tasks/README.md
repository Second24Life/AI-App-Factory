# Task board — AI App Factory MVP

Lightweight markdown board. One file per task. Orchestrator assigns; agents update status and Report sections.

## Status legend

| Status | Meaning |
|--------|---------|
| `ready` | Unblocked; can be claimed |
| `in_progress` | Agent working |
| `blocked` | Waiting on dependency or decision |
| `review` | PR open |
| `done` | Merged |
| `cancelled` | Won't do |

## How agents use this board

1. Read [AGENTS.md](../AGENTS.md).  
2. Pick a `ready` task matching your agent (or `either`).  
3. Honor `dependencies` and `owns`.  
4. Work in a worktree ([scripts/README.md](../scripts/README.md)).  
5. Open a small PR; fill **Report** in the task file.

## MVP backlog (parallel split)

| ID | Title | Agent | Depends | Status |
|----|-------|-------|---------|--------|
| [T001](./T001-spec-schema.md) | Spec schema & intake types | Claude | — | done |
| [T002](./T002-planner-skeleton.md) | Planner module skeleton | Claude | T001 | done |
| [T003](./T003-generator-interface.md) | Generator package interface | Claude | T001 | done |
| [T004](./T004-validator-runner.md) | Validator build runner | Claude | T001 | done |
| [T005](./T005-cli-scaffold.md) | CLI scaffold (`aaf`) | Cursor | — | done |
| [T006](./T006-templates-baseline.md) | Baseline app templates | Cursor | — | done |
| [T007](./T007-pipeline-orchestrator.md) | Pipeline orchestrator wiring | Cursor | T001–T004 stubs | done |
| [T008](./T008-e2e-smoke-harness.md) | E2E smoke harness | Cursor | T005, T007 | done |
| [T009](./T009-intake-feature-extraction.md) | Intake feature extraction (deterministic) | Cursor | T007 | done |
| [T010](./T010-intake-extraction-polish.md) | Intake extraction polish (T009 follow-up) | Cursor | T009 | done |
| [T011](./T011-template-generation.md) | Template-based generation | Cursor | T009 | done |
| [T012](./T012-cli-output-cleanup.md) | CLI output cleanup (`--force` + fail-fast outDir) | Cursor | T007, T008 | done |
| [T013](./T013-entity-feature-codegen.md) | Entity / feature codegen into templates | Cursor | T011 | done |
| [T014](./T014-comments-entity-mapping.md) | Intake: map «комментарии»/comments to Comment entity | Cursor | T010 | done |
| [T015](./T015-polish-codegen-intake.md) | Polish codegen + intake leftovers (T013/T014) | Cursor | T013, T014 | done |
| [T016](./T016-validate-fix-loop.md) | Generate → validate → fix loop | Cursor | T015 | done |
| [T017](./T017-entity-relations.md) | Entity relations in intake and codegen | Cursor | T015 | done |
| [T018](./T018-llm-providers.md) | Real LLM providers behind a flag | Cursor | T016, T017 | done |
| [T019](./T019-review-process.md) | Review process + protected paths + configurable LLM max tokens | Claude | T018 | review |

\*T002–T004 historically started in parallel once T001’s exported types landed. Prefer merging foundation tasks first when reopening similar work.

## Parallelism notes

- **Claude** owns core/generator/validator packages — can run T002, T003, T004 in three worktrees after T001.  
- **Cursor** owns CLI + templates immediately (T005 ∥ T006), then pipeline/e2e after stubs exist.  
- **T011 ∥ T012:** T011 owns `packages/generator` + `templates/`; T012 owns pipeline outDir/`--force` cleanup — do not cross.  
- **T013 ∥ T014:** landed; T015 polishes both (Login remote token, sample create bodies, Comment slang/negation/`body`).  
- **T016 ∥ T017:** T016 owns validator + pipeline fix-loop + CLI `--validate`; T017 owns intake/catalog + plan schema + generator relation codegen / templates — do not cross into each other’s paths (no T016 edits under `packages/generator/src/codegen/*` / `templates/`; no T017 edits of CLI flags / validator / `packages/pipeline/src/fix/**`).  
- **T018:** owns new `packages/llm`, CLI LLM flags, intake LLM extractor, LLM fixer, golden harness — do not edit generator templates.  
- **T019:** owns review docs, `tasks/_TEMPLATE.md`, protected-paths check + CI job, and the LLM max-tokens / reasoning-effort env wiring.  
- New task files: copy [`_TEMPLATE.md`](./_TEMPLATE.md).  
- Do not touch another task’s `owns:` paths.
