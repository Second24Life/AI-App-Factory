# @aaf/pipeline

End-to-end orchestrator for AI App Factory. Wires the MVP stages into a single
`runPipeline(request, options?)` call and returns one result object.

## Stages (in order)

1. **Spec Intake** — natural-language prompt → canonical `AppSpec` via deterministic feature extraction (RU/EN keyword catalog; offline). Unknown prompts stay core-only.
2. **Planner** — `AppSpec` → `AppPlan` via `@aaf/core` `planApp` (no LLM unless `options.llm` is injected). Intake attaches `templateId` (`node-api` | `vite-react`).
3. **Generate** — `AppPlan` → in-memory `GeneratedTree` via `@aaf/generator` (template copy + placeholder substitution; emits `plan-manifest.json`).
4. **Validate** — temp-dir install / typecheck / build via `@aaf/validator` (allowlisted env + commands).
5. **Package** — write the tree to `request.outDir`.

```
prompt ──► Intake (rules) ──► Planner ──► Generate ──► Validate ──► Package ──► outDir
                 │                 │         │
           features/template  (optional llm) templates/<id>
```

## Status values

| `status` | Meaning |
|----------|---------|
| `ok` | All stages completed with template-backed generation |
| `stub` | Pipeline finished and wrote output, but at least one stage used a stub (e.g. `generate.forceStub`, unknown `templateId`, or unresolved `templates/`) |
| `failed` | A stage failed; see `error.stage` / `error.message` (and `validation` when validate failed) |

Successful results include `generator` (`template` \| `stub`). Stub runs also set `warnings` with the fallback reason. The CLI maps `stub` to exit code **3** and surfaces both fields in `--json`. Successful template runs exit **0**.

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
- `featureExtractor` — `'rules'` (default), `'llm'` (seam; falls back to rules), or a custom `FeatureExtractor`.
- `generate` — forwarded to `@aaf/generator` (`templateRoot`, `templateId`, `forceStub`). When `templateRoot` is omitted, the pipeline resolves the repo `templates/` folder.
- `validate` — forwarded to `@aaf/validator` (steps, timeouts, …). Default steps: `install`, `typecheck`, `build` (npm install runs inside the validation temp dir with the env allowlist).
- `overwrite` — allow writing into a non-empty `outDir` (default: refuse with a `package` stage error).
- `signal` — abort signal for the planner LLM path.

Successful results include `extraction` (template, features, entities, `source`, warnings) alongside `plan`.
CLI `--json` `entities` always come from `plan.entities` (planner output), not a mix of intake hints.

Prototype policy: **no real LLM provider and no network model calls** until a later flag lands.
Feature catalog: see `src/features/catalog.ts` (RU + EN keywords; Unicode word boundaries).

## Development

```bash
npm test -w @aaf/pipeline
npm run typecheck -w @aaf/pipeline
```
