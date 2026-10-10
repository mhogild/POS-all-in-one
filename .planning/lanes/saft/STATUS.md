# STATUS — lane `saft`

## Now
**Phase 3 units 1–3 merged (2026-10-10): `main` `c5054a5`, contract 1.12.0, D-228. PG17-unproven until CI returns (R-4a).** `lane/saft` fast-forwarded to `c5054a5`. Unit worktrees removed after a junction check found none.
- **D-230 (driver, human direction: keep lanes developing). Next units, in order:**
  - **P3-4 deferred nits**: merged (`81f9eba`, 1.13.0).
  - **Z-2 bookkeeper day-summary export core** (string only; writing or sending it is S-4) and **Z-3 range variant**: SPEC/PLAN addendum `255333a` (J-56…J-62, S5-15/16). Review READY-WITH-AMENDMENTS led to §10.10 ZB-1…ZB-10, which includes the 184-day cap; D-317 records the format (`accc4af`). **Z-2 READY** (`4dddf1c`, see below). **Z-3 READY** (`45585d2`, see below). Every D-230 unit is now READY or merged. The driver is integrating Z-2 and Z-3 as contract 1.14.0.
- **D-232 (driver, keep developing):**
  - **P3-5 Z-3 nits** (`lane/saft-p35`, built on `lane/saft-z3` `45585d2`; it merges `main` once Z-3 lands). It moves `ZReportError` to `errors.ts` and adds a quoting-regression test. **Coder building.**
  - **O-1 item 13 groundwork: offline numbering and signing.** RESEARCH and PLAN are being written in `.planning/offline-numbering/`. They end in spike units, and spike 1 is built after one review. Covers U7, D-186 and O-4's PGlite-till question; S-5 readings go to the advisor list (S5-17 onward).
  - **S-U-5** jumps the queue as soon as `staff`'s employee schema is on `main`.
  - Still deferred: Z-2's token-ban widening (`eval`, `Function(`, `globalThis[...]`).
  - **S-U-5 (employee names):** picked up the moment `staff`'s employee schema is on `main` (the driver will say).
- **SAF-T state, honestly:** the writer produces a gate-A/B-valid file **only with TEST-ONLY fixtures**. In production it still returns named gaps:
  - F-6 employees (S-U-5, item 5);
  - `PAYMENT_PREDEFINED` (advisor, D-304);
  - `SOFTWARE_COMPANY_NAME` (the human).

  It now also refuses any `nr` hole (`NR_NOT_CONTINUOUS`). It is not GA-ready.
- **Z-report core:** in-process and provisional until S5-11…S5-14 are answered. No UI and no file format (item 7 proper).
- **Decisions:** D-300…D-316. The next free ID is D-317; the range ends at D-349.

## Done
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
- **Z-2 bookkeeper day-summary export core (item 7 groundwork, D-230)**: branch `lane/saft-z2`, head **`4dddf1c`**, pushed.
  - **Branch contents:** `0fc307f` build, `e7902f2` review fixes, `4dddf1c` merge of `main` `81f9eba`. The only conflict was CONTRACT, resolved by the lead and reviewed.
  - **Planning record (on `lane/saft`):** PLAN §10 + §10.10 ZB-1…ZB-10, D-317. **Format:** `;`-separated CSV, decimal comma, BOM, CRLF, 11 columns, typed rows. Returns a string only; writing or sending it is S-4.
  - **Files:**
    - `src/reports/z-summary.ts` (`formatZDaySummary`, `Z_SUMMARY_FORMAT`, `Z_SUMMARY_COLUMNS`)
    - `index.ts`
    - `z-report.ts` (error code `unsupported-content-version`)
    - `tests/reports/{z-day-summary,reports-boundary}.test.ts`
    - CONTRACT entry "(1.14.0+)"
  - **CI: blocked by billing. Local PGlite is green on `4dddf1c`; there is no real CI on this head.** **PG17-unproven** (R-4a). Post-merge results: tsc 0, lint 0; `tests/reports/*` + `catalogue/import-boundary` **73/73**.
  - **Review:** `agent-team:code-reviewer` returned APPROVE-WITH-FIXES. A diff-only pass then closed findings 1–4: the dynamic-import hole in the boundary checker, the BOM escape, renderer edge cases, and multi-currency order.
    - Deferred nit: widen the token ban to `eval`, `Function(` and `globalThis[...]`.
    - The merge resolution got its own diff-only pass: **OK**.
  - **Verify:** `agent-team:verifier` **PASS 8/8** on `e7902f2`, run against a real PGlite DB through `finaliseSale`/`recordCorrection`.
    - Python `csv` (`;`, `utf-8-sig`) reads 24 rows × 11 cells. CRLF throughout and the BOM are present.
    - Hand check: NET VAT = TOTAL NET = tender NET = 237,50.
    - Output is byte-identical across runs; unsupported versions are refused; no fs/net imports.
    - **After the `main` merge:** the merge changed `z-report.ts`, which Z-2 calls (D-227), so the affected step 6, the version refusal, was re-run on `4dddf1c`: **OK**. No other module Z-2 calls changed.
  - **Not proven:** PG17; real bookkeeper usability (KR2.3); real Excel rendering. Excel will likely show `business_date` as `01-06-2026`, a harmless display change added to the ZB-6 usability assumptions.
  - **Contract:** new public API plus one error code → **1.14.0+, numbered at merge**.
  - **Merge:** Z-3 (`lane/saft-z3`) builds on this branch. Merge Z-2 first, or both together.

- **Z-3 range variant (item 7 groundwork, D-230)** — branch `lane/saft-z3` head **`45585d2`** (pushed). It is built **on `lane/saft-z2` `4dddf1c`**, so it carries Z-2 and `main` `81f9eba`. Over Z-2 it adds the Z-3 feature, a merge of the earlier Z-2 head, the CONTRACT label "(1.14.0+)", a merge of Z-2 `4dddf1c`, and the review fixes.
  - **Planning record:** PLAN §10 + ZB-1/ZB-8, D-317, and SPEC fix `e26931b` (184-day cap).
  - **Files:**
    - `src/reports/z-range.ts`: `computeZReportRange` and the range formatter.
    - `src/reports/dates.ts`: internal; validators moved verbatim, with the field named in the message.
    - `z-report.ts`: error code `invalid-date-range`.
    - `index.ts`, `tests/reports/z-range.test.ts`, and a CONTRACT entry "(1.14.0+)".
  - **CI: blocked by billing — local PGlite green on `45585d2`; no real CI.** **PG17-unproven** (R-4a). Coder: tsc 0, lint 0, `tests/reports/*` + import-boundary **90/90**; no literal BOM left in any file.
  - **Review:** `agent-team:code-reviewer` APPROVE-WITH-FIXES. A diff-only pass then marked findings 1–3 CLOSED (SPEC cap, field name in the date error, BOM escape).
    - Deferred: move `ZReportError` to `errors.ts` (the import cycle is harmless under ESM, per the reviewer); add a quoting-regression test for a later day.
  - **Verify:** `agent-team:verifier` **PASS 6/6** on `45585d2`, with real sales through `finaliseSale`/`recordCorrection`.
    - A range over the 2026-10-25 DST end keeps the empty day.
    - The range body is byte-equal to the joined per-day `formatZDaySummary` bodies. A 1-day range equals the day summary.
    - 00:30 local sales either side of the DST change land on the right business date.
    - Every refusal runs 0 queries and names its field.
    - **184 days are accepted in 2134 ms** (184 snapshots, crossing February and the DST start).
    - A tampered day refuses the whole range with no partial result. `needs-a-root-driver` comes through unwrapped.
  - **Not proven:** PG17; bookkeeper usability (KR2.3).
  - **Contract:** new public API + one error code → **1.14.0+, numbered at merge** (with Z-2, or the next minor).
  - **Merge:** merging Z-3 brings Z-2 with it. Merge Z-2 then Z-3, or Z-3 alone.

## For the driver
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
