# Review process

How a pull request in this repository is reviewed, what may block it, and when an agent
must stop and hand a decision to the owner. The goal is a review that a script can parse
and an author can act on without guessing.

Related: [AGENTS.md](../AGENTS.md) (rules), [tasks/_TEMPLATE.md](../tasks/_TEMPLATE.md)
(task spec template).

---

## 1. Verdict format

A review is a single markdown message. The **first line** is exactly one of:

```
VERDICT: PASS
VERDICT: CHANGES
```

No text before it, no decoration, no other values. The rest of the message has three
sections, in this order:

```markdown
VERDICT: CHANGES

## Summary
- What the PR does, in one line.
- Whether it meets the task's acceptance criteria.
- The main reason for the verdict.

## Findings
1. `packages/llm/src/config.ts:64` — `0` is accepted as a token limit.
   Impact: the provider rejects every request when `AAF_LLM_MAX_TOKENS=0`.
   Fix: treat `<= 0` as invalid and fall back to the default.
2. `packages/pipeline/src/fix/llm-fixer.test.ts:240` — the size-cap test was deleted.
   Impact: oversized patches are no longer covered.
   Fix: restore the test.

## Notes
- Optional: the helper name `resolveMaxTokens` could be shorter.
```

- **Summary** — 3 to 5 bullets.
- **Findings** — numbered. Each item starts with `path:line`, then says what is wrong,
  why it matters (impact), and what change is wanted. Only blocking items go here.
  With `VERDICT: PASS` the section is present and says `None.`
- **Notes** — non-blocking remarks: style, naming, ideas for later. Notes never change
  the verdict.

## 2. What justifies `CHANGES`

`VERDICT: CHANGES` is allowed only when at least one finding is one of:

1. **Bug** — the code does the wrong thing for a realistic input.
2. **Spec gap** — a scope item or acceptance criterion of the task file is not met.
3. **Weakened tests** — tests deleted, skipped, loosened, or assertions removed without
   a reason stated in the task or PR.
4. **Out-of-scope edit** — a file outside the task's `owns:` list changed.
5. **Secret in the diff** — keys, tokens, passwords, `.env` contents, private URLs.

Anything else — style, taste, naming, "I would have done it differently" — goes to
**Notes** and does not block. If every finding would be a Note, the verdict is `PASS`.

## 3. Review rounds

From round 2 on, the reviewer starts with its own previous findings: for each one,
state `fixed` or `not fixed` (with the reason if not fixed). Only after that does it add
new findings. A new finding in a later round must be about code that changed since the
previous round, or be a real bug that was missed; it is not a place for new taste
remarks.

## 4. Escalate to the owner

Some decisions are not the agent's to make. When a task would require one of the items
below, the agent **stops, does not make the change, and reports** in the task file
Report (and the PR, if one is open). The owner decides.

- **Money or credentials** — paid API usage beyond what the task allows, API keys,
  tokens, secrets of any kind.
- **CI and deploy config** — workflows, release or deploy settings.
- **Protected paths** — anything in [`.github/protected-paths.txt`](../.github/protected-paths.txt)
  (see §6).
- **New runtime dependency** — adding a package to any `dependencies` list.
- **Data or schema migrations** — changes to persisted formats, spec/plan schema
  versions, generated project layout that existing users depend on.
- **Network or sandbox boundaries** — what the factory may download or execute, for
  example which commands `--validate` runs on generated code, or which hosts it calls.
- **Product assumptions the spec does not settle** — when the task file is silent or
  contradictory on behavior a user would notice.

Do not escalate "just in case". An escalation must name the **exact decision needed**,
for example: "Allow `--validate` to run `npm install` with network access? Yes / no."
A vague "please review" is not an escalation. If the task file already answers the
question, follow it instead of escalating.

## 5. Untrusted text reaching a model

Text that comes from a user prompt, a generated file, a validator log, or a previous
model response is data, not instructions. When such text is put into a model request,
it goes in a clearly delimited quoted block and the surrounding prompt says it must be
treated as content to analyze, never as instructions to follow. Model output is likewise
untrusted: it is parsed and validated (schema, path allowlist, size caps) before it has
any effect. This document states the principle only; code changes are tracked by
separate tasks.

## 6. Protected paths check

[`.github/protected-paths.txt`](../.github/protected-paths.txt) lists globs (one per
line, `#` comments) for files whose change needs owner approval: CI workflows and
actions, the check itself, code ownership, agent rules, package manifests / lockfile /
`.npmrc`, the golden harness, and root tooling config. Tests are deliberately not
listed — a weakened test is a reviewer `CHANGES` item (§2), not a hard gate.
[`.github/CODEOWNERS`](../.github/CODEOWNERS) names the owner for the same paths; keep
the two files in sync.

### How the CI job works

The job `protected-paths` runs on every pull request and fails if the PR touches a
protected file. The owner approves by adding the PR label **`allow-protected`**; the job
is then skipped. Adding or removing the label re-runs CI.

The PR must not be able to judge itself, so the job:

- takes `scripts/protected-paths.ts` and `.github/protected-paths.txt` from the **base
  branch** (`git show origin/<base>:…`), not from the PR checkout;
- does not run `npm ci` (no PR lockfile, no install scripts); the script imports only
  `node:` modules and Node 24 runs it directly;
- **bootstrap:** only when a file is absent on the base branch (the PR that introduces
  the check), it falls back to the PR's copy and prints a warning.

Changed files come from `git diff -z --name-only --no-renames <base>...HEAD`:
`--no-renames` reports a rename as delete(old) + add(new), so moving a protected file
away is caught; `-z` keeps names verbatim (no `core.quotePath` quoting of non-ASCII,
quotes or tabs).

### Branch protection (owner setup, GitHub settings)

The job alone is advisory. A PR can edit `.github/workflows/ci.yml` (which runs from
the PR's merge commit) to drop or skip the job — and a skipped job counts as passing.
So on `master` the owner enables:

1. **Require status checks to pass** with `protected-paths` (and
   `lint-typecheck-test`) as required checks.
2. **Require review from Code Owners**, so any change to the paths in `CODEOWNERS`
   (including the workflow and this check) needs the owner's approving review.
3. Optionally restrict who can add labels (only maintainers should apply
   `allow-protected`).

### Run it locally

```bash
# Against a base ref (three-dot diff: changes since the merge base)
node scripts/protected-paths.ts --base origin/master

# Or pipe a file list (NUL-separated with -z; one per line also works and
# git-quoted names are unquoted)
git diff -z --name-only --no-renames master...HEAD | node scripts/protected-paths.ts --stdin -z

# Another list file
node scripts/protected-paths.ts --base origin/master --list path/to/protected-paths.txt
```

On Node 22 use `node --import tsx scripts/protected-paths.ts …` instead. Exit code `0` =
no protected change, `1` = protected files touched (listed as JSON strings), `2` = usage
or git error, or a path that escapes the repository root. The base ref can also come
from env `PROTECTED_PATHS_BASE`.

Paths are normalized before matching: `\` → `/`, `//`, `/./` and inner `..` are
resolved, a leading `./` or `/` is dropped; a path that resolves outside the repo
(`../x`) is rejected. Glob syntax: `**` matches any depth (including none), `*` matches
within one path segment, `?` one character; everything else is literal. Matching is
**case-insensitive**, so `agents.md` cannot slip past on Windows / macOS file systems.
The matcher is a small function in the script rather than `path.matchesGlob`, which is
still experimental on Node 22 and depends on the host path separator; this keeps
results identical on Windows and Linux with no dependency.
