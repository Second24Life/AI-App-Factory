# T018 — Real LLM providers behind a flag

```yaml
id: T018
title: Real LLM providers behind a flag (fake default)
agent: cursor
status: review
assignee: cursor
dependencies: [T016, T017]
owns:
  - packages/llm/**
  - packages/pipeline/src/features/**
  - packages/pipeline/src/fix/**
  - packages/pipeline/src/run-pipeline.ts
  - packages/pipeline/src/types.ts
  - packages/pipeline/src/index.ts
  - packages/pipeline/README.md
  - packages/cli/**
  - golden/**
  - scripts/golden.ts
  - .env.example
  - .gitignore
  - package.json
  - package-lock.json
  - README.md
  - .github/workflows/ci.yml
  - tasks/T018-llm-providers.md
  - tasks/README.md
```

## Goal

Add a real **LLM provider layer** behind a CLI/env flag. Default stays **offline**:
`fake` / rules / deterministic fixer. Without `--llm` (and without `AAF_LLM_PROVIDER`),
behavior and packaged output must stay **byte-identical** to master.

## Scope

1. **`@aaf/llm` package:** `LlmProvider` with `complete` (messages, system, model,
   maxTokens, temperature, optional JSON schema, timeout, abort) → text + usage.
   Implementations: `fake` (default, fixtures by prompt hash / scripted queue),
   `anthropic` (Messages API via `fetch`, `ANTHROPIC_API_KEY`),
   `openai-compatible` (chat completions, configurable base URL, default Ollama
   `http://localhost:11434/v1`). Retries with backoff on 429/5xx, timeout, typed
   errors with key redaction.
2. **Role-based model routing** (config/env): intake → Haiku 5.5, codegen/fix →
   Sonnet 5.5, escalate → Opus 5.5 (only after fix-loop exhaustion + `--escalate`).
   Model ids are configurable strings; Anthropic 5.5 ids confirmed via SDK model
   union (`claude-haiku-5-5`, `claude-sonnet-5-5`, `claude-opus-5-5`). Ollama
   defaults: `qwen2.5-coder:14b` (+ optional larger coder model in docs/config).
3. **Wire-in:** intake LLM (structured JSON → validate; fall back to rules on
   invalid / `checkPlan` failure) + LLM fixer for `--validate` (patches through
   safe `applyPatch`). CLI: `--llm fake|anthropic|openai-compatible`,
   `--llm-base-url`, `--escalate`. Env: `AAF_LLM_*`, `.env.example`, `.env` gitignored.
4. **Golden prompts:** ~10–15 RU/EN cases (negation + relations) +
   `npm run golden -- --provider X --model Y` report to a gitignored dir.
   CI golden runs **fake only**.
5. **Tests:** mocked `fetch` per provider (shape, retries, errors, redaction),
   routing, JSON fallback, LLM fixer path-safety. No real network in tests/CI.
   Existing e2e stays green; default path unchanged.
6. **Docs:** README section for Anthropic (`.env` / `ANTHROPIC_API_KEY`) and local
   Ollama on RTX 3080 Ti 12GB (`qwen2.5-coder:14b` Q4_K_M).

## Acceptance criteria

- [x] `@aaf/llm` with fake / anthropic / openai-compatible + retries + typed errors
- [x] Role routing + escalate only with `--escalate` after fix exhaustion
- [x] Intake LLM + LLM fixer wired; default without flag unchanged
- [x] CLI/env flags; `.env.example`; keys never logged/committed
- [x] Golden set + script; CI uses fake only
- [x] Unit tests (mocked fetch); e2e green; `npm ci && npm run ci && npm run test:e2e`
- [x] Task board + PR against master

## Out of scope

Changing generator templates; Docker isolation; merging this PR.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/21
- **Summary:** New `@aaf/llm` (fake/anthropic/openai-compatible), role routing (Haiku/Sonnet/Opus 5.5 + Ollama defaults), CLI `--llm` / `--llm-base-url` / `--escalate`, intake LLM + LLM fixer via safe `applyPatch`, golden harness (14 cases, CI fake-only). Default offline path unchanged. Follow-up hardening: LLM fixer allowlists source/test only (blocks `package.json` scripts RCE), patch size caps, `Retry-After` honored, truncation typed errors, `.env` opt-in only (`AAF_LOAD_DOTENV` / `--env-file`).
- **Blocked by:** none
- **Notes for orchestrator:** Anthropic model ids confirmed as `claude-haiku-5-5` / `claude-sonnet-5-5` / `claude-opus-5-5` (SDK Model union). Escalate only after fix-loop exhaustion.
