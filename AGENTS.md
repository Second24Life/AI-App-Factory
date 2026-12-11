# AGENTS.md — AI App Factory

Single source of truth for **Claude Code** (`claude`) and **Cursor** (`cursor-agent` / IDE).  
Agent-specific stubs (`CLAUDE.md`, `.cursor/rules/`) only point here — do not duplicate policy.

---

## 1. Project overview

**AI App Factory** turns a natural-language app description into a **runnable project**:

1. User describes an app  
2. System produces a structured plan/spec  
3. Code is generated into a project tree  
4. The project is validated (typecheck / lint / build / smoke)  
5. A downloadable / cloneable output is returned  

This repository is the **factory** (planner, generators, validators, CLI/API), not the generated apps themselves.

Read first:

- [README.md](./README.md) — human quickstart and dual-agent workflow  
- [docs/vision.md](./docs/vision.md) — product vision  
- [docs/architecture-mvp.md](./docs/architecture-mvp.md) — MVP pipeline and stack  
- [tasks/README.md](./tasks/README.md) — task board  

---

## 2. Architecture conventions

### Pipeline stages (MVP)

```
Spec Intake → Planner → Code Generation → Validation/Build → Output Package
```

Keep stage boundaries explicit. Prefer pure functions / clear interfaces between stages. Do not bury generation inside the CLI or validation inside the planner.

### Repository layout (target)

| Path | Owner focus | Purpose |
|------|-------------|---------|
| `packages/core` | Claude | Spec types, planner, shared domain |
| `packages/generator` | Claude | Code generation from plan → files |
| `packages/validator` | Claude | Lint/typecheck/build/smoke runners |
| `packages/cli` | Cursor | CLI entry (`aaf`), headless invoke |
| `packages/pipeline` | Cursor | Orchestrates stages end-to-end |
| `templates/` | Cursor | Starter templates used by generation |
| `docs/` | Shared (orchestrator) | Vision, architecture, ADRs |
| `tasks/` | Orchestrator | Task board (agents update status) |
| `scripts/` | Shared | Worktree helpers |

Until packages exist, stay inside the paths your task assigns. Do not invent overlapping folders.

### Language & tooling defaults

- **Runtime:** Node.js 24+ (dev may use 22+ until CI pins 24)  
- **Language:** TypeScript, ESM  
- **Package manager:** npm (workspaces when packages land)  
- **Lint/format:** ESLint + Prettier (configs at repo root)  
- **Tests:** Node built-in test runner or Vitest (open decision — see architecture doc)

---

## 3. Coding standards

1. **TypeScript first** — no bare JS for new library code.  
2. **Simple over clever** — readable control flow; avoid premature abstraction.  
3. **Preserve existing behavior** when extending.  
4. **Small modules** — one concern per file when practical.  
5. **No secrets** in source, tasks, or logs. Use env vars / local `.env` (gitignored).  
6. **Comments** — only where intent is non-obvious; prefer clear names.  
7. **Docs language** — English for `docs/`, `AGENTS.md`, task bodies. README may include a short Russian summary.  
8. **Git commit messages** — **Russian** (project owner preference), imperative mood, explain *why* when non-obvious.  
9. **Do not implement the full generator** unless the assigned task says so. Foundation and interfaces come first.  
10. Match existing style once code exists (imports, naming, error handling).

---

## 4. Branch naming

```
<agent>/<task-id>-<short-slug>
```

Examples:

- `claude/t001-spec-schema`
- `cursor/t005-cli-scaffold`

Rules:

- Lowercase only (`a-z`, `0-9`, `-`)  
- `task-id` matches the task file id (`t001`, `t002`, …)  
- One task → one branch → one PR (prefer)  
- Create branches from up-to-date `master` (or the PR base named by the orchestrator)  
- Work in a **git worktree** when running parallel agents (see [scripts/README.md](./scripts/README.md))

Cloud / Cursor agents in this org may also use the suffix form `cursor/<slug>-XXXX` when required by the platform; for dual-agent factory work, prefer the `claude|cursor/<task-id>-slug` form above.

---

## 5. Commits & pull requests

### Commits

- Atomic commits preferred; do not mix unrelated concerns.  
- Message language: **Russian**.  
- Example: `Добавить JSON-схему Spec для MVP пайплайна`

### Pull requests

- Title: `[T0xx] Short English summary` (task id prefix helps the orchestrator)  
- Body must include: goal, what changed, how to test, risks / follow-ups  
- Link the task file: `tasks/T0xx-....md`  
- Keep PRs **small** and reviewable (ideally &lt; ~400 LOC of meaningful diff)  
- Rebase onto latest `master` before requesting review  
- Do not force-push to `master`  
- Do not merge your own PR unless the orchestrator / owner explicitly says so  

### Review & task specs

- Reviews follow [docs/review-process.md](./docs/review-process.md): `VERDICT: PASS|CHANGES` format, what may block, when to escalate to the owner.
- New task files start from [tasks/_TEMPLATE.md](./tasks/_TEMPLATE.md) (every acceptance criterion has a `Verify:` command).
- Files in [.github/protected-paths.txt](./.github/protected-paths.txt) need owner approval: CI fails unless the PR has the `allow-protected` label.

### CI

If CI is configured, PR must be green (lint, typecheck, tests that exist) before “done”.

---

## 6. Definition of done

A task is done when **all** apply:

1. Acceptance criteria in the task file are met  
2. Changes stay within the task’s **owned paths** (unless orchestrator approved overlap)  
3. Lint + typecheck pass locally (and in CI when present)  
4. Branch rebased; PR opened against `master` with required body  
5. Task file status updated (`in_progress` → `review` or `done` as instructed)  
6. Handoff note posted (PR description or task file “Report” section): what shipped, what’s blocked, suggested next task  

---

## 7. How to pick up and report on a task

### Pick up

1. Open [tasks/README.md](./tasks/README.md); choose a task with `status: ready` and `agent: <you>` (or `agent: either` if free).  
2. Respect `dependencies` — do not start blocked work.  
3. Claim it: set `status: in_progress`, set `assignee` to your agent name, commit that meta change **on your task branch** (or ask orchestrator to claim on `master` if preferred).  
4. Create worktree + branch via scripts (default dir: `../aaf-worktrees/`, fallback: `.aaf-worktrees/`):

```powershell
# Windows (PowerShell) — from repo root
.\scripts\new-worktree.ps1 -Agent cursor -TaskId t005 -Slug cli-scaffold
```

```bash
# Linux / macOS / Git Bash
./scripts/new-worktree.sh cursor t005 cli-scaffold
```

5. Implement only that task’s scope.

### Report

At PR time (and if blocked mid-way), update the task file:

```markdown
## Report
- **PR:** <url>
- **Summary:** …
- **Blocked by:** none | …
- **Notes for orchestrator:** …
```

Status values: `ready` | `in_progress` | `blocked` | `review` | `done` | `cancelled`

---

## 8. Conflict avoidance (parallel Claude + Cursor)

1. **File/area ownership** — each task lists `owns:` globs. Do not edit outside them.  
2. **Small PRs** — land interfaces early so the other agent can depend on types/contracts.  
3. **Rebase before PR** — reduce merge conflicts for the orchestrator.  
4. **No drive-by refactors** in shared root configs unless the task owns them.  
5. **Shared files** (`package.json`, `AGENTS.md`, CI) — only the task that lists them may change them; otherwise open a follow-up task.  
6. **One agent per worktree** — never two agents writing the same worktree directory.  
7. If you discover unavoidable overlap, **stop and report** to the orchestrator; do not “just edit it”.

### Suggested standing ownership (MVP)

| Area | Default agent |
|------|----------------|
| `packages/core`, `packages/generator`, `packages/validator` | Claude |
| `packages/cli`, `packages/pipeline`, `templates/` | Cursor |
| `docs/`, `tasks/`, `scripts/`, root tooling | Orchestrator / explicit task |

---

## 9. Headless agent invocation (worktree)

See [scripts/README.md](./scripts/README.md) for full examples. Pattern:

```powershell
cd ..\aaf-worktrees\cursor-t005
claude -p "Read AGENTS.md and tasks/T005-....md. Implement only that task. Open a PR when done."
# or
cursor-agent -p "Read AGENTS.md and tasks/T005-....md. Implement only that task. Open a PR when done."
```

Always pass the task id and remind the agent to obey owned paths.

---

## 10. Orchestrator role

A third assistant (human or agent) will:

- Prioritize and assign tasks  
- Unblock dependency order  
- Review PRs for scope creep and architecture fit  
- Update the task board after merges  

Agents do not re-prioritize the backlog on their own.
