# Scripts — git worktrees for parallel agents

Use a **separate worktree per agent per task** so Claude Code and Cursor never write the same working tree.

Default location: `../aaf-worktrees/<agent>-<task-id>` (sibling of the main clone).  
If that parent directory is not writable, scripts fall back to `<repo>/.aaf-worktrees/`.  
Override with env `AAF_WORKTREES_ROOT` (bash) or `-WorktreesRoot` (PowerShell).

## Create a worktree

### Windows (PowerShell)

```powershell
cd C:\path\to\ai-app-factory
.\scripts\new-worktree.ps1 -Agent cursor -TaskId t005 -Slug cli-scaffold
.\scripts\new-worktree.ps1 -Agent claude -TaskId t001 -Slug spec-schema
```

### Linux / macOS / Git Bash

```bash
./scripts/new-worktree.sh cursor t005 cli-scaffold
./scripts/new-worktree.sh claude t001 spec-schema
```

Creates branch `cursor/t005-cli-scaffold` (or `claude/...`) from `origin/<base>` (fallback: local base) with **`--no-track`**, so the new branch does not set `origin/master` (or other base) as upstream — a plain `git push` cannot target master by accident. Use `git push -u origin HEAD` when publishing the branch.

PowerShell scripts (`new-worktree.ps1`, `remove-worktree.ps1`) wrap every `git` call so stderr progress from native commands does **not** become a terminating `NativeCommandError` under Windows PowerShell 5.1 (`$ErrorActionPreference = 'Stop'`). Exit status is taken from `$LASTEXITCODE`. Works on PowerShell 7 as well.

## Remove a worktree

```powershell
.\scripts\remove-worktree.ps1 -Agent cursor -TaskId t005
.\scripts\remove-worktree.ps1 -Agent claude -TaskId t001 -DeleteBranch
```

```bash
./scripts/remove-worktree.sh cursor t005
./scripts/remove-worktree.sh claude t001 --delete-branch
```

## Headless agents inside a worktree

Prerequisites: `git`, Node 24+, and either `claude` (Claude Code CLI) or `cursor-agent` on `PATH`.

```powershell
cd ..\aaf-worktrees\cursor-t005

# Claude Code — print/headless prompt mode (-p)
claude -p "You are working in AI App Factory. Read AGENTS.md and tasks/T005-cli-scaffold.md. Implement ONLY that task within owns: paths. Commit in Russian. Open a PR titled [T005] ..."

# Cursor agent CLI — headless
cursor-agent -p "You are working in AI App Factory. Read AGENTS.md and tasks/T005-cli-scaffold.md. Implement ONLY that task within owns: paths. Commit in Russian. Open a PR titled [T005] ..."
```

Tips:

- Always name the task file and remind the agent of `owns:` / conflict rules.  
- One agent process per worktree.  
- Rebase onto `master` before asking for review.  
- Orchestrator reviews PRs; agents do not merge unless told.

## Syntax check (maintainers)

```powershell
# PowerShell parse check (pwsh or Windows PowerShell 5.1)
$files = @('scripts/new-worktree.ps1', 'scripts/remove-worktree.ps1')
foreach ($f in $files) {
  $errs = $null
  $null = [System.Management.Automation.Language.Parser]::ParseFile(
    (Resolve-Path $f), [ref]$null, [ref]$errs)
  if ($errs) { $errs; exit 1 }
  Write-Host "OK parse: $f"
}
```

```bash
bash -n scripts/new-worktree.sh scripts/remove-worktree.sh
```
