# POS-all-in-one

An all-in-one point-of-sale product (working title) for Danish cafés and small restaurants — and,
by the founder's intent, small local retail (D-89) — in early construction.

**Event core (built 2026-09-30; the catalogue, checkout and a local till UI/server were added afterwards — see "Built since" below).** Roadmap item **2b** closed with every
phase-verification check passing. At that date the repository held a **TypeScript library** — no API, no
client and no UI — that records a sale the way Danish rules require:

- an **append-only journal** with client-generated IDs;
- a **consecutive number per CVR**, gap-free across registers;
- a **digital signature chained per (company, cash register)**, which Skattestyrelsen's own
  validation script (v1.0.9) reports as *Signature check OK*;
- **money as integer minor units** and the **tax rule recorded on each line**, so a historical
  receipt re-renders byte-identically after a VAT-rate change;
- **corrections** as further signed, numbered transactions — the original is never touched;
- **idempotent replay** to byte-identical projections (per-register-day, per-tender, per-seller
  totals).

What it is **not** yet, stated plainly: the journal is not owner-proof (SPEC O-4, must close before
Milestone 1 exits). **Postgres (CI today; any future server deployment):** the application connects as `pos_app`, which holds only `SELECT, INSERT` on the five journal tables, so UPDATE/DELETE/TRUNCATE are refused by privilege (`42501`) before the `ENABLE ALWAYS` triggers (migration `0003`, `P0001`) are reached. Those triggers refuse every principal that does hold the privilege. `pos_app` is neither owner nor superuser, so it cannot disable or drop the triggers, replace the function, drop the tables or set `session_replication_role`, and the app refuses to start as the owner or a superuser. **Still able to bypass:** the owner role `pos_owner` (through the migration login) and any superuser. That is credential custody and operations (bogføringsloven § 15 nr. 1–2), not a database setting. **PGlite offline tills:** the database is single-user and that user is a superuser, so role separation cannot apply. The control there is the O-4 triggers plus **detection** by the signature chain and receipt digest. That is a stated temporary control (D-186), not prevention. O-4 on the till is "partially closed by a temporary control", never "closed", until item 13 and the Danish-advisor question (with U15) answer it. Also: **no
SAF-T export file** can be produced (roadmap item 16); only a **development certificate** has ever
signed anything; and nothing may expose refunds to a caller until staff authority (item 5) exists.

**Built since (2026-10-31):** item 3, menu & catalogue (`apps/catalogue-admin` — `npm run admin`, 127.0.0.1 only,
in-memory data; manager sign-in since U-A6) and **item 4, order entry & checkout — closed for build**: `src/checkout/`
(pricing, payment port with cash and manual card, order session, finalise/next/receipt, signer adapter) and a Danish
till in `apps/till/` (React web UI in `apps/till/web`, a local server in `apps/till/server`, **127.0.0.1 only,
PIN sign-in per employee since item 5, in-memory dev data and an ephemeral dev signing key, never deployed**). A sale can be rung,
paid in cash or by a manually-confirmed card (no card data is ever entered), finalised, signed and shown as a receipt.
Stated plainly: **nothing here was proven on Postgres 17** (CI billing outage, D-224), the real-browser smoke was partial,
no person has used it, and it is not ready to sell to a café — see `.planning/checkout/SUMMARY.md`. The checkout UI
prototype (`apps/checkout-proto`) is a separate, retained record.
**Item 5, staff PIN & authority — closed for build (2026-11-01):** employees with PIN hashing and escalating locks, operator sessions, every sale attributed to the signed-in employee, a manager authority grant that gates corrections in core, catalogue admin behind manager sign-in, and the till's PIN pad (`.planning/staff-authority/SUMMARY.md`). Stated plainly: **PG17-unproven, the till's Playwright e2e has never run, only synthetic dev staff exist**, and refunds/voids/discounts still have no route.
**Next:** item 7 (day-end) is in build; then item 6 (tabs and splits). See `ROADMAP.md` → "▶ You are here".

⚠️ **One question travels to launch and is the human's:** whether **bogføringsloven § 19**'s
pre-market notification duty for suppliers of digital bookkeeping systems reaches a POS (U15). It is
priced, not resolved, and is the top question for a Danish advisor before GA.

## Start here

- **`PROJECT.md`** — what the product is: users, scope, non-goals, the binding constraints.
- **`ROADMAP.md`** — the ordered feature queue and the **"▶ you are here"** marker.
- **`.planning/STRATEGY.md`** — Milestone 1's objectives and key results; every item from 3 on must
  trace to one.
- **`.planning/DECISIONS.md`** — every judgement call the autonomous team made, append-only, with
  reversal cost and confidence.
- **`.planning/<feature>/`** — the per-feature planning trail (`SPEC` → `RESEARCH` → `PLAN` →
  `SUMMARY`). **Start at `event-core-sale-contract/SUMMARY.md`** (item 2b, the most recent); the
  earlier research passes are `danish-compliance-research/` (item 1), `compliance-confirmation-pass/`
  (item 2a) and `vendor-registration-regime/` (item 9).
- **`docs/CONTRACT.md`** — the frozen sale contract (v1.6.0). Read it before changing anything under
  `db/` or `src/`.
- **`docs/ARCHITECTURE.md`** — *As built* (the event core, from the code) plus the target product
  around it. **`docs/ERD.md`** — the schema, machine-checked against the migrations.
  **`docs/COMPLIANCE-MAP.md`** and **`docs/SAFT-SUFFICIENCY.md`** — where each Danish obligation lands.
- **The agent team** — **not stored in this repo.** It ships from
  <https://github.com/mhogild/claude-agent-team> as the `agent-team` plugin, pinned in
  `.claude/settings.json`. Run `/agent-team:team-map` for the one-page map: the pipeline
  (`product-strategy → discovery → spec → research → plan → build → review → checkpoint`, plus
  `retro`/`catchup`), the roster, and how phases run as subagents. Update with
  `claude plugin update agent-team`.
- **`docs/team-changelog.md`** — why the team is shaped the way it is.
- **`README-PROVENANCE.md`** — historical: how the team was reconstructed in Aug 2026 before it
  moved to the plugin.

## Approach

The workflow is built around context engineering: each phase compacts noisy work into a small
durable artifact on disk, and the next phase starts in a fresh context seeded by that artifact.
Since agent-team 2.0.0 the team runs **autonomously**: it stops for the human only on the six
`ESCALATION.md` reasons (security, secrets, production/money/real people, irreversible or
outward-facing actions, legal interpretation with liability, deception), and logs every other
judgement call in `.planning/DECISIONS.md` for review after the fact.

## Development setup

Application code arrived with roadmap item **2b** (2026-09-03 → 2026-09-30): the toolchain, two
migrations, the database port, CI, and the event core itself. The frozen contract everything else builds against
is **`docs/CONTRACT.md`** — read it before changing anything under `db/` or `src/`.

### What you need

| | | Why |
|---|---|---|
| **Node 24 LTS** | pinned in `.nvmrc` and `package.json` `engines` | Active LTS to 2028-04-30. This amends `PLAN.md` P-D10, which said 22 — see `docs/CONTRACT.md` §9 for why, so nobody "fixes" it back. |
| **npm** | ≥ 10.2.3 | `PLAN.md` P-D1. Not pnpm, not yarn. |
| *(nothing else)* | | **No Docker, no local Postgres, no `psql`.** Tests run on PGlite — Postgres compiled to WASM, in-process — so a clean checkout can run the whole suite immediately. |

**Python 3.12 + `cryptography` is a declared build-time dependency** (`PLAN.md` P-D3) for the
authority's own validation scripts, which are the acceptance test for the signature (AC-7).
`tests/acceptance/authority-script.test.ts` runs them in CI; locally it needs Python on the path
(`docs/AC-7-VERIFICATION.md`).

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

# Real Postgres 17: three logins (O-4 unit 2). user:pass below are placeholders, never real values.
PROVISION_DATABASE_URL=postgres://user:pass@localhost:5432/pos_test \
  POS_MIGRATOR_PASSWORD=pass POS_APP_PASSWORD=pass npm run provision                # 1. roles (superuser)
MIGRATION_DATABASE_URL=postgres://pos_migrator:pass@localhost:5432/pos_test npm run migrate   # 2. as pos_owner
DATABASE_URL=postgres://pos_app:pass@localhost:5432/pos_test \
  OWNER_DATABASE_URL=postgres://pos_migrator:pass@localhost:5432/pos_test \
  ADMIN_DATABASE_URL=postgres://user:pass@localhost:5432/pos_test npm test          # 3. suite as pos_app
```

The **same migrations and the same suite** run against both, and CI runs **both legs on every
push** — that second run is the only thing that catches a PGlite/Postgres divergence, so please do
not add a test that only makes sense on one of them.

### Layout

```
db/migrations/     plain numbered .sql — 0001…0011 (event core … 0011 transaction_line art group + ppu)
db/migrate.ts      the runner: applies once, checksums, refuses an edited migration
src/contract/      the frozen contract in TypeScript — types and interop constants (CONTRACT_VERSION)
src/db/            the Db port and its two drivers (PGlite, Postgres)
src/core/          finalise.ts (finaliseSale) · correction.ts (recordCorrection) · replay.ts ·
                   money.ts · tax.ts · events.ts · projections/
src/numbering/     the per-CVR consecutive-number allocator
src/format/        the canonical 11-field signed string
src/signing/       signing port, dev-key driver, key store (public half only), chain walker
src/journal/       append-only runtime guard and the journal repository (append + read)
src/receipt/       deterministic receipt renderer and the rendered-receipt store
src/catalogue/     menu & catalogue services and the read-only till view (item 3)
src/checkout/      in-process checkout: pricing, payment port, order session, finalise, signer (item 4)
src/staff/         employees, PIN hashing and verification, operator sessions, authority grant, lifecycle (item 5, closed for build)
apps/till/         the till: web/ (React UI), server/ (127.0.0.1 HTTP, dev boot), shared/ (DTO contract)
apps/catalogue-admin/  owner UI for the catalogue (127.0.0.1, behind manager sign-in since U-A6)
tools/lint/        no-journal-mutation — `npm run lint:append-only`, also in CI
tools/authority/   vendored Skattestyrelsen assets — pinned documents, validation scripts, sample
                   export; URLs, read dates and checksums in its README and SHA256SUMS
tests/             Vitest, mirroring src/, plus acceptance/ (authority script, replay) and
                   compliance/ (the 27 obligations, SAF-T sufficiency, the ERD column check)
docs/CONTRACT.md   the frozen contract in prose — what may not change without a replan
```

Migrations are **append-only**: the runner records a SHA-256 of each applied file and refuses to
run if one has changed. Add a new numbered file; never edit an applied one.
