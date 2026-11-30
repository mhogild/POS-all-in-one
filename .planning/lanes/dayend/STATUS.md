# STATUS — lane `dayend`

## Now
**Running (2026-11-30, local-only mode D-956).** `lane/dayend` at `ec80e5e`; local `main` @ `28fbbc9` (driver: rows 63/64 reviewed PASS, row 63 carried U-D7b per D-1060, U-D9 still to build) merged into `lane/dayend`, `lane/dayend-ud8` (`e695d7a`), `lane/dayend-ud8c` (`af64ad2`), `lane/dayend-ud9` (FF to `28fbbc9`); `lane/dayend-ud7b` left alone (0 unique commits). No push/fetch/gh.
- **U-D7b: VERIFIED at row 63** — verifier pass re-run on the `main` head `28fbbc9` (see Done); nothing to merge.
- **U-D8: READY** — `lane/dayend-ud8` @ `519430b` (merged `main` again as `e695d7a`); driver integrating as row 65. After row 65 lands: U-D8c gates (`lane/dayend-ud8c` @ `af64ad2`), then U-D8b (new branch, `apps/` half).
- **U-D9: READY below** — built on `lane/dayend-ud9b` off `main` `28fbbc9` (commit `4be460f`, merged row-65 `main` as `a55295b`); highest priority (item-7 closing unit).
- Row 65 (U-D8) landed on `main` @ `67f6b88` (reviewed PASS; D-916 renumbered D-1113 by the driver) → **U-D8c's dependency is met**: gates running on `lane/dayend-ud8c` @ `71eb0da`. U-D8b (new branch, `apps/` half) next.
- Gates are R-4a: independent review + verifier smoke + local PGlite; every READY line says **local-only mode, PG17-unproven**.
- Machine budget: 9 GiB / 4 cores — one test process at a time (`--no-file-parallelism`; parallel vitest forks thrash on PGlite), targeted files while iterating.
- Decisions: D-960 used; next free **D-961**.

## Done
- 2026-11-30: `npm ci` in this worktree (node v24.22.1 at `~/.cache/node-v24.22.1/bin`; `npm` is not on the default PATH).
- **U-D7b VERIFIED at row 63 (2026-11-30):** verifier pass re-run on the `main` head `28fbbc9` (temp harness smoke, deleted after): open → sell → X → close → Z → sell → X through the real `createReportService`; journal order `drawer.opened, sale.finalised, report.x_generated, drawer.closed, report.z_generated, sale.finalised, report.x_generated`, every drawer/report event attributed to the signed-in operator; x1 {xNumber 1, periodZNumber 1}, z1 {zNumber 1}, x2 {xNumber 1, periodZNumber 2, drawerSessionId null, fromNrExclusive = z1.throughNr = "1"}. PASS. Local-only, PG17-unproven.
- **U-D7a2 gates on `lane/dayend-ud7a2` `020e452` (2026-11-30):**
  - Review: PASS-WITH-NITS → nits N-1/N-2 fixed `235f60b` (diff-only re-check; D-921…D-926 on the branch).
  - Local PGlite gate: `npx vitest run tests/reports/ --no-file-parallelism` on `020e452` — **20/20 files, 293 passed / 5 skipped / 35 todo / 0 failed** (~8 min serial; parallel forks thrash at 9 GiB, so the gate ran serial per the one-test-process budget). Unit file `period-payload.test.ts` 23/23 within it.
  - Verifier pass (PLAN §U-D7a2 smoke): temp harness test (deleted after the run, worktree clean) built a fixture day through the real appenders + drawer service, built X and Z via `buildXReportV1`/`buildZReportV1` + `computeGrandTotals`, and hand-checked the figures: Z1 totals DKK sales {count 2, incl 6500, excl 5200}, returns {count 1, incl 1200, excl 960}, net {5300, 4240}, `journalTransactionCount` 3; VAT net excl 4240 / vat 1060 (= 25 %), `vatReconciliation` diff 0; `grandTotals` [{DKK, 6500, 1200, 5300}] with `grandTotalCheck` ok:true (journal == carried); session expected 13300 = 10000 float + 4500 cash − 1200 refund, variance 0; real appenders accepted the X and the Z; a second period carried monotonically to grand totals {7500, 1200, 6300}, ok:true, `zNumber` 2, `fromNrExclusive` = Z1's `throughNr`. **Verifier: PASS** (PGlite only).

## READY TO MERGE
- **U-D7a2 — grand totals + X/Z payload builders and asserts.** Branch `lane/dayend-ud7a2` head **`020e452`**; planning record on `lane/dayend` (D-921…D-926). Files: `src/reports/grand-totals.ts`, `src/reports/report-events.ts`, `src/reports/period-payload-checks.ts` (deepened checks), `tests/reports/period-payload.test.ts`, `.planning/DECISIONS.md`.
  - **Review:** PASS-WITH-NITS → nits fixed `235f60b` (diff-only re-check), D-921…D-926.
  - **Verifier:** PASS (fixture-day Z built and grand totals hand-checked; payload printed and matched, see Done).
  - **Local PGlite gate:** GREEN — `tests/reports/` 20/20 files, 293 passed / 0 failed, serial, on `020e452` (2026-11-30).
  - **Contract minor at merge: 1.31.0** (next free on `main`); it owes the CONTRACT line "`ZReportErrorCode` gains `period-state-inconsistent`" (RUN row 62).
  - **Local-only mode, PG17-unproven** (R-4a, D-224/D-956; no CI run id exists).
- **U-D7b — `generateX`/`generateZ` writers (`src/day-end/report-service.ts`, `src/reports/day-end.ts` body, `tests/reports/generate-xz.test.ts` + race test).** Branch `lane/dayend-ud7b` head **`7c3807a`** (= local `main`; the `022a2cd` chain was already carried into `main` by row 63's `lane/dayend` planning-branch merge — `git diff main 022a2cd -- src tests/reports` is empty, 0 unique commits left on the branch). Planning record D-939…D-945 on the branch.
  - **Review:** done pre-resume (D-938…D-945, errors propagate unchanged; review pass `022a2cd`).
  - **Verifier:** PASS (2026-11-30, temp harness smoke, deleted after): open → sell → X → close → Z → sell → X through the real `createReportService`; journal order `drawer.opened, sale.finalised, report.x_generated, drawer.closed, report.z_generated, sale.finalised, report.x_generated` with every drawer/report event attributed to the signed-in operator (AC-Z.48 in-process); x1 {xNumber 1, periodZNumber 1}, z1 {zNumber 1}, x2 {xNumber 1, periodZNumber 2, fromNrExclusive = z1.throughNr, drawerSessionId null} (AC-Z.41).
  - **Local PGlite gate:** GREEN — `tests/reports/` serial on `7c3807a`: **22/22 files, 327 passed / 7 skipped / 35 todo / 0 failed** (405 s), matching row 63's integration-gate numbers.
  - **Local-only mode, PG17-unproven** (R-4a, D-224/D-956; no CI run id exists). Nothing left to merge from the branch — the driver can mark U-D7b merged/proven at row 63 or re-run its own integration check.
- **U-D8 — AC-Z.31 cash gate, checkout half.** Branch `lane/dayend-ud8` head **`519430b`**; planning record D-901…D-905 + D-916 on the branch. Files: `src/checkout/service.ts` (`requireDrawerSession?`, `serial?: SerialRunner`, gate before finalise), `src/checkout/errors.ts`, `tests/checkout/drawer-gate.test.ts`, `.planning/DECISIONS.md`. **Merges alone** (`src/checkout/**` only).
  - **Review:** done pre-resume (D-901…D-905); stranded review fix pass D-916 committed as `6e388f9`; one broken test from that pass (referenced a `Skæv pris` product its own file never seeds) fixed in `519430b`.
  - **Verifier:** PASS (2026-11-30, temp harness smoke, deleted after): option off → cash sale finalises unchanged; option on + no session → cash refused `DRAWER_NOT_OPEN` with da "Åbn kassen før kontant betaling.", snapshot byte-identical, payment port never called, then card finalises; option on + real open drawer → cash finalises. The PLAN's real-browser leg is NOT run (no browser on this machine — Chromium lacks libatk, D-388 history).
  - **Local PGlite gate:** GREEN — `tests/checkout/` serial on `519430b`: **17/17 files, 235 passed / 0 failed** (213 s). First gate round had exactly the one known failure (the D-916 test), fixed and re-run.
  - **Local-only mode, PG17-unproven** (R-4a, D-224/D-956; no CI run id exists).
- **U-D9 — `verifyZSequence` + replay proof + KR instrument (item-7 closing unit).** Branch `lane/dayend-ud9b` head **`a55295b`** (unit commit `4be460f`; `git merge main` row 65 as `a55295b` brought only `src/checkout`+`tests/checkout`+planning — `git diff 4be460f a55295b -- src/reports tests/reports` is empty and U-D9's modules import no checkout code, so per the D-223 rule the gate is NOT re-run after the merge). Files: new `src/reports/verify-z.ts` (S-R2 derivation promoted, PLAN-fix-4 finding names, `grand-total-mismatch` added, findings deduped by (code, eventId), predecessor-based gaps), new `src/reports/kr-day-end.ts` (KR2.1 counts + AC-Z.40 findings; KR2.2(a) `unexplainedVarianceMinor` + all D-719/D-720/D-764 beside-figures), new `tests/reports/verify-z.test.ts` (10 tests), new `tests/reports/replay-day-end.test.ts` (2 tests: full replay identity + prefix-replay recomputed figures deep-equal the frozen Z; tamper detection survives replay).
  - **Review:** lane self-review per build bias; independent code-reviewer pass happens at the driver's integration (R-5 step 4).
  - **Verifier:** PASS (2026-11-30, temp harness smoke, deleted after): two Zs, printed `verifyZSequence` before (`[]`) and after deleting Z1 as owner (`z-number-gap` "expected 1, found 2", `z-period-gap` "Z2 fromNrExclusive 1 != null (first Z)", `period-z-missing`), and the KR print with the findings carried into `kr21.zFindings`.
  - **Local PGlite gate:** GREEN — `tests/reports/` serial on `4be460f`: **24/24 files, 339 passed / 7 skipped / 35 todo / 0 failed** (604 s); typecheck ✅, `lint:append-only` ✅. New files: verify-z 10/10, replay-day-end 2/2.
  - **Local-only mode, PG17-unproven** (R-4a, D-224/D-956; no CI run id exists). Detection-only on a PGlite till (unsigned events, O-4 qualifiers) — stated in the module header.

## For the driver
- U-D7b's content is already on `main` @ `7c3807a` (row 63 carried the `lane/dayend` chain that contained `022a2cd`); gates above re-prove it on that head. Row 63's log line "computePeriodReport is still U-D0's stub" is stale — `main:src/reports/day-end.ts` has the U-D7b body (compose assemble → grand totals → builders).
- U-D8 (`lane/dayend-ud8` `519430b`) is READY above and merges alone (`src/checkout/**`); after it lands, U-D8c (`lane/dayend-ud8c` `1469266`) is READY, then U-D8b (new branch off `main`).
- `lane/dayend-ud9` and `lane/dayend-ud7b` have 0 unique commits vs `main` — their chains are already on `main` via row 63; no merge needed from them.

## BLOCKED — needs human
- None from this lane. The four S-1 asks 24–27 (Telegram, open since 2026-10-31) still gate U-D11/U-D12/U-D13/U-D14 — not built here per BRIEF.
