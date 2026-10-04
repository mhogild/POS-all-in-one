# STATUS — lane `saft`

## Now
**Brief exit reached — lane `saft` stopping.** RESEARCH + PLAN written and reviewed; harness (U-1) and export stub (U-2a)
merged to `main`; **U-1b** and **U-2d** (the whole schema-free writer) READY TO MERGE below; schema units S-U-1…S-U-6 and
A-U-1 planned (PLAN §6) and **queued behind `catalogue`'s first migration** (LANES §5) and item 5. Restart this lane for
them when the driver says `catalogue`'s migration has landed.

## Done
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
- **U-1b · v1.0.9 CI venv supply-chain hardening** (driver follow-up from batch-2 integration review)
  - Unit branch **`lane/saft-u1b`**, head **`5d25fb8`** (contains `main` e60a3da). **Integrates alone** — touches `.github/workflows/ci.yml` (gate-B step only) + new `tests/export/support/v109-requirements.lock`.
  - Planning head: **`lane/saft`** at the commit carrying this line (J-12 = the lock decision).
  - CI **`37193139077`** on `5d25fb8`: success, both legs; log shows `ufst-xml-validation-v109.zip: OK`, `--require-hashes --no-deps --only-binary=:all:`, `pip check` clean, gate B EXECUTED `networkAttempts=[]` on PGlite and Postgres 17 (`pos_app`).
  - Review: **APPROVE** (round 2, after nits: escaped-dot exact match, non-`name==version` requirement lines fail the step, header wording).
  - Verify: **PASS** on `41823f4` — independent negative proofs on scratch copies (1-byte zip change, missing/duplicate SHA256SUMS line, lock drift all rc=1 before unzip; one wrong hash refused by pip against PyPI; real lock: 23/23 wheels match). Delta `41823f4..5d25fb8` is the nit round: review-approved, CI-green, coder re-ran all negative cases + `foo>=1.0`; not re-smoke-tested by the verifier.
  - No migration, no contract bump, no `package.json` change. Only new download origin: none (PyPI as before).
- **U-2d · SAF-T writer, end to end (`exportSaft`)** — the one READY entry for the writer (D-209): carries U-2b reader, U-2c assembler, U-2e serializer + file name, and U-2d integration.
  - Unit branch **`lane/saft-u2d`**, head **`d0e34d0`** (contains `main` e60a3da). Touches only `src/export/**`, `tests/export/**` and `docs/CONTRACT.md` (one paragraph naming `exportSaft` as a public entry, **no version bump** — number at merge if your rules want one, R-2). No migration, no `package.json`/CI change.
  - Planning head: **`lane/saft`** at the commit carrying this line (PLAN §U-2b…U-2e, D-208, D-209, J-1…J-15).
  - CI **`37193910452`** on `d0e34d0`: success, both legs. **Gate A** (XSD v1.0.4) valid and **gate B** (Skattestyrelsen v1.0.9) EXECUTED with **0 violations**, `networkAttempts=[]`, on **our generated file** from real signed journal data (6 transactions: cash, card with reference, two-tender sale, partial refund, full cancellation) on PGlite and Postgres 17 (`pos_app`). Z-report positive control fails gate B as required.
  - Review: **APPROVE** (round 2). Sub-units: U-2b APPROVE (r3), U-2c APPROVE (r2), U-2e APPROVE (r2); lane-lead merge resolutions `588298f`/`e19c97b` reviewed (stub list only).
  - Verify: **PASS** (round 2 of 3, R-8) on `d0e34d0` — verifier's own scenario (2 registers, codes 12001/12002/12003/12011 with references, full cancellation): gate A valid, gate B 0 violations; card w/o reference → gap `PAYMENT_REF`, no XML; NULL qnt → `QNT_MISSING`; shared reference → refusal `DUPLICATE_PAYMENT_REF`; tampered journal → no XML; UTF-8 without BOM. Round 1 FAILED (card w/o reference produced a v1.0.9-failing file) → J-13/J-14.
  - **Contract widening for you to note:** `SaftGapCode` += `PAYMENT_REF`, `QNT_MISSING`, `NO_PAYMENT`; `SaftRefusalRule` += `DUPLICATE_PAYMENT_REF` (J-13/J-14).
  - **What it is not:** production returns **named gaps only** (no XML) until the schema units (PLAN §6), item 5 (employees), `catalogue` (articles) and the human's supplier name land. Dev certificate only (S-2). The S-5 code mapping is `pendingAdvisor`. Not a real export, not GA-ready.
  - Unproven: new gap/refusal cases on Postgres beyond CI's own tests (verifier ran PGlite); real OCES3 certificate; reader re-verifying all history per export at scale.

## For the driver
- **Proposed ROADMAP/RUN entry (J-15, reviewer condition):** "SAF-T: a `nr`-continuity refusal (whole-CVR, v1.0.9 `variables_value_test.py:233-291`) must land before item 13 (offline tills) or before any non-default export scope is exposed."
- **Proposed ROADMAP item-16 row update:** writer built and gated (U-1, U-1b, U-2a…U-2e); remaining = PLAN §6 schema units S-U-1…S-U-6 + A-U-1, queued behind `catalogue`'s first migration and item 5; S-5 questions S5-1…S5-8 with the advisor; supplier legal name from the human.
- **Not this lane's to build (S-4):** `exportSaft` returns the XML string; writing it atomically to disk and **sending it anywhere** belongs to whichever unit adds a CLI/route — delivery to the authority is outward-facing and stops for the human.
- **Decision IDs:** J-1…J-13 in this file are judgement calls waiting for D-ids (range D-190…D-209 exhausted) — please number them at merge or reserve a block.
- **Cross-lane hazard (J-10):** on this Windows machine `git worktree remove` deletes *through* a `node_modules` junction. Subagents in this lane had junctioned into `lane-o4` and `lane-catalogue` `node_modules` (to save RAM/disk); I unlinked both safely, nothing in those lanes was lost. Suggest a LANES rule: never junction into another lane's worktree; `cmd /c rmdir <junction>` before any `git worktree remove`.
- **Decision-ID range exhausted** (D-209 used). Please reserve lane `saft` a further block (e.g. D-230…D-249) — until then this lane logs nothing new and notes judgement calls here.
- **Judgement calls pending a D-id** (logged here until the range is extended): (J-1) U-2b's reader throws on a non-intact chain rather than exporting — fail-closed; named refusal deferred. (J-2) U-2d wraps the reader in one REPEATABLE READ read-only transaction. (J-4) `PAYMENT_PREDEFINED` is a standing production gap until a schema/mapping unit supplies payment codes; U-2d's e2e fixture sets them on test rows only. (J-5) U-2b reader choices accepted: VAT first-use counts training + voided transactions over all history; events ordered by `event_id` (never timestamp); a tax rule with no `rateBasisPoints` throws. (J-6) Consequence of J-1: the chain walk covers all history, so one pre-window defect blocks every future export of that register until repaired — fail-closed is still right; noted for U-2d and the driver. (J-7) U-2e serializer throws `TypeError` on non-XSD-form values (no matching refusal code, contract not widened) and refuses negative qnt / non-DKK-EUR currency itself; the sample's stale `xsi:schemaLocation` is dropped. (J-8) U-2c accepted calls: gap owners F-7→advisor, PAYMENT_PREDEFINED/BASIC_DESC→saft-schema, NULL `saft_event_type`→S5_MAPPING/saft-schema; any line without `artID` = gap CAT; report events recognised by pointer name; a location without a register is dropped; an empty window is refused EMPTY_ELEMENT (forced: `header/curCode`, articles, employees, periods are mandatory); `taxRegIdent` omitted (minOccurs 0; a Danish VAT no. is not always the CVR). (J-9) U-2e accepted calls (extends J-7): `saftFileName` throws `RangeError`; decimal `totalDigits` overflow → LENGTH_EXCEEDED; `` escaped as `&#13;`. (J-10) **Process incident, fixed:** `git worktree remove` on a verify worktree whose `node_modules` was a junction deleted through the junction and emptied `saft-u2a/node_modules` (restored with `npm ci`). Two verify worktrees had junctioned into `lane-o4` and `lane-catalogue`; both links were removed with `cmd rmdir` (link only) before worktree removal — those lanes' `node_modules` verified intact (55 entries). Rule from now: verifiers never junction into another lane's worktree, and the lane lead unlinks any junction before `git worktree remove`. (J-11) U-2c F1 consequence: with `scope.includeTraining`/`includeVoided` = false, any filtered sale whose `sale.finalised` event is in the window refuses the whole export (`DANGLING_POINTER`) — fail-closed; default scope (both true, D-194/S5-5) is unaffected. Add to the S5-5 advisor question. (J-12) U-1b: `pip --require-hashes` adopted (22 wheel-only pins for cp312 manylinux x86_64, `--only-binary=:all:`, Python 3.12 via setup-python). The authority's `requirements.txt` omits `typing-extensions` (needed by pyOpenSSL 25.0.0 on Python < 3.13); the lock pins `typing-extensions==4.16.0` — the version CI resolved unpinned in proven run `36916964347` — declared in `V109_LOCK_EXTRAS`; the drift check is zip pins (minus win32) + declared extras, not strict equality. (J-13) **U-2d verify FAIL round 1 (R-8 1/3):** a card tender (12002) without `digitalPaymentRef` produced an XSD-valid file that v1.0.9 rejects (`ELEMENT_NOT_FOUND_WHEN_EXPECTED paymentType`; `paymentRefID` mandatory-if-available for 12002/12003/12011, `variables_value_test.py:252`). Decided: new gap code `PAYMENT_REF` (owner `item-10`) — a **contract widening of `SaftGapCode`** — with the code set `PAYMENT_REF_REQUIRED_CODES` fenced in `mapping-defaults.ts` (AC-16.7); plus a sweep of every v1.0.9 conditional-mandatory rule. (J-14) U-2d v1.0.9 conditional-mandatory sweep → further contract widenings: gap `QNT_MISSING` (owner `catalogue`; NULL `ctLine/qnt` under v1.0.9's trans-code set, `variables_value_test.py:448-456` — never default 1); gap `NO_PAYMENT` (owner `advisor`; zero-payment transaction under `:468-471` — inventing a 0.00 tender would be fabrication; added to the S-5 list); refusal `DUPLICATE_PAYMENT_REF` (O-7, `validate_value_test.py:493-507`); code sets fenced in `mapping-defaults.ts`; `EVENT_REPORT_REQUIRED_EVENT_CODES` (13008/13009) added. (J-15) **Residue, not gapped:** v1.0.9 checks `nr` continuity **across the whole file (the CVR)** — it sorts every unique `nr` and requires +1 steps (`variables_value_test.py:233-291`), not per register; a hole can still reach the file when (a) scope `includeTraining`/`includeVoided` = false (non-default, S5-5/S5-8), or (b) a date window cuts a non-monotonic nr/date order from an offline till (item 13, M3). Default scope + online tills are proven clean. A continuity refusal is a candidate unit before item 13 or before any non-default scope is exposed. Also: `ctLine/cashTransLineDescr` (optional) is derivable from nullable `transaction_line.description` — not emitted; a candidate enhancement. (J-3) Stale test lock (held ~10 h by a stalled U-2e coder) cleared by the lane lead; lock now taken/released per command with a 300 s vitest cap.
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
zero-rated — acceptable?), S5-7 (does a zero-total sale need a `payment` element? today gap `NO_PAYMENT`, J-14), S5-8 (with training/voided excluded, a filtered sale's finalised event blocks the export — J-11).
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
