# @aaf/generator

**Code Generation** stage of AI App Factory: `plan → GeneratedTree` (an in-memory file map).
The generator never writes to disk — the pipeline / output stage decides where files go.

By default `generate` loads a starter template (`node-api` or `vite-react`) from the repo
`templates/` directory, substitutes placeholders, runs **deterministic entity/feature
codegen** (no network LLM), and attaches `plan-manifest.json`.
A deterministic **stub** tree remains available as an explicit fallback.

## Exports

| Export | Kind | Purpose |
|--------|------|---------|
| `generate(plan, options?): Promise<GeneratedTree>` | function | Stage entry point. Loads a template when possible; otherwise stubs. |
| `generateStubTree(plan, options?)` | function | Synchronous stub generator (placeholder tree). |
| `buildCodegenContract(plan)` | function | Typed per-entity codegen contract from an `AppPlan`. |
| `applyEntityCodegen(plan, templateId, files)` | function | Overlay CRUD/auth sources onto a template file map. |
| `isSafeTreePath(path)` | function | `true` for relative POSIX paths without `.`/`..`/empty segments. |
| `resolveDefaultTemplateRoot()` | function | Locate the monorepo `templates/` folder (package-relative + cwd walk). |
| `toSafeIdentifier` / `transliterate` / `escapeTsString` | helpers | Safe identifiers (Cyrillic → Latin) and JSON string escaping. |
| `STUB_GENERATOR_ID` | constant | `'stub'` — value of `meta.generator` for stub output. |
| `TEMPLATE_GENERATOR_ID` | constant | `'template'` — value of `meta.generator` for template output. |
| `KNOWN_TEMPLATE_IDS` / `DEFAULT_TEMPLATE_ID` | constants | `node-api`, `vite-react`; default `node-api`. |
| `GenerateOptions` | type | `{ templateRoot?, templateId?, forceStub? }`. |
| `GeneratedTree`, `GeneratedTreeMeta`, `CodegenContract` | types | Output / codegen shapes. |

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

## Entity / feature codegen (T013)

After placeholder substitution, `generate` builds a `CodegenContract` and overlays real
source files. No LLM is called; a future real LLM can sit behind a flag later.

| Template | Per CRUD entity | Auth (`kind: 'auth'`) | Other |
|----------|-----------------|------------------------|-------|
| `node-api` | `src/models/`, `src/repos/`, `src/routes/` + REST list/get/create/update/delete with validation | register/login + Bearer middleware on write routes | Rewrites `src/server.ts` |
| `vite-react` | model, mock store, list + create/edit/detail pages, nav in `App.tsx` | Login + session; mock by default; API client when `apiCompanion` | Typed `src/api/client.ts` only with API companion |

- Empty entity `fields` → defaults `id`, `title`, `createdAt` (Comment → `body` instead of
  `title`; also ensured if missing). Content may be `title` / `body` / `text`.
- **Relations (T017):** belongs-to FKs from `PlanEntity.relations` → model fields + validation.
  Missing/wrong-type FK → **400**; parent id missing → **404**. Nested
  `GET|POST /api/{parent}/:id/{children}` alongside flat CRUD. Parent **DELETE** **cascades**
  child rows by default (`restrict` → **409** while children exist). Documented in generated
  README.
- `vite-react`: child forms use a parent `<select>`; parent detail pages list children +
  add-child form; mock stores seed a couple of related rows.
- `node-api` `server.test.ts` builds create/patch JSON from each entity’s required writable
  fields (type-appropriate samples) — not a hardcoded `{ title: 'Hello' }`.
- `node-api` CORS: `OPTIONS` → 204; `Access-Control-Allow-Origin` from `CORS_ORIGIN`
  (default `*`) on all responses including errors. Register conflict → **409**.
- `hasApi` / remote defaults follow **what is emitted**, not `plan.stack.httpFramework`:
  vite-react alone → mock store (even when intake set `api:true` for entities);
  vite-react with `apiCompanion` / dual node-api emit → relative `/api` + Vite proxy
  (`VITE_API_PROXY_TARGET`, default `http://localhost:3000`); `VITE_API_BASE=mock|URL`
  overrides. Login ignores only register **409** / "already registered" and shows the
  API `error` string (not raw JSON).
- Modules with `kind: 'feature'` (e.g. `search`, `file-upload`) become **TODO** entries in
  README + `plan-manifest.json` `codegen.featureTodos` — never fake entities.
- Identifiers: Cyrillic transliteration / safe fallbacks; display labels kept and escaped
  via `JSON.stringify` when embedded in generated source.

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
