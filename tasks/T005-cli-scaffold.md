# T005 — CLI scaffold (`aaf`)

```yaml
id: T005
title: CLI scaffold (aaf)
agent: cursor
status: ready
assignee: null
dependencies: []
owns:
  - packages/cli/**
```

## Goal

Scaffold `@aaf/cli` with a runnable `aaf` binary that accepts a prompt (flag/file), prints a stub “not implemented” pipeline message or calls a pipeline stub, and exits with proper codes. Focus on UX: `--help`, `--out`, `--json` summary.

## Acceptance criteria

- [ ] `npx aaf --help` (or `node packages/cli/...`) shows usage  
- [ ] Accepts `--prompt` and/or positional description  
- [ ] Writes a JSON result stub to stdout with `--json`  
- [ ] Package README with Windows PowerShell examples  
- [ ] Typechecks with root scripts  

## Out of scope

Real generation; do not implement planner/generator — depend on interfaces later (T007).

## Report

- **PR:**  
- **Summary:**  
- **Blocked by:**  
- **Notes for orchestrator:**  
