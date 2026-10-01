# SUMMARY — item 2b · Event core & sale contract

**Checkpoint artifact.** Written 2026-09-30 by the checkpoint that closed item 2b.
**Read this first** if you are picking the project up cold; then `docs/CONTRACT.md` (v1.6.0) for the
frozen contract, `docs/ARCHITECTURE.md` for the as-built picture, and `.planning/DECISIONS.md`
D-1…D-112 for why each call went the way it did.

---

## What happened

Item 2b ran the whole pipeline — `/spec → /research → /plan → /build → /review → phase verification
→ /checkpoint` — from 2026-09-02 to 2026-09-30. It is the project's **first application code**, and
it retires **`PROJECT.md` R2** (the event/projection core is the whole bet).

| Phase | Artifact | Status |
|---|---|---|
| `/spec` | `SPEC.md` | ✅ human-approved 2026-09-02 (`455d5fc`) — the last human approval gate this project has (agent-team 2.0.0) |
| `/research` | `RESEARCH.md`, `SPIKE.md` (S-2) | ✅ human-reviewed 2026-09-02 (`6e3ac80`) |
| `/plan` | `PLAN.md` (+ `U4-BRIEF.md`, D-93) | ✅ human-approved 2026-09-02 (`8c02a96`) |
| `/build` + `/review` | 11 units, each independently reviewed and verified | ✅ all merged on `main` by 2026-09-30 |
| Phase verification | V-1…V-8 (`PLAN.md` §8) | ✅ **all pass**, 2026-09-30 |
| `/checkpoint` | this file, `OUTCOME.md`, ROADMAP / README / ARCHITECTURE / CLAUDE.md, D-108…D-112 | ✅ 2026-09-30, branch `build/2b-checkpoint` |

### The units, as they landed

| Unit | What it built | Merge on `main` | Contract |
|---|---|---|---|
| **U-0** | Toolchain (Node 24, npm, Vitest, TypeScript), migration `0001_event_core`, the `Db` port with PGlite + Postgres drivers, CI with both legs | `ca90fe7` 2026-09-03 | 1.2.0 |
| **U-3** | Gap-free consecutive-number allocator, per CVR, `SELECT … FOR UPDATE` on a counter row | `2adc53c` 2026-09-05 | — |
| **U-2** | Canonical 11-field formatter, signing port, dev-key driver (double-hash RSA-SHA512), chain walker | `bfe840f` 2026-09-06 | — |
| **U-1** | Append-only runtime guard (`appendOnly()`), `lint:append-only`, journal repository | `2154cb9` 2026-09-07 | — |
| **U-6** | `docs/COMPLIANCE-MAP.md` (27 rows), `docs/SAFT-SUFFICIENCY.md`, `docs/ERD.md` — the project's first ERD | `91f43a4` 2026-09-07 | — |
| **U-5** | Deterministic receipt renderer + stored digest (`render(source)`), moved ahead of U-4 (D-14) | `3ef59b9` 2026-09-08 | — |
| **U-S1** | Schema corrections — migration `0002_saft_and_replay_corrections`, canonical integer `nr` | `a71b588` 2026-09-22 | 1.3.0 |
| **U-4a** | Money (bigint minor units) and tax (`TaxRuleV1`, `deriveCtLineVat`); spike **S-3** green | `95fccda` 2026-09-23 | — |
| **U-4b** | `finaliseSale` — allocate → format → sign → render → append → project, in **one** transaction | `67e3c1a` 2026-09-27 | 1.4.0 |
| **U-4c** | Replay (`replayEvents`, `replayCompany`) and the three projections | `58f87ca` 2026-09-27 | 1.5.0 |
| **U-4d** | Corrections (`recordCorrection`) — a correction is a further signed, chained, numbered transaction | `2cd1222` 2026-09-30 | **1.6.0** |

U-4 was split into U-4a…U-4d by D-93; U-S1 was inserted to fix schema defects the first waves found.
Independent review **BLOCKED** units on real defects more than once (U-0; U-1 over three rounds;
U-5; U-S1 twice; U-4b on a cross-tenant idempotency leak; U-4d on a series-gap path) and each cleared
only after the fix.

## Phase verification — the evidence (2026-09-30)

Phase harness on `verify/2b-phase-202609301200` (verify-only code, deliberately not merged; kept on
the remote branch). CI run **`36750485869`** green on **both legs** (PGlite and Postgres 17). `main`
CI **`36746896117`** green on both legs at `d6ca4fa` (U-4d merge `2cd1222` + RUN.md; the merge's own run `36746855078` was superseded by the workflow's concurrency rule).

| # | Criterion | Result |
|---|---|---|
| **V-1** | AC-2 | ✅ Byte-identical replay over a **two-tenant, three-register** stream with corrections, a VAT-rate change, rollbacks and a concurrent burst — dump sha `fecca3c981f43cc3`; re-replay changes nothing |
| **V-2** | AC-7 | ✅ Authority cores **16/16** accepted. Skattestyrelsen's **v1.0.9 whole pipeline**: *Signature check OK* on a SAF-T file carrying our signatures; the negative control fails as it should. The value check's `transType` findings and the dev-cert Certificate failure are expected and routed (D-109) |
| **V-3** | AC-6 | ✅ Both chains intact end to end, each seeded from `"0"` |
| **V-4** | AC-5 | ✅ Gap-free `1..14` across interleaved registers, with an interleaved Postgres burst and rollbacks |
| **V-5** | AC-9, AC-10 | ✅ Two tenants, two keys; cross-verification returns false; certificate subject ≠ `companyIdent` |
| **V-6** | AC-1 | ✅ **Application layer only**: 250 mutation attempts through application paths, 0 executed. Nothing below the application layer is claimed (D-108) |
| **V-7** | AC-3, AC-15 | ✅ Byte-identical re-render after a 25 % → 20 % VAT change; digest matches |
| **V-8** | AC-12, AC-14, AC-16 | ✅ COMPLIANCE-MAP 27/27; SAFT-SUFFICIENCY 16 mandatory elements + `ctLine`; the ERD column test passes in both directions |

## What 2b did NOT do, and where each piece went

Open, named and routed — not dropped.

| Open item | Where it lives | Why it matters |
|---|---|---|
| **O-4 — journal immutability is application-layer only.** *(As of 2b's close. Since 2026-10-01 DB triggers refuse journal DML — D-211; owner/superuser bypass remains.)* Then: No triggers, no `REVOKE`, no role separation; a raw driver can `UPDATE`/`DELETE` journal rows | **D-108** · ROADMAP (Milestone 1 exit) | **Must close before Milestone 1 exits.** Never describe the journal as "DB-protected" |
| **No SAF-T export exists, and a real one cannot pass yet.** v1.0.9's value check flags `transType` on every transaction (no `basics` rows, O-20); a real OCES3 VOCES certificate path is unproven | **D-109** · ROADMAP **item 16** | Item 16 gates any real export, and is a GA blocker |
| **A correction counts +1 in `transaction_count`**; CONTRACT §7.12 is silent | **D-110** · ROADMAP **item 7** | Decide when the Z-report defines what it counts |
| **No authority check on who may refund.** `recordCorrection` has no caller authorisation | **D-107** tripwire · ROADMAP **item 5** | Exposing it through any route before manager-PIN auth lands is an **ESCALATION S-1 stop** |
| **Public/internal boundary is documentation-only** | **D-111** · `BACKLOG.md` **B-3** | Nothing stops importing an internal symbol |
| **v2.0 re-pin deferred** — no effective date published | **D-112** · `BACKLOG.md` **B-1** | Which version is in force is an S-5 question |
| **U15** — bogføringsloven § 19 supplier notification | `vendor-registration-regime/FINDINGS.md` §8 | **S-5**, the human's; may block GA |
| U7 (offline numbering), U16 (chain across cert rotation), U19 (does *fortløbende* forbid gaps) | `PLAN.md` §9 residues | Carried unchanged; `chain_segment` and the allocator port keep the options open |

**Expensive-to-reverse calls from 2b** — signed forever, so they are the ones to re-read: the eleven
signed fields and the double-hash construction (CONTRACT §6, frozen by S-2); the `transType`
vocabulary `SALE` / `FULL_CANCELLATION` / `PARTIAL_REFUND` (§7.9); `journal_transaction.id` = the
event id (§7.8).
**Low/medium-confidence calls:** D-107 #1 (the refund cap joins on the original `lineId`), #2
(corrections across registers), #10 (refund `qnt` against an original with no `qnt`); D-110 (count
semantics — deferred, medium).

## Outcome

See `OUTCOME.md` in this folder. 2b is compliance-and-feasibility work, specced before
`.planning/STRATEGY.md` existed; it maps after the fact to **O2 / KR2.1**. Verdict: **too early to
tell** — the fixture evidence is strong, but KR2.1 is measured over a scripted trading day that needs
items 4 and 7.

## What comes next

1. **Checkout UI prototype** — pulled forward from item 4's discovery by the human (2026-09-15); runs
   straight after this checkpoint, before item 3. Feeds KR1.1 / KR1.2 (`STRATEGY.md` §6).
2. **Item 3 — menu & catalogue admin**, starting at `/agent-team:discovery`. 2b's waiver of discovery
   and of a strategy trace does **not** extend to items 3, 4 or 6.
