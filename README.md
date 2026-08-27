# POS-all-in-one

An all-in-one point-of-sale product (working title) for Danish cafés and small restaurants, in
early construction.

At this stage the repository holds the **agent team** used to build the product — a set of
specialised Claude Code agents and a phased, context-engineered workflow — plus the planning
record. **No application code exists yet.**

**Current state (2026-08-22):** roadmap item 1, the Danish compliance research spike, is **done**
and risk R1 is retired. Item 2 was **split**: item **2a**, a compliance confirmation pass, closes
the four named unknowns that item 1's verdict left open, and item **2b**, the event core & sale
contract, is spec'd and frozen only afterwards.

**Item 2a's research landed 2026-08-22 and is at its human gate.** All four blockers are closed —
the Danish authority sources were opened directly for the first time in this project, which
corrected five schema-affecting points and grew the field contract from 17 obligations to 27. The
verdict is *"the event contract may freeze"*, on four conditions. **That approval is the one thing
standing between here and item 2b** (see `ROADMAP.md` → "▶ You are here", and
`.planning/compliance-confirmation-pass/SUMMARY.md`).

## Start here

- **`PROJECT.md`** — what the product is: users, scope, non-goals, the binding constraints.
- **`ROADMAP.md`** — the ordered feature queue and the **"▶ you are here"** marker.
- **`.planning/<feature>/`** — the per-feature planning trail (`SPEC` → `RESEARCH` → `PLAN` →
  `SUMMARY`). Today that is `danish-compliance-research/` (item 1), whose `FIELD-CONTRACT.md` is
  the checklist the event schema will be held against, and `compliance-confirmation-pass/` (item
  2a), whose `CONFIRMATIONS.md` is the evidence that contract now rests on. **Start at either
  feature's `SUMMARY.md`** — item 1's is superseded in part by item 2a's.
- **`docs/ARCHITECTURE.md`** — component and critical-path diagrams (seed; fleshed out at the
  first checkpoint).
- **The agent team** — **not stored in this repo.** It ships from
  <https://github.com/mhogild/claude-agent-team> as the `agent-team` plugin, pinned in
  `.claude/settings.json`. Run `/agent-team:team-map` for the one-page map: the pipeline
  (`product-strategy → discovery → spec → research → plan → build → review → checkpoint`, plus
  `retro`/`catchup`), the roster (product-manager, product-designer, tech-lead, coder,
  frontend-engineer, code-reviewer, verifier, solution-lead, retro), and when to open a fresh
  context window. Update with `claude plugin update agent-team`.
- **`docs/team-changelog.md`** — why the team is shaped the way it is.
- **`README-PROVENANCE.md`** — historical: how the team was reconstructed in Aug 2026 before it
  moved to the plugin. The vendored `.claude/agents/` + `.claude/skills/` copies it describes were
  deleted 2026-08-27; the plugin is the source of truth now.

## Approach

The workflow is built around context engineering: each phase compacts noisy work into a small
durable artifact on disk, then the next phase starts in a fresh window seeded by that artifact.
Human review is concentrated at the highest-leverage points — spec, research, and plan.
