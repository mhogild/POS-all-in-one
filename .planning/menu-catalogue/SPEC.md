# SPEC: item 3 · Menu & catalogue admin

**Phase 2 artifact.** Written 2026-10-01 by product-manager, lane `catalogue`, branch `lane/catalogue`.
**Input:** `DISCOVERY.md`, verdict **RESHAPED** (D-140), plus decisions D-140…D-153. This phase's
decisions are **D-154…D-159**. Builds against contract **v1.6.0**.

---

## 0. Outcome trace

| | |
|---|---|
| **Objective** | **O1**: counter staff serve a real queue without the till being the bottleneck (STRATEGY §5). |
| **Key result moved** | **KR1.3, owner self-service (the guardrail).** The share of owner-operators who add one product with one modifier group, change one price, and see both at the till, all **unaided**, plus the median minutes this takes. Target **≥ 4 of 5, median ≤ 5 min**, with target confidence *low*. Prediction on record: 3–4 of 5, 6–8 min (DISCOVERY §1). Also `PROJECT.md` §7.4, M1 success criterion. |
| **Enabling outcome** | **Item 4 can sell.** For each line, the till can build a `finaliseSale` line from catalogue data alone, and no receipt ever depends on a catalogue row after the sale (C7, D-143). |
| **What item 3 may claim at exit** | That the **instrument is ready** and that the till view feeds a real finalised sale. It may **not** claim that KR1.3 moved. That is measured only by the DISCOVERY §8 session, which is **S-3** and run by the human. Until that session runs, KR1.3 is reported as **unmeasured**. |

## 1. Problem, and why now

An owner has to add a seasonal drink with its milk choice, or change a price, without calling a vendor.
Item 4 has nothing to sell until a catalogue exists. F-4 `articles` and the `artGroupID`/`ppu` gaps are
routed here. Every statement about owner behaviour is still a hypothesis (STRATEGY §0, no customer
contact).

## 2. Assumption carried in: `proto` findings (D-154)

The lead checked on 2026-10-01: `.planning/checkout-prototype/FINDINGS.md` is **not on `main`**. That
discharges the check D-148 said was owed. D-141's model (product, then 0..3 variant axes, then reusable
modifier groups with min/max) therefore stands as a **logged assumption** under D-114's rule. **PLAN
re-checks `main` for FINDINGS** and reconciles with it if the file has landed. The expected impact is on
*presentation* (UI / till preview), not on the data shape.

## 3. Scope

**In:** categories (ordered); products; variants on 0..3 option axes (the single-axis café case is
first-class; the retail multi-axis grid can be represented and created, but polishing it is optional);
reusable modifier groups and options with selection presets; price edits with an append-only history;
the VAT class from the two recorded codes; archive and restore; the till-view read model for item 4;
`articles` source data; a read-only till preview; the "Café Prøve" seed fixture; a Danish localhost
admin under `apps/catalogue-admin/`.

**Out (D-150):**
- images
- scheduled or happy-hour pricing
- multiple menus
- stock and 86'ing
- bulk import/export
- negative modifier deltas
- nested modifier groups
- combos and bundles
- discounts
- VAT configuration or rate editing
- barcode/SKU entry by the owner (SKU entry added 2026-12-19, D-1410; barcodes still out)
- **per-store prices.** These are item 14, and must **not be precluded**.
- **auth.** Item 5.
- **any sale, refund or correction function or route** (D-107)
- **any network-reachable surface.** The admin binds `127.0.0.1` only and is never deployed or
  tunnelled. Making it network-reachable is an **S-1** stop.
- **how the till obtains the catalogue offline.** That belongs to item 4 or the sync item.
- **journalling price changes.** This is Q-S5-2, below.

## 4. Acceptance criteria

How each AC is verified: **U** = unit test. **DB** = integration test on PGlite locally **and** on
both CI legs (PGlite + Postgres 17). **R** = code review. **V** = the verifier on the rendered admin.

### Domain: `src/catalogue/`

1. **AC-1 Categories.** A category can be created, renamed, reordered, archived and restored. Its order
   persists and is the order the till view returns. **DB**
2. **AC-2 Products.** A product can be created in a category with a name, a single price and a VAT
   class, and later edited (name, category), archived and restored. **The sellable unit is the
   variant:** a product with no axes has exactly one variant (D-155). **DB**
3. **AC-3 Variants.** A product takes 0..3 named option axes. A 4th axis is refused.
   - Each combination of axis values is one variant with its own absolute price and its own `artID`.
   - Adding an axis value creates the new variants. Removing a value archives its variants.
   - A variant's VAT class defaults to the product's class and can be overridden.
   - T4's grid (S/M/L × sort/hvid) yields 6 variants with 6 distinct `artID`s. **DB**
4. **AC-4 Modifier groups.** Groups are reusable: the same group can be attached to many products,
   with an ordered set of groups per product and an ordered set of options per group.
   - **Rule:** `0 ≤ min`, and `max ≥ max(min, 1)` or *unbounded*. `min` may not exceed the group's
     active option count.
   - A violation is refused with a Danish message.
   - Archiving an option that would break the group's `min` is refused. **U + DB**
5. **AC-5 Modifier options.** An option has a name, a delta in integer øre **≥ 0** (negative is
   refused) and its own `artID` (D-156). It has **no** VAT field. Its effective class is the class of
   the variant it is sold with (D-157). **U + DB**
6. **AC-6 Archive, never delete.** No catalogue code path issues `DELETE` against a catalogue table.
   This is enforced by a lint rule or test, shown to fail on a planted `DELETE`. Archived rows stay
   resolvable by id and by `artID`. **U + R**
7. **AC-7 Prices.** Prices are integer øre (`bigint`), VAT-inclusive, in DKK.
   - The schema holds **no** ex-VAT price column.
   - No float appears anywhere on the price path.
   - The admin accepts `42`, `42,00` and `42,5`, and stores these exactly as 4200 and 4250.
   - It refuses `42,005`, `-1`, `abc` and the empty string.
   - Price ≥ 0. Whether 0 is accepted depends on RESEARCH R-6. **U + DB**
8. **AC-8 Append-only price history.** Every change to a variant price or an option delta appends a
   history row (old, new, timestamp). The current price is the latest row.
   - The service has no update or delete path on history. A test shows this fails on a planted
     `UPDATE`.
   - History survives archiving.
   - This protection is **application-layer only**, stated as such in the code and docs. Never call
     it DB-protected (O-4's lesson). **U + DB**
9. **AC-9 `artID`.** The system assigns it at creation (D-156).
   - Format: `IdentificationString36` (≤ 36 chars).
   - It is unique per company **including archived rows**, enforced by a DB unique constraint on
     `(company_id, art_id)`.
   - No service function or UI field can change it.
   - Archiving an item and re-creating one with the same name yields a **new** `artID`. **DB**
10. **AC-10 VAT classes.** Exactly two classes exist:
    - code `1`: `rateBasisPoints '2500'`, label `Moms 25%`, the **default**
    - code `0`: `rateBasisPoints '0'`, label `Moms 0%`, **provisional** pending Q-S5-1 (D-158)

    Any other class is refused at both the service and the DB layer. No function writes class rates or
    labels. **U + DB**
11. **AC-11 Tenant key.** Every catalogue table has `company_id NOT NULL` referencing `company`, and
    every service function takes a `companyId`. A cross-tenant test confirms that company A cannot
    read, edit, archive or attach company B's rows by id. **DB**
12. **AC-12 Per-store not precluded.** M1 tables carry no location column. The RESEARCH-documented
    override shape (D-149) adds rows or tables without migrating existing rows. **R**

### The till view: item 4's read model

13. **AC-13 `getTillView(db, companyId)`** returns the active catalogue in admin order: categories,
    then products, then variants. Archived rows are excluded. A price edit is visible on the next call.
    - **Per variant:** `variantId`, `artId`, `description` (product name plus variant values),
      `unitPriceInclMinor`, a `taxRule` that `src/core/tax.ts` accepts as a `TaxRuleInput` (label,
      `rateBasisPoints`, `vatCode`), plus `categoryId` and `unitPriceInclMinor` as the source data for
      `artGroupID` and `ppu`.
    - **Per attached group:** `min`, `max`, and the ordered options, each with `optionId`, `artId`,
      `name`, `deltaInclMinor` and the effective `taxRule`.
    - **Not supplied** (item 4's job, D-155): `nr`, `lineId`, `lineType` and `qnt`. Also
      `lineAmntExMinor`, which item 4 derives at line level under CONTRACT §7.11. **U + DB**
14. **AC-14 Till view feeds a real sale.** Seed Café Prøve, then read the till view and build lines for
    a cappuccino and for a chai latte + havre (the modifier shaped per the D-147 RESEARCH outcome).
    - `finaliseSale` succeeds.
    - The receipt renders with the expected descriptions, amounts and `Moms 25%`.
    - Then edit the price and archive the product. Re-rendering the stored sale gives
      **byte-identical** output (C7). **DB**
15. **AC-15 Selection validator.** A pure `validateModifierSelection(rule, chosenOptionIds)` accepts
    and refuses the following correctly:
    - exactly-one (1/1)
    - up-to-N (0/N)
    - unbounded (0/∞)
    - below the minimum
    - above the maximum
    - a duplicate option
    - an archived or foreign option

    Item 4 enforces the rule with this function. **U**
16. **AC-16 Articles source.** `listArticles(db, companyId)` returns every `artID` ever assigned
    (including archived ones), each with its current description and category. This is the F-4 source.
    **DB**

### Boundaries

17. **AC-17 Import boundary.** A test fails if any file under `src/core/`, `src/journal/` or
    `src/receipt/` imports `src/catalogue/`, directly or transitively. The same test fails if
    `apps/catalogue-admin/` imports `src/core/finalise`, `src/core/correction` or `src/journal/`. Each
    check is shown to fail on a planted import. **U**
18. **AC-18 Journal isolation.** Scripting T1–T4 through the service leaves every journal-table row
    count unchanged. Catalogue tables are not added to the journal's protected set. **DB**

### The admin: `apps/catalogue-admin/`

19. **AC-19 Localhost only.** The listen host is hard-coded to `127.0.0.1`, and no env var, flag or
    config can change it. A test asserts the bound address. The verifier confirms that a connection to
    the machine's LAN address is refused. **U + V**
20. **AC-20 Browser-origin hardening (D-159).**
    - A request whose `Host` is not `127.0.0.1:<port>` or `localhost:<port>` gets **403**. This covers
      DNS rebinding.
    - A state-changing request whose `Origin` is missing or foreign gets **403**. This covers CSRF
      from any page the owner has open.
    - No CORS headers are ever sent. **U**
21. **AC-21 No sale/refund/correction route.** A test enumerates the route table: it contains only
    catalogue routes and the preview, and none of them sells, refunds, corrects or finalises. **U + R**
22. **AC-22 Danish owner UI.** All owner-facing text is Danish, and prices display as `42,00 kr`.
    Terms: *Kategori, Vare, Variant, Tilvalgsgruppe, Tilvalg, Pris, Moms*.
    - **UA-1:** the rule presets *Vælg præcis én* / *Vælg op til N* / *Valgfri, så mange de vil*,
      with raw min/max shown only under *Avanceret*.
    - **UA-2:** a new product has one price, and "Tilføj størrelser/varianter" turns it into a price
      table. Tilvalg sit in a visibly separate section.
    - **UA-3:** a group created inline is offered on the next product.
    - **UA-4:** *Moms 25 %* is preselected, and there is no VAT screen.
    - **UA-6:** the price field reads "Gælder fra næste salg".
    - Validation errors are in Danish, with no stack traces. **V**
23. **AC-23 Till preview.** A read-only page, one tap from a saved product, rendered from
    `getTillView`, the same function item 4 consumes. It has no write controls and issues no
    state-changing requests. **U + V**
24. **AC-24 Seed fixture "Café Prøve".**
    - 30–60 sellable variants across *Varme drikke, Kolde drikke, Kage, Frokost*.
    - Includes a reusable *Mælk* group, plus a Cappuccino at 38 kr with one size (T2's precondition).
    - Loads idempotently into an empty company. Used by the tests and the session. **DB**
25. **AC-25 KR1.3 task is completable.** On the rendered admin, against Café Prøve, the verifier
    performs T1, T2, T3 and T4 and checks each one against the DISCOVERY §8 success key, with evidence.
    This proves the task is *completable*, not *usable by owners*. **V**
26. **AC-26 CI.** Every unit's pushed head is green on **both** legs. A leg that did not execute counts
    as **unproven**. **CI**

## 5. Assumptions and open questions

**Assumptions (logged):**
- **D-154:** FINDINGS is absent, so D-141 stands.
- **D-155:** the till-view contract.
- **D-156:** `artID`s are system-assigned and immutable from creation, and options carry their own.
- **D-157:** a modifier's class follows the sold variant.
- **D-158:** the 0 % label is provisional.
- **D-159:** origin hardening.
- Owner behaviour is unevidenced (S-3).

**S-5: for the human, listed here and not decided. The build proceeds with the recorded classes.**
- **Q-S5-1:** which goods a café or small shop may record at 0 % (code `0`), and how such a line must
  be labelled ("Moms 0 %" vs "momsfri").
- **Q-S5-2:** whether a catalogue price change must be journalled as a SAF-T *price change* event
  (basicType 13). If yes, it needs an eleventh `journal_event` type, a migration and a contract bump.
  The history from AC-8 keeps either answer cheap.
- **Q-S5-3:** whether a priced modifier may take a different VAT class from its parent. Assumed **no**.

**Candidate S-1 (D-159), for the lead to raise or close:** an unauthenticated write surface on
`127.0.0.1` can still be reached by any web page open in the same browser, through DNS rebinding or
CSRF. AC-20 closes the known vectors. Before the admin's HTTP unit merges, someone must judge whether
that is sufficient for an M1 instrument that runs on a facilitator's laptop. That judgement is
security in substance.

## 6. Definition of Ready inputs: what RESEARCH must answer before PLAN

- **R-1 (D-147).** Priced-modifier journal representation: its own `ctLine` with its own `artID`, or
  folded into the parent line. Fixes AC-14's line building. The catalogue model is neutral (options
  already carry an `artID`).
- **R-2 (D-152).** Who lands `artGroupID`/`ppu` on `transaction_line` (payload v2 + contract bump):
  item 3 or item 4. Also check whether `artGroupID` **holds a value or points at a `basics` row**
  (CLAUDE.md standing fact).
- **R-3 (D-146, D-149).** Price-history table shape, and the additive per-location override shape.
- **R-4.** `artID` format and generator. The SAF-T `articles` element's fields (`artID`,
  `dateOfEntry`, `artGroupID`, `artDesc`) and their sources. Whether renaming a product whose `artID`
  has been sold is acceptable for `articles`, given that the line keeps its own snapshot description.
- **R-5.** Admin stack: HTTP server, how the bind and the `Host`/`Origin` checks are enforced and
  tested, and which DB the admin process uses (a PGlite file on the laptop?).
- **R-6.** Does 2b's `finaliseSale` accept a zero-amount line? If it does not, AC-7 requires a price
  > 0.
- **R-7.** Map the two classes to `TaxRuleV1`. Confirm `vatCode` `'1'`/`'0'` against 2a
  `CONFIRMATIONS.md` §4, and confirm whether `vatCode` holds the standard code or points elsewhere.
- **R-8.** First schema unit: tables only, kept small and READY early so `saft` can follow (LANES R-2).
  Migration numbered at merge.

## 7. Exit gate: Definition of Ready (asserted by product-manager, for the reviewer to verify)

| Item | Asserted | Where |
|---|---|---|
| Traces to an objective and key result | Yes: O1 / KR1.3, plus item 4 enabling | §0 |
| Discovery verdict | RESHAPED (D-140), reshape applied | §2, §3 |
| Four risks | Value **accepted** (D-153). Usability **open, with an instrument** (S-3; AC-22/25 build against UA-1…6). Feasibility **retired by code reading**, residues R-1/R-2. Viability **retired** for cost, security and support; compliance limited to recorded classes; Q-S5-1…3 listed. | DISCOVERY §4, §5 here |
| Testable ACs | AC-1…AC-26, each with a verification method | §4 |
| Out of scope stated | Yes | §3 |
| Dependencies and integration risks | 2b contract v1.6.0; item 4 (consumer); `saft` lane (waits on first migration); item 5 (auth); item 14 (per-store); R-1…R-8 | §6 |
| Not done, said plainly | KR1.3 is unmeasured until the S-3 session runs. D-159 is a candidate S-1 for the lead. | §0, §5 |
