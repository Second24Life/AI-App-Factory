# E2E smoke harness

End-to-end checks for AI App Factory. These are **not** part of default PR CI (`npm run ci`).
Run them locally or via the optional nightly / manual workflow.

## What runs

| Test | Path | Assertion |
|------|------|-----------|
| CLI smoke | `smoke.test.ts` | `aaf` with fixture / UI prompts → template generation → validation `ok`, exit `0` |
| Templates | `templates.test.ts` | Copy `templates/*`, substitute `{{placeholders}}`, `npm install` + `typecheck` + `build` |

Smoke covers both starter templates plus entity codegen (T013):

- **node-api** — `fixtures/prompt.txt` (notes API)
- **vite-react** — inline React/dashboard prompt
- **codegen** — `A todo list API with users` (CRUD files) and
  `Сайт блога: посты, комментарии, с авторизацией` (posts + auth + API client),
  both invoked with CLI `cwd = os.tmpdir()`

### Skip / fail behavior (CLI smoke)

| Condition | Behavior |
|-----------|----------|
| `packages/pipeline` or CLI bin missing | **skip** with message that T007 is required |
| Pipeline returns `failed` / exit `1` | **fail** |
| Pipeline returns `stub` / exit `3` | **fail** (template generation is required; check `--json` `warnings`) |
| Pipeline returns `ok` / exit `0` | **pass** |
| CLI `cwd` is `os.tmpdir()` | **pass** if templates resolve via module walk-up |

Exit code **3** means stub fallback (`generator: "stub"` + `warnings`). E2e expects
template-backed success (`0`). Template verification always **fails** hard if
install/typecheck/build break.

## Commands

From the repo root (after `npm ci`):

```bash
npm run test:e2e
```

Run only one suite:

```bash
node --import tsx --test tests/e2e/smoke.test.ts
node --import tsx --test tests/e2e/templates.test.ts
```

## Fixture

`fixtures/prompt.txt` — fixed natural-language app description used by the node-api CLI smoke.

## Optional CI

`.github/workflows/e2e.yml` runs on:

- `workflow_dispatch` (manual)
- `schedule` (nightly)

It does **not** run on `pull_request`, so it never blocks PR CI unless the owner adds that trigger later.
