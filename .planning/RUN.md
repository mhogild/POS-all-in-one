# RUN — driver index

**Since 2026-10-01 this file is the driver's index of parallel lanes** (D-113). The rules are
`.planning/LANES.md`; each lane's live state is `.planning/lanes/<lane>/STATUS.md` on its branch.
**Driver-only file** (LANES.md R-3).

## Lanes

| Lane | Scope | Branch / worktree | Brief | State |
|---|---|---|---|---|
| `proto` | checkout UI prototype (human direction 2026-09-15) | `lane/proto` · `../pos-worktrees/lane-proto` | `.planning/lanes/proto/BRIEF.md` | lane closed 2026-10-04 (workspace removed; U-P1 on `main`; UQ-1/UQ-2 still open) |
| `catalogue` | item 3 — menu & catalogue | `lane/catalogue` · `../pos-worktrees/lane-catalogue` | `.planning/lanes/catalogue/BRIEF.md` | lane closed 2026-10-10 (D-227) — item 3 closed for build (SUMMARY), KR1.3 unmeasured; U-C8 is its last unit |
| `o4` | O-4 — DB-level journal immutability | `lane/o4` · `../pos-worktrees/lane-o4` | `.planning/lanes/o4/BRIEF.md` | lane closed 2026-10-04 (workspace removed; units 1–2 on `main`) — **O-4 itself still OPEN** |
| `saft` | item 16 — SAF-T writer | `lane/saft` · `../pos-worktrees/lane-saft` | `.planning/lanes/saft/BRIEF.md` | phase 3 from 2026-10-10 (`lanes/saft/BRIEF-PHASE3.md`, D-227): J-15 refusal, `cashTransLineDescr`, Z-report core; S-U-5 after `staff`'s employee schema |
| `checkout` | item 4 — order entry & checkout | `lane/checkout` · `../pos-worktrees/lane-checkout` | `.planning/lanes/checkout/BRIEF.md` | opening 2026-10-10 (D-227) |
| `staff` | item 5 — staff & authority | `lane/staff` · `../pos-worktrees/lane-staff` | `.planning/lanes/staff/BRIEF.md` | opening 2026-10-10 (D-227) |

## Merge queue
| # | Lane · unit | Lane head | Integrated as | CI | State |
|---|---|---|---|---|---|
| 1 | o4 · U-O4-1 DB triggers | `9e0c3d4` (CI `36909591243`) | `integrate/o4-1` | `36911571405` ✅ | merged → `main` `5b6f44b` |
| 2 | proto · U-P1 prototype; saft · U-1 harness; saft · U-2a contract stub (D-213 batch) | `ad01fb4` · `ecd7462` · `c9ac595` | `integrate/batch-2` | `37160928795` ✅ | merged → `main` `7a7f948` |
| 3 | o4 · U-O4-2 role separation (alone: migration + contract) | `49e573e` (CI `37144134955`) | `integrate/o4-2` | `37191766595` ✅ | merged → `main` `e60a3da` |
| 4 | saft · U-1b CI supply-chain hardening (alone: ci.yml) | `5d25fb8` (CI `37193139077`) | `integrate/saft-u1b` | `37196444044` ✅ | merged → `main` `81f6d8c` |
| 5 | saft · U-2d SAF-T writer (alone: contract 1.9.0) | `d0e34d0` (CI `37193910452`) | `integrate/saft-u2d` | `37197171415` ✅ | merged → `main` `6aeb772` |
| 6 | catalogue · U-C1 schema `0005` + U-C3 modifiers (U-C3 contains U-C1) | `d2e15af` · `6a88cce` | `integrate/catalogue-1` | `37208194597` ✅ | merged → `main` `e089b40` (driver verifier PASS-WITH-NOTES 61/61) |
| 7 | catalogue · U-C2 products/variants/prices + U-C4 till view, listArticles, seed (U-C4 contains U-C2) | `a067293` | `integrate/catalogue-2` | `37213907088` ✅ | merged → `main` `e8ab8ab` |
| 8 | catalogue · U-C5 admin HTTP shell (alone: root package.json + tsconfig.json) | `601f9cb` | `integrate/catalogue-3` | `37219862980` ✅ | merged → `main` `c3b3a2c` |
| 9 | saft · S-U-A master-data schema (alone: migration `0006` + contract 1.10.0) | `7e4ed6f` (CI `37219321096`) | `integrate/saft-sua` | `37221356821` ✅ | merged → `main` `29caa5b` |
| 10 | saft · A-U-1 articles adapter (before S-U-6; no migration/contract) | `04d3ad1` (CI `37227260769`) | `integrate/saft-au1` | `37228344528` ✅ | merged → `main` `e08a66d` |
| 11 | catalogue · U-C7 presentation fields (alone: migration `0007`) | `d46982e` (CI `37226832570`) | `integrate/catalogue-4` | `37972330630` ✅ | merged → `main` `765d6b3` |
| 12 | catalogue · U-C6 owner UI + till preview + D-388 admin fix (alone: admin surface) | `b3c3872` (CI `37978023162`) | `integrate/catalogue-5` | `37981098564` ✅ | merged → `main` `5de7743` |
| 13 | saft · S-U-6 `saft_event_type` NOT NULL (alone: migration `0008` + contract 1.11.0) | `d020921` (CI `37979733861` ✅, pre-outage) | `integrate/saft-su6` | **blocked (billing)**; local typecheck + lint ✅; local full suite **killed by low memory — not run** | merged — **combination unproven** (each unit CI-green on both legs alone; file-disjoint) |
| 14 | catalogue · U-C8 admin polish (alone: admin surface; no `src/`, SQL or contract) | `d682a23` (no real CI — outage) | `integrate/catalogue-6` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/catalogue/admin` + `tests/compliance` 12/12 files, 328 passed ✅; all of `tests/catalogue` 35/35 files, 621 passed / 2 skipped ✅ | merged → `main` `ae2360f` — **PG17-unproven** (admin runs on in-memory PGlite; touches no SQL or grants) |
| 15 | saft · P3-1 `nr`-continuity refusal + P3-2 `cashTransLineDescr` + Z-1 Z-report core (one lane, one contract bump **1.12.0**, D-228) | `93a8c90` · `a85b52f` · `0788545` (no real CI — outage) | `integrate/saft-p3` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/export` + `tests/reports` + `tests/db/migrate.test.ts` + `tests/compliance` 20/20 files, 670 passed / 10 skipped ✅ (skips include the gate-B legs, which need a local Python venv — gate B ran in-lane per unit, not on this head) | merged → `main` `c5054a5` — **PG17-unproven** |
| 16 | checkout · U-K1 pricing + line snapshot (new files only) + saft · P3-4 nits (`ZReportError` code, contract **1.13.0**) — file-disjoint batch (D-230) | `d1acfdd` · `edcf442` (no real CI — outage) | `integrate/batch-k1-nits` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/checkout` + `tests/reports` + `tests/export/{nr-continuity,contract}` + `tests/db/migrate` + `tests/compliance` + catalogue import-boundary — 291 passed / 1 skipped ✅ | merged → `main` `81f9eba` — **PG17-unproven** |
| 17 | saft · Z-2 bookkeeper day summary + Z-3 date range (Z-3 contains Z-2; contract **1.14.0**) | `4dddf1c` · `45585d2` (no real CI — outage) | `integrate/saft-z23` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/reports` + `tests/db/migrate` + `tests/compliance` + catalogue import-boundary 8/8 files, 257 passed ✅ | merged → `main` `a122d3f` — **PG17-unproven** |
| 18 | staff · S-U1a employee master data (alone: migration **`0009`** + contract **1.15.0**) | `1a79695` (no real CI — outage) | `integrate/staff-u1a` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/db/{employee-master-data,migrate}` 43/43 ✅, `tests/reports` 48/48 ✅ (the one directory crossing both units); local full suite **killed by low memory — not run**. In-lane: full suite 94 files / 2299 passed at `4d61b8a`; after the `81f9eba` merge `tests/db` + `tests/compliance` + `tests/journal` ✅. Code added by this integration over `1a79695`: saft's `src/reports` only (not called by S-U1a) | merged → `main` `b98f353` — **combination unproven** + **PG17-unproven** (column-level grant refusals `42501` and the D-464 guard run only on PG) |
| 19 | checkout · U-K2 payment port + U-K4a till web UI · staff · U-A1 PIN hashing · saft · P3-5 nits — file-disjoint batch, no migration/contract (D-233) | reviewed `d07e1dd` · `9e9ee8e` · `26adf4f` · `5438925`; merged via lane catch-ups `2061261` · `9bc1845` · `0c42625` (unit paths byte-identical) (no real CI — outage) | `integrate/batch-4` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/checkout` + `tests/staff` + `tests/reports` + `tests/compliance` + catalogue import-boundary 12/12 files, 342 passed ✅; `apps/till/web`: tsc ✅, vitest 3/3 files, 16 passed ✅ (Playwright not run here) | merged → `main` `d24d289` — **PG17-unproven** |
| 20 | saft · SP-1 leased-`nr` simulator + SP-2 offline chain spike (item 13 groundwork; `tests/offline/` only — no product code, migration or contract) | `a94b41a` · `a14d922` (no real CI — outage) | `integrate/saft-sp` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/offline` 3/3 files, 21 passed / 9 skipped ✅ (skips: gate-B legs without a local Python venv; gate B ran in-lane) | merged → `main` `66f48b5` — **PG17-unproven** (SP-2 skips on the PG leg by design) |
| 21 | checkout · U-K3a order session + §7.15 events · saft · S-U-5 employee names (F-6) + SP-3 replay spike — one contract bump **1.16.0** (D-236) | `5b77ab2` · `11ab8ef` · `68d4a4c` (no real CI — outage) | `integrate/batch-6` | **blocked (billing)**; on the integration head: local typecheck ✅, append-only lint ✅, `tests/checkout` 114 ✅, `tests/export` 500 passed / 11 skipped ✅, `tests/offline` 30 passed / 10 skipped ✅ (skips: gate-B legs without a local Python venv), `tests/db/migrate` + `tests/compliance` + import-boundary 209 ✅ — run one directory at a time | merged → `main` `17ac581` — **PG17-unproven** |
| 22 | checkout · U-K3b finalise/next/receipt + U-K4b till tender UI · staff · S-U1b employee API · saft · SP-5 void-closure spike — file-disjoint, no migration/contract (D-237) | `2eac18c` · `edb55e4` · `7dc6cd1` · `9d6116b` (no real CI — outage) | `integrate/batch-7` | **blocked (billing)**; on the integration head, one directory at a time: local typecheck ✅, append-only lint ✅, `tests/checkout` 143 ✅, `tests/staff` 94 passed / 1 skipped ✅ (first run, killed by low memory during `tests/offline`); rerun on the human's word: `tests/offline/void-closure` 8 passed / 3 skipped (gate-B legs) ✅, `tests/compliance` 138 ✅, import-boundary 42 ✅; `apps/till/web` tsc ✅, vitest 5/5 files, 38 passed ✅ (an earlier run in the same minute reported 3 files / 16 — unexplained; the full run is recorded) | merged → `main` `61beeb2` — **PG17-unproven** |
| 23 | staff · U-A2a `employee_credential` + 4 auth event types (migration **`0010`**, contract **1.17.0**) + U-A2b `verifyEmployeePin` with locks (stacked) — alone (D-238) | `15869f9` · `00f477a` (no real CI — outage) | `integrate/staff-ua2` | **blocked (billing)**; on the integration head, one file/dir at a time: local typecheck ✅, append-only lint ✅, `tests/staff` 108 passed / 1 skipped ✅, `tests/compliance` 138 ✅, `tests/db/migrate` 29 ✅, `tests/db/role-separation` 113 / 6 skipped ✅, `tests/export/{assemble,contract}` 91 + 24 ✅; `tests/db/employee-credential` **4 of 13 timed out at 30 s** with CPU at 96 % (two lanes testing) — rerun with `--testTimeout=240000`: 13/13 ✅ (assertions unchanged; same symptom as the lane's own memory-pressure timeouts) | integrating — **PG17-unproven** (pos_app grants block, D-464 guard, `FOR UPDATE` concurrency run only on PG) |

## Log
- 2026-10-12 — batch-7 merged (`61beeb2`) after the human asked for the gate rerun. Integrating staff U-A2a + U-A2b (`0010`, 1.17.0); the `src/staff/index.ts` barrel conflict with S-U1b resolved by keeping both export blocks.
- 2026-10-11 — batch-6 merged (`17ac581`, 1.16.0). Approval prompts persist in lane-checkout/lane-staff after the settings copy (a `Bash(git push:*)` ask rule still applies there); the driver may not touch settings — the human was given a one-line command. Queue: batch-7 now; then staff U-A2a+U-A2b (`0010`), staff S-U2 (finalise path), checkout U-K6 (`0011`), each alone.
- 2026-10-11 — human answered saft B-saft-4 (S-1): no offline number reuse, single-register first (D-235); saft SP-1/SP-2 merged (`66f48b5`). Human copied their local settings into lane-checkout/lane-staff; staff restarted (the restart helper also matched the driver's own prompt text — fixed). Integrating batch-6 (U-K3a, S-U-5, SP-3) as 1.16.0.
- 2026-10-10 — batch-4 merged (`d24d289`, recorded `2187b95`). saft spikes SP-1/SP-2 READY: SP-2 shows a truncated offline tail is undetectable if numbers are reused (D-320/D-321) → saft's S-1 question B-saft-4 relayed; **human answered: no reuse, single-register first (D-235)**. Integrating SP-1 + SP-2.
- 2026-10-10 — staff S-U1a merged (`b98f353`, `0009`, 1.15.0); its local full suite was killed by low memory (recorded; targeted tests + `tests/reports` on the head). saft told S-U-5 is unblocked. Integrating batch-4 (checkout U-K2 + U-K4a, staff U-A1, saft P3-5).
- 2026-10-10 — saft Z-2 + Z-3 merged (`a122d3f`, 1.14.0). Five units READY across lanes. Integrating staff S-U1a alone (migration `0009`, contract 1.15.0 — renumbered from the lane's 1.14.0, R-2); then a disjoint batch (checkout U-K2 + U-K4a, staff U-A1, saft P3-5).
- 2026-10-10 — checkout U-K1 + saft P3-4 merged (`81f9eba`, 1.13.0). Integrating saft Z-2 + Z-3 as 1.14.0. Human asked the driver to answer lane approval prompts; the auto-mode classifier refused that (and a read of the settings' git state) — not worked around; the human was given the local settings copy to run themselves (D-231).
- 2026-10-10 — saft P3-1/P3-2/Z-1 merged (`c5054a5`, 1.12.0). saft given further build units (P3-4, Z-2 bookkeeper day summary, Z-3 range; D-230). checkout's first unit (U-K1) READY. New lanes stall on approval prompts: their worktrees lack the human's local settings change.
- 2026-10-10 — U-C8 merged (`ae2360f`); lane catalogue closed; lanes checkout + staff opened, saft phase 3 (D-227). **Human answered two S-1 questions: yes** to the till's local server (S-1-A conditions) and **yes** to the PIN & authority design as written (D-229). Integrating saft P3-1 + P3-2 + Z-1 as contract 1.12.0.
- 2026-10-10 — saft S-U-6 merged (`2e71032`, combination unproven). Both lanes at BRIEF exit. Integrating catalogue U-C8 under R-4a; item 3 closed for build (KR1.3 unmeasured); next is item 4.
- 2026-10-09 — U-C6 merged (`5de7743`). **GitHub Actions blocked by a billing failure from ~19:50Z** — human told (S-3). Outage mode R-4a / D-224: local PGlite gate, PG17-unproven marking, CI re-run on `main` when billing returns.
- 2026-10-09 — Login lapse stalled all sessions ~5 days (no work lost). U-C7 merged (`765d6b3`). Human relaxed prompts locally (skip-worktree settings in the three lead checkouts; not committed). Integrating U-C6, which fixes a defect on `main`: every real-browser admin POST was 403 since U-C5 (D-388).
- 2026-10-04 — saft A-U-1 merged (`e08a66d`). Human previewed the prototype and admin locally. Integrating catalogue U-C7 as `0007`; saft S-U-6 moves to `0008` (told).
- 2026-10-04 — saft S-U-A merged (`29caa5b`, contract 1.10.0). Integrating A-U-1; no union duplicates this time (R-9 holding).
- 2026-10-04 — catalogue U-C5 (admin, localhost-only) merged (`c3b3a2c`): all item-3 build units on `main`. Integrating saft S-U-A; union merge duplicated D-300…D-307 (identical, later copies removed) → R-9. R-10 added for the node_modules-junction hazard.
- 2026-10-04 — catalogue U-C2+U-C4 merged (`e8ab8ab`). Integrating U-C5 (admin). saft S-U-A (`0006`) in its own CI.
- 2026-10-04 — catalogue U-C1+U-C3 merged (`e089b40`). saft relaunched for schema units. Lane decision ranges re-issued (D-218). Integrating catalogue U-C2+U-C4.
- 2026-10-04 — saft U-1b, U-2d merged (`81f6d8c`, `6aeb772`; contract 1.9.0); saft lane closed. Watcher back on (human). Integrating catalogue U-C1+U-C3; union merge duplicated D-160…D-168 — identical, later copy removed (D-217). Stale `.catalogue-test.lock` (empty, no holder, 15 h old) removed again.
- 2026-10-04 — U-O4-2 merged (`e60a3da`). Lanes proto and o4 closed at the human's go-ahead (worktree workspaces removed; proto's two verify worktrees kept — they hold verifier screenshots). saft reached brief exit: U-1b and U-2d READY, integrating one at a time; schema units queued behind catalogue. catalogue: U-C1 renumbered to `0005` with grants in-lane (driver call, DC-15).
- 2026-10-04 — Batch-2 merged (`7a7f948`). Integrating o4 U-O4-2 as `0004` / `1.8.0`; catalogue told its U-C1 becomes `0005` and must carry a grants block + PRIVILEGE_MATRIX entry.
- 2026-10-03 — Batch-2 integrating (proto U-P1, saft U-1, U-2a; disjoint files, D-213). Driver cleared two hung vitest processes + a stale lock that had stalled lane catalogue ~1.5 days (resource rule sent 2026-10-01 after a low-memory event). Human approved o4 unit 2 (Q-O4-1) and accepted the PGlite-till limit as temporary, 2026-10-01.
- 2026-10-01 — U-O4-1 merged (`5b6f44b`).
- 2026-10-01 — Integrating o4 U-O4-1 (migration `0003`, contract `1.7.0` — free on `main`, no renumber). Human answered catalogue S-1-A: **yes**, localhost + AC-20 checks. D-210 (commit no longer asks).
- 2026-10-01 — Lanes set up (D-113…D-117). Item 2b's run (below) is closed.

---

# Archive — item 2b run (closed 2026-09-30)


**Started:** 2026-09-15 · **Driver:** main session · **Lane:** build
**Budget / stop condition:** item 2b (event core & sale contract) closed and checkpointed — or an
`ESCALATION.md` §1 case — or any one unit failing its gates 3×. Not beyond 2b without asking.

## Current item: 2b — `.planning/event-core-sale-contract/PLAN.md` is the source of truth

| Step | State |
|---|---|
| U-0, U-1, U-2, U-3, U-5, U-6 | ✅ merged on `main` (as of `4291348`) |
| 1 · U-S1 schema follow-ups | ✅ **MERGED `a71b588` 2026-09-22.** Review BLOCKED twice (R-1…R-8, then N-1 HIGH + N-2…N-4), CLEARED round 3. Verifier VERIFIED at `c3f62fa` (CI `35757331542`): 20/20 destructive-reset attacks refused incl. catalog shadowing, non-vacuous control. Contract **1.3.0**, migration `0002`. Decisions D-83, D-84, D-86, D-87, D-91, D-92, D-94 |
| 2a · U-4a money, tax, **spike S-3** | ✅ **MERGED `95fccda` 2026-09-23.** Review CLEARED (5 findings, 1 fixed pre-merge); verifier VERIFIED (CI `35905489074`). S-3 GREEN — D-95. Mutants 14, M13 survives by design (D-97) |
| 2b · U-4b finalise | ✅ **MERGED `67e3c1a` 2026-09-27.** Review BLOCKED once (6 findings; HIGH = cross-tenant idempotency leak, D-99), then CLEARED twice. Verifier VERIFIED (CI `36299892459`): tenant boundary, 11 signed fields re-derived, 12 concurrent finalisations peak 10 on PG17, TZ/DST byte-identical. Contract **1.4.0**. D-98…D-103 |
| 2c · U-4c replay & projections | ✅ **MERGED `58f87ca` 2026-09-27.** Review CLEARED (4 findings, all fixed); verifier **VERIFIED** (CI `36322453026`) with its own hand-typed expected dump. Contract **1.5.0**. AC-2 proven except `D`-subtracts → D-106 |
| 2d · U-4d corrections | ✅ **MERGED `2cd1222` 2026-09-30.** Review: R1 CLEARED (F-1…F-5 fixed), R2 BLOCKED on F-6 (series gap via joined tx handle → root `DbDriver` required), R3 CLEARED. Verifier VERIFIED 5/5 on final head (CI `36745714290`): D subtracts (hand-typed, dump `513e4591d5c9a1a6`), V-1/V-3 over corrections, PG17 lock wait observed + sequential control, refusals write nothing, authority 14/14. D-106 gate retired. Contract **1.6.0**. D-107 |
| — checkpoint carry-over | ✅ **Handled at checkpoint: re-pin to v2.0 NOT done** — no effective date published, S-5-shaped (D-112); BACKLOG B-1 stays open for the re-pin |
| — | (superseded by D-93: U-4 splits into U-4a…U-4d, rows above) |
| 3 · Phase verification V-1…V-8 | ✅ **ALL PASS 2026-09-30.** Harness on `verify/2b-phase-202609301200` (verify-only, not merged), CI `36750485869` green both legs; `main` CI `36746896117` green both legs. V-1 byte-identical replay, two tenants / three registers, corrections, VAT change, rollbacks, concurrent burst — sha `fecca3c981f43cc3`, re-replay unchanged · V-2 authority cores 16/16; **v1.0.9 whole pipeline** *Signature check OK* on a SAF-T file with our signatures, negative control fails (value-check `transType` + dev-cert findings expected → item 16, D-109) · V-3 chains intact from `"0"` · V-4 gap-free 1..14 with interleaved PG burst + rollbacks · V-5 two tenants, cross-verify false, subject ≠ `companyIdent` · V-6 **application layer only**, 250 mutation attempts, 0 executed (D-108) · V-7 byte-identical re-render after 25→20 % · V-8 COMPLIANCE-MAP 27/27, SAFT-SUFFICIENCY 16 + `ctLine`, ERD column test both ways |
| 4 · Checkpoint (CLAUDE.md current state, PLAN §7 diagram, worktree cleanup) | ✅ **2026-09-30**, branch `build/2b-checkpoint` (awaiting independent review + driver merge). 2b `SUMMARY.md` + `OUTCOME.md`; ROADMAP ▶ moved; README, ARCHITECTURE (*As built*), PLAN §7–§9, CLAUDE.md rewritten; V-8/V-6 review doc fixes a–i; D-108…D-112; BACKLOG B-1 updated, B-3 added. Worktree removal is the driver's, after merge |

## Running in parallel with 2b (no dependency on 2b code)
| Track | State |
|---|---|
| B-1 · read SAF-T technical description v2.0 → `B1-V20-DELTA.md` | ✅ NO IMPACT ON 2b (D-90); vendoring reviewed clean in U-S1 R2 |
| `/product-strategy` → `.planning/STRATEGY.md` | ✅ adopted (D-88); retail made first-class on founder's intent (D-89) |
| U-4 readiness brief → `U4-BRIEF.md` | ✅ adopted (D-93) — U-4 split into U-4a…U-4d |

## Queued after 2b (human direction, 2026-09-15)
- **Checkout UI prototype**, pulled forward from item 4's discovery. Runs straight after 2b's
  checkpoint, before item 3. The human asked for this; it is not a driver decision.

## Standing run rules (carried from D-82)
- Every subagent works in **its own worktree**; never leaves a branch checked out in the main worktree.
- No `git push -q`. Read push output.

## Log
- 2026-09-30 — **Item 2b CLOSED.** Phase verification V-1…V-8 all pass; checkpoint written on `build/2b-checkpoint`. Carry-forwards logged D-108 (O-4 open, application-layer only), D-109 (item 16 gates real export; OCES3 unproven), D-110 (correction +1 in `transaction_count` → item 7), D-111 (export classification, boundary → B-3), D-112 (v2.0 re-pin deferred). **Budget reached — the run's stop condition (2b closed and checkpointed) is met.** Next per human direction: checkout UI prototype, then item 3.
- 2026-09-30 — U-4d merged; all 2b build units on `main`. Phase verification V-1…V-8 next. Carry to item 7: a correction counts +1 in `transactionCount` (§7.12 silent) — verifier observation.
- 2026-09-15 — run resumed after a week idle (last commit 2026-09-08). State reconstructed from git.
