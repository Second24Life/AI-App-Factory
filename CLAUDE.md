# Claude Code

Follow **[AGENTS.md](./AGENTS.md)** for all project rules, architecture, branching, commits, PRs, and conflict avoidance.

## Claude-specific notes

- You are typically assigned tasks under `packages/core`, `packages/generator`, and `packages/validator` (see task `owns:` and `agent:` fields).
- Prefer `claude/<task-id>-<slug>` branch names.
- Use a dedicated git worktree per task (`scripts/new-worktree.ps1` or `scripts/new-worktree.sh`).
- Do not duplicate policy here — update `AGENTS.md` instead if rules must change (via an orchestrator-approved task).
