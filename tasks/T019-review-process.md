# T019 — Review process: verdict format, escalation list, spec template, protected paths

```yaml
id: T019
title: Review process (verdict format, escalation list, spec template, protected-paths CI check)
agent: claude
status: review
assignee: "claude"
dependencies: [T018]
owns:
  - docs/review-process.md
  - tasks/_TEMPLATE.md
  - .github/protected-paths.txt
  - .github/CODEOWNERS
  - scripts/protected-paths.ts
  - scripts/protected-paths.test.ts
  - .github/workflows/ci.yml
  - package.json
  - AGENTS.md
  - tasks/T019-review-process.md
  - tasks/README.md
  - packages/llm/src/config.ts
  - packages/llm/src/config.test.ts
  - packages/llm/src/types.ts
  - packages/llm/src/as-llm-port.ts
  - packages/llm/src/as-llm-port.test.ts
  - packages/llm/src/providers/openai-compatible.ts
  - packages/llm/src/providers/openai-compatible.test.ts
  - packages/llm/README.md
  - packages/core/src/planner/llm-port.ts
  - packages/pipeline/src/features/llm-extractor.ts
  - packages/pipeline/src/features/llm-extractor.test.ts
  - packages/pipeline/src/fix/llm-fixer.ts
  - packages/pipeline/src/fix/llm-fixer.test.ts
  - packages/cli/src/help.ts
  - .env.example
  - README.md
```

## Goal

Make PR review predictable and machine-checkable before we automate it: one strict
review verdict format, one list of reasons a change must go to the owner, one task
spec template whose acceptance criteria each carry a verify command, and a CI check
that fails a PR touching protected files unless the owner explicitly allowed it.

Ideas come from zazencodes `software-factory-claude-code-v2` (GPLv3). **Do not copy
its text or code.** Write our own wording and implementation.

## Scope

1. **`docs/review-process.md`** (English):
   - Review verdict format. First line exactly `VERDICT: PASS` or `VERDICT: CHANGES`.
     Then `## Summary` (3 to 5 bullets), `## Findings` (numbered, each starts with
     `path:line`, states problem, impact, wanted fix), `## Notes` (non-blocking).
   - `CHANGES` only for: a bug, a gap against the task spec / acceptance criteria,
     weakened or deleted tests, edits outside `owns:`, secrets in the diff.
     Style and taste go to Notes, never block.
   - From round 2 on, the reviewer first checks each of its own previous findings
     (fixed / not fixed) before new ones.
   - Escalate-to-owner list (the owner must decide, the agent must stop and report):
     money or credentials / API keys, CI and deploy config, protected paths,
     new runtime dependency, data or schema migrations, network or sandbox
     boundaries (e.g. what `--validate` may execute), product assumptions the
     spec does not settle. Add the rule: do not escalate "just in case";
     escalation must name the exact decision needed.
   - User / LLM-supplied text reaches a model as quoted data marked "not
     instructions" (one paragraph, principle only; no code change in this task).
2. **`tasks/_TEMPLATE.md`**: our task spec template, same YAML header as existing
   tasks (`id, title, agent, status, assignee, dependencies, owns`) plus sections
   Goal, Context, Scope, Acceptance criteria (each item ends with
   `Verify: <command>`), Out of scope, Assumptions, Report.
3. **Protected paths check**:
   - `.github/protected-paths.txt`: one glob per line, `#` comments. Initial list:
     `.github/workflows/**`, `.github/protected-paths.txt`,
     `scripts/protected-paths.ts`, `AGENTS.md`, `CLAUDE.md`, `.cursor/rules/**`,
     `eslint.config.js`, `tsconfig.json`, `.prettierrc.json`.
     Tests are intentionally **not** protected (weakened tests are a reviewer CHANGES item).
   - `scripts/protected-paths.ts`: pure function `findProtectedChanges(changedFiles, globs)`
     plus a CLI entry that reads the list, takes changed files from
     `git diff --name-only <base>...HEAD` (base from env/arg), prints offending
     paths and exits 1 if any. No new dependencies (write a small glob matcher or
     use `node:path` `matchesGlob` if available on Node 22+; document the choice).
   - CI: a separate job on `pull_request` that runs the check against the PR base,
     and is skipped when the PR has the label `allow-protected`. Checkout with
     enough history for the three-dot diff. Existing CI steps unchanged.
   - Note: this PR itself touches protected files, so the owner adds
     `allow-protected` to it. Say so in the PR body.
   - Unit tests in `scripts/protected-paths.test.ts` (node:test): exact file,
     `**` globs, nested paths, comments/blank lines, Windows-style separators,
     no false positive on similar names (e.g. `AGENTS.md.bak`, `docs/AGENTS.md`).
     Extend `test:root` in `package.json` so these tests run in `npm test`.
4. **`AGENTS.md`**: add 3 to 5 lines max linking to `docs/review-process.md` and
   `tasks/_TEMPLATE.md`, and stating that protected paths need owner approval.
   Keep AGENTS.md short, do not paste the process into it.
5. **LLM response token limit configurable** (needed for local reasoning models,
   which hit the hardcoded limits and fail with `truncated`):
   - Today `maxTokens` is hardcoded: `2048` in
     `packages/pipeline/src/features/llm-extractor.ts` (~line 98, intake) and `8192` in
     `packages/pipeline/src/fix/llm-fixer.ts` (~line 115, fix); providers fall back to
     `4096` (`packages/llm/src/providers/anthropic.ts:62`, `openai-compatible.ts:67`).
   - New env `AAF_LLM_MAX_TOKENS` (positive integer) overrides the limit for all roles;
     optional per-role `AAF_LLM_MAX_TOKENS_INTAKE`, `AAF_LLM_MAX_TOKENS_CODEGEN`,
     `AAF_LLM_MAX_TOKENS_FIX` win over the global one. Parse them in
     `packages/llm/src/config.ts` next to `AAF_LLM_TIMEOUT_MS`; invalid values
     (non-integer, <= 0) fall back to the defaults with no crash (same style as the
     existing timeout/retries parsing).
   - New optional env `AAF_LLM_REASONING_EFFORT` (free string, e.g. `none`, `low`,
     `medium`, `high`). The openai-compatible provider sends it as `reasoning_effort`
     in the request body **only when set** (e.g. `none` disables thinking in Ollama).
     The anthropic provider ignores it. When unset, request bodies are unchanged.
   - Defaults unchanged (2048 / 8192 / 4096): with no env set, default output stays
     byte-identical to master and no external calls are made in ci/e2e.
   - Unit tests with the fake provider / mocked fetch: global override, per-role
     override wins, invalid value falls back, `reasoning_effort` present only when set.
   - Document the new variables in `packages/llm/README.md`, `README.md`,
     `.env.example` and the CLI help text.
6. **`tasks/README.md`**: board is stale. Mark T016 (PR #19) and T018 (PR #21)
   as `done` (both merged), add the T019 row.

## Acceptance criteria

- [ ] `docs/review-process.md` has verdict format, CHANGES rules, round-2 rule, escalation list.
      Verify: `grep -n "VERDICT: PASS" docs/review-process.md`
- [ ] `tasks/_TEMPLATE.md` exists with all sections and `Verify:` per criterion.
      Verify: `grep -c "Verify:" tasks/_TEMPLATE.md`
- [ ] Check fails on a protected change and passes otherwise.
      Verify: `npm test` (unit tests) and locally
      `git diff --name-only master...HEAD | node --import tsx scripts/protected-paths.ts --stdin`
      (or the equivalent CLI form you choose; document it in `docs/review-process.md`)
- [ ] CI has the protected-paths job, skipped by label `allow-protected`; old steps untouched.
      Verify: `git diff master -- .github/workflows/ci.yml`
- [ ] LLM response token limit configurable: `AAF_LLM_MAX_TOKENS` and
      `AAF_LLM_MAX_TOKENS_INTAKE|CODEGEN|FIX` override 2048/8192 (per-role wins, invalid
      falls back), `AAF_LLM_REASONING_EFFORT` is sent as `reasoning_effort` by the
      openai-compatible provider only when set; defaults unchanged; documented.
      Verify: `npm test` (new unit tests) and
      `grep -rn "AAF_LLM_MAX_TOKENS\|AAF_LLM_REASONING_EFFORT" packages/llm/src README.md .env.example`
- [ ] No new dependencies. Verify: `git diff master -- package.json` shows only the script change.
- [ ] Full suite green. Verify: `npm ci && npm run ci && npm run test:e2e`
- [ ] Board updated, Report filled, PR opened against `master`.

## Out of scope

Changing default token limits or default model routing;
real-LLM golden runs; review automation / agents that write verdicts; the script-driven task status board
(next task); env scrubbing at `--validate` and secret redaction in logs (debt);
real-LLM golden runs with repeats; merging this PR.

## Assumptions

- The owner merges PRs himself, so a PR label is an acceptable owner approval signal.
- GitHub Actions `pull_request` event exposes labels via `github.event.pull_request.labels`.

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/22 (needs label `allow-protected`)
- **Summary:** Added `docs/review-process.md` (verdict format, CHANGES rules, round-2 rule,
  escalation list, untrusted-text principle, protected-paths usage), `tasks/_TEMPLATE.md`,
  `.github/protected-paths.txt`, `scripts/protected-paths.ts` (own glob matcher, no deps;
  `--stdin` or `--base <ref>` / `PROTECTED_PATHS_BASE`) with unit tests in `test:root`, and a
  `protected-paths` CI job skipped by label `allow-protected`. `pull_request` also triggers on
  `labeled`/`unlabeled`, so adding the label re-runs CI. LLM: `AAF_LLM_MAX_TOKENS` +
  `AAF_LLM_MAX_TOKENS_INTAKE|CODEGEN|FIX` (per-role wins, escalate follows FIX, invalid values
  ignored) and `AAF_LLM_REASONING_EFFORT` (sent as `reasoning_effort` by openai-compatible
  only when set). Defaults unchanged. Board: T015/T016/T018 → done, T019 added.
- **Blocked by:** none
- **Notes for orchestrator:**
  - `npm run ci` green locally (Windows, Node 24.13; golden fake 14/14). `npm run test:e2e`:
    11/14. The 3 failing `codegen: blog posts+comments…` tests fail with `spawn npm ENOENT`
    because `tests/e2e/smoke.test.ts:241/286/320` (from T016) run `execFile('npm', …)`
    without a shell, which cannot resolve `npm.cmd` on Windows. They pass on Linux CI. This
    is not caused by T019 and is outside its `owns:`. Suggested follow-up: spawn npm
    portably in the e2e smoke test.
  - The protected-paths check correctly flags this PR itself (exit 1); the owner must add
    `allow-protected`.
  - `packages/core/src/planner/llm-port.ts` needed no change: `reasoningEffort` and the
    per-role limits come from `LlmConfig` inside `asLlmPort`.
  - Suggested next task: script-driven task status board.
- **Review round 2 (fixed):**
  1. Renames: `git diff --no-renames` reports delete(old) + add(new). Test: a real git repo
     where `AGENTS.md` is renamed and `.github/workflows/ci.yml` moves to `.github/ci.yml`;
     both are caught.
  2. Quoted paths: `git diff -z` + NUL split (`--stdin -z` too; in line mode, git-quoted
     names are unquoted). Test: Cyrillic, `"` and tab names under `.github/workflows/`
     (fixture repo uses `core.protectNTFS=false`, because Git for Windows refuses those
     names by default).
  3. Self-judging: the CI job loads the script and list from `origin/<base>` via `git show`,
     with no `npm ci`, and runs them with plain `node` (`.mts` copy in `$RUNNER_TEMP`). It
     falls back to the PR copy, with a `::warning::`, only when a file is absent on base
     (bootstrap: this PR). The bootstrap path was simulated locally against `origin/master`.
  - Nits: case-insensitive matching; `//`, `/./` and `..` resolved, and a path escaping the
    repo exits 2; `AAF_LLM_MAX_TOKENS*` above 1 000 000 (or invalid) is ignored with a warning;
    the list now also has `package.json`, `package-lock.json`, `.npmrc`, `scripts/golden.ts`,
    `.github/actions/**`, `.github/CODEOWNERS` and `CODEOWNERS`; added `.github/CODEOWNERS`
    (owner `@Second24Life`, added to `owns:`); the docs describe branch protection, required
    checks and Code Owners review.
  - Mutation check: removing `--no-renames` or `-z` makes the new tests fail.
  - Residual risk (documented): a PR can edit `ci.yml` to skip the job, and a skipped job
    counts as passing. This is closed only by owner settings: required check
    `protected-paths` + "Require review from Code Owners" on `master`. I can't change those
    settings from here.
  - Same local result: `npm run ci` green; e2e 11/14 with the same 3 pre-existing Windows
    `spawn npm ENOENT` failures.
