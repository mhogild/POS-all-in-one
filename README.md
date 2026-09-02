# POS-all-in-one

An all-in-one point-of-sale product (working title) for Danish cafés and small restaurants, in
early construction.

At this stage the repository holds the **agent team** used to build the product — a set of
specialised Claude Code agents and a phased, context-engineered workflow — plus the planning
record. **No application code exists yet.**

**Current state (2026-09-01):** three research passes are complete and **item 2b — the event core
& sale contract — is next up.**

- **Item 1** (Danish compliance research spike) — done 2026-08-16, **R1 retired**.
- **Item 2a** (compliance confirmation pass) — **approved 2026-08-27**. The Danish authority sources
  were opened directly for the first time in this project, which corrected five schema-affecting
  points and grew the field contract from 17 obligations to **27**. Verdict: *the event contract may
  freeze*, on four conditions.
- **Item 9** (vendor & registration regime) — research landed 2026-08-27, ⏳ **at its human review
  gate**. It answers the product-existence question: **yes, we may lawfully sell this to a Danish
  café** — no authority licenses or registers POS suppliers under the VAT rules, and Skattestyrelsen
  says so affirmatively. It also closes the certificate-custody question to a decision (**supplier-
  held OCES3 VOCES, modelled per-tenant**) and clears 2b on five further conditions.

⚠️ **One thing is open and travels to launch, not to the next item.** Searching the supplier-facing
surface finds no vendor regime; searching Danish law finds **bogføringsloven § 19**, a real
pre-market notification duty for suppliers of digital *bookkeeping* systems. Whether a POS is caught
is genuinely ambiguous. It is **priced, not resolved** (tracked as U15), it does **not** block item
2b, and it is the highest-value question for a Danish advisor before GA.

⚠️ **There is still no `.planning/STRATEGY.md`**, so no roadmap item traces to a measurable key
result — three items have now closed without one. That is named deliberately rather than worked
around; it needs closing before item 3 is specced.

See `ROADMAP.md` → "▶ You are here" and
`.planning/vendor-registration-regime/SUMMARY.md`.

## Start here

- **`PROJECT.md`** — what the product is: users, scope, non-goals, the binding constraints.
- **`ROADMAP.md`** — the ordered feature queue and the **"▶ you are here"** marker.
- **`.planning/<feature>/`** — the per-feature planning trail (`SPEC` → `RESEARCH` → `PLAN` →
  `SUMMARY`). Today that is `danish-compliance-research/` (item 1), whose `FIELD-CONTRACT.md` is
  the checklist the event schema will be held against; `compliance-confirmation-pass/` (item 2a),
  whose `CONFIRMATIONS.md` is the evidence that contract now rests on; and
  `vendor-registration-regime/` (item 9), whose `FINDINGS.md` says whether the product may be sold
  at all and whose key signs its journal. **Start at `vendor-registration-regime/SUMMARY.md`** —
  it is the most recent, and item 1's is superseded in part by item 2a's.
- **`docs/ARCHITECTURE.md`** — component and critical-path diagrams (still a **seed**: no code
  exists yet, so it records constraints the compliance passes established, not a built system).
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

## Development setup

The first application code landed with roadmap item **2b** (build unit U-0): the toolchain, the
event-core migration, the database port and CI. The frozen contract everything else builds against
is **`docs/CONTRACT.md`** — read it before changing anything under `db/` or `src/`.

### What you need

| | | Why |
|---|---|---|
| **Node 24 LTS** | pinned in `.nvmrc` and `package.json` `engines` | Active LTS to 2028-04-30. This amends `PLAN.md` P-D10, which said 22 — see `docs/CONTRACT.md` §9 for why, so nobody "fixes" it back. |
| **npm** | ≥ 10.2.3 | `PLAN.md` P-D1. Not pnpm, not yarn. |
| *(nothing else)* | | **No Docker, no local Postgres, no `psql`.** Tests run on PGlite — Postgres compiled to WASM, in-process — so a clean checkout can run the whole suite immediately. |

**Python 3.12 + `cryptography` is a declared build-time dependency** (`PLAN.md` P-D3) for the
authority's own validation scripts, which are the acceptance test for the signature (AC-7). It is
**not** needed for the current suite; build unit U-2 owns how that leg runs.

### Commands

```bash
npm install         # first time
npm run typecheck   # tsc --noEmit over src/, db/, tests/, tools/ — CI runs exactly this
npm test            # the whole suite (Vitest, the only test framework here)
npm run migrate     # apply db/migrations/*.sql
npm run check       # typecheck + test, i.e. what CI gates on
```

### Choosing a database

One `Db` port, two drivers (`PLAN.md` P-D2), selected by one environment variable:

```bash
npm test                                                     # PGlite, in-process, empty per run
DATABASE_URL=postgres://user:pass@localhost:5432/pos npm test  # real Postgres 17
```

The **same migrations and the same suite** run against both, and CI runs **both legs on every
push** — that second run is the only thing that catches a PGlite/Postgres divergence, so please do
not add a test that only makes sense on one of them.

### Layout

```
db/migrations/   plain numbered .sql — no ORM, no migration library (P-D9)
db/migrate.ts    the ~50-line runner: applies once, checksums, refuses an edited migration
src/contract/    the frozen contract in TypeScript — types and interop constants, no behaviour
src/db/          the Db port and its two drivers
src/format/      the canonical signed-string formatter (a U-0 stub; U-2 implements it)
tests/           Vitest, mirroring src/
tools/authority/ vendored Skattestyrelsen assets — the four PINNED documents plus the two
                 validation scripts, the sample export and a superseded XSD kept for provenance;
                 URLs, read dates and checksums in its README and SHA256SUMS. Which four are
                 pinned, and what changing each costs, is docs/CONTRACT.md §1.
docs/CONTRACT.md the frozen contract in prose — what may not change without a replan
```

Migrations are **append-only**: the runner records a SHA-256 of each applied file and refuses to
run if one has changed. Add a new numbered file; never edit an applied one.
