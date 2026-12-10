# @aaf/core

Shared domain for AI App Factory. Currently: the **Spec Intake** stage — the `AppSpec`
type, its Zod schema, and pure functions that validate + normalize raw input.
Later stages (planner, generator, validator) consume `AppSpec`.

## Exports

| Export | Kind | Purpose |
|--------|------|---------|
| `parseSpec(input: unknown): ParseSpecResult` | function | Validate + normalize. Never throws on bad input; returns `{ ok: true, spec }` or `{ ok: false, issues }`. |
| `normalizeSpec(input: unknown): AppSpec` | function | Same as `parseSpec` but returns the spec or throws `SpecValidationError`. Idempotent (an `AppSpec` is valid input). |
| `SpecValidationError` | class | `Error` with `issues: SpecIssue[]`; message lists every issue. |
| `formatSpecIssues(issues)` | function | Render issues as `- path: message` lines (for CLI output). |
| `slugify(text)` | function | Lowercase ASCII kebab-case helper used for `slug` / feature ids. |
| `appSpecInputSchema`, `featureInputSchema`, `constraintsInputSchema`, `featurePrioritySchema` | Zod schemas | Raw intake schemas (e.g. for JSON Schema export or LLM structured output). |
| `SPEC_LIMITS`, `SLUG_PATTERN`, `FEATURE_PRIORITIES` | constants | Validation limits and enums. |
| `AppSpec`, `AppSpecInput`, `Feature`, `FeatureInput`, `FeaturePriority`, `StackConstraints`, `SpecIssue`, `ParseSpecResult` | types | Domain types. |
| `planApp(spec, options?)`, `AppPlan` and other planner exports | function / types | **Planner** stage (`AppSpec → AppPlan`), re-exported from `src/planner/index.ts`; see [src/planner/README.md](./src/planner/README.md). |

## `AppSpecInput` → `AppSpec`

| Field | Input | Normalized |
|-------|-------|------------|
| `name` | required string (trimmed, 1–100) | same |
| `slug` | optional kebab-case | defaults to `slugify(name)`, or `app` if that is empty |
| `description` | required string (trimmed, 1–10 000) | same |
| `features` | optional array of `string` or `{ id?, title, description?, priority? }` | array of `{ id, title, description?, priority }`; `id` is generated from the title and made unique, `priority` defaults to `must` |
| `constraints` | optional `{ language?, runtime?, httpFramework?, uiFramework?, database?, packageManager?, notes? }` | defaults to `{}` |
| `ui` | optional boolean | defaults to `false` |
| `api` | optional boolean | defaults to `true` |

Validation rules: unknown keys are rejected (catches typos), blank strings are rejected after
trimming, duplicate feature titles (case-insensitive) and duplicate explicit feature ids
are rejected. Each issue has a readable `path` such as `features[2].priority` or `(root)`.

## Usage

```ts
import { parseSpec, formatSpecIssues } from '@aaf/core';

const result = parseSpec(JSON.parse(raw));
if (!result.ok) {
  console.error(formatSpecIssues(result.issues));
  process.exit(1);
}
const spec = result.spec; // AppSpec
```

## Scripts

```bash
npm run typecheck -w @aaf/core
npm test -w @aaf/core
npm run build -w @aaf/core   # emits dist/ (optional; workspace consumers import src/ directly)
```

The package `exports` point at `src/index.ts`, so workspace consumers run through `tsx` /
`tsc` without a build step.
