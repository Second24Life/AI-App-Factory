<#
.SYNOPSIS
  Create a git worktree + branch for an agent task.

.DESCRIPTION
  Creates ../aaf-worktrees/<agent>-<task-id> checked out on
  <agent>/<task-id>-<slug> from the latest base branch (default: master).
  New branches are created with --no-track so a plain `git push` cannot
  target origin/master (or other base) by accident.

.PARAMETER Agent
  Agent name: claude | cursor

.PARAMETER TaskId
  Task id, e.g. t001 or T001 (normalized to lowercase)

.PARAMETER Slug
  Short lowercase slug, e.g. spec-schema

.PARAMETER BaseBranch
  Branch to fork from (default: master)

.PARAMETER WorktreesRoot
  Parent directory for worktrees (default: <repo>/../aaf-worktrees)
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('claude', 'cursor')]
  [string]$Agent,

  [Parameter(Mandatory = $true)]
  [string]$TaskId,

  [Parameter(Mandatory = $true)]
  [string]$Slug,

  [string]$BaseBranch = 'master',

  [string]$WorktreesRoot = ''
)

$ErrorActionPreference = 'Stop'

# Windows PowerShell 5.1 treats native-command stderr as ErrorRecords. With
# $ErrorActionPreference = 'Stop' that becomes a terminating NativeCommandError
# (e.g. `git fetch` progress). Temporarily lower EAP and rely on $LASTEXITCODE.
function Invoke-Git {
  param(
    [Parameter(Mandatory = $true)]
    [string[]]$GitArguments,

    [switch]$AllowFail
  )

  $previousEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    # 2>&1 merges stderr into the success stream as ErrorRecords; with EAP
    # Continue those do not terminate. PS 7+ also honors this pattern.
    $raw = & git @GitArguments 2>&1
    $code = $LASTEXITCODE
  }
  finally {
    $ErrorActionPreference = $previousEap
  }

  $lines = @(
    foreach ($item in @($raw)) {
      if ($item -is [System.Management.Automation.ErrorRecord]) {
        $item.ToString()
      }
      else {
        "$item"
      }
    }
  )

  if (-not $AllowFail -and $code -ne 0) {
    $detail = ($lines -join "`n").Trim()
    if ([string]::IsNullOrWhiteSpace($detail)) {
      $detail = "(no output)"
    }
    throw "git $($GitArguments -join ' ') failed (exit $code): $detail"
  }

  return [pscustomobject]@{
    ExitCode = $code
    Lines    = $lines
  }
}

function Get-RepoRoot {
  $result = Invoke-Git -GitArguments @('rev-parse', '--show-toplevel') -AllowFail
  $root = if ($result.Lines.Count -gt 0) { $result.Lines[0].Trim() } else { '' }
  if ($result.ExitCode -ne 0 -or [string]::IsNullOrWhiteSpace($root)) {
    throw 'Run this script from inside the AI App Factory git repository.'
  }
  return $root
}

function Assert-SafeToken {
  param([string]$Name, [string]$Value, [string]$Pattern)
  if ($Value -notmatch $Pattern) {
    throw "Invalid ${Name}: '${Value}'. Expected to match ${Pattern}"
  }
}

function Test-GitRef {
  param([string]$Ref)
  $result = Invoke-Git -GitArguments @('show-ref', '--verify', '--quiet', $Ref) -AllowFail
  return ($result.ExitCode -eq 0)
}

$repoRoot = Get-RepoRoot
if ([string]::IsNullOrWhiteSpace($WorktreesRoot)) {
  $sibling = Join-Path (Split-Path -Parent $repoRoot) 'aaf-worktrees'
  try {
    New-Item -ItemType Directory -Force -Path $sibling | Out-Null
    $WorktreesRoot = $sibling
  }
  catch {
    $WorktreesRoot = Join-Path $repoRoot '.aaf-worktrees'
  }
}

$TaskId = $TaskId.ToLowerInvariant()
$Slug = $Slug.ToLowerInvariant()
$Agent = $Agent.ToLowerInvariant()

Assert-SafeToken -Name 'TaskId' -Value $TaskId -Pattern '^[a-z][a-z0-9]*$'
Assert-SafeToken -Name 'Slug' -Value $Slug -Pattern '^[a-z0-9]+(?:-[a-z0-9]+)*$'

$branch = "$Agent/$TaskId-$Slug"
$dirName = "$Agent-$TaskId"
$worktreePath = Join-Path $WorktreesRoot $dirName

Write-Host "Repo:      $repoRoot"
Write-Host "Base:      $BaseBranch"
Write-Host "Branch:    $branch"
Write-Host "Worktree:  $worktreePath"

if (Test-Path -LiteralPath $worktreePath) {
  throw "Worktree path already exists: $worktreePath. Remove it first (remove-worktree.ps1)."
}

New-Item -ItemType Directory -Force -Path $WorktreesRoot | Out-Null

Push-Location $repoRoot
try {
  # Fetch may write progress to stderr; ignore non-zero (offline / no remote).
  [void](Invoke-Git -GitArguments @('fetch', 'origin', $BaseBranch) -AllowFail)

  $remoteRef = "refs/remotes/origin/$BaseBranch"
  $localRef = "refs/heads/$BaseBranch"
  if (Test-GitRef -Ref $remoteRef) {
    $startPoint = "origin/$BaseBranch"
  }
  elseif (Test-GitRef -Ref $localRef) {
    $startPoint = $BaseBranch
  }
  else {
    throw "Base branch '$BaseBranch' not found locally or on origin."
  }

  if (Test-GitRef -Ref "refs/heads/$branch") {
    [void](Invoke-Git -GitArguments @('worktree', 'add', $worktreePath, $branch))
  }
  else {
    # --no-track: do not set upstream to origin/<base>, so plain `git push` is safe.
    [void](Invoke-Git -GitArguments @(
        'worktree', 'add', '-b', $branch, $worktreePath, $startPoint, '--no-track'
      ))
  }
}
finally {
  Pop-Location
}

Write-Host ""
Write-Host "Ready. Next:"
Write-Host "  cd `"$worktreePath`""
Write-Host "  claude -p `"Read AGENTS.md and tasks/$($TaskId.ToUpper()). Implement only that task.`""
Write-Host "  # or: cursor-agent -p `"...`""
