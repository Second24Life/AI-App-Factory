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
| [T011](./T011-template-generation.md) | Template-backed generation | Cursor | T003, T006, T007 | done |
| T012 | CLI output cleanup (`--force` / outDir) | Cursor | T011 | review (PR #14) |
| [T013](./T013-entity-feature-codegen.md) | Entity / feature codegen into templates | Cursor | T011 | review |

\*Historical rows T001–T011 reflect merged work on `master`. T012 may still be open in parallel — avoid large edits to `packages/pipeline/src/run-pipeline.ts` / `out-dir.ts`.

## Parallelism notes

- **Claude** owns core/generator/validator packages for early foundation tasks.  
- **Cursor** owns CLI + templates + pipeline/e2e + template/entity codegen (T011–T013).  
- Do not touch another task’s `owns:` paths.
