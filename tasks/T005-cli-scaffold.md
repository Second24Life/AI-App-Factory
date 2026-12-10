# T005 — CLI scaffold (`aaf`)

```yaml
id: T005
title: CLI scaffold (aaf)
agent: cursor
status: review
assignee: claude
dependencies: []
owns:
  - packages/cli/**
```

## Goal

Scaffold `@aaf/cli` with a runnable `aaf` binary that accepts a prompt (flag/file), prints a stub “not implemented” pipeline message or calls a pipeline stub, and exits with proper codes. Focus on UX: `--help`, `--out`, `--json` summary.

## Acceptance criteria

- [x] `npx aaf --help` (or `node packages/cli/...`) shows usage  
- [x] Accepts `--prompt` and/or positional description  
- [x] Writes a JSON result stub to stdout with `--json`  
- [x] Package README with Windows PowerShell examples  
- [x] Typechecks with root scripts  

## Out of scope

Real generation; do not implement planner/generator — depend on interfaces later (T007).

## Report

- **PR:** https://github.com/Second24Life/AI-App-Factory/pull/7
- **Summary:** Added `@aaf/cli` with an `aaf` bin that runs TS through tsx. It accepts `--prompt`, `--prompt-file` or a positional description, plus `--out`, `--json`, `--help` and `--version`. It calls a local pipeline stub (`not_implemented`, writes nothing). Exit codes: 0 ok, 1 runtime error, 2 usage error. The JSON contract is `CliJsonResult`. 21 tests.
- **Blocked by:** none
- **Notes for orchestrator:** `package-lock.json` changed only to register the new workspace (`npm ci` needs it). The `PipelineRequest`/`PipelineResult`/`RunPipeline` contract in `packages/cli/src/pipeline-stub.ts` should move to `packages/pipeline` in T007, and the CLI should then inject the real pipeline through `CliIo.runPipeline`. Open question: should a stub/not-implemented run exit 0 (current) or non-zero? Suggested next task: T007.
