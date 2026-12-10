# @aaf/generator

**Code Generation** stage of AI App Factory: `plan → GeneratedTree` (an in-memory file map).
The generator never writes to disk — the pipeline / output stage decides where files go.

By default `generate` loads a starter template (`node-api` or `vite-react`) from the repo
`templates/` directory, substitutes placeholders, and attaches `plan-manifest.json`.
A deterministic **stub** tree remains available as an explicit fallback.

## Exports

| Export | Kind | Purpose |
|--------|------|---------|
| `generate(plan, options?): Promise<GeneratedTree>` | function | Stage entry point. Loads a template when possible; otherwise stubs. |
| `generateStubTree(plan, options?)` | function | Synchronous stub generator (placeholder tree). |
| `isSafeTreePath(path)` | function | `true` for relative POSIX paths without `.`/`..`/empty segments. |
| `resolveDefaultTemplateRoot()` | function | Locate the monorepo `templates/` folder (package-relative + cwd walk). |
| `STUB_GENERATOR_ID` | constant | `'stub'` — value of `meta.generator` for stub output. |
| `TEMPLATE_GENERATOR_ID` | constant | `'template'` — value of `meta.generator` for template output. |
| `KNOWN_TEMPLATE_IDS` / `DEFAULT_TEMPLATE_ID` | constants | `node-api`, `vite-react`; default `node-api`. |
| `GenerateOptions` | type | `{ templateRoot?, templateId?, forceStub? }`. |
| `GeneratedTree`, `GeneratedTreeMeta` | types | `{ files, meta: { generator, slug, templateId? } }`. |

## Input contract

`generate` takes the Planner stage's `AppPlan` from `@aaf/core` unchanged:

```ts
import { normalizeSpec, planApp } from '@aaf/core';
import { generate } from '@aaf/generator';

const tree = await generate(await planApp(normalizeSpec(input)));
```

### Options

| Option | Default | Behavior |
|--------|---------|----------|
| `templateId` | `plan.templateId` → `node-api` | Starter id under `templateRoot`. |
| `templateRoot` | `resolveDefaultTemplateRoot()` | Directory that contains `node-api/` and `vite-react/`. |
| `forceStub` | `false` | Skip templates and emit the stub tree. |

Unknown `templateId` or an unresolvable templates root → stub (`meta.generator === 'stub'`).

### Placeholders

Mapped from `plan.app` (see `templates/README.md`):

| Placeholder | Source |
|-------------|--------|
| `{{appName}}` | `plan.app.slug` |
| `{{appTitle}}` | `plan.app.name` |
| `{{appDescription}}` | `plan.app.description` |

Values are sanitized so the same text is safe inside JSON, HTML, and JS/TS string
literals. After substitution no `{{…}}` tokens remain. `template.json` is not copied.
Symlinks under a template directory are skipped (files and directories).

The generated `README.md` lists planned modules (features) and entities. Full
route/entity codegen is out of scope (T013). `plan-manifest.json` always records
modules, entities, routes, and `templateId`.

## Stub output

Used when `forceStub` is set, the template id is unknown, or `templates/` cannot be found:

| Path | Content |
|------|---------|
| `README.md` | name, description, features, entities, getting-started |
| `package.json` | `name` = slug; scripts `typecheck`, `build`, `start` |
| `tsconfig.json` | Strict NodeNext config |
| `src/index.ts` | Logs the app name |
| `.gitignore` | `node_modules`, `dist` |
| `plan-manifest.json` | Plan summary |

## Scripts

```bash
npm run typecheck -w @aaf/generator
npm test -w @aaf/generator
```
