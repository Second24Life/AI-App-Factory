# @aaf/pipeline

End-to-end orchestrator for AI App Factory. Wires the MVP stages into a single
`runPipeline(request, options?)` call and returns one result object.

## Stages (in order)

1. **Spec Intake** — natural-language prompt → canonical `AppSpec` via deterministic feature extraction (RU/EN keyword catalog; offline). Unknown prompts stay core-only.
2. **Planner** — `AppSpec` → `AppPlan` via `@aaf/core` `planApp` (no LLM unless `options.llm` is injected). Intake attaches `templateId` (`node-api` | `vite-react`).
3. **Generate** — `AppPlan` → in-memory `GeneratedTree` via `@aaf/generator` (currently the stub generator; emits `plan-manifest.json`).
4. **Validate** — temp-dir install / typecheck / build via `@aaf/validator`.
5. **Package** — atomically write the tree to `request.outDir` and add ownership marker `.aaf-output.json`.

Before intake/plan/generate/validate, the pipeline **fail-fast** checks `outDir`:

- non-empty without `overwrite` → error
- non-empty with `overwrite` but **no** `.aaf-output.json` → refuse (not an aaf output)
- contains `.git` without the marker → refuse
- `outDir` is a symlink, or resolves into `$HOME` via a symlink from outside home → refuse
- filesystem root / UNC root, home, cwd, factory repo root, their ancestors, and paths inside the factory `.git` → refuse (realpath-aware; win32 case-insensitive)

```
prompt ──► Intake (rules) ──► Planner ──► Generate ──► Validate ──► Package ──► outDir
                 │                 │            │
           features/template  (optional llm)  (stub today)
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
- `featureExtractor` — `'rules'` (default), `'llm'` (seam; falls back to rules), or a custom `FeatureExtractor`.
- `generate` — forwarded to `@aaf/generator` (`templateRoot`, `templateId` hooks).
- `validate` — forwarded to `@aaf/validator` (steps, timeouts, …).
- `overwrite` — allow replacing a non-empty `outDir` **owned by aaf** (has `.aaf-output.json`). Default: refuse early. Package writes to a sibling temp dir then renames into place (rollback on failure).
- `outDir` — optional `OutDirOptions` (cwd/home/repoRoot/realpath/path/platform) for tests and custom safety roots.
- `signal` — abort signal for the planner LLM path.

### Ownership marker

Successful packaging always writes `.aaf-output.json` into `outDir`:

```json
{ "generator": "aaf", "version": "0.0.1", "createdAt": "2026-12-10T00:00:00.000Z" }
```

`--force` / `overwrite` will not delete an unmarked directory; remove it manually or choose another `--out`.

Successful results include `extraction` (template, features, entities, `source`, warnings) alongside `plan`.
CLI `--json` `entities` always come from `plan.entities` (planner output), not a mix of intake hints.

`plan.templateId` / generator `meta.templateId` are recorded for later template wiring; the stub
generator does **not** load trees from `templates/` yet.

Prototype policy: **no real LLM provider and no network model calls** until a later flag lands.
Feature catalog: see `src/features/catalog.ts` (RU + EN keywords; Unicode word boundaries).

## Development

```bash
npm test -w @aaf/pipeline
npm run typecheck -w @aaf/pipeline
```
