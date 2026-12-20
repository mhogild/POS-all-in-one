# BACKLOG

Scope raised mid-flight that is **not** folded into the current item. Each entry keeps its open
design questions so it can be specced later without re-deriving them. Per `/agent-team:build`
§Scope discipline: capture, confirm the ambiguous semantics with the human, keep building the
originally scoped unit.

---

## B-1 · Re-pin to technical description **v2.0** (18/08/2026)?

> **Status 2026-09-30 (item-2b checkpoint): closed for 2b's impact, OPEN for the re-pin.**
> v2.0 was read in full on 2026-09-15 (`.planning/event-core-sale-contract/B1-V20-DELTA.md`): **no
> field-level change for anything 2b froze** — the eleven signed fields, the construction, chaining,
> per-CVR numbering, `ctLine`, the 16 mandatory elements, code list v1.3.0 and XSD v1.0.4 are all
> unchanged (**D-90**). The text below ("not read") is historical.
> **The re-pin itself is deferred (D-112):** v2.0 states no effective date, and deciding which version
> is *in force* is an ESCALATION **S-5** question. It waits for a date from Skattestyrelsen (an email
> only the human may send) or for the Danish advisor already needed for U15. v2.0's real deltas are
> carried on the ROADMAP rows they land on: **item 16** (no date fallback; empty elements excluded; a
> single export file; training sales keep `ctLine`) and **item 10** (`paymentRefID` uniqueness).

**Raised:** 2026-09-02, during item 2b's P-1 vendoring. **Not in 2b's scope.**

`PLAN.md` §4 and `docs/CONTRACT.md` pin **v1.5.3 / v1.5.2 / v1.3.0**. While reading the supplier
page to fetch P-1's assets, a **v2.0 technical description dated 18/08/2026** was found published
on the same page: `/media/rpfevxk5/technical_description_danish-saf-t-format-for-cash-register-data-v20_18082026.docx`.
It was **deliberately not vendored and not read** — reading it would have pulled an unscoped
question into a locked item.

**Open questions, for whoever specs this:**
- Is v2.0 *in force*, or published-ahead-of-effect? The `.docx` extension (vs. the PDFs for every
  prior version) hints at draft status, but that is an inference, not a finding.
- Does it move anything 2b froze — the eleven signed fields (**AC-8**), the `ctLine` field list,
  or the event-code ranges (**U10**)? If it touches AC-8, it touches **AC-7** and therefore the
  signature, which is the highest-risk surface in the product.
- A **v1.5.3 changelog summary** (`/media/qmhpbcae/dsrs-changelog-summary-v153.pdf`) is on the same
  page and is the cheap first read.

**Why it is not a 2b blocker:** 2b builds to the pinned versions, and `docs/CONTRACT.md` is
required to state what changing a pin costs. That is precisely the mechanism that makes this a
later, bounded item rather than a reason to reopen the contract now.

**Sequencing note:** should be answered **before Milestone 1 exits**, alongside `SPEC.md` **O-4**.

---

## B-2 · ~~U20 has no in-house answer~~ — ✅ **CLOSED by S-2, 2026-09-02**

**Raised:** 2026-09-02, during P-1 verification. **Affects 2b, does not block it.**

`PLAN.md` §5 expected S-2 to close **U20** (how a negative amount is represented in the signed
string) by reading a correction transaction out of the sample export. The sample contains **no
negative amount** — all nine `amntTp` values are `C`. See `tools/authority/README.md` §Correction 2.

If S-2 also fails to settle U20 from `technical-description-v153.pdf` and the signature guideline,
**U20 joins U19 + U16 in P-3's email** to `digital.salg@sktst.dk`. That would make P-3 — currently
"blocks nothing" — a **blocker on U-4's correction path**. Flagged now so the escalation is cheap
if S-2 comes back empty.


> **B-2 closed.** S-2 answered U20 from the technical description and signature guideline rather
> than the sample: **P-D7 confirmed** — amounts stay positive, sign carried by `amntTp`. U20 does
> **not** go into P-3's email. **U10 does**, and that is now tracked in `PLAN.md` §3 P-3 rather
> than here, because it changed a pre-build item's blocking status instead of being new scope.
>
> S-2 did leave a consequence for U-4 that is *not* backlog and *is* in scope: the authority
> applies `abs()` before the `amntTp` sign, so a leading `-` is silently swallowed and the XSD
> won't catch it. Recorded at `PLAN.md` §2 P-D7.

---

## B-3 · The public/internal module boundary is documentation-only

**Raised:** 2026-09-30, item 2b's V-8 phase review (finding h). **Not in 2b's scope. Logged: D-111.**

`docs/CONTRACT.md` declares which exports are public (`finaliseSale`, `recordCorrection`,
`RecordCorrectionInput`, `CorrectionLineInput`, `TRANS_TYPE`, …) and which are internal
(`recordTransaction`, `claimCorrectionKindIssuer`, `copenhagenRendering`, `assertVatMatchesRate`, …).
**Nothing enforces it**: there is no barrel module (`src/index.ts`) and no `package.json` `exports`
map, so any file can import an internal symbol. `recordTransaction`'s issued-kind guard (D-107 #8)
limits the damage for the one symbol where it matters most, but only at runtime.

**Open questions, for whoever picks it up:**
- A barrel plus an ESLint `no-restricted-imports` rule, or a `package.json` `exports` map (only bites
  once the core is consumed as a package — likely when item 4's client/API split lands)?
- Do tests keep deep-import access to internals (they test `copenhagenRendering` directly today)?

**Sequencing note:** worth doing **before item 4** exposes the core to a second codebase layer; it is
also the natural place to make item 5's S-1 tripwire structural (no route may import
`recordCorrection` until manager-PIN auth lands — D-107).

## B-S-U2 · review nits from the S-U2 integration (2026-10-28, low, not blocking)
- F1: document in CONTRACT §7.8 *Attribution* that a replay (I-4) with a differing `employeeId`/`empId` returns the original attribution unchanged, and add a test for it.
- ~~DONE D-442~~ F2: `src/checkout/service.ts` ~229 uses the tenant-mismatch Danish text for a missing employee; give it its own message.
- F3 (info): order-session events still accept `ctx.employeeId === null`; finalise refuses before `tender()`.

## B-K6 · review nits from the U-K6 integration (2026-10-28, low, not blocking)
- ~~DONE D-442~~ tests/core/finalise.test.ts:453 comment says "contract 1.14.0"; should be 1.19.0.
- ~~DONE D-442~~ Pin with an assertion that a real `recordCorrection` writes schema_version 2 with NULL art_group_id/ppu (CONTRACT §7.16 claim is true by construction but unpinned).
- ~~DONE D-441 (ppu only; qnt not capped)~~ src/core/events.ts ~484: `ppu` validator uses QUANTITY_TEXT without the 18-digit cap (ingress closes it for finalise; replay of a malformed hand-built event would fail at INSERT).
- S-5-shaped (advisor, with U15): `ppu` is VAT-inclusive (D-414); confirm the SAF-T export mapping before the saft lane exports it.

## B-batch-9 (review nits, 2026-10-28)
- `apps/till/server/dev-key.ts` loads a helper from `tests/`; move to a shared dev-only module.
- The 24h dev-certificate expiry is not enforced by the signer.

## B-K5b (review + verify nits, 2026-10-28)
- Re-run the 5 failing e2e cases (Tilføj overflow, 40-col receipt fit x2, double-tap focus x2) with a monospace face and the design font; the same cases fail on base.
- Focus: a human double tap after the response lands on `locked-msg` and drops focus to body; optional fix: restore focus to `next` on tap of `.final-block`. Spec's "next focused" assumes the second tap beats the response.
- `server.test.ts:44`: scoped fe80 probe instead of skipping. `server.ts:101`: explicit Content-Length validation. Comment that cached 4xx/5xx replies are replayed per Idempotency-Key. Raw parser-error replies lack Content-Type. Idempotency cache is memory-only. `apps/till/web` tests not in CI.
- D-439 refers to D-437 which is missing from DECISIONS.md.

## B-X1 (review nits, 2026-10-28)
- `src/export/xml.ts:129,297`: a `ppu` with >14 integer digits surfaces as a bare TypeError (same as `qnt`/`lineAmnt`); pre-guard as SaftExportError.
- Gate B (PYTHON_V109 v1.0.9 checker) never run for X-1: needs the Python venv.
- `basicDesc` is now never absent once any category exists (harmless; relevant when reading gap output).
- `lane/saft` commit 510f0d9 (U-O2) is not in the repo; origin/lane/saft head is 8a10fa3 — check whether U-O2 content exists under another hash before treating it as lost.

## ~~B-backlog-failures~~ — **struck at row 75 (2026-12-01): fixed by lane `testfix`** (pre-existing test failures on `main`, proposed by lane `backlog` 2026-12-01, reproduced on `main` @ `ef13a7d`)

- ~~`tests/staff/authority-script.test.ts` AC-7 ×5~~ — AC-7 leg still **skips locally without pip** (named reason, UNPROVEN locally by design; CI-mandatory); the other 4 pass. `tests/staff/import-boundary` ×2 were already green on `main`.
- ~~`tests/core/correction-refusals.test.ts` D-105 ×1; `tests/core/finalise-attribution.test.ts` S-U2 ×2~~ — green.
- ~~`tests/export` append-only export-names ×1; `tests/journal/lint` real-tree ×1~~ — export item already green on `main`; journal-lint green.
- ~~SP-3/sync spikes calling `recordCorrection` without a grant (`verify-batch` ×2, `replay-interleaved`, `void-closure`)~~ — green (grant provisioned in fixtures, D-1123).

## B-batch-10 (review nits, 2026-10-28)
- Checkout: share one constant for the 18-integer-digit bound between `src/core/events.ts` (PPU_MAX_INTEGER_DIGITS) and `src/core/finalise.ts` (AMOUNT6_MAX_INTEGER_DIGITS); D-442 bundles three unrelated changes.
- Staff U-A5b must: refuse non-TTY/network use of bootstrap/recover in the CLI wrapper; a concurrent staff->manager role change is not covered by the bootstrap row lock (setters are ungated until U-A5b); FOR UPDATE serialisation and pos_app privileges argued, not run on PG17.
- Not run for batch-10: tests/db employee-credential/employee-master-data/migration-*/role-separation, other tests/core files.

## B-U-A3 (review, 2026-10-28)
- N-1 (put in the U-A5b brief): guard test that nothing under apps/ or tools/ imports signIn, verifyEmployeePin, resolveOperator, signOut (D-499 is only a comment today; boot.ts already imports the barrel).
- N-2: AUTH-DESIGN §5 lists four sign-out reasons; add `role_changed` (D-504).
- N-3: D-505..D-510 describe U-A4a/S-U2 code not in this diff and sit before D-238 in DECISIONS.md rather than at the end.
- N-4: `endSessionsForEmployee` keeps only the last revocation reason per employee.
- U-A7 must wire a `sweepOperatorSessions` timer; idle setting is memory-only; idle sign-outs queued at shutdown are lost (S-5 note).

## B-U-O1a (review nits, 2026-10-31)
- `readEventSameness` binds one parameter per event, so a batch of roughly 5,900+ events would exceed Postgres' 65,535-parameter limit; chunk it (or use `= ANY($1)`) before U-O1b / a real caller sends large batches.

## B-4 · item-4 follow-ups (consolidated at the item-4 checkpoint, 2026-10-31)

One list for everything item 4 left behind. **B-K6, B-K5b, B-batch-9 and the checkout line of B-batch-10 above are kept unchanged**
as the source entries (nothing deleted); this list points at them and adds what the checkpoint found. Items struck through in the source entries above were done by D-441/D-442; they are not repeated here. Tracker boxes for the phases that own the bigger ones are in `ROADMAP.md` -> "You are here".

**Proof gaps**
- [ ] PG17: re-run all item-4 units (and `0011` grants/role-separation) when billing is fixed (D-224). Human's: money, S-3.
- [x] ~~B-K5b: re-run the 5 failing e2e cases (Tilføj overflow, 40-col receipt fit x2, double-tap focus x2)~~ — **done at row 67 (2026-11-30): full till Playwright suite 24/24 green on headless Chromium 153, local-only PG17-unproven (D-1063, E2E-REPORT)**; the double-tap focus case was a test defect (D-953), the overflow a real CSS defect fixed in `styles.css` (D-952).
- [x] ~~AC-11 O8 (qty 3, modifiers across 3 categories)~~ — **done at row 67: O8 case added and green at both viewports (D-1063)**.
- [x] ~~Heavy core test files (`finalise`, `finalise-ingress`, `finalise-signing-key`, `correction`, `offline/replay-interleaved`) leak PGlite memory (D-435); find the unclosed instance, then run the full suite one directory at a time.~~ — **done at row 71 (2026-12-01): P3 root-caused to `tests/support/db-handles.ts` holding every PGlite WASM instance until `afterAll`; per-test `afterEach` closing now (D-1118); full suite per directory peaks <= 1.81 GB, failures all pre-existing on `main` (see B-backlog-failures)**.
- [ ] `apps/till/web` vitest in CI: `npm ci --prefix apps/till/web && npm test --prefix apps/till/web` (shared workflow: driver's call).

**Code nits** (all low, none blocking)
- [ ] B-batch-9: `apps/till/server/dev-key.ts` loads a helper from `tests/`; move to a shared dev-only module. The 24 h dev-certificate expiry is not enforced by the signer.
- [ ] B-K5b: `server.test.ts:44` use a scoped fe80 probe instead of skipping (D-439); `server.ts:101` explicit Content-Length validation; comment that cached 4xx/5xx replies are replayed per Idempotency-Key; raw parser-error replies lack Content-Type; idempotency cache is memory-only.
- [x] ~~B-batch-10: share one constant for the 18-integer-digit bound between `src/core/events.ts` (`PPU_MAX_INTEGER_DIGITS`) and `src/core/finalise.ts` (`AMOUNT6_MAX_INTEGER_DIGITS`). `qnt` is deliberately not capped (D-441).~~ — **done at row 72 (2026-12-01, `lane/backlog-batch10` @ `85ba837`: shared `AMOUNT6_MAX_INTEGER_DIGITS`)**.
- [ ] B-S-U2 F1/F3: document in CONTRACT §7.8 that an I-4 replay with a differing `employeeId` returns the original attribution, with a test; order-session events still accept `ctx.employeeId === null`.
- [ ] B-K6 (S-5-shaped, advisor with U15): `ppu` is VAT-inclusive (D-414); confirm the SAF-T mapping before relying on the export.
- [x] Record gap: D-437 and the lane's own D-438 are only on `origin/lane/checkout` (D-561). D-437/D-438 closed at row 32 (D-437 appended; the lane's D-438 is D-554); the lane planning branch and D-439/D-440 (→ D-556/D-557) closed at row 34.
- [x] ~~`docs/security/THREAT-MODEL.md` TM-F5 still says `main` has no D-437~~ — **done at row 73 (2026-12-01, `lane/backlog-tmf5` @ `5d3be34`)**.
- [ ] `apps/till/web/src/ui/Till.tsx` (`finalise`, FINALISE_REFUSED) follows D-557, D-434 (B) says otherwise — decide at item 6/7.
- [x] ~~Stale wording (D-662 erratum, D-725): `src/checkout/service.ts:65` and the test name at `tests/checkout/spike-prefinal-events.test.ts:204` reworded to match CONTRACT §7.15 as corrected~~ — **done at rows 73/74 (2026-12-01, `lane/backlog-wording` @ `123beb3` + `lane/backlog-d516` @ `e84d7a4`)**.
- [ ] Memory-gate scripts: parse locale decimals (the D-554 ~13 h stall was Windows' "3,02" GB read as an integer, so ≥ 4 GB was demanded) or use `FreePhysicalMemory` in KB — source: lane SUMMARY draft `5928bf2` §6 (superseded at row 34).

- [ ] THREAT-MODEL follow-up (item 7 PLAN-fix-2 review F-7, D-852): an owner/superuser write through the O-4 bypass can permanently stop a register taking cash or closing (`drawer-state-inconsistent`); no recovery path exists. docs-10 carries it to `docs/security/THREAT-MODEL.md`. — **carried 2026-11-01 (docs-10): THREAT-MODEL §9.4 TM-F12.**

- [ ] U-D15 (item 7, D-907; trigger: a fourth copy of the payment-type list or the `nr` predicate): move the pure copies into one module under `src/contract/` and admit it in the three boundary tests (checkout, drawer, reports). Until then the copies stay, each with a guard test.

- [ ] Item 7 (D-936, from D-925): after item 7 closes, extract the ≈ 40 lines of output shaping that `src/reports/z-report.ts` (per-date) and `src/reports/report-events.ts` (period) duplicate into one module, guarded by AC-Z.1…19's tests. Low; no behaviour change.

**Owed to other items**
- Item 10: terminal port idempotent on `saleEventId` (D-434 (C)).
- Item 16: `basics` rows for `CASH`, `CARD_MANUAL`, `CASH_ROUNDING`, `lineType` `article` (D-413).
- ~~Item 5: guard test that nothing under `apps/` imports `signIn`/`verifyEmployeePin`/`resolveOperator`/`signOut` (B-U-A3 N-1); real operator sign-in replaces the `TEST-FIXTURE` dev employee (D-438).~~ **Closed 2026-11-01** (item-5 checkpoint): `n1-guard` / `import-boundary` on `main`; sign-in and removal of `TEST-FIXTURE` by U-A7b/U-A7c, merge-queue row 57, D-867.
- ~~Item 6 / refund SPEC (U-A7d), from D-787: the refund write path takes its payment type from checkout's `PAYMENT_TYPE` list, never a caller string (`recordCorrection` accepts any `payment_type`; item 7's U-D5 only backstops by refusing/flagging unknown types). Not a DB CHECK.~~ **Struck 2026-12-01 (row 76): U-A4b `POST /api/corrections` on `main` takes refund tenders from `PAYMENT_TYPE` only (D-787), pinned by `correction-route.test.ts` (caller string `'101'` → 400); U-A7d's remaining work is the approval-dialog UI.**
- Items 6/7: open order persisted across restart (D-411); cash count from the journal (D-403).
- Item 6 (binding, item 7 D-875 / PLAN-fix-2 addendum review A-3): a cash leg returned to a customer (void, abandoned order, the 6-B exit, U-T8b/U-T12) must be journalled as an **included cash payment row**; otherwise item 7's expected cash stays too high and an honest close shows a shortage.
- Item 16 (D-873 / A-2): ~~read the pinned technical description v1.5.3 PDF's `artGroupNum` row before choosing which of `lineCount`/`quantity`/`saleCount` feeds it~~ — **precondition satisfied 2026-11-01**, quote recorded in D-873 (v1.5.3 §5.5 p. 62: "Number of cash sales in article group.", `Amount6decimals`). Default mapping `artGroupNum` ← `saleCount`; `quantity` kept.
- [ ] Advisor list (item 16, D-873): confirm SAF-T `artGroupNum` = number of cash sales (not quantity) despite its `Amount6decimals` type. Carry into the SPEC §10.1 advisor register at the next PM pass.
- Item 13 (precondition, item 7 D-910 / U-D5b review L-2): make the drawer service's count-attempt bookkeeping commit-ordered once the till DB is stored.
- Item 13 (precondition, D-852): before a stored till DB ships, security-architect prepares the drawer-state recovery S-1 (item 7 U-D14); until then a contradictory drawer journal has no exit but a restart.
- U-A6 review I-1: admin sessions (`apps/catalogue-admin/auth.ts`) are not ended when their manager is deactivated or changes role. Harmless today (no employee management in the admin; the DB is private and in-memory). Any unit adding employee management to the admin, or a persistent/shared DB, must re-check active + manager per request or end sessions on those events (and journal admin sign-in/out first, SA-4/D-596).

## B-U-D2 (review nits, 2026-11-01, low, not blocking; merge-queue row 49)
- [x] ~~N-1: move `NrText` from `src/drawer/types` to `src/contract/types`~~ — **done at row 72 (2026-12-01, `lane/backlog-d2` @ `3b71a47`)**.
- [x] ~~N-2: `tests/numbering/lock-company-counter.test.ts` unknown-company case asserts only `rejects.toThrow()`; match the FK error (`/foreign key/`)~~ — **done at row 72**.

## B-U-D4 (review nit, 2026-11-01, low; merge-queue row 52)
- [x] ~~R-N1: `tests/reports/drawer-open.test.ts` loop to 11 so "10 > 9" is exercised~~ — **done at row 73 (2026-12-01, `lane/backlog-d4` @ `b256f1d`)**.

## B-fix-export (review L-1, 2026-11-01, low; merge-queue row 53)
- [x] ~~L-1: `ensureManager` / `ensureCredential` in `tests/support/authority.ts` keyed on (company, id) instead of `ON CONFLICT … DO NOTHING` on the row id alone~~ — **done at row 73 (2026-12-01, `lane/backlog-fixexport` @ `ae370e4`)**.

## Owed to U-D5b (U-D5a review F-2, 2026-11-01)
- ~~*(Taken up by U-D5b (D-879, on its branch; not yet on `main`): signed `expectedMinor` — integrator note 2026-11-01, merge-queue row 54.)*~~ **Closed 2026-11-01 by D-879 (contract 1.30.0, merge-queue row 56): `expectedMinor` is signed.** `computeExpectedCash` can return a negative `expectedMinor`; U-D0's frozen payload types and strict checks accept only >= 0. U-D5b must refuse it with a named code (or return to the contract) — *resolved by returning to the contract (D-879).* Falsifier: `tests/reports/expected-cash.test.ts` ("NEGATIVE expected figure"). See the D-830 note.

## B-U-D3b (review notes, 2026-11-01; merge-queue row 55)
- Tech-lead: the payment-type list now lives in three places and the `nr` predicate in two (`src/reports/period-query.ts`, `src/journal/repository.ts`); consider one pure shared module under `src/contract` that the reports/journal boundaries admit.
- PM / item 16: art-group figures are gross of refunds and the null bucket's `saleCount` includes refund transactions (G-Z5, D-866(2)); decide whether corrections should inherit `art_group_id` from the original line (a correction-writer change).
- Item 16: `SIGNED_DECIMAL_TEXT_RE` (`quantity`) caps fraction digits at 6 but not integer digits, unlike `Amount6decimals`' total-digits limit.

## B-U-D5b (review notes, 2026-11-01, low; merge-queue row 56)
- [x] ~~R-N1: `tests/reports/drawer-count-close.test.ts` now asserts a confirm right after the refund is refused `count-stale`~~ — **done at row 73 (2026-12-01, `lane/backlog-d5b` @ `9037545`)**.
- L-2 (item 13 note): `submitCount` sets the in-memory attempts map inside the transaction body before commit, and `confirmClose` deletes it after the append but before commit — a commit failure leaves the map and the journal apart. Harmless on the in-memory till DB (D-421); re-check before a stored till DB ships.
- Nit (lane code): `src/drawer/types.ts:124` `submitCount` returns `expectedMinor: MinorUnits` (a `bigint`, can be negative since D-879); the name suggests otherwise — rename or document on next touch.

## B-U-A7bc (2026-11-01; merge-queue row 57)
- PM: the real till receipt prints the employee's `empId`, not a name (U-A7c review; the fake receipt now matches). Answered on `spec/amend-item7-s` @ `2c52312` (D-915, on `main` since row 58): no display name on the receipt.
- Process: the staff merge gate (local PGlite list in RUN briefs) must include `tests/staff/import-boundary.test.ts` — rows 42–46 left it out and it went red unnoticed from row 46 to row 53.
- Unproven till items (U-A7b/U-A7c smokes): cash tender in a real browser (headless freeze), headed Chrome, a11y/axe, the 60 s production idle timeout, the Playwright e2e suite (Chromium lacks `libatk-1.0.so.0` on this machine), PG17.

## B-docs-11 (integrator, 2026-11-01; merge-queue row 58)
- Coder follow-up: `src/drawer/messages.ts` comments "NOT in SPEC §5.1: proposed here" (e.g. `invalid-input`, `count-required`) go stale with the SPEC S-pass (D-912…D-915, row 58) — reword when the file is next touched.
- PLAN edge list (`.planning/day-end-reporting/PLAN.md` §6 edge list, review P3-2 nit): add `S-R1 → U-D7b` (U-D7b is READY after U-D7a2 and S-R1 PASS); missing from the old drawing too.
- Already in BACKLOG from earlier rows (not repeated): U-D5b R-N1 (B-U-D5b), U-D4 session-10 nit (B-U-D4), U-D2 N-1/N-2 (B-U-D2). B-U-D3b's shared-module note is now U-D15 (D-907).

## B-process (integrator, 2026-11-01; merge-queue row 59)
- Add a DECISIONS.md append-only check against the merge-base (no `## D-` heading ever removed) to the coder/reviewer gate. A lane commit (S-R2, `26eaf88`, not on `main`) dropped 37 entries (D-861…D-872, D-876…D-889, D-900, D-906…D-915 — counted against its parent; the lane's own fix commit says 34) and only the integrator's rebuild caught it; `lint:append-only` guards journal SQL only, not DECISIONS.md.

## B-U-D7a1 (review N-3, 2026-11-01, low; merge-queue row 62)
- Every period assembly (`src/reports/period-assembly.ts`) reads and strict-checks every `drawer.opened`/`drawer.closed` the register has ever written, plus one `legsFinalisedInWindow` per session over every close's held legs — fine at café scale, grows with the register's age. Same family as U-D8c's cheaper read (D-932).

## B-retro-item5 (retro, 2026-11-01; project-level fixes, no team-definition change; `.planning/retro/2026-11-01-item5-staff.md`)
- **Browser libraries into the repo, then run the till Playwright suite.** The libraries Chromium needs (`libatk-1.0`, `libatk-bridge-2.0`, `libXcomposite`, `libXdamage`, `libXfixes`, `libgbm`, `libasound`, …) exist only in session scratch: `/tmp/claude-1001/-home-claude-projects-POS-all-in-one/5fd1f2e6-783f-41d0-9d0a-73833ab56d7c/scratchpad/libs/usr/lib/x86_64-linux-gnu`. With that path as `LD_LIBRARY_PATH`, `ldd` on the Playwright headless shell (`chromium_headless_shell-1243`) reports nothing missing, and the U-A6/U-A7a/U-A7b/U-A7c verifiers launched it that way. Commit a script that extracts the same packages into a stable user path (no root) and an `npm --prefix apps/till/web run test:e2e` wrapper that sets it. Then run U-A7c ACs 1–7 and the five D-440/D-557 cases, and correct D-889 / B-U-A7bc / SUMMARY §3 wording from "cannot launch" to the result.
- **Memory (promotes B-4's leak line; item-4 retro P3, never built).** Make the PGlite leak unit the next unit before any further `src/core` or `tests/export` work. Replace every agent's own `pgrep` wait loop with one shared `flock` slot script (`flock <lockfile> npx vitest run <file>`). In this item the loops matched themselves (`grep -v bash` workarounds), three agents started beside another vitest, and one reviewer waited 2 × 20 min without a slot (D-900).
- **Integrator gate scope.** Besides the briefed files, the local gate runs `npx vitest related --run <files changed by the merged diff>`, one file at a time, plus the whole test directory of every `src/<area>` the diff touches and every directory importing a changed `tests/support/**` or `**/fixtures/**` file. That would have caught rows 42 (`tests/export` ×8) and 46 (`tests/staff/import-boundary`). This is a candidate team rule if another item repeats it.
- **PG17 while billing is out.** (1) Add the CI billing outage (D-224, the human's, S-3 money) as a row in RUN "Waiting on the human", so the daily digest carries it. (2) As a §2 tool decision, try a Postgres 17 that installs without root or Docker (for example the `embedded-postgres` npm package) to run the PG-only legs locally: `0009`/`0010` grants, `role-separation`, U-D2's blocking test, S-R1 criteria 2–4. Record the result as "local PG17", which is not CI.
- **Outcome (P2's driver half, item 4 retro, not done).** Build the KR1.1/KR1.2 reader over the journal (D-409) and run it on a synthetic SESSION-KIT round. Send one S-3 ask for the barista round, which now also measures item 5's PIN-pad cost per sale (AUTH-DESIGN §2), and a separate S-3 ask for item 3's KR1.3 owner session. List both in RUN "Waiting on the human".
- **Low: DECISIONS.md size.** About 975 KB and 8,300+ lines, rebuilt byte-identically at every integration (more than 20 copies of 700–900 KB in one session's scratchpad). Consider a generated one-line-per-id heading index that agents grep instead of loading the file. The append-only rule is unchanged.
- **Record corrections (owner: driver/integrator, next docs batch).** (1) A dated note under D-889 (on `main`, append-only): Playwright was "not run: the library path was not known to the coder or reviewer", not "Chromium cannot launch". (2) The same note on B-U-A7bc's unproven line. (3) On `main` (the checkpoint merged at row 59), reword "Chromium lacks `libatk-1.0.so.0`" in `.planning/staff-authority/SUMMARY.md` §3, the CLAUDE.md staff row and ROADMAP to match. If `verify/till-e2e`'s `playwright test` run has finished, use its result; otherwise say "not run".

## B-orphan-z (review of `fix/ci-green-pg17`, 2026-12-19; pre-existing since U-T2/U-T3a; owner: item 6)
- **Fixed in the service by U-T8a (2026-12-20, D-1424), not yet at the till:** after a restart or a switch, the person who rang an un-parked order's lines can clear it; an order with a colleague's line, or one that was parked, needs a manager's PIN, which the till can send only from U-T8c. Until then such an order must be sold before a Z can run. **U-T8c must land before any stored till DB (D-640).**
- **Before any stored till DB (U-T3b review):** on Postgres a lost connection can leave a commit in flight when the orders are reloaded, so a retry could still write an `orderSeq` twice. A unique constraint on (order, `orderSeq`) closes it.
- **Before U-T10a (U-T9 review):** adding a line, `park` and `new` carry no order id, so a late request acts on the order then open: an item can land on the next customer's order. Give them the id too, or log why not.
- **Before two registers share a database (U-T9 route confirmation):** `LEG_ID_REUSED` prints the amount and type of the recorded payment, and the lookup covers the whole company. Refuse a leg id from another register without them; keep the company-wide lookup.
- **Before U-T10a (U-T9 re-review):** the money notice is lost on a reload, a lock or an idle sign-out, and the switch buttons make the stale screen behind it easy to reach. Keep it on the server, as U-T4c's notice is. Also make the rest of the till `inert` while it is open: focus can move to "Næste ordre" behind it.
- **U-T10b (U-T9 reviews):** (a) after a 202 the screen must never send the same leg again: it would be a new payment; (b) a retry must send the original `orderId` with its `legId`, or staff are told to cancel a charge that is recorded; (c) a closing card that was approved and rolled back, sent again as declined while another order is open, is answered as if its money was taken (reproduced, older than U-T9).
- **U-T5 (U-T9 re-review):** the "compare first" texts read order-level legs only. Once a part can be paid they must include its payments, or staff are told to register a recorded payment again.
- **Nits (U-T9 re-review):** `legIdReusedUnrecorded` has no test; make `legAmount`'s `taken` argument required.
- **Item 10 (U-T4a review):** a port that approves another amount than it was asked for throws after the money is taken. Give it an `approved-not-recorded` answer before a real terminal is plugged in.
- **After U-T4c (its review, from reading; none can charge or record twice):** (a) a sold order that cannot be shown and has no notice (`RECEIPT_MISSING` on the first try) comes back as payable after a new sign-in, so `OrderState` should say "recorded, not showable"; (b) change owed from a recorded cash sale is hidden beside a card notice, so the notice should name it; (c) if reading the sale's payments fails, the next sign-in shows no notice; (d) a lost `CHECK_PAYMENT` answer followed by the same card gives two "annullér" texts for one payment; (e) `notices` is never emptied.
- **Before any route or screen takes legs (U-T9/U-T10b; U-T4b review, reproduced):** (a) and (c) fixed in U-T9; (b) a part confirmed again under a new leg id, within the rest, is recorded twice, so the till must reuse the leg id after an error; (d) name the order by its label when staff are sent back to an open one: done for `ORDER_CHANGED`, not for a closing leg id (`closedElsewhereError`).
- **Before item 10 (U-T4b review):** "registrér betalingen dér" must not start a new charge on a real terminal.
- **U-T9/U-T10b:** `approved-not-recorded` and the "check the terminal" refusal must stay on screen until staff confirm them.
- **Before a second instance or any stored till DB (U-T4b review, reproduced):** (a) a closing commit still in flight during a retry with the same leg id tells staff to undo the payment that paid; (b) a close that rolled back keeps its leg id in memory, so if another instance then sells the order, a retry answers `finalised` for a charge on no record.
- **Low (U-T4b review):** an ordinary failure after approval (signing, database) reaches staff as "Prøv igen" with no word about the money (item 4's known gap); after a restart, retrying a paid closing leg says the order is empty.
- **Before a second instance or any stored till DB (U-T4a third review, reproduced):** `clear` and `park` do not see a part payment another instance took either. `clear` discontinues the order and the payment then shows nowhere; `park` (and, by reading, the line edits) writes the same `orderSeq` twice, after which no service can rebuild that register. Run `movedOn` in every call that writes to an order, take the counter lock in `clear`, and add the unique (order, `orderSeq`) constraint.
- **Same point in time:** `movedOn` finds another writer's events only if its clock is less than 24 hours behind. Replace the time bound with an index on (company, register, `orderId`) for the open-order events; `0015` covers only three of them.
- **U-T10b (third review):** a manual card is confirmed after the terminal took the money, so every refused card leg (above the rest, order closed) must tell staff to cancel the charge, as `ORDER_CHANGED` and `LEG_ID_REUSED` now do.
- **Low:** `movedOn` compares `id::text` and so misses the primary key, and `recordedLeg` reads every `sale.tender_taken` of the company, both under the counter lock; not measured. A leg id recorded on another register is refused with the text for a closed order.
- **U-T9/U-T10b (U-T4a review):** `LegOutcome` carries no change; the till must show `given − amount` for a cash leg.
- **Re-ring query:** exclude a `sale.discontinued` with 0 lines from the denominator (new `QUERY_VERSION`); it can never match, so it makes both ratios look better than they are.

## B-line-void (security review of U-T8a, 2026-12-20; owner: U-T8c unless named)
- **Cleared orders are not in the removals list** (AC-24), only in the journal and the cross-check test. The 6-A message told the owner that deletions of own lines show up there. Add clears to the list.
- If B raises A's line, A can lower it again without a manager, because the line still counts as A's.
- Own lines removed before a park need no manager: the removals list is the only control (accepted in 6-A = A).
- A wrong **manager** PIN must not sign the operator out when U-T8c maps it to HTTP, and the dialog must show which order and change is approved and empty the PIN after each try.
- **U-T8c (U-T8a re-review):** `server.ts` turns a raw `invalid-input` into 400 `BAD_REQUEST`, so a wiring fault there looks like a bad request; and the till must load the current order before it shows the "anden ordre" text, which says "den på skærmen".
- No test holds that a wiring fault (a bad company, register or bind id) stays a raw error and is not shown as the manager's mistake.
- The removals query reads every line, park and approval of the company, with no date limit.

## B-pg-two-stores (D-1292, 2026-12-19; owner: next test-infrastructure unit)
- On the Postgres leg give `storeLike`/`migratedDb` callers that need several coexisting stores a database each (`ADMIN_DATABASE_URL` can create them), then remove the `skipIf(ON_PG)` in `tests/offline/{chain-offline,lease-export,replay-interleaved,single-register-offline,void-closure}`, `tests/sync/verify-batch*`, `tests/reports/replay-day-end` and `tests/reports/spike-r2-replay`. Until then replay into a second store is PG17-unproven for them.

## B-ci-green-review — low findings from the review of `879dc97` (2026-12-19)

- **The catalogue import-boundary exemption checks how `append` is called, not which event is written.** A hard-coded `sale.*` event added to one of the four exempted `src/staff` files would pass the guard. Require a literal `staff.*` or `authority.approved` type (`session.ts` passes `e.type` and needs a named exception), or widen the stated limit (`tests/catalogue/import-boundary.test.ts`, D-1289).
- Stale headers saying Postgres never ran: `tests/reports/verify-z.test.ts`, `tests/reports/period-payload.test.ts`, `tests/journal/nr-range.test.ts`. `ci.yml`'s comment on the hidden Postgres verdict overstates the history.
- **`B-orphan-z`: scheduled as U-T8c.** Since U-T8a the person who rang the lines can clear the order; a colleague cannot without a manager, and the till cannot send that yet.

## B-payterm — for item 10 (2026-12-19)

- `src/checkout/payment.ts` (`TenderContext.saleEventId`) and `.planning/checkout/SUMMARY.md` still call `saleEventId` the terminal's idempotency key. The rule is now one reference per attempt (`.planning/payment-terminal/SPIKE.md`, D-1401). Change the comment when item 10 edits that file.
- **Cash can slip in just before the card attempt is written.** The card request reads "no sale", a cash sale is recorded, then the attempt is written and the card is charged. The customer pays twice; it is reported as `paid-twice`, not prevented. The checkout service's queue prevents it within one service instance only. Suggested rule: write the attempt in a transaction that locks and re-checks the sale, and have every other tender take the same lock. (Review of `c9daaff`, confirmed by running.)
- **Allow attempt n+1 only after `declined` or `cancelled`.** The prototype blocks only `approved`, so a future manager-approved outcome would let a second charge start.

## B-sku (reviews of `lane/sku`, 2026-12-19; all low; owner: whoever first runs the admin on a multi-connection database)

- **One narrow deadlock is left in the price form.** Each `setVariantSku` locks the categories again and can pick up one created since the form's first lock; with a product being moved at the same moment, Postgres aborts one request (500, nothing saved). Fix: an inner SKU write that assumes the locks are held. By reading, not reproduced.
- **No test proves the form takes `lockProductForSave`.** Deleting that line in `setPricesWrite` leaves the page tests green; only the service-level test covers the lock.
- **`setPricesWrite` reads the product before it locks it.** If an axis is added in between, prices and SKUs land on variants that were just archived, and the page still says saved. Prices did this before too. Fix: read again after the lock.
- The SKU is not searchable anywhere yet. Item 12 (scanner) is its first reader.

## B-spend-dup (U-T8a, 2026-12-20; owner: staff lane, low)
`src/staff/manage.ts` still holds its own grant spend, with different locking. `src/core/authority-spend.ts` is now the one copy for `finalise.ts` and the order session (SECURITY-REVIEW-U-T8A condition 12), so `manage.ts` is a second copy that can drift. `src/staff` may import only `src/core/authority.ts` (`tests/staff/import-boundary.test.ts`), so merging them needs that rule and the `manage.ts` locking looked at together. Left alone on purpose.
