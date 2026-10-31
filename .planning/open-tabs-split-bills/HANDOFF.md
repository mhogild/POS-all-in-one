# HANDOFF: item 6 → `/entelechy:spec`

**From:** discovery, 2026-10-31 (`DISCOVERY.md`, verdict **PIVOTED**; the re-framed opportunity proceeds).
**To:** the product-manager writing `.planning/open-tabs-split-bills/SPEC.md`, with tech-lead and product-designer.

## What to spec
**"An order at the counter that is not paid in one go."** This is option C: several open orders per register,
durable and projected from the journal, with fixed labels. Park and resume by any signed-in operator. Split tender
on one sale, by amount or evenly N ways. Split by item into separate sales. **Split by item is the cut-line** (D-593).

## Outcome to write into the SPEC
- O1. KR1.1 / KR1.2 applied to scripted orders **S1** (three pay separately by item), **S2** (even split, cash +
  card) and **S3** (park, serve next, resume): ≤ 5 % discrepancy, zero wrong-amount or wrong-tender parts, time
  ratio ≤ 1.0 against their own till.
- **DoD instrument, named in the SUMMARY:** the *re-ring signature* journal query, which counts `sale.discontinued`
  followed within 120 s by subset-line sales on the same register. Predicted → 0 on split orders.
- Binary: PROJECT §7, criterion 1 passes on the rendered till in a real browser (D-388).
- **Value is accepted, not retired.** Say so in DoR item 2 (D-585).

## Constraints the SPEC must carry
1. **C3:** an open order must be recoverable from the journal alone. Line updates, removals, park and resume are
   journalled (D-587). This partly reverses D-406 for open orders. Expect a migration, new event types, a contract
   bump, grants and `PRIVILEGE_MATRIX` entries.
2. **Fixed labels only**, no free-text names (D-588).
3. **Even split = one sale, N tenders. Split by item = N sales** (D-589). No fractional quantities.
4. **Per-part sale ids**, idempotent per part. D-412 currently mints one per order.
5. **Attribution comes from `OperatorContext`, never process config.** Line events carry the adding operator. Each
   payment carries the operator who took it. The finaliser signs (S5-33 default).
6. Item 4's rules still hold: no confirm modal, no preselected tender, a locked state per paid part, no card data,
   no manual-card reference (D-a10…D-a12, D-404).
7. **D-107 still binds.** Fixing a paid part means `recordCorrection`, which gets no route until U-A4 merges and
   the route is approved.

## Out of scope (D-590)
Cross-register tabs · move, merge or transfer between tabs · floor plan / table plan · seat-level splits · printed
pro forma bill (S5-30) · tips (`raise`) · discounts · credit/invoice tabs · per-payer printed receipts (item 12) ·
offline (item 13).

**SAF-T gaps routed to item 6** (SAFT-SUFFICIENCY §2): row 15 `refID` and row 29 `receiptProformaNum`. Both stay GAPs unless the SPEC uses `refID` to carry the fixed label (D-588). The pro forma is dropped (S5-30), so row 29 is re-routed at the item-6 checkpoint.

## Open stops (the work around them continues)
- **S-1 (D-592):** which open-order actions need a manager `AuthorityGrant`. Recommendation: removing or reducing a
  line not added in the current operator session → a new gated action. `security-architect` prepares the one
  yes/no **before PLAN freezes**.
- **S-5:** S5-28…S5-33 (DISCOVERY §6), each with an interim default to build to. Inherited: item 4's Q2 (rounding)
  and Q4 (edits).
- **S-3:** the value tally and the 15-minute usability block (DISCOVERY §4.1–§4.2) are the human's to run.

## Dependencies, concretely
- **Ready:** `finaliseSale` with N payments; `toFinalisePayments`; `signIn` / `resolveOperator` / `attributionFrom`
  (U-A3); §7.15 pre-finalisation events.
- **Not on `main`:** U-A4 `AuthorityGrant` and U-A5 (`lane/staff-ua5b`, unreviewed); U-A7 PIN pad; §2.2 throttle
  (D-499 h).
- **Sequencing (D-591):** spec now. Build after item 7's build and after U-A4/U-A5/U-A7 are on `main`.
  The foundation unit (journal-projected open orders) depends on item 4 only and may start first if a slot is free.

## First research questions for tech-lead
(1) The event shapes for line update, line removal, park and resume, and whether they ride one new type or several.
(2) A spike: rebuild 3 open orders from the journal after a simulated restart and compare with memory.
(3) How per-part ids and idempotency fit D-412 without burning numbers.
(4) Multi-leg cash rounding under D-402.
