# Product vision — AI App Factory

## Problem

Building a working application from an idea still requires translating intent into architecture, scaffolding, wiring, and validation. Non-experts stall; experts spend time on boilerplate. Existing “AI codegen” tools often stop at snippets or fragile one-shot dumps that do not build.

## Product

**AI App Factory** accepts a natural-language description of an application and returns a **runnable project** (source tree + clear run instructions), produced through an explicit multi-stage pipeline rather than a single opaque prompt.

Target user for MVP: an engineering lead or solo developer who wants a credible starting app (CRUD web app, simple API + UI, CLI tool) in minutes, then owns the codebase.

## Outcomes (MVP success)

1. User submits a short description (and optional constraints: stack, features).  
2. Factory emits a structured plan the user can inspect.  
3. Factory generates a project that **typechecks and builds** in CI-like validation.  
4. User downloads/opens the project and runs it with documented commands.  
5. Failures are attributable to a pipeline stage (plan vs generate vs validate), not a black box.

## Non-goals (MVP)

- Fully autonomous production deployment / multi-cloud ops  
- Arbitrary language support (stick to one primary stack)  
- Perfect UI design systems or pixel-perfect branding  
- Long-running multi-agent debates inside the product (factory agents are for *building the factory*)  
- Guaranteeing security audits of generated code  

## Principles

- **Plan before code** — structured intermediate representation beats raw chat transcripts.  
- **Validate always** — unbuildable output is a failed generation.  
- **Small, composable stages** — replaceable planner / generator / validator.  
- **Human-directed** — owner and orchestrator steer scope; agents execute bounded tasks.  
- **Pragmatic defaults** — TypeScript/Node first; expand stacks later.

## Longer-term directions (post-MVP)

- Iterative refinement (“add auth”, “add Postgres”) on an existing generated app  
- Template marketplace / org-private templates  
- Hosted API + web UI for non-CLI users  
- Evaluation harness (golden prompts → build pass rate)  

Open product decisions for the owner are listed in [architecture-mvp.md](./architecture-mvp.md#open-decisions).
