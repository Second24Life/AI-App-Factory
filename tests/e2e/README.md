# E2E smoke harness

End-to-end checks for AI App Factory. These are **not** part of default PR CI (`npm run ci`).
Run them locally or via the optional nightly / manual workflow.

## What runs

| Test | Path | Assertion |
|------|------|-----------|
| CLI smoke | `smoke.test.ts` | `aaf` with `fixtures/prompt.txt` → pipeline completes (`ok` or interim `stub`), output dir written; optional `validation` summary must be `ok` when present |
| Templates | `templates.test.ts` | Copy `templates/*`, substitute `{{placeholders}}`, `npm install` + `typecheck` + `build` |

Intake still does **not** extract features from free text, so the smoke test does not
require plan entities/routes — only that the stub tree was packaged and that the
`--json` `validation` summary is present with every step `passed`.

### Skip / fail behavior (CLI smoke)

| Condition | Behavior |
|-----------|----------|
| `packages/pipeline` or CLI bin missing | **skip** with message that T007 is required |
| Pipeline returns `failed` / exit `1` | **fail** |
| Pipeline returns `stub` / exit `3` | **pass** (interim while generator is stubbed) |
| Pipeline returns `ok` / exit `0` | **pass** |

Template verification always **fails** hard if install/typecheck/build break — templates should stay healthy independently of the generator stub.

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

`fixtures/prompt.txt` — fixed natural-language app description used by the CLI smoke.

## Optional CI

`.github/workflows/e2e.yml` runs on:

- `workflow_dispatch` (manual)
- `schedule` (nightly)

It does **not** run on `pull_request`, so it never blocks PR CI unless the owner adds that trigger later.
