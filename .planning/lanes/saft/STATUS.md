# STATUS — lane `saft`

## Now

**Phase 4 running (2026-11-30, local-only mode D-956 — no push/fetch/gh; gates R-4a, every READY line says PG17-unproven).** Lane `saft` at `f45a744`; decision IDs D-1010…D-1059 (D-1010 used, next free D-1011).

1. **`saft-p4basics` READY (unit 1 — the `basics` rows for D-413/O-20):** branch `lane/saft-p4basics` @ `9b5356a`. Mapping gains `lineType` `article` + `paymentType` `CASH`/`CARD_MANUAL`/`CASH_ROUNDING` (basicDesc only, NO 12xxx — `PAYMENT_PREDEFINED` stays advisor-owned, B-saft-1); assembler resolves 05/12 basicDesc from `saft_basic` first, mapping fallback (D-1010). Review APPROVE-WITH-NITS → 2 nits fixed, diff-only pass CLOSED, no §1 finding. Verifier PASS: real export through the public API with empty `saft_basic` → no BASIC_DESC for `lineType article`; full document gate A (XSD v1.0.4) green with `05 article desc="Article line"` from the mapping in the XML; gate B v1.0.9 UNPROVEN locally (PYTHON_V109 unset). Local PGlite: tsc 0, lint 0, all of `tests/export` green file-by-file, `tests/compliance/saft-sufficiency.test.ts` 63 green. Run tests with `env -u CI` — CI=true in this shell breaks one unrelated gate-B availability assertion (pre-existing; fails on the base tree too). **PG17-unproven** (R-4a, no CI under D-956/D-224).
2. **Gap-code sweep done (2026-11-30):** every remaining `SaftGapCode` is gated outside this lane's code — `PAYMENT_PREDEFINED` (advisor, S-5/B-saft-1: which 12xxx a tender carries; stays a named gap), `SOFTWARE_COMPANY_NAME` (the human, B-saft-2), `F-4`/`F-5`/`FISCAL_YEAR`/`PERIODS` (operator-entered 0006 master data — never fabricated), `CAT`/`BASIC_DESC`-artGroup (close from real catalogue data; A-U-1/D-336 readers merged), `PAYMENT_REF` (item 10 + advisor-gated codes), `QNT_MISSING`/`NO_PAYMENT`/`NO_REGISTER`/`TRANS_ID_REQUIRED`/`F-7`/`S5_MAPPING` (advisor S5-2/3/5/6; mapping coverage of `TRANS_TYPE`/`EVENT_TYPES` is pinned green), `ITEM-7` (item 7's eventReport). After `saft-p4basics`, the real vocabulary (`article`, `CASH`/`CARD_MANUAL`/`CASH_ROUNDING`) no longer reports BASIC_DESC — proven at assemble level (new D-413 tests) and end-to-end (verifier smoke: empty `saft_basic`, no BASIC_DESC for `lineType article`). v1.0.9 value check now resolves transType (11), eventType (13) and lineType (05); paymentType (12) resolves its row but keeps WRONG_PREDEFINED_BASIC_USED until the advisor's 12xxx lands. Sufficiency probes: none flipped by this unit (`tests/compliance/saft-sufficiency.test.ts` 63 green unchanged); `docs/SAFT-SUFFICIENCY.md` rows 13/F-4 updated in the same diff (R-2).
3. **Hard stops standing:** B-saft-1 (no hard-wired `1xxxx`), B-saft-2 (`softwareCompanyName` is the human's), real OCES3 cert = S-2, sending any export = S-3 (D-608).

## Now (superseded 2026-11-30 — phase 2/3 history)
**Running (2026-10-11).** `lane/saft` is at `main` `17ac581` (batch-6: S-U-5 and SP-3 merged, contract 1.16.0, D-236). The next contract change is 1.17.0+.
1. **SP-5 void closure: READY** (`9d6116b` = `ea6b8fe` + a merge of `main` `17ac581`; D-328).
2. **SP-6 single-register offline: READY** (`886b1bd` = `1652ef6` + a merge of `main` `17ac581`; D-329). SP-5 and SP-6 are independent; integrate them in either order.
3. **U-O1a**, structural sync-ingest verification (D-330/D-331), on `lane/saft-uo1a`:
   - `be4c784`, then `beccead` (fixes F-1…F-4 and `SYNC_ALREADY_APPLIED`).
   - The test file is being split, because one run took 298 s against the 300 s cap.
   - `6430e26` split the tests. `66cd694` merged `main` `17ac581`; the CONTRACT entry is renumbered 1.17.0+.
   - **Verifier: PASS**, with an adversarial probe (D-332).
   - Fix F-a (`SYNC_ALREADY_APPLIED` means the whole batch is already applied) is in progress, then READY.
4. **U-O1b** (signature trust) waits on **B-saft-5** (raised, below).
5. **U-O2**, till-owned CVR mode, is required before (c) ships (D-329). It comes next after U-O1a.
- **D-237 (driver, 2026-10-11):** the no-push rule was **retracted**, so the lane commits and pushes as before. Two rules still stand: git runs only from this worktree (subagents work in their own), and `npm ci` is preferred over `npm install`.
- **Merged since the last update:** S-U-5 (F-6 closed), SP-1, SP-2 and SP-3. B-saft-4 was answered (b)+(c) (D-326).
- **SAF-T state, honestly:** gate-A/B-valid only with TEST-ONLY fixtures. With S-U-5 merged, production returns only two gaps: `PAYMENT_PREDEFINED` (advisor, D-304) and `SOFTWARE_COMPANY_NAME` (the human).
- **Decisions:** D-300…D-332 used. Next free is D-333.
- **Offline (b)+(c) rests on two advisor answers:** S5-25 (void blocks) and S5-5 (voided transactions exported). **U-O1b needs B-saft-5** (S-1/S-2): which certificate a register is trusted to sign with (RA-15). It is raised below.

## Done
- **P3-5 Z-3 nits** (`lane/saft-p35` `5438925`): merged to `main` `d24d289` (batch-4).
- **Z-2 bookkeeper day summary** (`lane/saft-z2` `4dddf1c`, D-317) and **Z-3 range variant** (`lane/saft-z3` `45585d2`): merged to `main` `a122d3f` as contract **1.14.0** (D-231, R-4a, **PG17-unproven**).
- **P3-4 deferred nits**: `lane/saft-nits` `edcf442`, merged to `main` `81f9eba` as contract **1.13.0** (D-230, R-4a, PG17-unproven).
- **Phase 3 (2026-10-10)**, all merged to `main` `c5054a5` as contract **1.12.0** (D-228, R-4a, **PG17-unproven**). Each unit had one review round, a diff-only fix pass, one verifier PASS, and local PGlite green; there was no real CI.
  - P3-1 `nr`-continuity refusal: `lane/saft-nr` `93a8c90`, D-313.
  - P3-2 `cashTransLineDescr`: `lane/saft-linedescr` `a85b52f`, D-315, D-316.
  - Z-1 Z-report core: `lane/saft-z1` `0788545`, D-314, which answers D-110.
- **S-U-6** (phase 2) — `lane/saft-su6`, READY head `d020921` (CI `37979733861` green both legs, the last real CI); tip `3860458` local PGlite: tests/db 180 passed / 6 skipped, tests/export 457 passed / 9 skipped (2026-10-09). Merged to `main` `2e71032` under outage mode — **combination PG17-unproven** (D-224/D-225). D-310…D-312.
- **A-U-1** (phase 2) — `lane/saft-au1` `04d3ad1` (CI `37227260769`); merged to `main` `e08a66d` (integration CI `37228344528`). D-309.
- **S-U-A** (phase 2) — `lane/saft-sua` `7e4ed6f` (CI `37219321096`); merged to `main` `29caa5b` (integration CI `37221356821`). D-301…D-308.
- **Landed on `main` `7a7f948` (batch-2):** U-1 harness (`ecd7462`) + U-2a export stub (`c9ac595`). Merged `main` into `lane/saft` and `lane/saft-u2d` (`1bee1ab`: tsc clean, `tests/export/` 283 passed / 3 skipped locally, PGlite).
- D-190 — item 16 enters at research; the ROADMAP's "Done when" + BRIEF are the spec (`f26f432`).
- Research — `.planning/saft-export/RESEARCH.md` (`a47be23`).
- Plan — `.planning/saft-export/PLAN.md` + D-191…D-199 (`0bcb77e`); DoR review PASS-WITH-FIXES →
  fixes + D-200…D-202 (`e7b73e8`) → re-check NEW-1/NEW-2 fixed (`6b4d262`) → **PASS**. RESEARCH reviewed in the same pass.
- Merged `main` 5b6f44b (O-4 U-1, migration 0003, contract 1.7.0) into `lane/saft` (`689ac19`) and
  `lane/saft-u1` (`001e955`); union checked, nothing removed, no duplicate D-headings.
- **U-1 validation harness** — `lane/saft-u1` `ecd7462`; CI `36916964347` green (both legs; gate B
  EXECUTED, `networkAttempts=[]` each leg). Earlier heads: `a84180e` CI `36912079877`, `001e955` CI
  `36914812212`. Review APPROVE-WITH-NITS → nits fixed → APPROVE. Verify PASS. Decisions D-204, D-206, D-207.
- **U-2a export contract stub** — `lane/saft-u2a` `c9ac595`; CI `36919411871` green. Review
  REQUEST-CHANGES (doc comments F-1/F-2) → APPROVE; verify PASS on `f150ada` (CI `36917200201`). D-208.
- **U-2c assembler** — `lane/saft-u2c` `cd179a7`; CI `37160672138` green. Review APPROVE-WITH-NITS → fixes → APPROVE; verify PASS on `cb783a3` (delta review-approved, CI-green). Gated; reaches the driver via U-2d (D-209).
- **U-2e serializer + file name** — `lane/saft-u2e` `640955b`; CI `37160672124` green. Review APPROVE-WITH-NITS → fixes → APPROVE; verify PASS on `cc38cd3` incl. **real gate A** (XSD v1.0.4 valid on a hand-built document) and v1.0.9 `validate_naming.py` on generated names. Gated; reaches the driver via U-2d (D-209).
- D-205 — U-2a in parallel with U-1's review. Gate findings carried into PLAN U-2c/U-2d (`ee2373b`).
- D-203 — unit branches are `lane/saft-<unit>` (git can't hold `lane/saft` and `lane/saft/u1`) (`b177289`).
- Merged `main` 0a0da3f (D-210) into `lane/saft` (`83fa54a`); union merge checked, nothing removed.

## READY TO MERGE
- **`saft-p4basics` (phase-4 unit 1, D-1010):** branch `lane/saft-p4basics` head **`9b5356a`**; planning record D-1010 on `lane/saft` @ `599db89`. Files: `src/export/mapping-defaults.ts`, `src/export/assemble.ts`, `src/export/production-master-data.ts` (comment), `tests/export/{contract,assemble,production-gaps,production-master-data}.test.ts`, `docs/SAFT-SUFFICIENCY.md`. No migration, no contract-version bump, no shared-file renumber. **Local-only mode, PG17-unproven** (R-4a/D-956: no CI; gates = review + verifier + local PGlite, all green as in *Now* 1). Review: code-reviewer APPROVE-WITH-NITS → nits fixed → diff-only CLOSED, no §1 tripwire. Verify: PASS (gate A on the real generated file; gate B unproven locally).
- **S-U-5: employee names in the SAF-T export (closes F-6)**. Branch `lane/saft-su5` head **`11ab8ef`** (pushed). Two commits on `main` `2187b95`: `6fb8732` (unit) and `11ab8ef` (review fixes). Planning record: PLAN §6.5 plus §6.5.6 SA-1…SA-7 on `lane/saft`; J-76 escalation screen (S-3: no stop, TEST-ONLY data).
  - **Files:**
    - new `src/export/employees.ts`, a narrow reader: `emp_id, first_name, sur_name, created_at WHERE company_id = $1`;
    - `production-master-data.ts`, `read.ts`, `types.ts` (comments);
    - `tests/export/production-employees.test.ts` (new);
    - `production-gaps`, `production-master-data` and `end-to-end-db-master` tests;
    - shared fixture `tests/core/finalise-fixture.ts`, where employee 1002 gets a fixed `created_at`;
    - `docs/CONTRACT.md` and `docs/SAFT-SUFFICIENCY.md`.
  - **CI: blocked by billing. Local PGlite green on `11ab8ef`; no real CI.** **PG17-unproven** (R-4a).
    - Coder: tsc 0, lint 0; `tests/export` 509 passed / 1 skipped (pre-existing); `tests/db` 201/6; `tests/core` 167/6.
    - Gate B executed in all four end-to-end files: 0 violations, no network.
  - **Review:** `agent-team:code-reviewer` APPROVE-WITH-FIXES, **no §1 finding**:
    - no PII in any log or error path;
    - the replaced guard spy is stricter (exactly one statement, four columns);
    - minimisation falsifier is real.

    A diff-only pass then marked findings 1, 2 and 5 CLOSED: fixed fixture date, SA-1…SA-7 references, and an SA-1 race test giving exactly F-6.
  - **Verify:** `agent-team:verifier` **PASS** on its own fresh-DB script (5 employees, 2 companies):
    - exactly 3 referenced employees exported, including the deactivated one;
    - names verbatim and escaped;
    - CEST entry instant `2026-04-01 00:00:30`;
    - the unreferenced and other-company employees are absent from the XML (grep 0);
    - no `employeeRole`, no F-6;
    - gates A and B clean;
    - the captured SQL is exactly the four-column, company-filtered SELECT.

    **Not proven:** PG17. The non-BMP 50-character boundary is covered by tests only, not by the verifier pass.
  - **⚠️ Contract (review finding 3):** the CONTRACT entry is "numbered at merge (1.16.0+)" and `CONTRACT_VERSION` stays `'1.15.0'`. **The driver must set the CONTRACT header and `src/contract/types.ts` `CONTRACT_VERSION` together at integration.**
  - **SAF-T effect:** production now emits employees, so F-6 closes. The remaining production gaps are `PAYMENT_PREDEFINED` (advisor) and `SOFTWARE_COMPANY_NAME` (the human).
  - **Onboarding gate (S-3):** see *For the driver*.

- **SP-1 leased-`nr` simulator spike (item 13 groundwork, D-232, D-318)**: branch `lane/saft-sp1` head **`a94b41a`** (pushed). Three commits on `main` `a122d3f`: `741d681` SP-1a, `9df7264` SP-1b, `a94b41a` review fixes. **Tests only**: `tests/offline/{lease-sim.ts, lease-sim.test.ts, lease-export.test.ts}`. No `src/`, migration, route or contract change.
  - The reuse/refill logic is simulator code only. It is not product behaviour, and the S-1 question B-saft-4 is still open.
  - **CI: blocked by billing — local PGlite green on `a94b41a`; no real CI.** **PG17-unproven** (R-4a).
    - Coder: tsc 0, lint 0, `tests/offline` 17/17.
    - Gate B executed on all four exports. The local venv is not hash-checked.
  - **Review:** `agent-team:code-reviewer` APPROVE-WITH-FIXES. A diff-only pass closed all 5 findings:
    - the D-319 finding is pinned exactly: one `SIGNATURE_NOT_VERIFIED` on register A, nr 9;
    - network and exit asserts added;
    - the AC-SP1.4 falsifier is real;
    - temp-dir housekeeping;
    - the 1200 simulator runs are memoized.
  - **Verify:** `agent-team:verifier` **PASS 5/5**, using its own 3-register scenario and harness.
    - Simulator: no duplicates, the used numbers are exactly 1..16, and the LWM never decreases.
    - Real `finaliseSale` → export: gates A and B clean.
    - **D-319 reproduced independently:** the nr≤12 cut gives `SIGNATURE_NOT_VERIFIED` on A's nr 12; the prefix cut nr≤11 is clean.
    - Date windows are refused `NR_NOT_CONTINUOUS`.
  - **Leftover:** three old `%TEMP%/saft-sp1-*` dirs (test-only XML) from pre-fix runs. The lead's delete was refused by permissions, so they are left for the human. The tests now clean up after themselves.
  - **Merge:** standalone, tests only. SP-2 (`lane/saft-sp2`) builds on this branch.

- **SP-2 offline signature-chain spike (item 13 groundwork, D-318)**: branch `lane/saft-sp2`, head **`a14d922`** (pushed). Built on SP-1 `a94b41a`: `fde5f58` is the spike, `a14d922` the review fixes. **Tests only:** `tests/offline/chain-offline.test.ts`. No `src/`, migration, route or contract change, and no B-saft-4 mitigation.
  - **CI is blocked by billing.** Local PGlite is green on `a14d922`; there is no real CI. **PG17-unproven** (R-4a). The file **skips loudly on the Postgres leg** because `freshTestDb` shares one DB there. Coder: `tests/offline` 30/30, tsc 0, lint 0, gate B executed.
  - **Review:** `agent-team:code-reviewer` APPROVE-WITH-FIXES. It confirmed D-320's core claim and corrected its preconditions (D-321). A diff-only pass then closed fixes 2–4: constraint names pinned, the two-writer fork falsifier added, and a comment fixed. That pass found the per-segment constraint (D-322).
  - **Verify:** `agent-team:verifier` **PASS 5/5**, using its own script with server and till DBs, real `finaliseSale`, and `replayEvents` as the sync.
    - An honest offline period keeps an intact chain, and gate B is clean.
    - A mid-chain deletion is detected by the walker, by export refusal, and by gate B `SIGNATURE_NOT_VERIFIED`. Replay itself accepts it.
    - Tail truncation plus refill is detected by nothing. A re-sent tail is refused by `journal_transaction_company_id_nr_key`, with row counts unchanged (5→5).
    - Two writers are refused by `journal_transaction_chain_segment_id_previous_signature_key`, with row counts unchanged.
    - D-320 and D-322 hold as written, amended by D-321.
  - **Merge:** carries SP-1. Merge SP-1 then SP-2, or SP-2 alone.

- **SP-3 replay over interleaved synced data (item 13 groundwork, D-318)**: branch `lane/saft-sp3` head **`68d4a4c`** (pushed). Built on SP-2 `a14d922`, with commits `969f178` (spike) and `68d4a4c` (review fixes). **Tests only:** `tests/offline/replay-interleaved.test.ts`. No `src/`, migration, route or contract change, and no lease/sync protocol.
  - **CI: blocked by billing. Local PGlite is green on `68d4a4c`, with no real CI. PG17 is unproven** (R-4a), and the file skips loudly on the PG leg. Coder: `tests/offline` 40/40, gate B executed; tsc 0, lint 0.
  - **Review:** `agent-team:code-reviewer` APPROVE-WITH-FIXES. It corrected the lead's D-323 overstatement (D-324). A diff-only pass then closed all 5 findings.
    - **Deferred low:** `journalState` omits `transaction_line.description` as a content column. Receipt bytes are compared, and they contain each line's description, so the risk is covered indirectly.
  - **Verify:** `agent-team:verifier` **PASS 5/5**, using its own scenario.
    - Synced servers, in two orders, and an all-online server give identical `projectionDump`, deep-equal Z-reports and byte-equal XML (52,214 B, nr 1–13).
    - Rebuild leaves both unchanged. The counter behaves as `GREATEST` during sync and `max+1` after a rebuild.
    - The D-324 hazard is reproduced with a lease number and no refill: sync accepts it, rebuild refuses it.
    - Gates A and B are clean.
    - **New finding D-325:** a rebuild resets the counter below outstanding leases.
  - **Merge:** carries SP-1 and SP-2. Merge them in order, or SP-3 alone.

- **SP-5 void closure (item 13 groundwork, D-326/D-328)**: branch `lane/saft-sp5` head **`ea6b8fe`** (pushed). Built on `lane/saft-sp3` `7da027c`, with `d65b30e` (spike) and `ea6b8fe` (review nits). **Tests only:** `tests/offline/void-closure.test.ts`. No `src/`, migration, route or contract change.
  - **Review:** APPROVE, with 2 nits fixed diff-only. **Verifier:** PASS, using its own probe and reading the rendered XML; gate B ran. **PG17-unproven** (R-4a).
  - **Shows:** voids close an unused range with no hole, v1.0.9 stays clean, and the Z-report counts the voids separately. Spec AC-SP5.4's "zero takings" means **the voids add zero takings**; B's day still takes 250,00 from its two sales.
  - **Depends on:** S5-5 (voided transactions exported) and S5-25 (void blocks acceptable). The void line is a TEST-ONLY placeholder.
  - **Residual, characterised:** the end state of a rewind (D-326) passes everything, and shows only in the Z-report.

- **SP-6 single-register offline across midnight (item 13 groundwork, D-326/D-329)**: branch `lane/saft-sp6` head **`1652ef6`** (pushed). Built on `lane/saft-sp3` `7da027c`, with `57e5a0f` (spike) and `1652ef6` (review nits). **Tests only:** `tests/offline/single-register-offline.test.ts`. No `src/`, migration, route or contract change.
  - **Review:** APPROVE-WITH-FIXES; 3 nits fixed, and the logging finding is D-329. **Verifier:** PASS, using its own probe. It checked that 00:00 local lands in D+1 in the database and in the XML, and gate B ran. **PG17-unproven**; the Postgres leg skips by design, and constraint order on PG17 is unproven.
  - **Shows:**
    - a clean export across midnight;
    - a late sync changes the server's Z-report for the earlier day;
    - **the server can still number a till-owned register** (verifier: a server `finaliseSale` took nr 11), so U-O2 is required;
    - the realistic two-writer refusal is the duplicate-`nr` key.
  - **SP-5 and SP-6 both build on SP-3** and are independent of each other. Integrate them after SP-3, in either order.

## For the driver
- **Onboarding gate (S-3, from S-U-5 J-76/SA-7):** before a real deployment registers real staff, staff names will flow into SAF-T exports. The S-3 check owed under D-196 must happen then, together with D-462 (GDPR erasure versus bogføringsloven retention of names in exported files, S-5). Proposed as a RUN.md / ROADMAP gate on going live. Nothing real flows today; tests use TEST-ONLY data only.
- **When CI returns (B-saft-3):** re-run CI on `main` and confirm on the Postgres leg as `pos_app`: `migration-saft-event-type` (0008 refusal + 23502), `end-to-end-catalogue-articles` (incl. D-312's removal option), and gate B on all three files. Until then S-U-6-on-`main` is PG17-unproven, not passed.
- **At S-U-A's integration:** `CLAUDE.md` *Current state* still says "Contract **v1.9.0**, migrations through `0005`" — becomes 1.10.0 / `0006` (or the renumbered file). Review nit 3.
- **Phase 2 — S-U-A (when READY) integrates alone:** migration `0006_saft_master_data` (renumber if catalogue takes 0006 first; renumber sites in PLAN §6.1.5) and a **contract bump to 1.10.0** — `company` is a CONTRACT §3 table, and `SaftMasterData.company.taxRegistrationCountry` becomes optional (J-22) and `productionMasterData` takes the export window (J-26). Both are contract widenings.
- **Proposed ROADMAP/RUN entry (J-15, reviewer condition):** "SAF-T: a `nr`-continuity refusal (whole-CVR, v1.0.9 `variables_value_test.py:233-291`) must land before item 13 (offline tills) or before any non-default export scope is exposed."
- **Proposed ROADMAP item-16 row update (phase 2, supersedes the earlier proposal):** writer built and gated (U-1, U-1b, U-2a…U-2e); master data (S-U-A, `0006`), articles (A-U-1, via `listArticles`) and `saft_event_type` NOT NULL (S-U-6) built. **Still no real SAF-T file in production** — remaining gaps: F-6 employees (S-U-5, blocked on item 5), `PAYMENT_PREDEFINED` (advisor, D-304), `SOFTWARE_COMPANY_NAME` (the human); advisor questions S5-1…S5-10; real OCES3 certificate unproven (S-2). S-U-4 dropped (D-301).
- **Not this lane's to build (S-4):** `exportSaft` returns the XML string; writing it atomically to disk and **sending it anywhere** belongs to whichever unit adds a CLI/route — delivery to the authority is outward-facing and stops for the human.
- ~~Decision IDs for J-1…J-15~~ — **resolved:** range D-300…D-349 reserved; D-300 adopts them.
- **Cross-lane hazard (J-10):** on this Windows machine `git worktree remove` deletes *through* a `node_modules` junction. Subagents in this lane had junctioned into `lane-o4` and `lane-catalogue` `node_modules` (to save RAM/disk); I unlinked both safely, nothing in those lanes was lost. Suggest a LANES rule: never junction into another lane's worktree; `cmd /c rmdir <junction>` before any `git worktree remove`.
- **Judgement calls pending a D-id** (logged here until the range is extended): (J-1) U-2b's reader throws on a non-intact chain rather than exporting — fail-closed; named refusal deferred. (J-2) U-2d wraps the reader in one REPEATABLE READ read-only transaction. (J-4) `PAYMENT_PREDEFINED` is a standing production gap until a schema/mapping unit supplies payment codes; U-2d's e2e fixture sets them on test rows only. (J-5) U-2b reader choices accepted: VAT first-use counts training + voided transactions over all history; events ordered by `event_id` (never timestamp); a tax rule with no `rateBasisPoints` throws. (J-6) Consequence of J-1: the chain walk covers all history, so one pre-window defect blocks every future export of that register until repaired — fail-closed is still right; noted for U-2d and the driver. (J-7) U-2e serializer throws `TypeError` on non-XSD-form values (no matching refusal code, contract not widened) and refuses negative qnt / non-DKK-EUR currency itself; the sample's stale `xsi:schemaLocation` is dropped. (J-8) U-2c accepted calls: gap owners F-7→advisor, PAYMENT_PREDEFINED/BASIC_DESC→saft-schema, NULL `saft_event_type`→S5_MAPPING/saft-schema; any line without `artID` = gap CAT; report events recognised by pointer name; a location without a register is dropped; an empty window is refused EMPTY_ELEMENT (forced: `header/curCode`, articles, employees, periods are mandatory); `taxRegIdent` omitted (minOccurs 0; a Danish VAT no. is not always the CVR). (J-9) U-2e accepted calls (extends J-7): `saftFileName` throws `RangeError`; decimal `totalDigits` overflow → LENGTH_EXCEEDED; `
` escaped as `&#13;`. (J-10) **Process incident, fixed:** `git worktree remove` on a verify worktree whose `node_modules` was a junction deleted through the junction and emptied `saft-u2a/node_modules` (restored with `npm ci`). Two verify worktrees had junctioned into `lane-o4` and `lane-catalogue`; both links were removed with `cmd rmdir` (link only) before worktree removal — those lanes' `node_modules` verified intact (55 entries). Rule from now: verifiers never junction into another lane's worktree, and the lane lead unlinks any junction before `git worktree remove`. (J-11) U-2c F1 consequence: with `scope.includeTraining`/`includeVoided` = false, any filtered sale whose `sale.finalised` event is in the window refuses the whole export (`DANGLING_POINTER`) — fail-closed; default scope (both true, D-194/S5-5) is unaffected. Add to the S5-5 advisor question. (J-12) U-1b: `pip --require-hashes` adopted (22 wheel-only pins for cp312 manylinux x86_64, `--only-binary=:all:`, Python 3.12 via setup-python). The authority's `requirements.txt` omits `typing-extensions` (needed by pyOpenSSL 25.0.0 on Python < 3.13); the lock pins `typing-extensions==4.16.0` — the version CI resolved unpinned in proven run `36916964347` — declared in `V109_LOCK_EXTRAS`; the drift check is zip pins (minus win32) + declared extras, not strict equality. (J-13) **U-2d verify FAIL round 1 (R-8 1/3):** a card tender (12002) without `digitalPaymentRef` produced an XSD-valid file that v1.0.9 rejects (`ELEMENT_NOT_FOUND_WHEN_EXPECTED paymentType`; `paymentRefID` mandatory-if-available for 12002/12003/12011, `variables_value_test.py:252`). Decided: new gap code `PAYMENT_REF` (owner `item-10`) — a **contract widening of `SaftGapCode`** — with the code set `PAYMENT_REF_REQUIRED_CODES` fenced in `mapping-defaults.ts` (AC-16.7); plus a sweep of every v1.0.9 conditional-mandatory rule. (J-14) U-2d v1.0.9 conditional-mandatory sweep → further contract widenings: gap `QNT_MISSING` (owner `catalogue`; NULL `ctLine/qnt` under v1.0.9's trans-code set, `variables_value_test.py:448-456` — never default 1); gap `NO_PAYMENT` (owner `advisor`; zero-payment transaction under `:468-471` — inventing a 0.00 tender would be fabrication; added to the S-5 list); refusal `DUPLICATE_PAYMENT_REF` (O-7, `validate_value_test.py:493-507`); code sets fenced in `mapping-defaults.ts`; `EVENT_REPORT_REQUIRED_EVENT_CODES` (13008/13009) added. (J-15) **Residue, not gapped:** v1.0.9 checks `nr` continuity **across the whole file (the CVR)** — it sorts every unique `nr` and requires +1 steps (`variables_value_test.py:233-291`), not per register; a hole can still reach the file when (a) scope `includeTraining`/`includeVoided` = false (non-default, S5-5/S5-8), or (b) a date window cuts a non-monotonic nr/date order from an offline till (item 13, M3). Default scope + online tills are proven clean. A continuity refusal is a candidate unit before item 13 or before any non-default scope is exposed. Also: `ctLine/cashTransLineDescr` (optional) is derivable from nullable `transaction_line.description` — not emitted; a candidate enhancement. (J-3) Stale test lock (held ~10 h by a stalled U-2e coder) cleared by the lane lead; lock now taken/released per command with a 300 s vitest cap.
- **D-209:** U-2b/U-2c/U-2e will not appear as separate READY entries; they reach you via U-2d's branch.
- **O-20 is broader than recorded.** v1.0.9's value check matches `lineType`, `paymentType`,
  `eventType` and `raiseType` against `basics` too, not just `transType`, and looks a row up by
  `basicID` alone. Proposed ROADMAP item-16 / RUN wording: "every code reference (trans/line/payment/
  event/raise type) must point at a `basics` row; `basicID` unique across types."
- **A fourth pointer-vs-code trap for CLAUDE.md:** `ctLine/vat/vatCode` points at a `vatCodeDetail`
  row; `standardVatCode` holds the code (25 % → `1`, 0 % → `0`). Skattestyrelsen's own sample export
  writes `25` — never copy values from the sample.
- **Shared files this lane will touch** (R-2): root `package.json` + lockfile (`xmllint-wasm` dev
  dependency, U-1); `.github/workflows/ci.yml` (gate A + gate B steps, U-1);
  `tests/compliance/saft-sufficiency.test.ts` (guard narrowed to `src/export/**`, U-2a, D-193);
  `docs/CONTRACT.md` + `CONTRACT_VERSION` (export section, numbered at merge time).
- **Schema units are queued** behind `catalogue`'s first migration (PLAN §6, D-197): S-U-1 address/
  country/fiscal year, S-U-2 periods, S-U-3 `saft_basic`, S-U-4 `vat_code` (only if catalogue has
  none), S-U-5 employee names (needs item 5), S-U-6 `saft_event_type` NOT NULL; then A-U-1, the
  catalogue article adapter. Tell this lane when catalogue's migration lands.
- **Item 16 will close as "done except named external gaps"** until item 5 (employees), `catalogue`
  (articles) and the human's supplier name land. The XSD requires ≥1 employee and ≥1 article.

## BLOCKED — needs human
### B-saft-5 · S-1/S-2 — which certificate is a till trusted to sign its offline sales with? (needed before U-O1b, not before U-O1a)
**What we want to do:** when a till syncs its offline sales, the server checks that every sale is signed with a certificate the server trusts **for that register**. Then a forged chain is refused at the door.
**Why it's yours:** today the check uses the certificate stored on each row by whoever wrote the row (`dev-key-driver.ts:122-133`). A tampered till could sign invented sales with a certificate it made itself, and the check would pass. Choosing what the server trusts is key custody and authentication: S-2/S-1.
**What we are NOT doing:** building U-O1b, or choosing a certificate source. U-O1a (order, numbering and correction rules, no signatures) goes ahead, because it adds checks and no trust.
**If we choose wrong:** too loose, and a forged offline chain is accepted as genuine. Too strict, or tied to a source we can't operate, and honest tills can't sync.
**The real alternatives:**
- **(A) Per-register pinning.** When a till is set up, its certificate is registered on the server, by an owner action under item 5's authority. Sync accepts only that certificate, or a successor a pinned one signed.
- **(B) Company certificate.** All tills sign with one company OCES3/VOCES certificate. The server trusts only that one. Every till then holds the company key, so the key-on-till question (S-2, item 9) gets bigger.
- **(C) Issuer trust.** Any certificate from a trusted issuer (e.g. the OCES3 CA) whose subject names the company. Simpler to run, but any certificate the company holds would be accepted for any register.
**Recommendation:** **(A)**. It ties each chain to one known device, and revoking one till doesn't touch the others. It does depend on item 5's owner authority for the registration step.
**On yes (A):** U-O1b is designed with a per-register trusted-certificate record, and the record's write path is gated by item 5. **On (B) or (C):** U-O1b checks against that trust root instead. **On later:** U-O1a ships alone, and U-O1b waits.
**Kept moving meanwhile:** U-O1a, and the U-O2 planning.

### B-saft-4 · S-1 — may an offline till hand unused receipt numbers back for reuse? — **ANSWERED 2026-10-11 (D-326; driver D-235)**
**The human's answer: (b) + (c).** No offline number reuse; at sync a till burns its unused numbers as signed voids in its own chain; single-register offline ships first. If the advisor rejects void blocks (S5-25), it comes back to the human. Residual risk (D-326): a till holding its own key can still rewrite its unsynced chain (e.g. a void where a sale was) — the D-186 limit, now visible as a void block. The original question follows for the record.
**What we want to do:** let a till that works offline take a block of receipt numbers in advance, while it is online. Every sale in a company must carry the next number in one unbroken series, so the till pre-books a range, e.g. 1001–1100. When it reconnects, any numbers it didn't use (say 1061–1100) go back to the server and are given to the next till first. That keeps the company's series free of holes, which Skattestyrelsen's checker requires.
**Why it's a security question:** a returned number is trusted to have never been used. A dishonest operator, or a tampered till, could ring up sales 1061–1080 offline, delete them before syncing, and report "unused from 1061". The numbers would be reissued and the series would look perfect. The deleted sales leave no hole, and Skattestyrelsen's checker would not notice: it catches a sale removed from the *middle* of a till's signature chain, but not a *shortened end* (RA-1).
**What we are NOT doing:** building any of it. Right now we only build a simulator in tests (spike SP-1) that proves the numbering arithmetic works. No real till behaviour, no schema, no sync.
**If we choose wrong:** skimming offline cash sales becomes undetectable. That is the exact fraud the Danish cash-register rules exist to stop, and our system would be the tool for it.
**The real alternatives:**
- **(a) Reuse, with guards.** The till must sign a "return statement" that ties the returned range to its last signature and its sale count. The server only reissues numbers its own records show were leased. Z-report totals are cross-checked. This keeps the series tidy, but the trust rests on the till's key.
- **(b) No reuse.** At sync, the till uses up its unused numbers as signed void transactions in its own chain. Nothing is ever returned, so no returned number has to be trusted. The cost is a block of void receipts, and the advisor must confirm that's acceptable (S5-25).
- **(c) Single-register shops only, for now.** The till owns the whole counter, so no lease is needed. Multi-register offline waits.
**New evidence (spike SP-1, D-319):** reuse also breaks exporting a period by receipt number. When a reused number lands later in a till's chain, cutting the export at a number drops the middle of that chain. Skattestyrelsen's checker then reports a signature failure. Option (a) would therefore need extra machinery for period exports; (b) and (c) keep each till's numbers in order and pass.
**Stronger evidence (spike SP-2, D-320):** we tested the fraud end to end. A till hid its last offline sales and reported their numbers as unused, and the numbers were reused. **Nothing in the system detects it today**: not our checks, not our export, not Skattestyrelsen's checker. Option (a) is only safe if all three guards are built new. Option (b) needs none of them.
**Precisely (D-321):** the tail goes undetected when the till deliberately rewinds its own signature chain (it can, because it holds its own signing key), **or when the server signs that register's later sales** — in the spike, the register's next online sale was signed by the server onto the server's tip. **Only under J-66** (one writer per register, the till signs its own chain) would an honest till that merely held sales back be caught at its next sync, as an orphan. So any guard under (a) has to tie what the till *reports* to what it *signed*.
**Recommendation:** (b), with (c) as the first shipped step. No returned number ever needs to be trusted. If the advisor rejects void blocks (S5-25), fall back to (a) with all three guards.
**On yes (b + c):** the lease/sync build units are designed with tail-voiding and start after spikes SP-1…SP-3. **On (a):** we design the signed return statement and the server lease ledger first. **On no / later:** spikes continue; no lease/sync build unit starts.
**Kept moving meanwhile:** spike SP-1 (simulator, tests only), and spikes SP-2 and SP-3 after it.

### B-saft-3 · S-3 — GitHub Actions won't start: account billing
**What happened:** CI run `37983008870` (`lane/saft-su6` @ `3860458`, 2026-10-09 19:50Z) never started. GitHub's annotation: *"The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings."*
**Why it's yours:** it is money on your GitHub account (payment method or Actions spending limit) — S-3. The team does not touch billing or settings.
**What it blocks:** every CI run — this lane's, the other lanes', and the driver's `integrate/*` runs. No unit can be proven on Postgres (CI is the only Postgres) and `main` cannot move under R-5 until CI runs again.
**What we are NOT doing:** no workaround (no self-hosted runner, no skipping CI, no treating a local PGlite run as proof).
**If it stays:** delivery stops at "READY, proven up to the last green run". S-U-6 is READY on `d020921`, which went green before the block.
**Recommendation:** fix the payment method or raise the Actions spending limit under Settings → Billing & plans, then tell the driver; re-run `37983008870` (or push again) to prove `3860458`.
**Kept moving meanwhile:** nothing else in this lane needs CI — the lane is at its phase-2 exit.
**Also noted (no action):** GitHub announces `ubuntu-latest` moves to Ubuntu 26 from 2026-10-19 — gate B's venv pins Python 3.12 wheels (cp312 manylinux), so the first CI run after that date should be watched.

None of these stops a unit. The writer takes the answers as injected inputs, and builds on.

### B-saft-1 · S-5 — which SAF-T codes our transactions and events map to (bundle with U15 for the Danish advisor)
**What we want to do:** stamp each exported transaction and event with a Danish SAF-T code
(e.g. a sale = `11001` "cash sale", a refund/cancellation = `11009` "correction", a finalised sale
= event `13012`, a void = `13028`, training sale = `13017`, everything else = `13999` "other"). This
is what Skattestyrelsen's reader uses to understand the file.
**Why it's yours:** picking the wrong code misdescribes our customers' bookkeeping to the authority —
a legal reading with liability (S-5), not an implementation detail.
**What we are NOT doing:** we are not hard-wiring any code. They live in one table
(`src/export/mapping-defaults.ts`) marked `pendingAdvisor`, and no real export exists yet (item 16
gates any real export).
**If wrong:** a real export would carry wrong codes; the fix is editing that one table, no data
migration.
**Alternative:** leave codes blank until advised — impossible, the XSD makes them mandatory, so we
could not prove the file validates at all.
**Recommendation:** keep our defaults (PLAN §4.3) and put these questions to the advisor with U15:
S5-1 (sale→11001; corrections→11009 vs 11013/11006), S5-2 (event mapping; a clock adjustment has no
code), S5-3 (may events with no operator use a "system" employee? default: no — they are reported as
gaps), S5-4 (is v1.5.3 or v2.0 of the technical description in force — D-112), S5-5 (one export =
whole CVR incl. training and voided sales?), S5-6 (`standardVatCode` `0` covers both exempt and
zero-rated — acceptable?), S5-7 (does a zero-total sale need a `payment` element? today gap `NO_PAYMENT`, J-14), S5-8 (with training/voided excluded, a filtered sale's finalised event blocks the export — J-11). S5-9 (phase 2, J-21: re-exporting an old window shows the company/location address that is current *today*, not the one valid then — acceptable, or must address history be kept?). S5-10 (phase 2, D-309: an article's `artDesc` is its *current* catalogue description, not the name at sale time — acceptable? Since catalogue U-C7/D-379 a removal option exports as `'Uden <name>'`, the same text as the receipt — D-312). **Phase 3 — Z-report (item 7 groundwork, D-314; content flagged provisional until answered):**
- S5-11: Does a Z's "receipts issued" count (`reportReceiptNum`) include return and correction receipts? Is a full cancellation (storno) a return, a void, or a correction? Under § 64 nr. 5, does the transaction count include corrections (D-110)?
- S5-12: Are payment and VAT totals gross sales or net of returns? Which figure is "gross revenue excluding returns"?
- S5-13: Is our `void_transaction` the authority's "non-completed cash sale"? How does a voided correction count? Does training win over void when a row is both?
- S5-14: Does a Z cover the calendar day, or the period since the previous Z for a register trading past midnight?

Employee data in the export (S-U-5, PLAN §6.5):
- S5-26: names have no history, so re-exporting an old period shows today's name. Is that acceptable? Also: is the SAF-T employee `dateOfEntry` the hire date, or the date the person was registered in this POS? D-450 chose registration; this is an open reading. A consequence: an employee's registration can postdate their own attributed sales. The sale check (D-458 I-5) does not compare `created_at` with the till-supplied `occurredAt`, so a skewed or queued till clock can produce this. Skattestyrelsen's checker accepts it.

Drawer sessions (item 7, U-D1s; linked to S5-38) — *integrator, 2026-11-01, merge-queue row 47:* drawer session open/close
(`drawer.opened` / `drawer.closed`) — SAF-T 13005/13006 or 13999 (D-630/D-840 default: 13999, each on its own `basics` row).

Offline numbering (item 13, D-318, `.planning/offline-numbering/`):
- S5-17: may the `nr` series run out of time order across registers?
- S5-18: is a leased but unused range a gap?
- S5-19: may an export period be bounded by `nr` rather than by date?
- S5-20: may a register number in its own series?
- S5-21: may a series restart daily?
- S5-22: may a sale taken offline be finalised (numbered and signed) at sync?
- S5-23: whose certificate must an offline till sign with?
- S5-24: is D-186's detection-only control enough while a till holds the record?
- S5-25: may a till close a lease by consuming its unused numbers as signed void transactions?

Bookkeeper export (D-317):
- S5-15: does a bookkeeper export move the U15 / § 19 reading? Default: no.
- S5-16: is a day summary an acceptable voucher (bilag), or must it carry a Z number or first/last `nr`? Default: company, register and date only.

Phase 3 SAF-T: if a period export is refused because a date window cut between two registers near midnight (D-313), is choosing period boundaries by `nr` acceptable? That is item 13's question, noted here only.
**On yes:** nothing changes until the advisor answers; then we edit the table. **On no:** tell us
which reading to use instead.
**Kept moving meanwhile:** harness and writer build against the injected table.

### B-saft-2 · Value needed — the supplier's legal company name (`softwareCompanyName`)
**What we want:** the exact legal name of the company supplying this POS software, for the export
header's mandatory `softwareCompanyName`.
**Why it's yours:** it is a fact about your business that isn't in the repo; we will not invent it.
**If absent:** every export reports a named gap `SOFTWARE_COMPANY_NAME` instead of producing a file.
Tests use a clearly marked TEST-ONLY fixture name.
**Recommendation:** supply it whenever convenient; it is not blocking any unit.

### Standing (no action now)
- **S-2:** a real OCES3 VOCES certificate path stays yours. This lane only uses the dev certificate.
- **S-3:** staff first/last names become personal data in the export. A check is due before S-U-5
  carries real staff data (after item 5).
