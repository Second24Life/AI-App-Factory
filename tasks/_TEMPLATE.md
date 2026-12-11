# T0XX — Short task title

```yaml
id: T0XX
title: Short task title
agent: claude | cursor | either
status: ready
assignee: ""
dependencies: []
owns:
  - path/or/glob/**
```

<!--
How to use this template:
- Copy to tasks/T0XX-short-slug.md and fill every section.
- `owns:` lists every path the task may change. Anything else is out of scope.
- Each acceptance criterion ends with `Verify: <command>` that a reviewer can run.
- Protected paths (.github/protected-paths.txt) need owner approval: list them in
  `owns:` and note it under Assumptions. See docs/review-process.md.
-->

## Goal

One or two sentences: what changes for the user or the maintainer, and why now.

## Context

What exists today (files, behavior, previous tasks / PRs) that the agent needs to know.
Link code with `path:line` where useful.

## Scope

1. First concrete change.
2. Second concrete change.

## Acceptance criteria

- [ ] Observable outcome one.
      Verify: `npm test`
- [ ] Observable outcome two.
      Verify: `grep -n "something" path/to/file`
- [ ] Full suite green.
      Verify: `npm ci && npm run ci && npm run test:e2e`

## Out of scope

Things a reader might expect here that this task deliberately does not do.

## Assumptions

Decisions taken as given. If one turns out false, stop and escalate
(see docs/review-process.md §4) instead of guessing.

## Report

- **PR:**
- **Summary:**
- **Blocked by:** none
- **Notes for orchestrator:**
