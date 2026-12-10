# T011 — Template-backed generation

```yaml
id: T011
title: Template-backed generation
agent: cursor
status: review
assignee: cursor
dependencies: [T003, T006, T007]
owns:
  - packages/generator/**
  - packages/pipeline/src/run-pipeline.ts
  - packages/pipeline/src/run-pipeline.test.ts
  - packages/pipeline/README.md
  - packages/cli/src/run.ts
  - packages/cli/src/run.test.ts
  - packages/cli/src/help.ts
  - packages/cli/README.md
  - tests/e2e/**
  - tasks/T011-template-generation.md
```

## Goal

Make `@aaf/generator` `generate(plan, options)` produce real apps by loading
`templates/<templateId>/**`, substituting documented placeholders from `plan.app`, and
keeping a deterministic stub fallback. Wire `templateRoot` / `templateId` through the
pipeline and CLI so `aaf` validates a real template app (exit `0` on success; exit `3`
only when generation still used the stub).

## Scope

- Load `node-api` | `vite-react` from `options.templateRoot` (default: repo `templates/`
  resolved from the generator package, cwd, or walking up — works when invoked via CLI).
- Default `templateId`: `plan.templateId` → else `options.templateId` → else `node-api`.
- Substitute `{{appName}}`, `{{appTitle}}`, `{{appDescription}}`; sanitize unsafe chars;
  leave no `{{…}}` tokens; skip copying `template.json`.
- Emit `plan-manifest.json`; enhance generated README with planned features/entities
  (no entity/route codegen — T013).
- `generateStubTree` remains available; `meta.generator` is `'template'` or `'stub'`.
- Explicit `forceStub: true` or unknown `templateId` → stub.
- Update pipeline/CLI docs and tests: exit `3` means stub stages, not “template success”.
- Unit tests for both templates; pipeline + e2e smoke for node-api and vite-react prompts.
- Windows-safe paths; no POSIX-only shell.

## Acceptance criteria

- [x] `generate` copies and substitutes both templates; output is deterministic
- [x] No leftover `{{` placeholders; `template.json` not in the tree
- [x] `plan-manifest.json` present; README lists features/entities from the plan
- [x] Stub fallback via `forceStub` / unknown id; `meta.generator` distinguishes modes
- [x] Pipeline/CLI pass `templateRoot`; successful template run → status `ok`, exit `0`
- [x] Exit `3` / status `stub` only when a stub stage ran (documented)
- [x] Validator install/typecheck/build still use the env allowlist
- [x] Generator, pipeline, and e2e tests cover both templates
- [x] `npm run ci` and `npm run test:e2e` pass

## Out of scope

Entity/route codegen (T013); editing `tasks/README.md` (T012 owns the board); real LLM.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/15
- **Summary:** Template-backed `generate` for `node-api` / `vite-react`; stub fallback retained with `warnings` + `generator` in CLI `--json`; `resolveDefaultTemplateRoot` walks up from the module dir (works with cwd outside the repo).
- **Blocked by:** none
- **Notes for orchestrator:** Do not edit `tasks/README.md` in this PR — T012 adds the T011 row. Suggested next: T013 entity/route codegen into the generated tree.
