# STATUS — lane `catalogue`

## Now
2026-10-01 — Phase 5 **build** — U-C1 (schema + contract stub) on `lane/catalogue/u-c1`, worktree `pos-worktrees/catalogue-u-c1`.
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
- Spec — `.planning/menu-catalogue/SPEC.md`, 26 testable ACs (D-154…D-159). Till-view contract:
  variant = sellable unit; item 4 owns line numbering/qty/ex-VAT (D-155).
- Research — `.planning/menu-catalogue/RESEARCH.md` (`4343a3c`, D-160…D-163). Priced/free modifier =
  own sale line; item 3 changes no journal table and does not bump the contract; first schema unit =
  one migration (provisional `0003_catalogue.sql`, 10 new tables, no existing table touched).

- Plan — `.planning/menu-catalogue/PLAN.md` (`352e476`, D-164…D-166); units U-C1…U-C6. Reviewer
  check of RESEARCH+PLAN: **PASS-WITH-FIXES**, 9 fixes applied `1744632`/`409e6d4` (D-167). DoR met
  for U-C1.

## READY TO MERGE

## For the driver
- **Decision-ID range nearly exhausted:** D-140…D-167 used; only D-168/D-169 left for the whole build.
  Requesting an extension block (e.g. D-230…D-249) for `catalogue`.
- **Migration number clash:** `o4` is also building a `0003`. Our `0003_catalogue.sql` is provisional;
  renumber whichever merges second (R-2).
- **saft lane / item 16 — SAF-T mapping finding (research, D-161 context):** technical description
  v1.5.3 §6.2 and the authority sample put the *transaction* number in `ctLine/nr` and the line number
  in `lineID`; `docs/SAFT-SUFFICIENCY.md` §3 maps `nr` ← `transaction_line.nr` and `lineID` ← `line_id`.
  Writer should emit `journal_transaction.nr` → `ctLine/nr`, `transaction_line.nr` → `lineID`.
  Also: the authority's 2023 sample uses `standardVatCode 25`; pinned code list says `1` — use pinned.
- **Item 4 inherits:** add `artGroupID` (→ `basics` type 04) and `ppu` to `transaction_line`
  (mandatory for Z-report `reportArtGroup`, before items 6/7); settle whether `ppu` is VAT-inclusive;
  mint distinct `lineId`s per sale; journal has no link from a modifier line to its drink line.
- KR1.3 usability protocol is in DISCOVERY.md §8 — running it (contacting real owners) is the
  human's (S-3). Not a build precondition.

## BLOCKED — needs human
**S-1-A · May the catalogue admin be an unauthenticated write surface on 127.0.0.1? (halts only the
admin HTTP unit's merge; nothing else is waiting on it)**
- *What we want to do:* ship `apps/catalogue-admin/`, a small Danish web page that lets the owner
  (or a facilitator running the KR1.3 usability test on a laptop) edit the catalogue. It listens
  only on 127.0.0.1, is never deployed or tunnelled, and has **no login** because item 5's staff PIN
  doesn't exist yet. It cannot sell, refund or correct anything (D-107 holds).
- *Why:* item 3's goal is "owner edits the catalogue unaided". Without some admin surface, item 4
  has no way for a human to set up a menu, and the KR1.3 test can't run.
- *Not doing:* any network/LAN exposure, any auth, any sale/refund/correction route.
- *If this is wrong:* a malicious web page open in the same browser could try to write to the
  admin (CSRF or DNS rebinding) and change prices or archive products on that laptop's local
  catalogue database. No money moves, no fiscal journal row changes (AC-18), and the data is a
  local dev/test catalogue.
- *What we do about it (AC-20, D-159):* reject any request whose `Host` isn't the loopback address,
  reject writes whose `Origin` is missing or foreign, send no CORS headers. Those are the standard
  defences against both attacks.
- *Real alternative:* no web admin before item 5 — the catalogue is edited only by a seed file and
  tests. Rejected because the usability test then can't run and the owner-unaided goal is untestable.
- *Recommendation:* **yes**, with the AC-20 checks, localhost-only, until item 5 adds auth.
- *On yes:* the admin unit merges once its gates pass. *On no:* the admin stays on its branch,
  unmerged; the catalogue domain, schema and till view still merge and item 4 can proceed.
- *Meanwhile:* research, plan, the schema unit and the domain units keep moving.

Otherwise nothing in the lane is halted. Three **S-5** questions for the Danish advisor (same contact as U15).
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

**Q-S5-2 · Must a catalogue price change — or a product/option description change — be journalled as a SAF-T event / kept as master-data history?**
- *What we're doing:* price changes go to an append-only price-history table, not to the fiscal
  journal.
- *If wrong:* the SAF-T export would lack required price-change events.
- *Alternative:* add an 11th `journal_event` type now. That costs a migration, a contract bump and
  wider integration.
- *Also:* names are edited in place with no history (renames are allowed: the sold line keeps its own
  description, D-162). If Danish rules require a master-data change log, renames are unrecoverable.
  Cheap to reverse now: nothing real is stored (in-memory admin, no production sales).
- *Recommendation:* defer. The history table holds all the data, so a journal event can be emitted
  later without loss.
- *Yes →* a follow-up unit adds the event type. *No →* nothing.

**Q-S5-3 · May a priced modifier take a different VAT class from its parent product?**
- *What we're doing:* the modifier inherits the product's class.
- *If wrong:* mixed-rate add-ons get the wrong VAT.
- *Recommendation:* inherit for now. *Yes, may differ →* add an optional per-option class (one
  column).
