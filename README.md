# POS-all-in-one

An all-in-one point-of-sale product (working title), in early construction.

At this stage the repository holds the **agent team** used to build the product — a set of
specialised Claude Code agents and a phased, context-engineered workflow — rather than the
application itself.

## Start here

- **`PROJECT.md`** — what the product is: users, scope, non-goals, the binding constraints.
- **`ROADMAP.md`** — the ordered feature queue and the **"▶ you are here"** marker.
- **`docs/ARCHITECTURE.md`** — component and critical-path diagrams (seed; fleshed out at the
  first checkpoint).
- **`.claude/WORKFLOW.md`** — the one-page map: the phase pipeline
  (`spec → research → plan → build → review → checkpoint`, plus `retro`/`catchup`), who owns what,
  and when to open a fresh context window.
- **`.claude/agents/`** — the roster (product-owner, tech-lead, coder, frontend-engineer,
  code-reviewer, verifier, solution-lead, retro).
- **`.claude/skills/`** — the phase skills each agent runs.
- **`docs/team-changelog.md`** — why the team is shaped the way it is.
- **`README-PROVENANCE.md`** — how the current `.claude/` team was reconstructed, and how to
  reconcile it with the original once recovered.

## Approach

The workflow is built around context engineering: each phase compacts noisy work into a small
durable artifact on disk, then the next phase starts in a fresh window seeded by that artifact.
Human review is concentrated at the highest-leverage points — spec, research, and plan.
