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

# See new-worktree.ps1 — same PS 5.1 stderr / NativeCommandError guard.
function Invoke-Git {
  param(
    [Parameter(Mandatory = $true)]
    [string[]]$GitArguments,

    [switch]$AllowFail
  )

  $previousEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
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
    [void](Invoke-Git -GitArguments @('worktree', 'remove', '--force', $worktreePath))
    Write-Host "Removed worktree: $worktreePath"
  }
  else {
    Write-Host "Worktree path not found (ok): $worktreePath"
    [void](Invoke-Git -GitArguments @('worktree', 'prune') -AllowFail)
  }

  if ($DeleteBranch) {
    $listed = Invoke-Git -GitArguments @(
      'for-each-ref',
      '--format=%(refname:short)',
      "refs/heads/$Agent/$TaskId-*"
    ) -AllowFail
    foreach ($b in $listed.Lines) {
      $name = "$b".Trim()
      if (-not [string]::IsNullOrWhiteSpace($name)) {
        [void](Invoke-Git -GitArguments @('branch', '-D', $name))
        Write-Host "Deleted branch: $name"
      }
    }
  }
}
finally {
  Pop-Location
}
