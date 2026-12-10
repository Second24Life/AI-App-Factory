# @aaf/validator

**Validation/Build** stage of AI App Factory.

- `validate(tree, options)` — write a generated tree into a fresh temp directory and run
  allowlisted steps.
- `validateProject(dir, options)` — run the same steps **inside an existing project dir**
  (packaged `outDir`). Used by the optional validate → fix loop.

Step failures are reported, not thrown.

## Usage

```ts
import { validate, validateProject } from '@aaf/validator';

const report = await validate(tree, { steps: ['install', 'typecheck', 'build'] });
if (!report.ok) {
  const failed = report.steps.find((s) => s.status === 'failed');
  console.error(failed?.command, failed?.exitCode, failed?.stderr);
  console.error(failed?.diagnostics);
}

const onDisk = await validateProject('/tmp/my-app'); // steps auto-resolved from package.json
```

`tree` only needs a `files` property: an array of `{ path, content }`, a `Map<path, content>`
or a `Record<path, content>` (structurally compatible with `@aaf/generator`'s `GeneratedTree`).

## Allowlisted steps

| Step id | Command |
|---------|---------|
| `install` | `npm install --no-audit --no-fund --ignore-scripts` |
| `ci` | `npm ci --no-audit --no-fund --ignore-scripts` |
| `typecheck` | `npm run typecheck` |
| `lint` | `npm run lint` |
| `build` | `npm run build` |
| `test` | `npm test` |

Callers choose step ids only; there is no way to pass a free-form command. Adding a step is
a code change to `src/steps.ts` (reviewed).

Default for `validate(tree)`: `install`, `typecheck`, `build`.

Default for `validateProject(dir)`: `ci` if `package-lock.json` exists else `install`, then
`typecheck` / `build` / `test` when the corresponding `package.json` script is present.

## Options

| Option | Default | Meaning |
|--------|---------|---------|
| `steps` | (see above) | Steps to run, in order. Unknown ids throw. |
| `keepTemp` | `false` | `validate(tree)` only: keep the temp dir as `report.workDir`. |
| `tempRoot` | `os.tmpdir()` | `validate(tree)` only: parent for the temp dir. |
| `timeoutMs` | `300000` | Per-step timeout; the whole process tree is killed. |
| `stopOnFailure` | `true` | After a failure, remaining steps are `skipped`. |
| `maxLogChars` | `64000` | Per-stream log cap (tail is kept). |

## Report

`ValidationReport = { ok, steps: StepResult[], workDir?, startedAt, durationMs }`, where each
`StepResult` has `id`, `command`, `status` (`passed`/`failed`/`skipped`), `exitCode`,
`timedOut`, `durationMs`, `stdout`, `stderr`, optional `error`, and optional `diagnostics`
(parsed TypeScript errors as `{ file, line, column, code, message }`).

`parseTypeScriptDiagnostics` / `formatDiagnostic` are also exported for tests and the fix loop.

## Safety notes / follow-ups

- File paths are checked: absolute paths, drive letters, `.`/`..`/empty segments and
  duplicates are rejected with `InvalidTreeError` (nothing escapes the temp dir).
- `npm install` / `npm ci` run with `--ignore-scripts`.
- Child processes receive a **small env allowlist** only (`PATH`, `HOME`, `USERPROFILE`,
  `TEMP`/`TMP`, `SystemRoot`, `APPDATA`, proxy/CA/`CI`, …) — see `CHILD_ENV_ALLOWLIST` /
  `childEnv()`. Matching is case-insensitive (keeps original key casing) so Git Bash-style
  `COMSPEC` / `WINDIR` still work. Parent `npm_*`, secrets, and unrelated vars are not forwarded.
- Generated project scripts (`typecheck`, `build`, …) still run **on the host** with the
  factory's user permissions and network access. **Follow-up:** Docker/sandbox isolation.
- Repair loops live in `@aaf/pipeline` (optional `--validate`), not here.
