<#
.SYNOPSIS
  Create a git worktree + branch for an agent task.

.DESCRIPTION
  Creates ../aaf-worktrees/<agent>-<task-id> checked out on
  <agent>/<task-id>-<slug> from the latest base branch (default: master).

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

function Get-RepoRoot {
  $root = git rev-parse --show-toplevel 2>$null
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($root)) {
    throw 'Run this script from inside the AI App Factory git repository.'
  }
  return $root.Trim()
}

function Assert-SafeToken {
  param([string]$Name, [string]$Value, [string]$Pattern)
  if ($Value -notmatch $Pattern) {
    throw "Invalid ${Name}: '${Value}'. Expected to match ${Pattern}"
  }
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
  git fetch origin $BaseBranch 2>$null
  git show-ref --verify --quiet "refs/heads/$BaseBranch"
  if ($LASTEXITCODE -ne 0) {
    git show-ref --verify --quiet "refs/remotes/origin/$BaseBranch"
    if ($LASTEXITCODE -ne 0) {
      throw "Base branch '$BaseBranch' not found locally or on origin."
    }
  }

  $startPoint = $BaseBranch
  git show-ref --verify --quiet "refs/heads/$BaseBranch"
  if ($LASTEXITCODE -ne 0) {
    $startPoint = "origin/$BaseBranch"
  }

  git show-ref --verify --quiet "refs/heads/$branch"
  if ($LASTEXITCODE -eq 0) {
    git worktree add $worktreePath $branch
  }
  else {
    git worktree add -b $branch $worktreePath $startPoint
  }

  if ($LASTEXITCODE -ne 0) {
    throw 'git worktree add failed.'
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
