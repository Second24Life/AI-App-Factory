# @aaf/cli

Command-line entry point (`aaf`) for AI App Factory. It accepts an app description, resolves the
output directory, and calls `@aaf/pipeline` `runPipeline`.

> **Status:** wired to the real orchestrator with **template-backed generation**. A successful
> run exits with code **0**. Exit code **3** (`EXIT_STUB`) only appears when a stage fell back
> to a stub (for example `forceStub` or an unknown `templateId`).

## Usage

```
aaf [options] "<app description>"
aaf --prompt "<app description>" [options]
aaf --prompt-file <path> [options]

  -p, --prompt <text>        App description (alternative to the positional argument)
  -f, --prompt-file <path>   Read the app description from a UTF-8 text file
  -o, --out <dir>            Output directory (default: ./out, resolved against the current dir)
      --force                Overwrite a non-empty output directory (default: refuse)
      --json                 Print a machine-readable JSON summary to stdout
  -h, --help                 Show help
  -v, --version              Show version
```

Exactly one description source is allowed (positional, `--prompt`, or `--prompt-file`).
Without `--force`, packaging fails if `--out` already contains files.

The CLI resolves the monorepo `templates/` directory and passes it as `generate.templateRoot`
so generation works when invoked from the repo root or via the CLI package.

### Exit codes

| Code | Meaning |
|------|---------|
| `0` | Pipeline completed with template-backed generation |
| `1` | Runtime / pipeline failure — prompt file unreadable, stage error, validation failed |
| `2` | Usage error — missing/conflicting/unknown arguments, empty prompt |
| `3` | Stub fallback (unknown `templateId`, unresolved `templates/`, or `forceStub`); see `--json` `generator` + `warnings` |

## Windows PowerShell examples

From the repo root, after `npm install`:

```powershell
# Help
npx aaf --help

# Positional description (expect exit 0 when templates are available)
npx aaf "A todo list API with users and tags"

# Flag + custom output dir + JSON summary
npx aaf --prompt "A habit tracker" --out .\habit-tracker --json

# Description from a file
Set-Content -Path .\idea.txt -Value "A recipe sharing app with comments" -Encoding utf8
npx aaf --prompt-file .\idea.txt --json

# Parse the JSON summary and check the exit code
$result = npx aaf --prompt "A notes app" --json | ConvertFrom-Json
$result.status       # ok
$LASTEXITCODE        # 0

# Without npx
node .\packages\cli\bin\aaf.js --help
npm run start -w @aaf/cli -- --prompt "A blog" --json
```

Bash equivalent: `npx aaf --prompt "A habit tracker" --out ./habit-tracker --json`.

## JSON summary (`--json`)

Success (template generation):

```json
{
  "ok": true,
  "version": "0.0.1",
  "status": "ok",
  "message": "Pipeline completed successfully.",
  "prompt": "A habit tracker",
  "promptSource": "flag",
  "outDir": "C:\\work\\habit-tracker",
  "stages": ["intake", "plan", "generate", "validate", "package"],
  "stubStages": [],
  "features": [{ "id": "manage-todos", "title": "Manage todos", "priority": "must" }],
  "templateId": "node-api",
  "entities": ["Habit"],
  "generator": "template",
  "validation": {
    "ok": true,
    "steps": [
      { "id": "install", "status": "passed", "exitCode": 0 },
      { "id": "typecheck", "status": "passed", "exitCode": 0 },
      { "id": "build", "status": "passed", "exitCode": 0 }
    ]
  }
}
```

Failure (also printed to stdout, so `ConvertFrom-Json` always works with `--json`):

```json
{
  "ok": false,
  "version": "0.0.1",
  "error": { "code": "usage_error", "message": "Missing app description: ..." }
}
```

`promptSource` is one of `flag`, `positional`, `file`. `error.code` is `usage_error`,
`runtime_error`, or `pipeline_failed` (may include `stage`). When the pipeline ran validation,
`validation: { ok, steps: [{ id, status, exitCode }] }` is present on both success and failure.
Success payloads also include `features` (intake extraction), `entities` (always from
`plan.entities` — the planner’s committed list), and `templateId` (`node-api` | `vite-react`).
The type is exported as `CliJsonResult`.

## Programmatic use

```ts
import { runCli, defaultIo, EXIT_OK } from '@aaf/cli';
import { runPipeline } from '@aaf/pipeline';

const exitCode = await runCli(['--prompt', 'A blog', '--json'], {
  ...defaultIo(),
  runPipeline, // defaultIo already uses the real pipeline
});
```

## Layout

| File | Purpose |
|------|---------|
| `bin/aaf.js` | Launcher; registers `tsx` and runs `src/main.ts` (no build step yet) |
| `src/args.ts` | `parseCliArgs` — argv → `ParsedArgs` (never throws) |
| `src/run.ts` | `runCli` — orchestrates parsing, prompt resolution, pipeline call, output, exit code |
| `src/help.ts` | Help text |

Pipeline types and `runPipeline` live in `@aaf/pipeline` and are re-exported from this package.

## Development

```powershell
npm test -w @aaf/cli
npm run typecheck   # root, covers packages/*/src
```
