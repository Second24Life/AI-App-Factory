# `@aaf/llm`

Provider-agnostic LLM layer for AI App Factory.

## Providers

| Id | Purpose |
|----|---------|
| `fake` | Deterministic default for tests/CI (fixtures by prompt hash or a scripted queue) |
| `anthropic` | Anthropic Messages API via `fetch` (`ANTHROPIC_API_KEY`) |
| `openai-compatible` | Chat Completions (`AAF_LLM_BASE_URL`, default Ollama `http://localhost:11434/v1`) |

### OpenAI-compatible base URL

- Pass the **API root including `/v1`**, e.g. Ollama: `http://localhost:11434/v1`.
- The client strips trailing slashes and appends `/chat/completions` once — do **not**
  pass `.../v1/v1` or `.../chat/completions`.
- Example: `--llm openai-compatible --llm-base-url http://localhost:11434/v1`

## Roles → models

Configurable via env (`AAF_LLM_MODEL_*`). Anthropic defaults:

| Role | Default model id |
|------|------------------|
| `intake` | `claude-haiku-5-5` |
| `codegen` / `fix` | `claude-sonnet-5-5` |
| `escalate` | `claude-opus-5-5` |

Ollama defaults: `qwen2.5-coder:14b` (optional larger: `qwen3-coder:30b-a3b`).

## Response token limit / reasoning effort

`loadLlmConfig` reads these into `LlmConfig.maxTokens` (per role) and `LlmConfig.reasoningEffort`.
Both stay **unset** when the env is unset, so request bodies are unchanged.

| Env | Meaning |
|-----|---------|
| `AAF_LLM_MAX_TOKENS` | Limit for every role (positive integer) |
| `AAF_LLM_MAX_TOKENS_INTAKE` | Intake extractor (default 2048) |
| `AAF_LLM_MAX_TOKENS_CODEGEN` | `asLlmPort` codegen role (default: caller value, else provider 4096) |
| `AAF_LLM_MAX_TOKENS_FIX` | LLM fixer, also used by `escalate` (default 8192) |
| `AAF_LLM_REASONING_EFFORT` | Free string (`none`, `low`, `medium`, `high`, …) |

Rules: per-role wins over global; invalid values (non-integer, `<= 0`, or above
`MAX_TOKENS_LIMIT` = 1 000 000) are ignored with a warning (`onWarning`, default
`console.warn`) and the caller default applies — no crash. `reasoningEffort` is a
per-request field: `openai-compatible` sends it as `reasoning_effort` only when set
(`none` disables thinking in Ollama); `anthropic` and `fake` ignore it.

## Safety

API keys are never logged. Error messages redact secrets. No network is used when the provider is `fake` or when the CLI omits `--llm`.

Truncated completions (`stop_reason=max_tokens` / `finish_reason=length`) raise a typed
`LlmError` with `code: 'truncated'` so callers do not treat partial JSON as a generic parse failure.

429 responses honor `Retry-After` (non-negative integer seconds or HTTP-date), capped at
**60s independently** of the exponential-backoff `maxDelayMs` (default 8s). Invalid numeric
lookalikes (`1.5`, `-5`) are ignored so the client falls back to normal backoff.
