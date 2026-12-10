# @aaf/pipeline

End-to-end orchestrator for AI App Factory. Wires the MVP stages into a single
`runPipeline(request, options?)` call and returns one result object.

## Stages (in order)

1. **Spec Intake** — natural-language prompt → canonical `AppSpec` (heuristic, offline).
2. **Planner** — `AppSpec` → `AppPlan` via `@aaf/core` `planApp` (no LLM unless `options.llm` is injected).
3. **Generate** — `AppPlan` → in-memory `GeneratedTree` via `@aaf/generator` (currently the stub generator).
4. **Validate** — temp-dir install / typecheck / build via `@aaf/validator`.
5. **Package** — write the tree to `request.outDir`.

```
prompt ──► Intake ──► Planner ──► Generate ──► Validate ──► Package ──► outDir
                         │            │
                    (optional llm)  (stub today)
```

## Status values

| `status` | Meaning |
|----------|---------|
| `ok` | All stages completed with a real (non-stub) generator |
| `stub` | Pipeline finished and wrote output, but at least one stage used a stub (today: `generate`) |
| `failed` | A stage failed; see `error.stage` / `error.message` (and `validation` when validate failed) |

The CLI maps `stub` to exit code **3** so scripts can detect interim generation.

## Usage

```ts
import { runPipeline } from '@aaf/pipeline';

const result = await runPipeline({
  prompt: 'A tiny habit tracker API',
  outDir: '/tmp/habit-tracker',
});

if (result.status === 'failed') {
  console.error(result.error?.stage, result.error?.message);
} else {
  console.log(result.outDir, result.stubStages);
}
```

### Options

- `llm` — inject an `LlmPort` for planner refinement (default: none, fully offline).
- `generate` — forwarded to `@aaf/generator` (`templateRoot`, `templateId` hooks).
- `validate` — forwarded to `@aaf/validator` (steps, timeouts, …).
- `overwrite` — allow writing into a non-empty `outDir` (default: refuse with a `package` stage error).
- `signal` — abort signal for the planner LLM path.

Prototype policy: **no real LLM provider and no network model calls** until a later flag lands.

## Development

```bash
npm test -w @aaf/pipeline
npm run typecheck -w @aaf/pipeline
```
