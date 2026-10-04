# STATUS — lane `catalogue`

## Now
2026-10-01 — Phase 5 **build** — U-C1 (schema + contract stub) on `lane/catalogue-u-c1`, worktree `pos-worktrees/catalogue-u-c1`. Migration renumbered provisional `0004_catalogue.sql` after o4 merged `0003` (main 5b6f44b, merged into lane `a25687d`).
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

- **S-1-A resolved — human YES (2026-10-01), logged D-168:** admin may ship unauthenticated on
  127.0.0.1 only, never deployed/tunnelled, with AC-20 checks, until item 5 adds auth. U-C5/U-C6
  merge gate lifted.
- Branch naming: unit branches are `lane/catalogue-<unit>` (R-1 as amended, D-212).

- **U-C1 built** — `lane/catalogue-u-c1` head `06b0f75` (schema `0003_catalogue.sql`, 10 tables;
  contract stub; pure helpers). Local PGlite: typecheck + lint clean, 955 pass / 7 skip. Review in
  progress. Postgres 17 **unproven** until CI.
- **Human decision 2026-10-01 (renumber):** the coder's rename `0003_catalogue.sql → 0004` was denied
  by the permission classifier; the **driver** chose "leave it for the driver" (2026-10-01; earlier mis-attributed here to the human). U-C1 is NOT merged with
  main 5b6f44b; it goes READY on its pre-merge head and the driver renumbers at integration (R-5).
  Driver confirmed (deliberate, R-2/R-5): CI on the driver's `integrate/` branch proves it against
  current main. Do not re-attempt the rename.
- U-C2 (`lane/catalogue-u-c2`) and U-C3 (`lane/catalogue-u-c3`) started off U-C1's head.

- **U-C3** — head `64eabb0`: review **APPROVE** (after nit fixes); CI run `36920582675` **green both legs**
  (PGlite + Postgres 17; catalogue modifiers/option-history/tenant-c3 ran on PG). Verify
  **PASS-WITH-NOTES** — but at `64eabb0` option names still accepted tab/ZWJ (built on U-C1's older
  head). U-C1 merged into U-C3 → `cad41fe`; CI on `cad41fe` pending, then READY.
- **U-C1** — now READY at `d2e15af` (above). History: was READY at `d2e5667`, **withdrawn** on the driver's heads-up: after U-O4-2 (migration 0004,
  contract 1.8.0) table privileges are fail-closed, so U-C1 needs a `DO $grants$` block (DC-13) —
  in progress — and, once main has U-O4-2, `PRIVILEGE_MATRIX` entries. Our migration → `0005` at
  integration (driver renumbers). Re-review + CI, then READY again.
- **U-C2** — head `4fb2da2` (contains U-C1 `d2e15af`): review **APPROVE** (after two REQUEST-CHANGES rounds; DC-9, DC-11, DC-12, DC-14); CI `37196640543` green both legs as pos_app (deterministic race tests ran on PG). **Verify pending — blocked by the stale lane test lock.** Main 6aeb772 merged → `e11a13a`, CI pending.

- **U-C4** (till view, listArticles, Café Prøve seed, barrel, import-boundary/journal-isolation, AC-14
  real sale) — head `27651d7` (= U-C2 + U-C3 + main 6aeb772): review **APPROVE** at round 3 of 3
  (R-8; rounds 1–2 CHANGES REQUESTED on the AC-17 boundary — DC-17→DC-18→DC-19/20); CI `37206008400`
  green both legs, every U-C4 file ran unskipped on Postgres 17 as pos_app (real-sale = the PG proof of
  RESEARCH R-1/R-6). **Verify pending — blocked by the stale lane test lock.** Residual N-1 (journal
  write built from the imported `JOURNAL_TABLES` constant evades the coarse belt) carried into U-C5.
- **U-C5** (admin HTTP shell) — head `3f904eb`: security review round 1 REQUEST-CHANGES (no S-1 finding;
  red test + hardening, DC-22) → fixes applied; security re-review + CI running.

## READY TO MERGE
### U-C1 · catalogue schema + contract stub + pos_app grants
- **Unit branch:** `lane/catalogue-u-c1` · **head `d2e15af`** (contains main `e60a3da`).
- **Lane planning head:** `lane/catalogue` @ the commit adding this entry — carries PLAN.md,
  BUILD-DECISIONS DC-1…DC-16, D-140…D-168 (D-169 is on the unit branch).
- **Migration:** `db/migrations/0005_catalogue.sql` (renamed from `0003` on the unit branch, DC-15,
  driver call) — 10 tables, no existing table altered, no row written. Ends with a fail-closed
  `DO $grants$` block in `0004_role_grants` shape: `pos_app` gets table-level `SELECT, INSERT` on all
  10 tables, **column-level** `UPDATE` on the 8 entity/link tables (exactly the columns the U-C2/U-C3
  services set; never id/company_id/art_id/art_group_id/created_at/immutable FKs — DC-16), no UPDATE on
  the 2 price-history tables (DC-13), no DELETE anywhere. `PRIVILEGE_MATRIX` has all 10 tables + the 2
  identity sequences; new 7c cases assert `42501` for history UPDATE/DELETE and `art_id`/`company_id`
  rewrites. No contract bump. O-4 untouched (still OPEN); docs never say "DB-protected" unqualified.
- **CI:** run `37196559153` on `d2e15af` — success, **both legs**: PGlite (`schema.test` 51,
  `role-separation` 87 incl. 7a/7c via SET ROLE) and Postgres 17 provisioned roles, migrated as
  pos_migrator→pos_owner, tested **as pos_app** (`schema.test` 51, `role-separation` 87).
- **Review:** **APPROVE** — `0c605c4` (grants + main merge + rename; §1 tripwire: no stop owed — implements
  o4's human-gated role design), `91951ed` (column-level grants re-derived independently against every
  service UPDATE), `d2e15af` (parser fix). Note: lead's inline fix `c45d7c0` was BLOCKED by review and
  failed CI run `37195888017` as predicted; `d2e15af` fixes it.
- **Verify:** **PASS-WITH-NOTES on `d2e5667`** (fresh migrator, 24 constraint refusals, history, hostile
  names, parser). **No fresh verifier run on `d2e15af`**: the delta since (grants, renumber, main merge,
  test-harness move to `freshTestDb().app`) is covered by review + the CI privilege tests above, but a
  verifier smoke on this head is blocked by the stale `.catalogue-test.lock` (see below). Driver's call
  whether that suffices. Note: open the 5th ERD Mermaid diagram in GitHub preview at integration.
- **Integration:** expect no migration conflict (branch already merged main `e60a3da`; next free is 0005).
  **Grants proven sufficient for the service SQL:** U-C2 `4fb2da2` (CI `37196640543`) and U-C3
  `6a88cce` (CI `37196955239`), both containing `d2e15af`, are green on Postgres 17 **as pos_app**.

### U-C3 · modifier groups, options, attachment, validateModifierSelection
- **Unit branch:** `lane/catalogue-u-c3` · **head `6a88cce`** — contains U-C1 `d2e15af` (merge it
  after, or instead of, U-C1: U-C3 carries U-C1 in full).
- **Lane planning head:** `lane/catalogue` @ the commit adding this entry (DC-1…DC-3, DC-7).
- **CI:** run `37196955239` on `6a88cce` — success, both legs (PGlite; Postgres 17 as pos_app), 51 files.
- **Review:** **APPROVE** (`438aabd` APPROVE-WITH-NITS → nits `aefc0ee`/`64eabb0` APPROVE). Since then only
  merges of U-C1 (`cad41fe`, `6a88cce`) — no U-C3 code changed; U-C1's content reviewed on its own.
- **Verify:** **PASS-WITH-NOTES** on `64eabb0` (real services: KR1.3 Mælk path, reorder, delta history,
  min-guard, validator cases, cross-tenant all refused). Its one gap (option names accepted tab/ZWJ)
  is closed by the U-C1 merge (names via `normaliseName`); CI on the merged head proves it.
  Note for item 4: link `sort_order` is not dense after detach/re-attach — sort, don't index.

### U-C2 · categories, products, axes, variants, prices + price history
- **Unit branch:** `lane/catalogue-u-c2` · **head `9999676`** (= `e11a13a` + main `e089b40`, which already
  contains U-C1/U-C3 as integrated; no catalogue code changed by that merge).
- **Lane planning head:** `lane/catalogue` @ the commit adding this entry (DC-4, DC-5, DC-9, DC-11, DC-12, DC-14).
- **CI:** run `37209640734` on `9999676` — success both legs (64 files each; Postgres 17 as pos_app).
  Earlier: run `37198027426` on `e11a13a` — success both legs (PGlite 60 files; Postgres 17 as pos_app
  60 files, `variants.test.ts` 28/28 incl. the deterministic lock-holding race tests).
- **Review:** **APPROVE** (after two REQUEST-CHANGES rounds: lost-price-edit race, deadlock order,
  restore-stamp ordering).
- **Verify:** **PASS** — KR1.3 T1–T3 on the real service; owner-archived variant survives parent restore
  (DC-4/11/12/14); 4th axis refused (service + DB 23514); 22 artIDs never change; history
  byte-identical append-only; 22 cross-tenant calls all NOT_FOUND with A unchanged; 13 hostile names
  refused.

### U-C4 · till view, listArticles, Café Prøve seed, barrel, AC-14 real sale
- **Unit branch:** `lane/catalogue-u-c4` · **head `a067293`** (= `27651d7` + main `e089b40`) — contains U-C2's
  code (identical to `9999676`). **Merging this one head integrates U-C2 + U-C4** (U-C1/U-C3 are on main).
- **Lane planning head:** `lane/catalogue` @ the commit adding this entry (DC-17…DC-20).
- **CI:** run `37209712462` on `a067293` — success both legs (70 files each; `real-sale.test.ts` passed on
  PGlite and on Postgres 17 as pos_app). Earlier: run `37206008400` on `27651d7` — success both legs; on Postgres 17 as pos_app every U-C4 file ran
  unskipped, incl. `real-sale.test.ts` (prints "AC-14 receipt (Postgres)") — the PG proof of RESEARCH
  R-1 (option = own line) and R-6 (0,00 line).
- **Review:** **APPROVE** at round 3 of 3 (R-8); rounds 1–2 CHANGES REQUESTED on the AC-17 boundary.
- **Verify:** **PASS-WITH-NOTES** — seed idempotent (36 active variants); till view only active, one valid
  TaxRuleV1 per variant, empty groups dropped, order = admin order; listArticles includes archived;
  real `finaliseSale` of Cappuccino+Sødmælk / Chai latte+Havre (85,00 incl. 17,00 moms); after price
  edit, archive, option-delta edit and rename, journal tables and the 1716-byte stored receipt are
  byte-identical and `verifyStoredReceipt` = intact. Notes: dev certificate, not OCES3; item 4 must read
  AC-13/D-157 (one taxRule per variant), not D-155's older wording; a restored category goes last.
- **V-6:** `git diff origin/main...HEAD -- docs/CONTRACT.md src/contract/types.ts src/core src/journal
  src/receipt` is empty — no contract bump, no core change.

## For the driver
- **Integration order (suggested):** U-C1 and U-C3 are on main (e089b40). Next: **U-C4 `a067293`**, which
  contains U-C2 — U-C2's own READY entry needs no separate merge if U-C4 goes in. U-C5 (admin shell) is next and is
  built on U-C4. **Item 4 can open once U-C4 merges** (LANES §5: "when catalogue's first build unit
  merges" — the till view is the contract item 4 consumes).
- **main 6aeb772 merged** into `lane/catalogue` (`d32cbdc`, clean) and `lane/catalogue-u-c2` (`e11a13a`,
  CI pending). **Not** merged into READY heads U-C1 `d2e15af` / U-C3 `6a88cce` — moving them would
  invalidate their READY entries; main adds no migration, so integration CI covers it. Say if you want
  them re-headed anyway. U-C4 absorbs main at its next safe point (coder mid-unit).
- **o4 test gap (from U-C1 review, belongs upstream in o4's test):** `role-separation.test.ts` 7a uses
  `has_table_privilege`, which can't see a sequence's USAGE — `{table: []}` for sequences proves
  nothing. Suggest: for `relkind='S'` also assert `has_sequence_privilege('pos_app', …, 'USAGE') = false`.
- **Verification blocked (U-C2, U-C4; and a fresh U-C1 verify):** needs the stale lock removed.
- **Stale lock:** `pos-worktrees/.catalogue-test.lock` (from 2026-10-04 01:19) still present; hung PIDs
  are gone. Removing it was part of an action denied to the lane — please `rmdir` it. Until then the
  lane runs no local tests; CI is its only proof.
- **main 7a7f948 (batch-2) merged into `lane/catalogue`** (`ee32d23`, clean). **Not** merged into the
  unit branches `lane/catalogue-u-c1/-u-c2/-u-c3`: they carry `0003_catalogue.sql` and main already
  has `0003_journal_immutability.sql` (and soon `0004_role_grants`) — merging would create a
  same-number pair and conflict in the pinned migration lists, i.e. the renumber the driver
  assigned to integration (2026-10-01). Integration CI on `integrate/*` proves them against main.
  If you'd rather the lane absorb main into unit branches, say so and name the provisional number.
- **U-C3 merged with U-C1** (`cad41fe`): CI `37160671132` green both legs (PG 1054 pass; names 22,
  modifiers 46 on PG). Held from READY only because it carries U-C1's migration, which needs DC-13's
  grant block first.
- **U-C1 integration notes (from its review; `git merge-tree` read-only trial):** expected conflicts in
  `docs/ERD.md`, `tests/db/migrate.test.ts`, `tests/db/migration-0002.test.ts`.
  - `migration-0002.test.ts`: main kept exact lists + appended `0003_journal_immutability`; U-C1 made
    them prefix checks (D-167). Recommend keeping U-C1's prefix checks and dropping main's appended
    lines/comment — one convention, no hybrid.
  - `migrate.test.ts`: both applied lists → `…0003_journal_immutability, 0004_catalogue`, count `4n`;
    raw-SQL test comment → "0002 and 0003 add no table". o4's 10-trigger test unaffected.
  - `docs/ERD.md`: keep main's §6 trigger paragraph; change **all three** `0003_catalogue.sql`
    mentions (header, §7, provenance) — `field-contract.test.ts` only checks one — plus the migration
    file's own header.
  - Safe: o4's triggers are per-table on the 5 journal tables only; no dependency between the two.
- **Decision IDs:** new range D-350…D-399 received; DC-1…DC-23 re-recorded as D-350…D-372. Next: D-373.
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
