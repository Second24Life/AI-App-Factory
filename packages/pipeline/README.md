# @aaf/pipeline

End-to-end orchestrator for AI App Factory. Wires the MVP stages into a single
`runPipeline(request, options?)` call and returns one result object.

## Stages (in order)

1. **Spec Intake** — natural-language prompt → canonical `AppSpec` via deterministic feature extraction (RU/EN keyword catalog; offline). Unknown prompts stay core-only.
2. **Planner** — `AppSpec` → `AppPlan` via `@aaf/core` `planApp` (no LLM unless `options.llm` is injected). Intake attaches `templateId` (`node-api` | `vite-react`).
3. **Generate** — `AppPlan` → in-memory `GeneratedTree` via `@aaf/generator` (template copy + placeholder substitution; emits `plan-manifest.json`).
4. **Validate** — temp-dir install / typecheck / build via `@aaf/validator` (allowlisted env + commands). Broken trees are not packaged.
5. **Package** — atomically write the tree to `request.outDir` and add ownership marker `.aaf-output.json`.
6. **Fix loop** (optional) — when `validateAndFix` / CLI `--validate` is set: replace plain temp validation with a validate→fix loop on a temp copy; package the **fixed** tree only if green (no double install; install artifacts stay in temp).

Before intake/plan/generate/validate, the pipeline **fail-fast** checks `outDir`:

- non-empty without `overwrite` → error
- non-empty with `overwrite` but **no** `.aaf-output.json` → refuse (not an aaf output)
- contains `.git` → refuse (even with a marker; remove `.git` or choose another `--out`)
- `outDir` is a symlink, or resolves into `$HOME` via a symlink from outside home → refuse
- filesystem root / UNC root, home, cwd, factory repo root, their ancestors, and paths inside the factory `.git` → refuse (realpath-aware; win32 case-insensitive)

```
prompt ──► Intake (rules) ──► Planner ──► Generate ──► Validate[/Fix] ──► Package ──► outDir
                 │                 │         │              │
           features/template  (optional llm) templates/<id>  temp dir
```

Default: plain temp validation before package. With CLI `--validate` / `options.validateAndFix`,
the fix loop runs on the temp copy instead; `outDir` is written only when green.

## Status values

| `status` | Meaning |
|----------|---------|
| `ok` | All stages completed with template-backed generation |
| `stub` | Pipeline finished and wrote output, but at least one stage used a stub (e.g. `generate.forceStub`, unknown `templateId`, or unresolved `templates/`) |
| `failed` | A stage failed; see `error.stage` / `error.message` (and `validation` / `fixLoop` when validate failed) |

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

// Optional validate → fix (deterministic fixer; no network LLM):
await runPipeline(
  { prompt: 'A tiny habit tracker API', outDir: '/tmp/habit-tracker-2' },
  { validateAndFix: { maxIterations: 3 }, overwrite: true },
);
```

### Options

- `llm` — inject an `LlmPort` for planner refinement (default: none, fully offline). CLI `--llm` wires `@aaf/llm` via `asLlmPort`.
- `featureExtractor` — `'rules'` (default), `'llm'` (offline seam), a custom `FeatureExtractor`, or an LLM extractor from `createFeatureExtractor({ mode: 'llm', provider, config })` (falls back to rules on invalid JSON / `checkPlan` failure).
- `generate` — forwarded to `@aaf/generator` (`templateRoot`, `templateId`, `forceStub`). When `templateRoot` is omitted, the pipeline resolves the repo `templates/` folder.
- `validate` — forwarded to pre-package `@aaf/validator` (steps, timeouts, …). Default steps: `install`, `typecheck`, `build`.
- `validateAndFix` — `true` or `{ maxIterations?, fixer?, escalate?, escalateFixer?, validate? }`. Runs fix loop on a temp tree copy instead of plain validate; packages fixed sources only if green (`npm install`, not `ci`). Default fixer is deterministic; CLI `--llm` injects `LlmFixer`, and `--escalate` adds one post-exhaustion attempt.
- `overwrite` — allow replacing a non-empty `outDir` **owned by aaf** (has `.aaf-output.json`, and no `.git`). Default: refuse early. Package writes to a sibling temp dir then renames into place (rollback on failure).
- `outDir` — optional `OutDirOptions` (cwd/home/repoRoot/realpath/path/platform) for tests and custom safety roots.
- `signal` — abort signal for the planner LLM path.

### Fixer seam

```ts
interface Fixer {
  readonly id: string;
  fix(failure, files) => patch | null; // patch = { files: [{ path, content }], reason }
}
```

Prototype: `DeterministicFixer` (missing import rewrite to a unique generated module keeping
the original extension; missing `package.json` script). A real LLM fixer can plug in later
behind a provider flag (`fake` / `anthropic` / openai-compatible) — not implemented here.

Patches apply only under the temp work dir (safe relative paths, symlink refusal, denied
`.git` / `node_modules` / `.aaf-output.json`, case-insensitive).

### Ownership marker

Successful packaging always writes `.aaf-output.json` into `outDir`:

```json
{ "generator": "aaf", "version": "0.0.1", "createdAt": "2026-12-10T00:00:00.000Z" }
```

`--force` / `overwrite` will not delete an unmarked directory, and will not clear a directory
that contains `.git` (even with a marker); remove `.git` / the dir manually or choose another `--out`.

Successful results include `extraction` (template, features, entities, `source`, warnings) alongside `plan`.
CLI `--json` `entities` always come from `plan.entities` (planner output), not a mix of intake hints.

Prototype policy: **no real LLM provider and no network model calls** until a later flag lands.

### Feature / entity catalog (intake)

Deterministic RU/EN keyword rules in `src/features/catalog.ts` (Unicode word boundaries).
Negation (`matchesUnnegated`) is shared by all entity/capability rules:

- Pre: «без» / «нет» / «ни» / `no` / `without` / `not`, including coordinated lists
  («без лайков и комментариев», `no likes or comments`, `without search and file uploads`)
- «без возможности X», "no need for X"; pre «нет комментариев» / «ни комментариев»
- Post: «комментариев нет», «комментарии не нужны»
- Hard scope ends: `.` / `!` / `?` / `;`, or «но» / `but` / «с» / `with`
- Soft commas:
  - **RU:** after «без»/«нет»/«ни», a comma continues only for a **genitive** that sits
    directly after `,`, or after `и`/`или` when the **first** content word after the comma
    is itself a genitive catalog list item. Nominative / head nouns («список», «много»,
    «учёт») end the span — including «… и комментариев» under that head
    («без лайков, комментариев и поиска» → all off; «без авторизации, список постов и комментариев» → Post+Comment)
  - **EN:** after `no`/`without`, continue across `and`/`or`/`nor`; a comma ends the span
    (`no search, posts and comments` → search off, posts/comments on)
- «ни» is a whole-word cue only («нижний» / «никто» do not negate)

Capability rules set flags or emit non-entity features; entity nouns become CRUD features
the planner turns into entities.

| Kind | Ids / names |
|------|-------------|
| Spec features | `auth`, `file-upload`, `search` |
| Capability flags | `rest-api` → `api`, `frontend-ui` → `ui` + template, `database` → constraint |
| Entities | `Todo`, `Task`, `Note`, `Post`, `Comment`, `Product`, `Book` |

`Comment` matches RU slang (коммента / комменту / …) and EN `commenting` / `commented`
(not `commentary`). Planner defaults give Comment a `body` field instead of `title`.

**Relations** come from `CATALOG_RELATIONS` (re-export of core `DEFAULT_ENTITY_RELATIONS`):
when both ends survive negation, intake sets `extraction.relations` and the planner attaches
the same pairs (e.g. Comment→Post `postId`; Note/Post/…→User `userId` when auth matched).

## Development

```bash
npm test -w @aaf/pipeline
npm run typecheck -w @aaf/pipeline
```
