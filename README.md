# AI App Factory

Generate **runnable applications** from a natural-language description: plan → generate code → validate/build → output a project you can run and own.

> **Кратко:** AI App Factory — конвейер, который из текстового описания собирает рабочий проект (спека → план → код → проверка сборки). Репозиторий — «фабрика»; разработку ведут два агента (Claude Code и Cursor) параллельно по задачам из `tasks/`, под оркестрацией владельца. Правила — в `AGENTS.md`.

This repo currently holds the **factory foundation**: agent workflow, docs, task board, worktree scripts, and a minimal TypeScript toolchain. The generator itself is **not** implemented yet — see MVP tasks.

## Docs map

| Doc | Purpose |
|-----|---------|
| [AGENTS.md](./AGENTS.md) | **Source of truth** for Claude Code & Cursor |
| [CLAUDE.md](./CLAUDE.md) | Thin pointer for Claude Code |
| [.cursor/rules/agents.mdc](./.cursor/rules/agents.mdc) | Thin pointer for Cursor |
| [docs/vision.md](./docs/vision.md) | Product vision |
| [docs/architecture-mvp.md](./docs/architecture-mvp.md) | MVP pipeline & stack |
| [tasks/README.md](./tasks/README.md) | Task board |
| [scripts/README.md](./scripts/README.md) | Worktrees + headless CLI |

## Dual-agent workflow

```
 Owner / Orchestrator
        │  assigns tasks, reviews PRs
        ├──────────────────┬──────────────────┐
        ▼                  ▼                  ▼
   tasks/*.md         Claude Code          Cursor
                   (claude CLI)        (IDE + cursor-agent)
        │                  │                  │
        │            worktree A          worktree B
        │         claude/t0xx-…       cursor/t0xx-…
        └──────────────────┴──────────────────┘
                           ▼
                    PRs → master (CI)
```

1. Orchestrator picks ready tasks from `tasks/` with non-overlapping `owns:` paths.  
2. Each agent gets a **git worktree** + branch (`scripts/new-worktree.*`).  
3. Agent implements, commits (**Russian** messages), opens a small PR.  
4. Orchestrator reviews, merges, unblocks dependent tasks.

Branch pattern: `claude/<task-id>-slug` or `cursor/<task-id>-slug`.  
Details: [AGENTS.md](./AGENTS.md).

## Quickstart (factory repo)

### Prerequisites

- Windows 11 + PowerShell (or Linux/macOS)  
- Git  
- Node.js **24** (Node 22+ works for local foundation scripts)  
- Optional: Claude Code CLI (`claude`), Cursor agent CLI (`cursor-agent`)

### Install & check

```powershell
git clone <this-repo> ai-app-factory
cd ai-app-factory
npm install
npm run ci   # format + lint + typecheck + root & workspace tests
```

Text files are LF via `.gitattributes` (`eol=lf`). On an existing Windows clone that still has CRLF working-tree files after pulling this change, renormalize once:

```powershell
git add --renormalize .
git status   # review, then commit if you maintain a fork; otherwise re-clone
```

### Start a parallel task worktree

```powershell
.\scripts\new-worktree.ps1 -Agent claude -TaskId t001 -Slug spec-schema
cd ..\aaf-worktrees\claude-t001
claude -p "Read AGENTS.md and tasks/T001-spec-schema.md. Implement only that task."
```

```powershell
.\scripts\new-worktree.ps1 -Agent cursor -TaskId t005 -Slug cli-scaffold
cd ..\aaf-worktrees\cursor-t005
cursor-agent -p "Read AGENTS.md and tasks/T005-cli-scaffold.md. Implement only that task."
```

More: [scripts/README.md](./scripts/README.md).

## Proposed stack (MVP)

- **Factory:** TypeScript, Node 24, npm workspaces, Zod schemas, CLI + pipeline packages  
- **Generated apps (default):** TypeScript Node API (+ optional Vite/React), validated via real install/build  

See [docs/architecture-mvp.md](./docs/architecture-mvp.md) for rationale and open decisions.

## License

MIT — see [LICENSE](./LICENSE).
