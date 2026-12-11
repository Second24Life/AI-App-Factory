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

## LLM providers (optional)

By default the factory is **fully offline**: deterministic intake rules, heuristic planner, and (with `--validate`) the deterministic fixer. Packaged output without `--llm` stays identical to previous releases.

Enable a provider with CLI `--llm` or env `AAF_LLM_PROVIDER` (`fake` | `anthropic` | `openai-compatible`). Copy [`.env.example`](./.env.example) to `.env` (gitignored). **`.env` is not auto-loaded** — opt in with `AAF_LOAD_DOTENV=1` or `--env-file .env` (real env / CLI flags always win).

### Anthropic

```bash
cp .env.example .env
# set ANTHROPIC_API_KEY=sk-ant-...
export AAF_LOAD_DOTENV=1   # or: --env-file .env
npx aaf --prompt "блог: посты и комментарии" --llm anthropic --out ./out-blog --validate
```

Role defaults: intake `claude-haiku-5-5`, codegen/fix `claude-sonnet-5-5`, escalate `claude-opus-5-5` (only with `--validate --escalate` after the fix loop exhausts). Override via `AAF_LLM_MODEL_*`. In GitHub Actions, store the key as secret `ANTHROPIC_API_KEY` (never commit it).

### Local Ollama (e.g. RTX 3080 Ti 12GB)

```bash
ollama pull qwen2.5-coder:14b   # prefer Q4_K_M quant for 12GB VRAM
npx aaf --prompt "A todo list API" \
  --llm openai-compatible \
  --llm-base-url http://localhost:11434/v1 \
  --out ./out-todo
```

The base URL must include `/v1` (Ollama’s OpenAI-compatible root). The client appends `/chat/completions` once — do not pass `.../v1/v1`.

Optional larger escalate model: `qwen3-coder:30b-a3b` (may need more VRAM / offload).

### Response token limit and reasoning effort

Local reasoning models can spend the whole response budget on thinking and fail with `truncated`. Raise the limit or turn thinking off:

| Env | Effect |
|-----|--------|
| `AAF_LLM_MAX_TOKENS` | Response token limit for all roles (positive integer) |
| `AAF_LLM_MAX_TOKENS_INTAKE` / `_CODEGEN` / `_FIX` | Per-role limit, wins over `AAF_LLM_MAX_TOKENS` (`_FIX` also covers escalate) |
| `AAF_LLM_REASONING_EFFORT` | e.g. `none` / `low` / `medium` / `high`; sent as `reasoning_effort` by `openai-compatible` only when set (`none` disables Ollama thinking); ignored by Anthropic |

Defaults are unchanged when unset: intake 2048, fix/escalate 8192, otherwise the provider default 4096. Invalid values (non-integer, `<= 0`, or above `1000000`) are ignored with a warning on stderr.

```bash
AAF_LLM_MAX_TOKENS=16000 AAF_LLM_REASONING_EFFORT=none \
  npx aaf --prompt "A todo list API" --llm openai-compatible --out ./out-todo
```

### Golden prompts

```bash
npm run golden -- --provider fake
npm run golden -- --provider anthropic --model claude-haiku-5-5
npm run golden -- --provider openai-compatible --model qwen2.5-coder:14b
```

Reports land in `.aaf-golden/` (gitignored). CI runs golden against **fake only**.

## License

MIT — see [LICENSE](./LICENSE).
