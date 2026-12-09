#!/usr/bin/env bash
# Remove a git worktree for an agent task.
# Usage: ./scripts/remove-worktree.sh <claude|cursor> <task-id> [--delete-branch]
set -euo pipefail

Agent="${1:-}"
TaskId="${2:-}"
DeleteBranch=false

if [[ "${3:-}" == "--delete-branch" ]]; then
  DeleteBranch=true
fi

if [[ -z "$Agent" || -z "$TaskId" ]]; then
  echo "Usage: $0 <claude|cursor> <task-id> [--delete-branch]" >&2
  exit 1
fi

case "$Agent" in
  claude|cursor) ;;
  *) echo "Agent must be claude or cursor" >&2; exit 1 ;;
esac

TaskId="$(echo "$TaskId" | tr '[:upper:]' '[:lower:]')"
Agent="$(echo "$Agent" | tr '[:upper:]' '[:lower:]')"

RepoRoot="$(git rev-parse --show-toplevel)"

if [[ -n "${AAF_WORKTREES_ROOT:-}" ]]; then
  WorktreesRoot="$AAF_WORKTREES_ROOT"
else
  SiblingRoot="$(dirname "$RepoRoot")/aaf-worktrees"
  NestedRoot="${RepoRoot}/.aaf-worktrees"
  if [[ -e "${SiblingRoot}/${Agent}-${TaskId}" ]]; then
    WorktreesRoot="$SiblingRoot"
  elif [[ -e "${NestedRoot}/${Agent}-${TaskId}" ]]; then
    WorktreesRoot="$NestedRoot"
  elif [[ -d "$SiblingRoot" ]]; then
    WorktreesRoot="$SiblingRoot"
  else
    WorktreesRoot="$NestedRoot"
  fi
fi

WorktreePath="${WorktreesRoot}/${Agent}-${TaskId}"

cd "$RepoRoot"

if [[ -e "$WorktreePath" ]]; then
  git worktree remove --force "$WorktreePath"
  echo "Removed worktree: $WorktreePath"
else
  echo "Worktree path not found (ok): $WorktreePath"
  git worktree prune
fi

if [[ "$DeleteBranch" == true ]]; then
  while IFS= read -r b; do
    [[ -z "$b" ]] && continue
    git branch -D "$b"
    echo "Deleted branch: $b"
  done < <(git for-each-ref --format='%(refname:short)' "refs/heads/${Agent}/${TaskId}-*")
fi
