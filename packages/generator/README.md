# @aaf/generator

**Code Generation** stage of AI App Factory: `plan → GeneratedTree` (an in-memory file map).
The generator never writes to disk — the pipeline / output stage decides where files go.

Currently ships a **stub** generator that emits a tiny deterministic TypeScript project so the
pipeline (T007) and CLI (T005) can integrate before templates (T006) are wired in.

## Exports

| Export | Kind | Purpose |
|--------|------|---------|
| `generate(plan, options?): Promise<GeneratedTree>` | function | Stage entry point. Pure; currently delegates to the stub. |
| `generateStubTree(plan, options?)` | function | Synchronous stub generator (placeholder tree). |
| `isSafeTreePath(path)` | function | `true` for relative POSIX paths without `.`/`..`/empty segments. Check before writing to disk. |
| `STUB_GENERATOR_ID` | constant | `'stub'` — value of `meta.generator` for stub output. |
| `GeneratorPlan`, `GeneratorSpec` | types | Minimal structural input: `{ spec }` with the `AppSpec` fields the generator reads. |
| `GenerateOptions` | type | `{ templateRoot?, templateId? }` — template hooks (not read by the stub yet). |
| `GeneratedTree`, `GeneratedTreeMeta` | types | `{ files: Record<path, content>, meta: { generator, slug, templateId? } }`. |

## Input contract

`generate` takes a `GeneratorPlan` (`{ spec: GeneratorSpec }`) rather than a concrete `AppPlan`,
because the planner (T002) lands in parallel. `AppPlan` is expected to carry the normalized
`AppSpec` as `spec`, so it satisfies this shape structurally; once it exists, the parameter can be
narrowed to `AppPlan` (or `GeneratorPlan` can extend it) without changing callers.

## Stub output

| Path | Content |
|------|---------|
| `README.md` | App name, description, feature list, getting-started commands |
| `package.json` | `name` = spec slug; scripts `typecheck`, `build`, `start` |
| `tsconfig.json` | Strict NodeNext config, `src` → `dist` |
| `src/index.ts` | Logs the app name |
| `.gitignore` | `node_modules`, `dist` |

## How templates will plug in (later)

1. The caller passes `templateRoot` (e.g. the repo's `templates/`) and `templateId`
   (e.g. `node-api`) in `GenerateOptions`. The planner may later choose `templateId` from the spec.
2. `generate` loads `templateRoot/templateId/**` into a `GeneratedTree`-shaped file map
   (async I/O — the reason `generate` already returns a `Promise`).
3. Placeholders documented in `templates/README.md` (e.g. `{{appName}}`) are substituted from the
   plan; plan-specific files (routes, entities) are rendered and merged over the template files.
4. When no template is requested, or loading is not yet implemented, the stub tree is returned.

Template loading will live in its own module (e.g. `src/templates/`) so `generate` stays a thin
dispatcher; the loader may be injectable for tests.

## Scripts

```bash
npm run typecheck -w @aaf/generator
npm test -w @aaf/generator
```
