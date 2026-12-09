#!/usr/bin/env bash
# Create a git worktree + branch for an agent task.
# Usage: ./scripts/new-worktree.sh <claude|cursor> <task-id> <slug> [base-branch]
set -euo pipefail

Agent="${1:-}"
TaskId="${2:-}"
Slug="${3:-}"
BaseBranch="${4:-master}"

if [[ -z "$Agent" || -z "$TaskId" || -z "$Slug" ]]; then
  echo "Usage: $0 <claude|cursor> <task-id> <slug> [base-branch]" >&2
  exit 1
fi

case "$Agent" in
  claude|cursor) ;;
  *) echo "Agent must be claude or cursor" >&2; exit 1 ;;
esac

TaskId="$(echo "$TaskId" | tr '[:upper:]' '[:lower:]')"
Slug="$(echo "$Slug" | tr '[:upper:]' '[:lower:]')"
Agent="$(echo "$Agent" | tr '[:upper:]' '[:lower:]')"

if [[ ! "$TaskId" =~ ^[a-z][a-z0-9]*$ ]]; then
  echo "Invalid task-id: $TaskId" >&2
  exit 1
fi
if [[ ! "$Slug" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]; then
  echo "Invalid slug: $Slug" >&2
  exit 1
fi

RepoRoot="$(git rev-parse --show-toplevel)"

if [[ -n "${AAF_WORKTREES_ROOT:-}" ]]; then
  WorktreesRoot="$AAF_WORKTREES_ROOT"
else
  SiblingRoot="$(dirname "$RepoRoot")/aaf-worktrees"
  if mkdir -p "$SiblingRoot" 2>/dev/null; then
    WorktreesRoot="$SiblingRoot"
  else
    WorktreesRoot="${RepoRoot}/.aaf-worktrees"
    mkdir -p "$WorktreesRoot"
  fi
fi

Branch="${Agent}/${TaskId}-${Slug}"
WorktreePath="${WorktreesRoot}/${Agent}-${TaskId}"

echo "Repo:      $RepoRoot"
echo "Base:      $BaseBranch"
echo "Branch:    $Branch"
echo "Worktree:  $WorktreePath"

if [[ -e "$WorktreePath" ]]; then
  echo "Worktree path already exists: $WorktreePath" >&2
  echo "Remove it first: ./scripts/remove-worktree.sh $Agent $TaskId" >&2
  exit 1
fi

mkdir -p "$WorktreesRoot"
cd "$RepoRoot"

git fetch origin "$BaseBranch" 2>/dev/null || true

# Prefer origin/<base> after fetch so the worktree starts from the latest tip.
# --no-track avoids setting upstream to origin/<base> (plain `git push` stay safe).
if git show-ref --verify --quiet "refs/remotes/origin/$BaseBranch"; then
  StartPoint="origin/$BaseBranch"
elif git show-ref --verify --quiet "refs/heads/$BaseBranch"; then
  StartPoint="$BaseBranch"
else
  echo "Base branch '$BaseBranch' not found" >&2
  exit 1
fi

if git show-ref --verify --quiet "refs/heads/$Branch"; then
  git worktree add "$WorktreePath" "$Branch"
else
  git worktree add -b "$Branch" "$WorktreePath" "$StartPoint" --no-track
fi

echo
echo "Ready. Next:"
echo "  cd \"$WorktreePath\""
TASK_UPPER="$(echo "$TaskId" | tr '[:lower:]' '[:upper:]')"
echo "  claude -p \"Read AGENTS.md and tasks/${TASK_UPPER}. Implement only that task.\""
echo "  # or: cursor-agent -p \"...\""
