<#
.SYNOPSIS
  Remove a git worktree created for an agent task.

.PARAMETER Agent
  Agent name: claude | cursor

.PARAMETER TaskId
  Task id, e.g. t001

.PARAMETER DeleteBranch
  Also delete the local branch <agent>/<task-id>-*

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

  [switch]$DeleteBranch,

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

$repoRoot = Get-RepoRoot
$TaskId = $TaskId.ToLowerInvariant()
$Agent = $Agent.ToLowerInvariant()
$dirName = "$Agent-$TaskId"

if ([string]::IsNullOrWhiteSpace($WorktreesRoot)) {
  $sibling = Join-Path (Split-Path -Parent $repoRoot) 'aaf-worktrees'
  $nested = Join-Path $repoRoot '.aaf-worktrees'
  $siblingPath = Join-Path $sibling $dirName
  $nestedPath = Join-Path $nested $dirName
  if (Test-Path -LiteralPath $siblingPath) {
    $WorktreesRoot = $sibling
  }
  elseif (Test-Path -LiteralPath $nestedPath) {
    $WorktreesRoot = $nested
  }
  elseif (Test-Path -LiteralPath $sibling) {
    $WorktreesRoot = $sibling
  }
  else {
    $WorktreesRoot = $nested
  }
}

$worktreePath = Join-Path $WorktreesRoot $dirName

Push-Location $repoRoot
try {
  if (Test-Path -LiteralPath $worktreePath) {
    git worktree remove --force $worktreePath
    if ($LASTEXITCODE -ne 0) {
      throw "Failed to remove worktree at $worktreePath"
    }
    Write-Host "Removed worktree: $worktreePath"
  }
  else {
    Write-Host "Worktree path not found (ok): $worktreePath"
    git worktree prune
  }

  if ($DeleteBranch) {
    $branches = git for-each-ref --format='%(refname:short)' "refs/heads/$Agent/$TaskId-*"
    foreach ($b in $branches) {
      if (-not [string]::IsNullOrWhiteSpace($b)) {
        git branch -D $b.Trim()
        Write-Host "Deleted branch: $($b.Trim())"
      }
    }
  }
}
finally {
  Pop-Location
}
