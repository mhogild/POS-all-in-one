# STATUS — lane `catalogue`

## Now
2026-10-01 — Phase 2 **spec** (product-manager subagent) → `.planning/menu-catalogue/SPEC.md`.
Stop condition: BRIEF exit (item 3 ACs met + merged + SUMMARY.md), an S-trigger with nothing else to
move, or 3 failed gate rounds on one unit (R-8).

## Done
- Discovery — `.planning/menu-catalogue/DISCOVERY.md`, verdict **RESHAPED** (D-140…D-153).
  Model: category → product with 0–3 option axes (variants = combinations, own price + immutable
  `artID`) + reusable modifier groups (min/max). VAT-inclusive integer øre, archive-never-delete,
  append-only price history, `company_id` on every row. Admin = localhost-only Danish web admin at
  `apps/catalogue-admin/` (test instrument + M1 surface), no sale/refund/correction route.
  Catalogue is upstream-only: core/journal/receipt must never import it (snapshot rule, D-143).
  `proto` FINDINGS.md not on `main` yet → shape is a logged assumption (D-148), revisited at PLAN.

## READY TO MERGE

## For the driver
- KR1.3 usability protocol is in DISCOVERY.md §8 — running it (contacting real owners) is the
  human's (S-3). Not a build precondition.

## BLOCKED — needs human
Nothing in the lane is halted. Three **S-5** questions for the Danish advisor (same contact as U15).
Until answered the lane builds with the already-recorded VAT classes and the assumptions below.

**Q-S5-1 · Which goods may a café/shop record at 0 % VAT, and how is the line labelled?**
- *What we're doing:* the catalogue lets an owner pick any already-recorded VAT class, including 0 %
  (SAF-T code `0`), with no guidance on which goods qualify.
- *Not doing:* deciding which goods qualify, or choosing between "Moms 0 %" and "momsfri".
- *If wrong:* an owner could mis-tax goods, and receipts would carry the wrong label (tax/receipt
  compliance).
- *Alternative:* hide 0 % until an advisor answers. Rejected because the class is already recorded
  and choosing it is the owner's data entry.
- *Recommendation:* keep it selectable, with a neutral label taken from the recorded interpretation.
- *Yes →* add the answered guidance to the admin as help text. *No / restrict →* filter the class
  list (small change).

**Q-S5-2 · Must a catalogue price change be journalled as a SAF-T "price change" event?**
- *What we're doing:* price changes go to an append-only price-history table, not to the fiscal
  journal.
- *If wrong:* the SAF-T export would lack required price-change events.
- *Alternative:* add an 11th `journal_event` type now. That costs a migration, a contract bump and
  wider integration.
- *Recommendation:* defer. The history table holds all the data, so a journal event can be emitted
  later without loss.
- *Yes →* a follow-up unit adds the event type. *No →* nothing.

**Q-S5-3 · May a priced modifier take a different VAT class from its parent product?**
- *What we're doing:* the modifier inherits the product's class.
- *If wrong:* mixed-rate add-ons get the wrong VAT.
- *Recommendation:* inherit for now. *Yes, may differ →* add an optional per-option class (one
  column).
