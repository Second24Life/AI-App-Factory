# MVP architecture — AI App Factory

## Pipeline

```
┌─────────────┐   ┌─────────┐   ┌────────────────┐   ┌──────────────────┐   ┌────────────────┐
│ Spec Intake │ → │ Planner │ → │ Code Generation│ → │ Validation/Build │ → │ Output Package │
└─────────────┘   └─────────┘   └────────────────┘   └──────────────────┘   └────────────────┘
```

| Stage | Responsibility | MVP input → output |
|-------|----------------|--------------------|
| **Spec Intake** | Normalize user text + options into a typed `AppSpec` | NL string (+ JSON options) → `AppSpec` |
| **Planner** | Expand spec into modules, files, APIs, scripts | `AppSpec` → `AppPlan` |
| **Code Generation** | Emit file tree from plan + templates | `AppPlan` → `GeneratedTree` |
| **Validation/Build** | Install deps (sandbox), lint/typecheck/build/smoke | `GeneratedTree` → `ValidationReport` |
| **Output Package** | Zip / directory + README runbook | tree + report → artifact path |

Failed validation should optionally trigger a **bounded repair loop** (open decision: off for first vertical slice).

## Recommended tech stack (factory itself)

| Concern | Choice | Rationale |
|---------|--------|-----------|
| Language | **TypeScript (ESM)** | Shared types across stages; matches generated default stack |
| Runtime | **Node.js 24** | Owner environment; modern fetch/test/builtins |
| Package layout | **npm workspaces** under `packages/*` | Clear ownership for parallel agents |
| CLI | **`packages/cli`** (thin) calling `packages/pipeline` | Headless + local DX |
| Schemas | **Zod** (or JSON Schema generated from Zod) | Runtime validation of `AppSpec` / `AppPlan` |
| Templates | File templates under `templates/` + light substitution | Predictable output; easier review than pure LLM dumps |
| LLM calls | Provider-agnostic interface in `core` | Owner picks OpenAI / Anthropic / etc. later |
| Validation | Child-process runners (npm, tsc, eslint) in sandbox dir | Real build signal |
| CI (factory repo) | GitHub Actions: lint + typecheck | Protects the factory codebase |

### Default *generated* app stack (MVP)

- **TypeScript + Node** API (e.g. Hono or Express — open decision)  
- Optional simple web UI (e.g. Vite + React) when the spec asks for UI  
- SQLite or in-memory store for first demos (open decision)

## Package map

```
packages/
  core/         # AppSpec, AppPlan types; planner; LLM port
  generator/    # plan → files (templates + model-assisted fills)
  validator/    # build/lint/test runners + report types
  pipeline/     # wire stages; repair policy hook
  cli/          # `aaf` binary / npx entry
templates/      # starter trees referenced by generator
```

## Sequence (happy path)

1. CLI receives `--prompt` / file / stdin.  
2. Intake parses options → `AppSpec`.  
3. Planner (rules + LLM) produces `AppPlan` (modules, routes, entities, file list).  
4. Generator materializes files into a temp workspace.  
5. Validator runs `npm install`, `npm run typecheck`, `npm run build` (and optional smoke).  
6. On success, package copies/zips to `--out`. On failure, emit report; exit non-zero.

## Security & isolation (MVP bar)

- Run validation in a dedicated temp directory.  
- No network from generated app during smoke except what owner later configures.  
- Do not execute arbitrary shell from the LLM without an allowlist.  
- API keys only via environment; never write secrets into generated repos by default.  
- LLM fixer patches are allowlisted to `src/` application sources only (no `package.json` scripts, no `*.test.*` / `tests/`).

### Debt / follow-ups

- **Isolate validate in a no-network container** (Docker / gVisor / similar): even with path allowlists, `npm run typecheck|build|test` still executes project scripts and any test runner under the host user (`HOME`, network). A container with egress denied and a read-only rootfs would bound residual RCE/exfil risk from prompt injection through the fix loop.

## Testing strategy (factory)

- Unit tests for schema parsing and plan invariants  
- Fixture-based generator tests (golden file subsets)  
- One smoke e2e: fixed prompt → build passes (may be nightly at first)

## Open decisions

1. **LLM provider & model** for planner/generator (Anthropic vs OpenAI vs local).  
2. **Repair loop**: none vs single retry vs multi-agent critique.  
3. **HTTP framework** for generated APIs (Hono vs Express vs Fastify).  
4. **UI**: always include Vite/React stub vs API-only unless asked.  
5. **Persistence**: SQLite default vs memory vs Postgres-in-Docker.  
6. **Hosting of the factory**: CLI-only MVP vs early hosted API.  
7. **Monorepo tool**: npm workspaces vs pnpm (npm assumed until changed).  
8. **Eval set**: when to invest in golden prompts and pass-rate metrics.

Owner should resolve (1)–(3) before heavy generator implementation (tasks T002–T004).
