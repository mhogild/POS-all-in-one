# Lane `saft` — phase 4: item 16 (SAF-T Cash Register export) continuation

**Read first, in order:** `CLAUDE.md`, `.planning/LANES.md` (R-1…R-10 binding), `.planning/lanes/_COMMON.md`, `.planning/lanes/saft/BRIEF.md` and `BRIEF-PHASE3.md` (history), then this brief.
**Lane branch:** `lane/saft` — created 2026-11-30 from `main`. **Decision IDs:** **D-1010…D-1059** (append-only, on `lane/saft` only, R-9).
**Your live state file:** `.planning/lanes/saft/STATUS.md` (commit at every phase boundary; it carries the phase-3 history).

## Mode: local-only (D-956)

GitHub credentials on this machine are invalid, so **push, fetch and CI are unavailable**. Do **not** run `git push`, `git fetch` or `gh`. Commit on your lane branches **locally**; the driver integrates and moves local `main`. When told "`main` moved", run `git merge main`. Gates under **R-4a**: review + verifier + local PGlite gate; every READY line says **"local-only mode, PG17-unproven"**.

## Goal

Close the remaining named export gaps so a real export can validate against **XSD v1.0.4** (`tools/authority/saf-t.zip`) with every mandatory element in `docs/SAFT-SUFFICIENCY.md` emitted from real data (ROADMAP item 16 — GA blocker, D-64/D-109). On `main` today: writer + validation harness + master-data schema (`0006`) + articles adapter + `saft_event_type NOT NULL` (`0008`) + whole-file `nr`-continuity refusal + `cashTransLineDescr` + S-U-5 employee children are merged; **production export still returns named gaps only** (8 codes incl. `PAYMENT_PREDEFINED`, `SOFTWARE_COMPANY_NAME`); Skattestyrelsen's v1.0.9 value check still fails `transType` until the `basicType` 11 `basics` rows exist (O-20).

## Next units

Reconstruct the exact READY list from `.planning/saft-export/PLAN.md` §5–§6 and the STATUS history, then, in order:

1. **`basics` rows** for `CASH`, `CARD_MANUAL`, `CASH_ROUNDING` and `lineType` `article` (D-413 — U-D1s added two rows; check which of the four remain) so the v1.0.9 value check can pass `transType` (O-20, D-109).
2. **Remaining gap codes one at a time**, each its own small unit with tests (e.g. `PAYMENT_PREDEFINED` — the payment `predefinedBasic` mapping from U-D1s's pending 13999 is advisor-gated; if a code is S-5, keep the named gap and say so in STATUS).
3. `docs/SAFT-SUFFICIENCY.md` probes and `tests/compliance/saft-sufficiency.test.ts` flip when columns appear — update them **in the same unit** (R-2).

## Owned paths (exclusive)

`.planning/saft-export/**`, `.planning/lanes/saft/**`, `src/export/**`, `tools/**`, `tests/export/**`, `tests/compliance/saft-sufficiency.test.ts`, `docs/SAFT-SUFFICIENCY.md`. A migration only if strictly needed (next free on `main`: **`0013`** — lane `dayend` may also need one; if you take it, say so loudly in STATUS *For the driver* first; one open schema-touching branch per lane, R-2; then also `tests/db/migrate.test.ts` + `docs/ERD.md`).

Do NOT touch: `src/reports/**`, `src/drawer/**`, `src/day-end/**`, `src/checkout/**`, `apps/**` (lane `dayend`), driver-only files (R-3).

## Hard stops

- **S-5 advisor questions are the human's** (B-saft-1: S5-1…S5-26, U15, v2.0 re-pin D-112): never hard-wire a `1xxxx` code — `src/export/mapping-defaults.ts` stays `pendingAdvisor`.
- **B-saft-2** `softwareCompanyName` is the human's fact — keep the named gap, never invent it.
- Real **OCES3 VOCES** certificate path is S-2 — dev certificate only.
- Sending any export to anyone is **S-3** (D-608) — nothing sends anything; a signed-in manager's download route belongs to item 7 (U-D13), not this lane.

## Gates, budget, exit

R-4/R-4a per `_COMMON.md`. 9 GiB / 4 cores: one test process at a time, targeted vitest files. 3 failed gate rounds → park the unit (R-8), take the next. **Exit:** when every READY export unit is done and the rest waits on the human (advisor answers, legal name, certificate), write STATUS and stop.
