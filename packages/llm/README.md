# `@aaf/llm`

Provider-agnostic LLM layer for AI App Factory.

## Providers

| Id | Purpose |
|----|---------|
| `fake` | Deterministic default for tests/CI (fixtures by prompt hash or a scripted queue) |
| `anthropic` | Anthropic Messages API via `fetch` (`ANTHROPIC_API_KEY`) |
| `openai-compatible` | Chat Completions (`AAF_LLM_BASE_URL`, default Ollama `http://localhost:11434/v1`) |

## Roles → models

Configurable via env (`AAF_LLM_MODEL_*`). Anthropic defaults:

| Role | Default model id |
|------|------------------|
| `intake` | `claude-haiku-5-5` |
| `codegen` / `fix` | `claude-sonnet-5-5` |
| `escalate` | `claude-opus-5-5` |

Ollama defaults: `qwen2.5-coder:14b` (optional larger: `qwen3-coder:30b-a3b`).

## Safety

API keys are never logged. Error messages redact secrets. No network is used when the provider is `fake` or when the CLI omits `--llm`.
