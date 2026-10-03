# STATUS — lane `saft`

## Now
Phase 4 — `build`. U-1 and U-2a READY TO MERGE. **Seam sign-off recorded** (U-2a review, 2026-10-01):
`SaftSourceSnapshot` SIGNED-OFF, `SaftDocument` SIGNED-OFF (D-208). Assigning **U-2b** (snapshot reader),
**U-2c** (assembler), **U-2e** (serializer + file name) in parallel off `lane/saft-u2a` `c9ac595`; then U-2d.

## Done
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
- **U-1 · SAF-T validation harness (gate A XSD + gate B Skattestyrelsen v1.0.9)**
  - Unit branch **`lane/saft-u1`**, head **`ecd7462`** (contains `main` 5b6f44b).
  - Planning head: **`lane/saft`** at the commit that carries this line (PLAN, D-190…D-207).
  - CI **`36916964347`** on `ecd7462`: success, both legs (PGlite + Postgres 17); gate B executed
    on both, `networkAttempts=[]`.
  - Review: **APPROVE** (round 2, `001e955..ecd7462`).
  - Verify: **PASS** on `001e955` (CI `36914812212`, local gate B real run, independent tripwire catch
    of `ca1.cti-gov.dk`). Delta `001e955..ecd7462` is test/harness-hardening only; review-approved and CI-green on the exact head; not re-smoke-tested by the verifier.
  - Shared files (R-2): `package.json` + `package-lock.json` (`xmllint-wasm` 5.3.0 exact, devDependency); `.github/workflows/ci.yml` (one step: v1.0.9 Python venv, exports `PYTHON_V109`, so every lane's CI now runs gate B — adds a pip install to CI time).
  - No migration, no contract bump.

- **U-2a · SAF-T export contract stub** (types, S-5 mapping defaults `pendingAdvisor`, signature-only stubs, TEST-ONLY fixture, D2 guard narrowed to `src/export/`)
  - Unit branch **`lane/saft-u2a`**, head **`c9ac595`** (based on `lane/saft` `840731b`, contains `main` 5b6f44b; independent of U-1 — merge in either order).
  - Planning head: **`lane/saft`** at the commit carrying this line (D-208 = the seam design).
  - CI **`36919411871`** on `c9ac595`: success, both legs (PGlite + Postgres 17), typecheck + append-only lint.
  - Review: **APPROVE** (round 2; seam SIGNED-OFF both types).
  - Verify: **PASS** on `f150ada` (CI `36917200201`; guard caught hand-planted emitters in `src/core` + `src/receipt`, allowed `src/export`; AC-16.7 plant caught; stubs throw; mapping deep-frozen). Delta `f150ada..c9ac595` = doc comments in `types.ts` only, review-approved, CI-green; not re-smoke-tested.
  - Shared file (R-2): `tests/compliance/saft-sufficiency.test.ts` (D2 block + `node:fs` import only).
  - No migration, no contract bump, no `package.json` change.

## For the driver
- **Cross-lane hazard (J-10):** on this Windows machine `git worktree remove` deletes *through* a `node_modules` junction. Subagents in this lane had junctioned into `lane-o4` and `lane-catalogue` `node_modules` (to save RAM/disk); I unlinked both safely, nothing in those lanes was lost. Suggest a LANES rule: never junction into another lane's worktree; `cmd /c rmdir <junction>` before any `git worktree remove`.
- **Decision-ID range exhausted** (D-209 used). Please reserve lane `saft` a further block (e.g. D-230…D-249) — until then this lane logs nothing new and notes judgement calls here.
- **Judgement calls pending a D-id** (logged here until the range is extended): (J-1) U-2b's reader throws on a non-intact chain rather than exporting — fail-closed; named refusal deferred. (J-2) U-2d wraps the reader in one REPEATABLE READ read-only transaction. (J-4) `PAYMENT_PREDEFINED` is a standing production gap until a schema/mapping unit supplies payment codes; U-2d's e2e fixture sets them on test rows only. (J-5) U-2b reader choices accepted: VAT first-use counts training + voided transactions over all history; events ordered by `event_id` (never timestamp); a tax rule with no `rateBasisPoints` throws. (J-6) Consequence of J-1: the chain walk covers all history, so one pre-window defect blocks every future export of that register until repaired — fail-closed is still right; noted for U-2d and the driver. (J-7) U-2e serializer throws `TypeError` on non-XSD-form values (no matching refusal code, contract not widened) and refuses negative qnt / non-DKK-EUR currency itself; the sample's stale `xsi:schemaLocation` is dropped. (J-8) U-2c accepted calls: gap owners F-7→advisor, PAYMENT_PREDEFINED/BASIC_DESC→saft-schema, NULL `saft_event_type`→S5_MAPPING/saft-schema; any line without `artID` = gap CAT; report events recognised by pointer name; a location without a register is dropped; an empty window is refused EMPTY_ELEMENT (forced: `header/curCode`, articles, employees, periods are mandatory); `taxRegIdent` omitted (minOccurs 0; a Danish VAT no. is not always the CVR). (J-9) U-2e accepted calls (extends J-7): `saftFileName` throws `RangeError`; decimal `totalDigits` overflow → LENGTH_EXCEEDED; `` escaped as `&#13;`. (J-10) **Process incident, fixed:** `git worktree remove` on a verify worktree whose `node_modules` was a junction deleted through the junction and emptied `saft-u2a/node_modules` (restored with `npm ci`). Two verify worktrees had junctioned into `lane-o4` and `lane-catalogue`; both links were removed with `cmd rmdir` (link only) before worktree removal — those lanes' `node_modules` verified intact (55 entries). Rule from now: verifiers never junction into another lane's worktree, and the lane lead unlinks any junction before `git worktree remove`. (J-11) U-2c F1 consequence: with `scope.includeTraining`/`includeVoided` = false, any filtered sale whose `sale.finalised` event is in the window refuses the whole export (`DANGLING_POINTER`) — fail-closed; default scope (both true, D-194/S5-5) is unaffected. Add to the S5-5 advisor question. (J-3) Stale test lock (held ~10 h by a stalled U-2e coder) cleared by the lane lead; lock now taken/released per command with a 300 s vitest cap.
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
zero-rated — acceptable?).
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
