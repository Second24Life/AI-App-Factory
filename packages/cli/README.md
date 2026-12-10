# @aaf/cli

Command-line entry point (`aaf`) for AI App Factory. It accepts an app description, resolves the
output directory, and hands a `PipelineRequest` to the pipeline.

> **Status:** scaffold. The pipeline is a local stub (`src/pipeline-stub.ts`) that reports
> `not_implemented` and writes nothing. It will be replaced by `packages/pipeline` (T007).

## Usage

```
aaf [options] "<app description>"
aaf --prompt "<app description>" [options]
aaf --prompt-file <path> [options]

  -p, --prompt <text>        App description (alternative to the positional argument)
  -f, --prompt-file <path>   Read the app description from a UTF-8 text file
  -o, --out <dir>            Output directory (default: ./out, resolved against the current dir)
      --json                 Print a machine-readable JSON summary to stdout
  -h, --help                 Show help
  -v, --version              Show version
```

Exactly one description source is allowed (positional, `--prompt`, or `--prompt-file`).

### Exit codes

| Code | Meaning |
|------|---------|
| `0` | Request accepted (currently: stub ran, nothing generated) |
| `1` | Runtime error — prompt file unreadable, pipeline threw |
| `2` | Usage error — missing/conflicting/unknown arguments, empty prompt |

## Windows PowerShell examples

From the repo root, after `npm install`:

```powershell
# Help
npx aaf --help

# Positional description
npx aaf "A todo list API with users and tags"

# Flag + custom output dir + JSON summary
npx aaf --prompt "A habit tracker" --out .\habit-tracker --json

# Description from a file
Set-Content -Path .\idea.txt -Value "A recipe sharing app with comments" -Encoding utf8
npx aaf --prompt-file .\idea.txt --json

# Parse the JSON summary and check the exit code
$result = npx aaf --prompt "A notes app" --json | ConvertFrom-Json
$result.status       # not_implemented
$LASTEXITCODE        # 0

# Without npx
node .\packages\cli\bin\aaf.js --help
npm run start -w @aaf/cli -- --prompt "A blog" --json
```

Bash equivalent: `npx aaf --prompt "A habit tracker" --out ./habit-tracker --json`.

## JSON summary (`--json`)

Success:

```json
{
  "ok": true,
  "version": "0.0.1",
  "status": "not_implemented",
  "message": "Pipeline is not implemented yet; no files were generated.",
  "prompt": "A habit tracker",
  "promptSource": "flag",
  "outDir": "C:\\work\\habit-tracker",
  "stages": ["intake", "plan", "generate", "validate", "package"]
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

`promptSource` is one of `flag`, `positional`, `file`. `error.code` is `usage_error` or
`runtime_error`. The type is exported as `CliJsonResult`.

## Programmatic use

```ts
import { runCli, defaultIo } from '@aaf/cli';

const exitCode = await runCli(['--prompt', 'A blog', '--json'], {
  ...defaultIo(),
  runPipeline: myPipeline, // inject the real pipeline later
});
```

## Layout

| File | Purpose |
|------|---------|
| `bin/aaf.js` | Launcher; registers `tsx` and runs `src/main.ts` (no build step yet) |
| `src/args.ts` | `parseCliArgs` — argv → `ParsedArgs` (never throws) |
| `src/run.ts` | `runCli` — orchestrates parsing, prompt resolution, pipeline call, output, exit code |
| `src/pipeline-stub.ts` | `PipelineRequest` / `PipelineResult` / `RunPipeline` contract + stub |
| `src/help.ts` | Help text |

## Development

```powershell
npm test -w @aaf/cli
npm run typecheck   # root, covers packages/*/src
```
