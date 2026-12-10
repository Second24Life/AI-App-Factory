# Planner (`AppSpec` → `AppPlan`)

Pipeline stage 2. Entry point: `planApp(spec, { llm?, signal? }): Promise<AppPlan>`.

## `AppPlan` (see `types.ts`)

| Field      | Meaning                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `version`  | `APP_PLAN_VERSION` (currently `1`)                                                                                                |
| `source`   | `heuristic` or `llm-assisted`                                                                                                     |
| `app`      | `name`, `slug`, `description` copied from the spec                                                                                |
| `stack`    | spec constraints filled with `DEFAULT_STACK` (`typescript`/`node`/`npm`/`hono`/`react`/`memory`); `null` framework when not needed |
| `modules`  | `core` (always) + one per feature: `auth`, `crud` (one per entity, repeat features merge), or `feature` (unclassified)             |
| `entities` | PascalCase name, kebab plural, typed fields (always includes an `id` field)                                                       |
| `routes`   | `api` endpoints (when `spec.api`) and `page` routes (when `spec.ui`), each tied to a module                                       |
| `files`    | sorted manifest of relative POSIX paths the generator should emit, with `kind` and `purpose`; no contents                         |
| `warnings` | non-fatal remarks (e.g. LLM output ignored)                                                                                       |

`checkPlan(plan)` returns invariant violations (unique ids, resolved references, safe paths).
`planApp` throws `PlanInvariantError` if its own output breaks them.

## Heuristics

Feature ids are tokenized: auth keywords (`login`, `signup`, `register`, …) → `auth` module with
a `User` entity; otherwise leading verbs (`manage`, `add`, `track`, …) and stop words are
stripped and the remaining noun phrase (up to `and`/`with`/`for`/…) becomes a CRUD entity
(`"Manage todos"` → `Todo`). No noun left → `feature` module. Fully deterministic; no I/O.

CRUD field defaults are `id`, `title`, `createdAt`, `updatedAt`. **Comment** is the exception:
it gets `body` (string) instead of `title` so generated APIs/UI match comment semantics.

### Relations (T017)

`PlanEntity.relations?` holds optional `belongs-to` links (`field`, `target`, `onDelete`).
Plans without `relations` stay valid. The heuristic planner applies `DEFAULT_ENTITY_RELATIONS`
(also exported as intake `CATALOG_RELATIONS`): e.g. Comment→Post (`postId`), Comment→Task when
no Post, ownership `userId`→User when auth is present. Negated entities never appear, so they
create no relations. Nested API routes `GET|POST /api/{parent}/:{parent}Id/{children}` are
added for CRUD parents.

## `LlmPort`

`LlmPort.complete({ system, prompt, responseFormat, maxTokens, signal }) → { text }` is the
provider-agnostic contract; no adapter lives in core. When injected, the planner asks the model
for entity fields only (validated with `entityFieldsResponseSchema`). Provider errors or bad
output keep the heuristic fields and add a warning; an aborted `signal` rethrows.
