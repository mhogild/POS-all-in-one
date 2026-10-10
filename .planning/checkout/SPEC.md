# SPEC: item 4, order entry & checkout (discovery verdict + spec, compressed under D-227)

**Lane:** `checkout` · **Author:** product-manager, 2026-10-10 · **Decision IDs:** D-400…D-449 (drafts in §7)
**Inputs:** lane BRIEF; STRATEGY §5 (KR1.1/KR1.2), §6 (UQ-1/UQ-2); checkout-prototype DISCOVERY + FINDINGS;
menu-catalogue RECONCILE-PROTO §4, §9 and SUMMARY §6; CONTRACT v1.11.0 §7.7–§7.11; FIELD-CONTRACT §B;
COMPLIANCE-MAP J-rows. **Next:** PLAN.md (units, contract deltas). This SPEC is approved by the
product-manager on the record (DoR item 3, §6).

---

## 1. Discovery verdict: **VALIDATED WITH ASSUMPTIONS**

This is the product's first sellable slice. Nothing downstream (items 5–8, M1 exit) can be measured
without it. That is why it is not killed, even though its main KRs are unmeasured. **No participant has
used any till of ours.** Every usability statement below rests on heuristic or agent evidence.

| Risk | Status | Evidence, or the written assumption |
|---|---|---|
| **Value** (owner wants a till that is fast and accurate at the counter) | **Accepted, not retired** | STRATEGY persona and I4/I7 are desk-grounded (medium). There is no customer evidence (O3 learning KRs are open). Assumption: a café cannot adopt a POS that cannot take a sale, so this slice is a *precondition* of value, not a value bet in itself. The value bet (faster/more accurate than their own till) is KR1.1/KR1.2, measured after build (§2). Confidence: medium. |
| **Usability** (a barista can enter typical orders, with modifiers, fast and accurately; understands that "Afslut salg" is permanent) | **Accepted on heuristic evidence only.** UQ-1 and UQ-2 are **OPEN** | FINDINGS.md (agent walkthrough, not people): 12 scripted orders scored with 0 discrepancies in both variants; 0 critical/serious axe violations; all targets ≥ 44 px. The must-fixes are known (label breaks, A's silent blocked taps). UQ-2 permanence (D-a10) is a hypothesis (H5). **Real-barista sessions are the human's (S-3, SESSION-KIT.md) and have not run.** |
| **Feasibility** | **Retired** | 2b's `finaliseSale` signs, chains, renders and appends a sale (V-1…V-8 passed, 2026-09-30). The catalogue's `getTillView` emits a built `TaxRuleV1` per variant (D-166). A PGlite probe finalised a 42,00 + 0,00 + 5,00 modifier sale (D-160). What remains is integration work. The one open feasibility gate is how the browser UI reaches the service (S-1, §5 Q1). |
| **Business viability** (compliance, cost, support) | **Retired for build; NOT for production** | The receipt and journal obligations are already designed (COMPLIANCE-MAP J-01…J-24, FIELD-CONTRACT R-01…R-10, renderer U-5). Production use is still blocked by J-15 (automatic card capture → item 10), J-23 (printer → item 12), a real OCES3 certificate, O-4, U15 and Q-S5-1…3. **None of these is item 4's to close. Item 4 must not be described as "ready to sell to a café".** |

**What is unmeasured, stated plainly:** KR1.1, KR1.2, UQ-1 (speed and accuracy on first use), UQ-2
(whether staff understand permanence), the A-vs-B pattern question, real-tablet latency and touch
accuracy, and the KR1.3 owner session from item 3. Building does not measure any of them. Each needs
participants, and recruiting them is S-3.

## 2. Outcome

- **Moves:** **KR1.1** (order speed ratio, ours ÷ their own till, M1-exit target **≤ 0.9** median) and
  **KR1.2** (≤ 5 % of scripted orders with a discrepancy, **zero** wrong-tender). Traces to O1.
- **Instrument (decided, D-409):** the journal itself. J-05's `started_at` (first line added →
  `sale.started`) to `finalised_at` gives the per-order interval. Finalised lines and tenders diffed
  against SESSION-KIT's script key give KR1.2. There is no separate telemetry store, so no second
  store of transaction data exists (J-16). Known gap: the KR1.1 interval in STRATEGY starts at the
  *first tap*. The journal starts at the *first line added*, which can be one tab tap later. Report
  it as such.
- **Measured when:** a built-till round with real baristas, run by the human (S-3). Until that round
  runs, item 4's KR status is **"built, unmeasured"**, never "met".

## 3. Scope

**In:**
1. **Checkout service, in process** (`src/checkout/`, on `src/core/` and `src/catalogue/`). The flow:
   open order → add lines from `getTillView` → edit or remove lines before finalising → tender →
   finalise → receipt.
2. **Snapshot at line creation.** Each line copies `description`, `artId`, unit price and the `taxRule`
   from the till view when the line is added. Finalisation and the receipt read only the order and
   the journal, never catalogue rows (C7, D-143). Modifier option lines follow D-160: their own line,
   the parent's `qnt`, and the parent variant's `taxRule` (D-157). The option-line description is
   `receiptName` only (D-381). Amounts are multiplied first and rounded once, at line level (§7.11).
3. **Payment port** (`PaymentPort`). A tender request produces a tender result: `approved` or
   `declined`, plus an optional external reference. Item 4 ships two implementations:
   - **cash:** amount given, change shown;
   - **manual card:** staff confirm that a separate terminal approved the payment. **No card data
     (PAN, expiry, CVV, cardholder name) is ever entered, stored or logged.** `digital_payment_ref` is
     absent.
   Item 10's terminal is a third implementation of the same port.
4. **Cash rounding** to 50 øre, **downward only**, encoded as a rounding tender (CONTRACT §7.8). This is
   interim; see §5 Q2.
5. **Pre-finalisation journalling** on the recorded J-01 reading. `sale.started` is written at the
   first line, `sale.line_added` per line added, and `sale.discontinued` when an order with lines is
   cleared. The payload shapes are pinned in PLAN as a contract delta (D-406).
6. **Receipt.** The `rendered_receipt` bytes from finalisation are shown on screen. The receipt is
   deterministic and re-derivable from the journal. Printing is item 12. The seller is shown by
   **name + CVR** under the recorded FIELD-CONTRACT R-02 relaxation. The address is not printed: it
   exists (migration `0006`, `company_address`/`location_address`, docs/ERD.md:495), but only as a
   current row that is not in the signed payload (§5 Q3, D-420). Lines are listed in sale order; the
   journal has no modifier→drink link (SUMMARY §6 hand-off (f), accepted for item 4).
7. **Till UI** in a new app, `apps/till/`. It uses Variant A (configure, then commit; D-401). It applies
   FINDINGS' **must-fixes 1–2** (label breaks, blocked-tap feedback); must-fixes 3–4 apply only to the
   prototype or to Variant B. It keeps D-a10 (no confirm modal), D-a11 (no tender preselected) and
   D-a12 (the locked state persists until "Næste ordre"). The UI is in Danish. `apps/checkout-proto/`
   is not edited.
8. **`artGroupID` / `ppu` on `transaction_line`** (D-161 hand-off): migration, payload v2 and a
   contract bump. This is the **last** unit, after the sellable path (D-407).

**Out:**
- `recordCorrection`, voids, refunds, discounts, or any button that suggests them (D-107: S-1 until
  item 5). The locked screen has **no** void control.
- Real terminals, providers and money (item 10, S-3). Automatic card capture (J-15).
- Choosing or setting the employee in any UI. Employee attribution comes from a process-level fixture
  `empId` (D-405) until item 5's S-1 design is approved. The renderer prints it as "Ekspedient: <empId>"
  (render.ts:1326), so the fixture value is obviously not a real person (`TEST-FIXTURE`). Nothing
  presents it as authenticated.
- Split tenders and tabs (item 6). One customer tender per sale, plus an optional rounding tender.
- Training mode UI. `trainingId` is stated `false` by the service (D-405).
- The full-invoice path for business buyers above DKK 3,000 (R-07, R-08): unscheduled, and named here
  so it is not lost.
- Printing (J-23, item 12). Day-end and Z-reports (item 7). Offline sync (item 13). Variant B, the
  inline size segments and the fast path (after UQ-1).
- **Any network exposure of sale writes**, even on 127.0.0.1, before §5 Q1 is answered. Never deploy or
  tunnel anything.

## 4. Acceptance criteria

Each AC is proven by a test (T) or by a real-browser smoke (B, D-388). B-ACs run on the till UI once
it is wired.

- **AC-1 (T)** An order built from a fixture till view and finalised writes exactly one
  `journal_transaction` (`transType` `SALE`). It has one `transaction_line` per product line and one
  per selected option (D-160), and tenders whose sum equals the header exactly.
- **AC-2 (T) Snapshot.** After finalising, a test renames the variant and option, changes the price
  and the tax class, then re-renders from the journal. The receipt bytes and digest are byte-identical
  to those issued (C7, R-10).
- **AC-3 (T)** Line amounts are derived at line level. `qnt` × unit price, then ex-VAT rounded once,
  passes §7.11 at qty 50 × 9,99 kr. An option line's description equals `receiptName`.
- **AC-4 (T)** A sparse variant tuple, and a required 1/1 group with no default left untouched, cannot
  be added. The service refuses both with a named error (hand-off d/e).
- **AC-5 (T) Cash.** Payable = roundDown50(due), i.e. the due rounded down to a multiple of 50 øre.
  Given ≥ payable is accepted, and change = given − payable. Given < payable is refused. The given
  amount and the change are **not persisted** (D-403). A due of 47,25 paid in cash records cash
  47,00 + rounding 0,25; Σ tenders = 47,25. **A card tender is never rounded.**
- **AC-6 (T) Manual card.** A card tender requires an explicit `approved` confirmation. A declined
  confirmation finalises nothing and draws no number. The `PaymentPort` type has no field that can hold
  card data, and a test asserts the shape. On the manual-card path the external reference is
  **unset** (no `digital_payment_ref`), and the UI offers **no text input** for it. Both are asserted.
- **AC-7 (T) Idempotent finalise.** Submitting the same order twice (a double tap or a retry) yields one
  sale and one `nr`, and the second call returns the first result.
- **AC-8 (T) J-01/J-05.** The first line writes `sale.started`. Each add writes `sale.line_added`.
  "Ryd ordre" with lines writes `sale.discontinued` and no transaction. A finalised sale's `started_at`
  equals its `sale.started` instant.
- **AC-9 (T)** The receipt for a finalised sale shows every R-row the renderer implements: issue date
  (R-01), seller name and CVR (R-02 relaxation; address not printed until §5 Q3, D-420), each line with quantity and description
  (R-03), the total and the VAT block (R-04/R-05), and the tender. The test asserts each field's
  presence on a 3-line, 2-modifier fixture.
- **AC-10 (T) Boundary.** No module under `src/checkout/` or `apps/till/` imports `recordCorrection`
  or a void path. The D-107 scan and route-table test are extended to cover both.
- **AC-11 (B) — blocked on S-1 Q1** (needs the wired route). In a real browser at 1180 × 820 and at 1024 × 768, a staff user rings O2 (size + milk)
  and O8 (qty 3 + modifiers across 3 categories) from SESSION-KIT, pays cash for one and card for the
  other, and sees the locked state and the receipt for each. The receipt matches the journal row.
- **AC-12 (B)** Runs on the till UI over the in-process fake, so it is not blocked by Q1. FINDINGS
  must-fixes 1–2 plus D-a11/D-a12, checked in the browser: no tile label breaks mid-word at
  1024 × 768; a tap blocked while the sheet is open gives visible feedback; no tender is preselected,
  and "Afslut salg" stays disabled until one is chosen; after finalising, a tap on a line or tile changes
  nothing and shows the locked message.
- **AC-13 (T)** Payload v2 and the migration land `artGroupID` and `ppu` on new lines. Version-1 events
  still validate and replay unchanged. The role-separation suite passes. Any new relation gets a grants
  block and a `PRIVILEGE_MATRIX` entry.

**Later (polish, not ACs):** FINDINGS' nice-to-haves (a wider option column, larger headings, toasts
anchored to the tapped column, a solid empty panel, a bigger ✓), quick-cash denomination buttons
beyond "exact" plus a keypad, a "line N" label in the editor, and colour tokens beyond a default.
**Deferred:** a journal link from a modifier line to its drink line (SUMMARY §6 hand-off (f)). The
receipt lists lines in sale order meanwhile.

## 5. Open questions

**For the human (stop items; the work around them continues):**
- **Q1, S-1: network exposure of sale writes.** The till UI runs in a browser, so the wiring unit needs
  an HTTP route that reaches `finaliseSale`. *Recommendation:* the S-1-A pattern the human approved for
  the catalogue admin (D-168): bind 127.0.0.1 only, Origin guard, CSP, no deploy or tunnel, and no
  correction routes. The lane lead files it in STATUS BLOCKED now. Units 1–3 (service, port, UI against
  an in-process fake) build meanwhile.
- **Q2, S-5: cash rounding.** Does Danish practice require *symmetric* rounding to the nearest 50 øre?
  If it does, which VAT treatment does a round-up line carry (CONTRACT §7.8 left this to item 4 "with a
  source")? Interim: round down only, as a tender, which carries no VAT reading (D-402).
- **Q3, S-5: seller address on a kassebon (R-02).** The address now exists: migration `0006` added
  `company_address`/`location_address` (docs/ERD.md:495; the comment at src/receipt/render.ts:115 is
  stale). But it is held as a current row (`archived_at`, no validity dates) and is not in the signed
  payload. Rendering it would therefore need a snapshot in the payload, or the receipt would not be
  re-derivable as issued (R-10). FIELD-CONTRACT's recorded relaxation lets a kassebon show "either the
  name or the CVR". Whether that relieves the address is not recorded, and the team does not read it.
  Meanwhile the receipt prints name + CVR, and the address snapshot is deferred until Q3 is answered
  (D-420).
- **Q4, S-5: pre-finalisation edits.** Does § 64 nr. 1's "every action" reach line removals or quantity
  changes before finalising? No event type exists for them, and an eleventh type would be a migration.
  Interim: J-01's recorded reading (D-406).
- **Q5, S-3: KR1.1/KR1.2 measurement.** A built-till round with real baristas, plus the still-unrun
  prototype round (UQ-1/UQ-2). Both belong to the human. The measurement round runs only on a
  **disposable, non-production dataset, never on a live café journal**. This matters because session
  sales are recorded with `trainingId = false` (D-405).
- Inherited and unchanged: Q-S5-1…3 (0 % lines, journalling price changes, modifier VAT), U15, O-4.

**Decided by the team (logged in §7):** the Variant A pattern (D-401), rounding (D-402), not
persisting the cash given (D-403), the manual-card port shape (D-404), the fixture employee and the
training flag (D-405), pre-finalisation events (D-406), sequencing `artGroupID`/`ppu` (D-407), copying
code from the prototype (D-408), the KR instrument (D-409), and not snapshotting the seller address
(D-420). PLAN decides whether `ppu` includes VAT
(D-161), the `paymentType` pointer values, and the event payload shapes.

## 6. Definition of Ready (asserted item by item; tech-lead verifies)

1. **Objective and KR:** O1 → KR1.1 and KR1.2 (§2). ✔
2. **Four risks:** feasibility is retired. Value, usability and viability are accepted in writing with
   their reasons (§1), and each acceptance is drafted for DECISIONS (D-400). ✔
3. **Spec approved, with testable ACs:** AC-1…AC-13, each marked T or B. Approved by the
   product-manager, 2026-10-10. ✔
4. **Out of scope and dependencies:** §3 Out. Dependencies: the 2b core (merged), catalogue till view
   (merged), lane `staff`'s `empId` parameter (not needed; the fixture stands in), and S-1 Q1 for the
   wiring unit only. ✔

## 7. Decisions to log (drafts for D-400…D-409, plus D-420)

| ID | Title | Decision | Why | Alternative not taken | Reversal cost | Confidence |
|---|---|---|---|---|---|---|
| D-400 | Item 4 discovery verdict | Validated with assumptions. Value, usability and viability are accepted; feasibility is retired. | The slice is a precondition of every later measurement. The prototype and 2b retire what can be retired without people. | Holding the build until UQ-1 runs (S-3, no date). | Low | Medium |
| D-401 | Till pattern = Variant A | Configure, then commit, in a sheet, with the must-fixes applied. | Handles 0..3 axes and sparse grids as the catalogue built them, with no catalogue change. B's advantage is a heuristic tap count, and B needs `inlineVariantGroupId`, deferred until after UQ-1. | Variant B (fewer taps, unproven accuracy per H2). | Medium: UI only, the service is pattern-agnostic | Medium-low |
| D-402 | Cash rounding: down only, as a tender | Round the cash due down to 50 øre. The forgiven øre form a rounding tender. | Encodable under CONTRACT §7.8 with no VAT reading; favours the customer. | Symmetric rounding with a round-up line (needs a VAT reading, S-5 Q2). | Low: additive once Q2 is answered | Medium-low |
| D-403 | Cash given and change not persisted | Shown on screen only, never stored anywhere. | Payload v1 is closed, and J-16 forbids storing transaction data outside the journal. | A payload v2 field. | Low | High |
| D-404 | PaymentPort shape; manual card | The port returns `approved`/`declined` plus an optional external reference. **Only item 10's terminal implementation sets the reference.** Manual card = an explicit staff confirmation: it leaves the reference unset, offers no text input, and has no card-data fields (AC-6). | Item 10 then plugs in rather than redesigning. No PCI scope is created. | A free-text card reference (invites PAN entry). | Medium: the port is a seam | Medium-high |
| D-405 | Fixture employee; training flag false | The service takes `empId` from process config, not from the UI. The value is an obviously non-real fixture (`TEST-FIXTURE`, printed as "Ekspedient: TEST-FIXTURE"), never presented as authenticated. `trainingId` is stated `false`. | `empID` is mandatory and signed (J-07). BRIEF forbids UI attribution before item 5. | A UI picker (S-1). | Low | High |
| D-406 | Pre-finalisation journalling | `sale.started`, `sale.line_added` and `sale.discontinued` per J-01's recorded reading. Line edits and removals are not journalled until S-5 Q4 is answered. | Builds on the recorded reading, with no new legal reading. | A new event type now (a migration on an unanswered question). | Medium: pre-answer edit history is unrecoverable if the answer is "yes" | Medium |
| D-407 | `artGroupID`/`ppu` as the last unit | Lands in item 4 (D-161), after the sellable path. | It is owed, but it does not gate a sale. Payload v2 is a self-contained unit. | Handing it to saft (D-161 assigned it here). | Low | High |
| D-408 | `apps/till` is new; the prototype is copied, not promoted | Layout and CSS may be copied. Facilitator, log and void-mock code are not carried. `checkout-proto` stays the record. | D-a19: promotion must be logged; this logs a copy instead. | Promoting `checkout-proto` in place. | Low | High |
| D-409 | KR instrument = the journal | KR1.1 runs from `started_at` to `finalised_at`. KR1.2 compares journal lines and tenders with the script key. The round runs only on a disposable, non-production dataset, never on a live café journal (`trainingId = false`). | No second data store (J-16), and the data exists by construction. | A client telemetry log. | Low | Medium (the interval start is offset by up to one tap) |
| D-420 | Seller address not snapshotted until S-5 Q3 | The receipt prints name + CVR under the recorded R-02 relaxation. The `0006` address (a current row, not in the signed payload) is not rendered, and its snapshot is deferred until Q3 is answered. | Rendering a mutable row would break R-10 re-derivability. Snapshotting it needs a payload change on an unanswered legal question. | Snapshot the address into payload v2 now. | Low-medium: additive payload field later; receipts issued before then lack it | Medium |
