# RECONCILE-PROTO: item 3 catalogue vs. the checkout prototype's "For catalogue"

**PLAN amendment.** Written 2026-10-04 by tech-lead with product-manager judgement (reconciliation
phase), lane `catalogue`, branch `lane/catalogue`. Decisions **D-373…D-380**, plus **D-381**.

**D-381 plan-check fixes.** The plan check of `cc36bb2` returned PASS-WITH-FIXES with ten findings,
and all ten are folded in below. Search for "D-381" to find each change.

**Inputs:**
- `origin/main:.planning/checkout-prototype/FINDINGS.md` §"For catalogue" (model, render needs, TS
  sketch, open questions 1–9). FINDINGS is a **heuristic agent walkthrough**, not participant evidence.
  UQ-1 is unanswered.
- Our side: D-141, D-143, D-155…D-157, D-160, D-166, PLAN §1/§3, and the code as built:
  - `db/migrations/0005_catalogue.sql` on main;
  - `src/catalogue/types.ts` and `till-view.ts` at `lane/catalogue-u-c4` `a067293`.

**How this file relates to PLAN.md.** PLAN §1 stays the source of truth for AC-1…AC-26. This file
adds **AC-27…AC-35**, amends **AC-24** (seed) and **U-C6**, and adds unit **U-C7**. Where this file and
PLAN disagree on U-C6, this file wins.

---

## 0. Verdict

**Our variant model is workable for the till, so it stays (D-373).** Every "variant group" in the
proto model maps onto one of our option axes:
- an axis is a variant group that is required, single-select, with exactly one default;
- an axis value is that group's option;
- the till resolves the chosen values to one variant, which carries its own **absolute** price and
  its own `artID`.

That is a **projection**: it needs new till-view *fields*, not a new schema shape. Our model is also
the stronger one in the case proto left open (open question 6, retail size × colour):
- prices per combination need not be additive (sort/S 199 kr, hvid/L 219 kr);
- every combination already has its own SAF-T `artID`;
- proto's base + per-option delta can express neither.

The gaps are small, additive, and owner-set. Five are adopted now, all [stable] in FINDINGS:
- short labels;
- defaults;
- removal presentation;
- `available`;
- the ≤ 12-tiles warning.

Everything marked [pending UQ-1], plus the per-item group override, is deferred. **No contract bump:**
- `docs/CONTRACT.md` and `src/contract/types.ts` are untouched;
- `CONTRACT_VERSION` stays where main has it;
- the 1.10.0 slot is not used.

The till-view types in `src/catalogue/types.ts` grow additively. Item 4 has not consumed them yet,
because U-C4 is unmerged.

---

## 1. Requirement-by-requirement reconciliation

Key:
- **SAT**: our model already satisfies it.
- **PROJ**: a pure till-view projection, with no schema change.
- **ADD**: needs a schema and service addition, adopted in U-C7.
- **DEFER**: not in item 3, and the table says to where.

| # | Proto requirement (tag) | Our position | Class | Where |
|---|---|---|---|---|
| P1 | One option-group model, `kind: 'variant' \| 'modifier'` [stable] | Each axis projects as a variant group (`TillProduct.axes`, always before modifier groups). Modifier groups are `kind` modifier. | PROJ | AC-32 |
| P2 | Variant group = required, single, exactly one default [stable] | Every axis is required + single **by construction**: a variant needs a value on every axis. The default comes from an explicit flag, or falls back to the first value (D-375). | PROJ + ADD (flag) | AC-28, AC-32 |
| P3 | `select: single\|multi`, `required`, `minSelect`/`maxSelect` explicit [stable] | We store `min`/`max`, explicit and with no inference. Derived: `select` = `max === 1 ? 'single' : 'multi'`; `required` = `min >= 1`. | PROJ | AC-32 |
| P4 | `defaultOptionIds`: required single has one; optional has none; multi starts empty [stable] | **Missing.** Modifier options have no default today. Proto's milk default (Sødmælk) saves a tap on every milk drink. | ADD | AC-29 |
| P5 | Selection semantics: a required single cannot be cleared; an optional single clears on re-tap; multi refuses a tap at max [stable] | Interaction is item 4's. `validateModifierSelection` (AC-15) already refuses below-min/above-max. | SAT (rule) / item 4 (gesture) | — |
| P6 | Money in integer øre incl. moms [stable] | `bigint` øre, VAT-inclusive (AC-7). | SAT | — |
| P7 | `basePriceOre` = price with all defaults selected; per-option `priceDeltaOre`; unit = base + Σ deltas [stable] | Variants carry **absolute** prices; modifier options carry deltas ≥ 0. Projected: `basePriceInclMinor` = default variant's price + Σ the default options' deltas. Unit price = the chosen variant's price + Σ the selected options' deltas. That equals proto's formula whenever only one axis exists, and stays correct when several do. Axis "deltas" are **not** emitted, because they are ill-defined for non-additive grids and could be negative. | PROJ | AC-32 |
| P8 | Removal groups: multi modifier, delta 0, `presentation: 'removal'`, rendered "Uden <option>" on chip **and line** [stable] | **Missing.** Groups are reusable but can already be attached to a single product, which satisfies "item-specific". The flag and the delta-0 rule are new. | ADD | AC-30 |
| P9 | Flat syrup options, no nesting [stable] | Nesting is out (D-150). Our groups are flat. | SAT | — |
| P10 | Groups are catalogue-level and reused by id [stable] | Reusable groups, attached through `catalogue_product_modifier_group` (AC-4). | SAT | — |
| P11 | Per-item **override** of a reused group: default, max, hidden options [stable] | Not in our model. The concrete driver in FINDINGS (size deltas per item) does not arise here (§3). No other case is evidenced. Additive later on the link table. | DEFER (post-round-1, or when a real menu needs it) | D-376 |
| P12 | Per-item `priceDeltaOre` override (open Q2) | Size is a per-product axis with absolute prices, so the problem disappears (§3). | SAT (by model) | D-376 |
| P13 | Group order = tap order; variant groups first [stable] | Axes by `axis_position`, then link `sort_order` for groups, then option `sort_order`. Axes always precede modifier groups in the projection. | SAT + PROJ | AC-32 |
| P14 | `shortLabel` on item ≤ 14 [render need] | **Missing.** | ADD | AC-27 |
| P15 | `shortLabel` on option ≤ 12 [render need] | **Missing.** Applies to modifier options **and axis values**, since axis values are the variant-group options, e.g. the "Lille / Stor" segments. | ADD | AC-27 |
| P16 | Category `shortLabel` ≤ 12 (sketch) | **Missing.** Cheap, and the tabs need it ("Kage & snacks" wraps at 1024). | ADD | AC-27 |
| P17 | Soft-hyphen hints (`\u00ad`) inside short labels | Refused. U+00AD is `\p{Cf}`, which the shared name rule refuses (D-357). Hyphenation stays a till display concern, as proto's own `SOFT` map already handles it. | DEFER (item 4) | D-378 |
| P18 | `sort` on category, item, group, option | `sort_order` on category, product, axis value, variant, option and link. `axis_position` for axes. | SAT | — |
| P19 | ≤ 12 items per category, enforced or warned | Warned, never enforced. Retail menus may exceed it, and the grid is item 4's, pending UQ-1. Pure helper plus an admin warning. | PROJ (helper) + U-C6 | AC-33 |
| P20 | Category `colourToken` (a named token, not hex) | The token vocabulary is the till theme's (item 4). With no list to pick from, an owner field is meaningless. The till can derive a colour from the stable category order or `artGroupId` until then. Additive later. | DEFER (item 4) | D-374 |
| P21 | `inlineVariantGroupId` / `presentation: 'size'` [pending UQ-1] | Deferred. If B wins, the natural default is **axis position 1**. The owner already orders axes, and a flag is additive. | DEFER (after UQ-1) | D-374 |
| P22 | Resolved price per variant segment ("Lille 47 · Stor 57") | Our variants already hold absolute prices. The till reads `TillVariant.unitPriceInclMinor` keyed by `axisValueIds`. | PROJ (needs `axisValueIds`, `axes`) | AC-32 |
| P23 | `available` on item and option | **Missing.** Narrowly amends D-150: a manual availability toggle is in, while stock counts and 86'ing workflows stay out (D-377). | ADD | AC-31 |
| P24 | `vatRate` as data, 25 % default | `vatCode` + built `taxRule` per variant (AC-10, AC-13). | SAT | — |
| P25 | Stable ids, never reused | uuid ids; `artID`s immutable from birth (AC-9). | SAT | — |
| P26 | `LineChoice` canonical; the sale line snapshots (C7) | Item 4 builds lines. Item 3 keeps the snapshot rule: the till view provides `receiptName`, and the line copies it (§4). | item 4 / SAT | AC-30 |
| Q1 | Two sizes or three [pending UQ-1] | N values per axis are allowed today. The layout coupling belongs to item 4, after UQ-1. | SAT (data) / DEFER (layout) | — |
| Q4 | Nested choices | Out (D-150). | SAT | — |
| Q5 | Removal: per-item groups or an ingredient list | Per-item groups, as FINDINGS defaults. An ingredient list is an admin convenience for after KR1.3. | SAT (via P8) | — |
| Q6 | Several variant groups; a SKU per combination | Up to three axes, with an `artID` per variant. This is exactly our model. | SAT | — |
| Q7 | Where a priced modifier lives in the journal | Decided by D-160: its own `ctLine` with its own `artID`. | SAT | — |
| Q8 | Do price changes need a journal event? | Already **Q-S5-2** (S-5, with the human). Nothing new. | S-5 (open, unchanged) | — |
| Q9 | Fast path for items whose groups are all optional [pending UQ-1] | Derivable once defaults exist: "no required group without a default, and no axis". No flag is needed. | PROJ (item 4) | — |

---

## 2. The item-3 adoption set

| Item | Decision | Why |
|---|---|---|
| Short labels: product ≤ 14, category / axis value / option ≤ 12 | **Adopt now** (U-C7 schema + setters, U-C6 fields) | [stable] and owner-set. FINDINGS' must-fix #1 shows tiles breaking mid-word. A nullable column each, with the same character rule as names. |
| Default axis value (one per axis) | **Adopt now** | Proto requires exactly one default per variant group. A three-size menu defaults to the middle size, which "first is default" cannot express. One boolean with a partial unique index. Falls back to the first value, so existing data needs no backfill. |
| Default modifier option (exactly-one groups only) | **Adopt now** | [stable]. It removes a tap on every milk drink, and Mælk is used by 12 items. The flag is allowed only where proto's semantics allow it, i.e. a 1/1 group. **D-381:** with no flag set, the default falls back to the first active, available option, just as the axis default does. |
| Removal presentation (`'removal'` ⇒ min 0, every delta 0, "Uden …") | **Adopt now** | [stable]. The receipt must never read a removal as an addition. One column on the group plus the refusals. **D-381:** it can be set **at create only**. There is no setter, because a flip would invert the meaning of an existing option `artID` in SAF-T `articles`. |
| `available` on product and option | **Adopt now** (column + setter + till-view field + one checkbox) | Cheap, and the till can grey items later. Archive means gone; unavailable means greyed. D-377 limits it to a toggle. |
| ≤ 12 tiles per category | **Adopt as a warning** (pure helper + admin message) | The grid is item 4's and pending UQ-1. Never refuse an owner's 13th product. |
| `kind`, `select`, `required`, `basePrice`, axes as variant groups, resolved variant price, group/tap order | **Project in the till view** (U-C7, `till-view.ts` + `types.ts`) | Derivable from what is stored. No schema. |
| Per-item group override (default / max / hidden options / per-item delta) | **Defer** (after round 1, or the first real menu that needs it) | Its only concrete driver (size deltas) does not arise in our model. Additive later on `catalogue_product_modifier_group` (D-376). |
| Per-variant × modifier pricing (an extra shot costs more in Stor) | **Defer** | Proto also defers it ("until someone asks"). |
| Category `colourToken` | **Defer to item 4** | The theme owns the token list. |
| `inlineVariantGroupId` | **Defer until after UQ-1** | [pending UQ-1]. Default to axis position 1 if B wins. |
| Soft-hyphen hints inside labels | **Defer to item 4** (display) | They conflict with the receipt-safe character rule (D-378). |

---

## 3. Open question 2 for our model (per-item delta overrides vs. cloned groups)

FINDINGS' sketch replaces three cloned size groups with one shared `size` group plus per-item deltas:
- `size_milk` +10;
- `size_black` +5;
- `size_juice` +10.

**In our model size is never a modifier group.** It is a per-product axis, and each variant carries
its own absolute price. Caffè latte is Lille 40 / Stor 48; Americano is Lille 30 / Stor 36. The "+8"
and "+6" exist only as differences the till can show. No group is shared, so nothing needs cloning and
nothing needs an override. **The question does not arise (D-376).**

The cost is that an owner adds sizes per product rather than once. UA-2's "Tilføj størrelser/varianter"
does that in one step per product. A "copy sizes from …" admin shortcut would need no schema; it is
noted for after KR1.3 if the session shows the repetition hurts.

What remains of open question 2 belongs to modifier groups:
- **Does an extra shot cost more in Stor?** Not modelled, by either side. Deferred.
- **Does the same Mælk group need a different default on one product?** No evidence. It would be an
  additive link-table column, deferred under D-376.

---

## 4. C7 / D-143: the snapshot rule holds

None of the additions makes a receipt depend on a mutable row.

- **Short labels are tile and chip text only.** `TillVariant.description` keeps using the full names,
  and so does `TillOption.receiptName`. **AC-27** tests that setting a short label leaves
  `description` unchanged.
- **Removal text is composed once, in the till view** (`receiptName = 'Uden ' + name`), and item 4
  copies it onto the line. `receiptName` is the **only** source item 4 may use for an option line's
  description (D-381).
- **Renaming a sold removal option** changes `getTillView`'s text, but the stored receipt stays
  byte-identical (**AC-30**, an extension of AC-14's re-render check).
- **Presentation itself cannot change after create** (D-381).
- **Defaults and `available`** only decide what the till pre-selects or greys. A selected default is
  an ordinary selected option, and becomes its own snapshotted line (D-160). That includes the 0,00
  Sødmælk line that AC-14 already produces.
- **No catalogue table joins the journal path.** AC-17 and AC-18 are unchanged and stay green.

**VAT.** Nothing here reads Danish VAT treatment in a new way:
- removal and default options are taxed as the variant they ride on (D-157);
- `available` carries no tax meaning.

There is **no new S-5 item**. Q-S5-1…3 are unchanged.

---

## 5. Amended and new acceptance criteria

Verification codes as in PLAN §1:
- **U**: unit test.
- **DB**: integration test on PGlite and both CI legs.
- **R**: code review.
- **V**: verifier on the rendered admin.

| AC | Final wording | Unit | Verify |
|---|---|---|---|
| AC-24 *(amended)* | As PLAN §1, plus four seed changes. (1) *Mælk* has default **Sødmælk**. (2) Every seeded product whose name is longer than 14 code points gets a short label: *Hjemmelavet limonade* → `Limonade`, *Dobbelt espresso* → `Dbl. espresso`, *Sandwich med kylling* → `Kylling`, *Sandwich med laks* → `Laks`, *Vegetarsandwich* → `Vegetar`, *Tærte med salat* → `Tærte`. (3) Every sized product's *Lille* is flagged as its default. (4) One removal group *Uden* (options *Løg*, *Tomat*, 0,00 each, rule 0/∞) is attached to *Sandwich med kylling*. The variant count stays 30–60, and T1/T4's preconditions are unchanged (no Chai latte, no T-shirt). | C7 | DB |
| AC-27 | **Short labels.** These rows take a nullable short label: product (≤ 14 code points), and category, axis value and modifier option (≤ 12 each). They are set or cleared with `null` through the §6.3 setters. The value goes through the same `normaliseName` rule as names, so U+00AD and other receipt-forbidden characters are refused with `INVALID_NAME`. The DB `CHECK` refuses an empty or over-long value. The till view emits `shortLabel` (or `null`) on category, product, axis value and option. **Setting or clearing a short label never changes** `TillVariant.description`, `TillOption.receiptName` or `listArticles` descriptions. | C7 | U + DB |
| AC-28 | **Axis default.** An axis has at most one flagged default value, enforced by a DB partial unique index. `setDefaultAxisValue` flags one active value and clears the others on that axis in one transaction. An archived value is refused with `DEFAULT_NOT_ALLOWED`. Archiving the default value clears its flag. **The swap is frozen (§6.3)** and tested A→B→A. In the till view, each listed axis has **exactly one** `isDefault` value, chosen as follows (amended by D-381). **Flagged tuple emitted:** the flagged value, or the first listed value on an axis without a flag. **Not emitted** (a sparse grid): every axis's `isDefault` is taken from `defaultVariantId`'s own values (AC-32). | C7 | DB |
| AC-29 | **Modifier default.** `setDefaultModifierOption(…, optionId \| null)` behaves as follows. **Eligible:** only an **active, standard** group with rule exactly-one (min 1, max 1). Any other group gets `DEFAULT_NOT_ALLOWED`. **Requirements on the option:** it must be an active option of **that** group. An option of another group, or of another company, gets `NOT_FOUND` (D-381). An **unavailable** option may be flagged. **At most one default per group,** enforced by a DB partial unique index. `null` clears it. **Clearing:** `updateModifierGroup` to a rule other than 1/1 clears the default in the same transaction, and so does archiving the default option. **The swap is frozen (§6.3)** and tested A→B→A. **Till view (D-381):** for a 1/1 group, `defaultOptionIds` is resolved in three steps. (1) The flagged option, if it is active and available. (2) Otherwise the first active, available option by sort order, which also covers a flagged option that is unavailable. (3) If **no** option is available, `[]`. In case (3) the group is `required: true` with no default, and **item 4 must force a tap**. A non-1/1 group always has `[]`. | C7 | U + DB |
| AC-30 | **Removal presentation** *(amended D-381)*. A group's `presentation` is `'standard'` (the default) or `'removal'`, with a DB `CHECK`. **Set at create only:** `createModifierGroup` takes an optional `presentation`. There is **no** setter, no route and no `UPDATE` grant on the column, so a group's presentation never changes. **Rules for a removal group:** `min` must be 0 (at create, and in `updateModifierGroup`), otherwise `INVALID_RULE`. Every option delta must be 0. The following get `REMOVAL_PRICED`: creating the group with a priced option; `addModifierOption` above 0; `setOptionDelta` above 0 on **any** option of the group, archived or not; and `restoreModifierOption` of an option whose latest delta is above 0. A removal group never has a default (AC-29). **Till view:** the group carries `presentation`. Each option carries `receiptName` = `'Uden ' + name` for removal groups, else `name`. `listArticles` uses the same text for option descriptions. **Snapshot (`real-sale.test.ts`):** the line helper builds option line descriptions from `option.receiptName` (U-C7 switches it). Finalise a sale with *Sandwich med kylling* + *Uden Løg*. Before any change, assert "Uden Løg" in the issued receipt text **and** in the payload line's description. Then rename *Løg*. `getTillView` now shows the new text, and the stored receipt bytes are unchanged (byte-identical re-render, `verifyStoredReceipt` intact). | C7 | U + DB |
| AC-31 | **Availability.** `available boolean NOT NULL DEFAULT true` on product and option, set through `setProductAvailable` and `setOptionAvailable`. Unavailable rows **stay in** the till view with `available: false`. Archive still removes; unavailable only greys. Availability changes **no** price history and **no** journal row. | C7 | DB |
| AC-32 | **Variant-group projection** *(amended D-381)*. **Per product:** `axes` holds the product's axes in `axis_position` order, each with `kind: 'variant'`. Each axis lists its active values that occur in at least one emitted variant, in value order, with `valueId`, `name`, `shortLabel` and `isDefault`. **Per variant:** `axisValueIds` aligned with `axes`. **`defaultVariantId`:** the emitted variant whose values are the flagged or fallback axis defaults; if that combination is not emitted, the first variant in till order; for an axis-less product, its only variant. **In the fallback case,** each axis's `isDefault` is taken from `defaultVariantId`'s own values. **Invariant:** the `isDefault` values always resolve to `defaultVariantId`. **`basePriceInclMinor`:** the default variant's `unitPriceInclMinor` plus Σ the deltas of every attached group's `defaultOptionIds`. **Per group:** `kind: 'modifier'`, `select` (`'single'` iff `max === 1`) and `required` (`min >= 1`). **Sparse grids exist:** an archived single variant or combination leaves a value tuple with no variant, and **item 4 must disable a tuple that has no variant**. **Tests:** run on the seed **and** on general fixtures (a sparse 2-axis grid whose flagged default tuple is archived; a 3-axis grid; an axis with no flag; an axis whose flagged value is archived). For each product: the defaults resolve to `defaultVariantId`; every emitted variant is reachable by exactly one value tuple; and `basePriceInclMinor` matches the formula. | C7 | U + DB |
| AC-33 | **Tile limit (warning only).** `TILL_TILES_PER_CATEGORY = 12` and a pure `isOverTileLimit(category: TillCategory): boolean` (active products > 12). The admin shows a Danish warning on a category over the limit, and on the save that crosses it. **No service refuses a 13th product.** | C7 (helper), C6 (warning) | U + V |
| AC-34 | **Schema unit.** `db/migrations/0006_catalogue_presentation.sql` (provisional number, see R-2) does **only** the following. **Allowed changes:** `ALTER … ADD COLUMN IF NOT EXISTS` on five `catalogue_*` tables; two `CREATE UNIQUE INDEX IF NOT EXISTS`; one `DO $grants$` block of **column-level** `GRANT UPDATE` for exactly the new mutable columns. **Untouched:** every non-catalogue table, every existing column, and the `presentation` column, which gets no UPDATE grant (D-381). It applies twice as raw SQL after `migrate` with no error. **Pins and docs:** `PRIVILEGE_MATRIX` lists the new update columns; the migrate and role-separation pins move from 5 to 6 migrations; `docs/ERD.md` names the file and lists the new columns. The V-6 diff on `docs/CONTRACT.md`, `src/contract/types.ts`, `src/core`, `src/journal` and `src/receipt` is **empty**. | C7 | DB + R |
| AC-35 | **Owner UI for the additions** (U-C6, Danish). **Fields:** *Kort navn (kassen)* on category, product, size value and option, with a live counter, and a hint when the name exceeds the bound and no short name is set. **Defaults:** *Standard* on a size value, and on an option of a *Vælg præcis én* group. **Presets:** *Fravalg (vises som "Uden …")* is a fourth group preset, offered **only when creating a group** (D-381); it forces 0/∞ and 0,00 and hides the price field. **Toggle:** a *Kan sælges* checkbox on product and option. **Warning:** the tile-limit warning (AC-33). **Preview** renders short labels, the default value or option marked, "Uden …" chips, and unavailable items greyed. None of these fields is required to complete T1–T4. | C6 | V |

AC-22, AC-23 and AC-25 keep their PLAN §1 wording. **The KR1.3 success keys (DISCOVERY §8) are not
changed.** The protocol is the human's (S-3), and none of T1–T4 needs the new fields.

---

## 6. Frozen contracts for U-C7

### 6.1 DDL: `db/migrations/0006_catalogue_presentation.sql` (number provisional, LANES R-2)

```sql
-- 0006_catalogue_presentation.sql: item 3, build unit U-C7 (RECONCILE-PROTO §6.1).
-- Catalogue tables ONLY. Additive: new nullable/defaulted columns, two partial unique indexes,
-- column-level UPDATE grants (none for `presentation`: set at create only, D-381). No existing column altered, no row written, no non-catalogue table touched.
-- Table-level SELECT/INSERT granted in 0005 already cover new columns; only UPDATE is column-level (DC-16).
-- Idempotent (applies twice). NUMBERED AT MERGE: `saft` may land schema first; renumber per R-2.

ALTER TABLE catalogue_category ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 12);

ALTER TABLE catalogue_product ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 14);
ALTER TABLE catalogue_product ADD COLUMN IF NOT EXISTS available boolean NOT NULL DEFAULT true;

ALTER TABLE catalogue_axis_value ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 12);
ALTER TABLE catalogue_axis_value ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

ALTER TABLE catalogue_modifier_group ADD COLUMN IF NOT EXISTS presentation text NOT NULL DEFAULT 'standard'
    CHECK (presentation IN ('standard', 'removal'));

ALTER TABLE catalogue_modifier_option ADD COLUMN IF NOT EXISTS short_label text
    CHECK (short_label IS NULL OR char_length(short_label) BETWEEN 1 AND 12);
ALTER TABLE catalogue_modifier_option ADD COLUMN IF NOT EXISTS available boolean NOT NULL DEFAULT true;
ALTER TABLE catalogue_modifier_option ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS catalogue_axis_value_one_default
    ON catalogue_axis_value (company_id, axis_id) WHERE is_default;
CREATE UNIQUE INDEX IF NOT EXISTS catalogue_modifier_option_one_default
    ON catalogue_modifier_option (company_id, group_id) WHERE is_default;

DO $grants$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN
        RAISE NOTICE 'catalogue presentation grants: role pos_owner absent (PGlite single-user, D-186): no grants applied';
        RETURN;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN
        RAISE EXCEPTION 'catalogue presentation grants: pos_owner exists but pos_app does not: run npm run provision first'
            USING ERRCODE = 'P0001';
    END IF;
    GRANT UPDATE (short_label)                         ON catalogue_category        TO pos_app;
    GRANT UPDATE (short_label, available)              ON catalogue_product         TO pos_app;
    GRANT UPDATE (short_label, is_default)             ON catalogue_axis_value      TO pos_app;
    -- catalogue_modifier_group.presentation: NO UPDATE grant. Set at create only (D-381).
    GRANT UPDATE (short_label, available, is_default)  ON catalogue_modifier_option TO pos_app;
END
$grants$;
```

**Business rules the DB does not hold** are enforced by the service, application-layer only:
- an archived row is never a default;
- a default only in a 1/1 standard group;
- removal ⇒ min 0 and deltas 0.

Say so in code comments.

**`PRIVILEGE_MATRIX` (`tests/db/role-separation.test.ts`), `updateColumns` after U-C7:**

| Table | `updateColumns` |
|---|---|
| `catalogue_category` | `name, sort_order, archived_at, short_label` |
| `catalogue_product` | `category_id, name, vat_code, sort_order, archived_at, short_label, available` |
| `catalogue_axis_value` | `name, sort_order, archived_at, short_label, is_default` |
| `catalogue_modifier_group` | `name, min_select, max_select, archived_at` (**unchanged**: no `presentation`, D-381) |
| `catalogue_modifier_option` | `name, sort_order, archived_at, short_label, available, is_default` |

The other catalogue entries are unchanged. 7d's `schema_migrations` count: `5n` → `6n`. 7c gains
`UPDATE catalogue_modifier_group SET presentation = 'removal'`, which must be refused by privilege on
the Postgres leg as `pos_app` (D-381).

### 6.2 `src/catalogue/types.ts`: additive fields (frozen once U-C7 is READY)

```ts
export type GroupPresentation = 'standard' | 'removal';

export interface TillCategory   { /* existing */ readonly shortLabel: string | null; }
export interface TillProduct {
  /* existing */
  readonly shortLabel: string | null;
  readonly available: boolean;
  readonly axes: readonly TillAxis[];              // axis_position order; [] for a no-axis product
  readonly defaultVariantId: string;               // always one of `variants`
  readonly basePriceInclMinor: MinorUnits;         // default variant + Σ default option deltas
}
export interface TillAxis {
  readonly kind: 'variant';                        // D-381
  readonly axisId: string;
  readonly name: string;                           // "Størrelse"
  readonly position: 1 | 2 | 3;
  readonly values: readonly TillAxisValue[];       // active, used by >= 1 emitted variant, in order; exactly one isDefault
}
export interface TillAxisValue {
  readonly valueId: string;
  readonly name: string;
  readonly shortLabel: string | null;
  readonly isDefault: boolean;
}
export interface TillVariant      { /* existing */ readonly axisValueIds: readonly string[]; } // aligned with TillProduct.axes
export interface TillModifierGroup {
  /* existing */
  readonly kind: 'modifier';                       // D-381
  readonly presentation: GroupPresentation;        // fixed at create (D-381)
  readonly select: 'single' | 'multi';             // max === 1
  readonly required: boolean;                      // min >= 1
  readonly defaultOptionIds: readonly string[];    // 0 or 1; flagged-else-first active AND available (1/1 only); [] + required => item 4 forces a tap
}
export interface TillOption {
  /* existing */
  readonly shortLabel: string | null;
  readonly available: boolean;
  readonly receiptName: string;                    // 'Uden ' + name for removal groups, else name; item 4 snapshots THIS
}
```

`types.ts`'s FROZEN header gains a line citing **RECONCILE-PROTO §6.2** (D-380/D-381) as the source
of these additive fields (D-381).

`CatalogueErrorCode` in `errors.ts` gains `'DEFAULT_NOT_ALLOWED' | 'REMOVAL_PRICED'`. **This file
authorises that edit to the frozen file.**

The admin read shapes grow to match:

| Read shape | New fields |
|---|---|
| `CategoryRow` | `shortLabel` |
| `ProductDetail` | `shortLabel`, `available`, and per axis value `shortLabel` and `isDefault` |
| `GroupDetail` | `presentation`, `defaultOptionId` |
| `OptionRow` | `shortLabel`, `available`, `isDefault` |

### 6.3 Service signatures (frozen)

```ts
// categories.ts
export function setCategoryShortLabel(db: Db, companyId: string, categoryId: string, shortLabel: string | null): Promise<void>;
// products.ts
export function setProductShortLabel(db: Db, companyId: string, productId: string, shortLabel: string | null): Promise<void>;
export function setProductAvailable(db: Db, companyId: string, productId: string, available: boolean): Promise<void>;
export function setAxisValueShortLabel(db: Db, companyId: string, valueId: string, shortLabel: string | null): Promise<void>;
export function setDefaultAxisValue(db: Db, companyId: string, valueId: string): Promise<void>;
// modifiers.ts
export function setOptionShortLabel(db: Db, companyId: string, optionId: string, shortLabel: string | null): Promise<void>;
export function setOptionAvailable(db: Db, companyId: string, optionId: string, available: boolean): Promise<void>;
export function setDefaultModifierOption(db: Db, companyId: string, groupId: string, optionId: string | null): Promise<void>;
// NO setModifierGroupPresentation (D-381): presentation is set at create only.
// createModifierGroup input gains `presentation?: GroupPresentation` (default 'standard').
// Eight setters in total (D-381; was nine).
// presentation.ts (new, pure)
export const SHORT_LABEL_MAX = { product: 14, category: 12, axisValue: 12, option: 12 } as const;
export const TILL_TILES_PER_CATEGORY = 12;
export const REMOVAL_PREFIX_DA = 'Uden ';
export function receiptNameFor(presentation: GroupPresentation, optionName: string): string;
export function isOverTileLimit(category: TillCategory): boolean;
```

**Behaviour of the setters:**
- Every setter takes `companyId`; a foreign or missing id gets `NOT_FOUND` (AC-11).
- Setters lock the owning row `FOR UPDATE` in the **existing lock order**: group before option,
  product before axis before value (D-352, D-358).
- An unchanged value is a no-op.
- Every new export is named in the barrel `index.ts`.

**Default swap, frozen (D-381).** This applies to `setDefaultAxisValue` and `setDefaultModifierOption`.
"Owning row" means the **axis** (`catalogue_option_axis`) or the **group**
(`catalogue_modifier_group`), not the value or option. In one transaction:
1. `SELECT … FOR UPDATE` the owning axis or group. That serialises concurrent swaps. Any lock the
   existing order puts before it is taken first.
2. Validate the target: active, belongs to **this** axis or group (otherwise `NOT_FOUND`), and
   eligible (AC-28, AC-29).
3. `UPDATE catalogue_axis_value SET is_default = false WHERE company_id = $1 AND axis_id = $2 AND is_default`
   (for a group, the same on `catalogue_modifier_option` / `group_id`).
4. `UPDATE … SET is_default = true WHERE company_id = $1 AND id = $3`. With `null`, this step is
   skipped (the clear only).

Steps 3 and 4 are **two statements, in that order**. One statement would trip the partial unique
index mid-update on Postgres, because the index is not deferrable. Test: swap A→B→A, then read back
exactly one flag on A, and confirm the DB index accepted every step.

**Changes to existing functions:**

| Function | Change |
|---|---|
| `createModifierGroup` | Optional `presentation`. If it is `'removal'`: refuses `min > 0` with `INVALID_RULE`, and refuses any priced initial option with `REMOVAL_PRICED`. |
| `updateModifierGroup` | Clears the default when the new rule is not 1/1. Refuses `min > 0` on a removal group with `INVALID_RULE`. |
| `addModifierOption` | Refuses a delta above 0 in a removal group with `REMOVAL_PRICED`. |
| `setOptionDelta` | Refuses a delta above 0 on **any** option of a removal group, **archived or not**, with `REMOVAL_PRICED` (D-381). |
| `restoreModifierOption` | Refuses with `REMOVAL_PRICED` when the group is removal and the option's **latest** delta is above 0 (D-381). Through the service that state is unreachable, so this is the belt for rows written outside the service, by a raw driver or by data from before 0006. |
| `archiveModifierOption`, `archiveAxisValue` | Clear `is_default` in the same statement. |

---

## 7. Build units

LANES R-2: **one open schema-touching branch per lane.** U-C7 is it, and it closes before U-C6 merges.

### U-C7 · Presentation fields: schema `0006`, setters, till-view projection

| | |
|---|---|
| **Branch / worktree** | `lane/catalogue-u-c7` · `C:/Users/magnu/Documents/GitHub/pos-worktrees/catalogue-u-c7` |
| **Base** | `lane/catalogue-u-c4` head `a067293`, which contains U-C1…U-C4. If U-C4 has merged to main by assignment time, use `origin/main` instead. U-C7 does not need U-C5. |
| **ACs** | 24 (amended), 27, 28, 29, 30, 31, 32, 33 (helper), 34. Keeps AC-13…AC-18 green. |
| **Depends on** | U-C4's code. **Parallel with:** nothing in-lane. U-C6 waits for it. |

**Goal.** One small additive migration, **eight** setters (D-381), and the till-view projection.
Nothing else.

**New files:**
- `db/migrations/0006_catalogue_presentation.sql` (§6.1, verbatim);
- `src/catalogue/presentation.ts`;
- `tests/catalogue/presentation.test.ts` (pure: `receiptNameFor`, `isOverTileLimit`, `SHORT_LABEL_MAX`);
- `tests/catalogue/presentation-db.test.ts` (AC-27…AC-31 on the DB);
- `tests/catalogue/till-view-projection.test.ts` (AC-32);
- `tests/catalogue/schema-0006.test.ts`. It finds the migration by its
  **`_catalogue_presentation.sql` suffix**, never by number (D-381). It checks AC-34: the file applies twice; it names only `catalogue_*`
  tables, which is a regex over the SQL; the CHECKs refuse 0- and over-length labels and an unknown
  presentation; the second default on an axis or group is refused by the DB).

**Edited files:**
- `src/catalogue/types.ts`, `errors.ts`, `categories.ts`, `products.ts`, `modifiers.ts`,
  `till-view.ts`, `articles.ts`, `seed.ts`, `index.ts`;
- `tests/catalogue/till-view.test.ts`, `seed.test.ts`, `real-sale.test.ts` (adds the AC-30 snapshot
  case), `tenant-c2.test.ts`, `tenant-c3.test.ts` (adds the new setters to the cross-tenant sweep).

**Shared files dragged along (R-2):**
- `tests/db/migrate.test.ts`: both applied lists gain `0006_catalogue_presentation`, and the count
  goes `5n` → `6n`. No new table, so `EXPECTED_TABLES` is unchanged.
- `tests/db/role-separation.test.ts`: the `PRIVILEGE_MATRIX` `updateColumns` per §6.1, a comment
  naming `0006_catalogue_presentation.sql`, and 7d's count `5n` → `6n`.
- `docs/ERD.md`: name the file in the header's "checked against" line, §7 and the Provenance
  paragraph; add the new columns to the catalogue `erDiagram` attribute blocks.
- `tests/compliance/field-contract.test.ts`: **no edit**, but it is ERD-driven. It fails unless
  `docs/ERD.md` names `0006_catalogue_presentation.sql` and draws **every** new column in the
  attribute blocks. Run it (D-381).
- `tests/db/migration-0002.test.ts`: **no edit**. Its applied-list checks are prefix checks (D-167).
  Re-check, do not assume (D-381).
- `tests/compliance/saft-sufficiency.test.ts`: **no edit**, but it must run and pass. U-C7 touches
  `listArticles` descriptions, which feed `articles` (D-381).
- Re-grep every pin of `0005` and of the migration count. **Do not trust this list alone.**

**Not touched:**
- `docs/CONTRACT.md` and `src/contract/types.ts`;
- `src/core`, `src/journal`, `src/receipt`;
- `apps/**`, `tools/lint/**`, `package.json` and `tsconfig.json`;
- any non-catalogue table or migration.

**Tests (every DB test on both legs):**

*Short labels*
- Set, clear and over-length are refused (service and DB).
- U+00AD is refused.
- `description` is unchanged after setting a short label.

*Defaults*
- **Axis default:** flag, re-flag (the old flag is cleared), archive clears it, and the fallback is
  the first value.
- **Modifier default:** on 1/1 ok; on 0/1, 0/N, 2/2 and a removal group `DEFAULT_NOT_ALLOWED`.
  `NOT_FOUND` for an option of **another group** of the same company, and for a foreign company's
  option. Changing the rule to 0/N clears it.
- **Swap A→B→A** on an axis and on a group, per the frozen procedure (D-381).
- **Fallback (D-381):**
  - a 1/1 group with no flag defaults to its first active, available option;
  - a flagged-but-unavailable option may be set, and the till view skips it to the next available option;
  - with every option unavailable, `defaultOptionIds` is `[]` and `required` is `true`.

*Removal*
- Create a removal group with a priced option: `REMOVAL_PRICED`.
- `setOptionDelta` 500 on an active option of a removal group: `REMOVAL_PRICED`.
- `setOptionDelta` 500 on an **archived** option of a removal group: `REMOVAL_PRICED` (D-381).
- **Restore belt (D-381):** archive an option of a removal group, plant a priced row by raw SQL
  (`INSERT INTO catalogue_option_price …` amount 500), then call `restoreModifierOption`. It gives
  `REMOVAL_PRICED` and the option stays archived. Raw SQL is used because the service can no longer
  produce that state.
- Removal with min 1, at create and via `updateModifierGroup`: `INVALID_RULE`.
- No exported function changes `presentation`; a barrel scan confirms there is no
  `setModifierGroupPresentation`.
- `receiptName` reads "Uden Løg".
- `listArticles` shows the same text.

*Snapshot (`real-sale.test.ts`)*
- U-C7 switches the line helper's option description to `option.receiptName` (D-381).
- Finalise a sale with *Sandwich med kylling* + *Uden Løg*.
- **Before any change**, assert "Uden Løg" in the issued receipt text **and** in the payload line's
  `description`.
- Rename *Løg* → *Rødløg*. `getTillView` now shows "Uden Rødløg".
- The stored receipt re-renders byte-identical, and `verifyStoredReceipt` is intact.
- No presentation flip is tested: none exists (D-381).

*Availability*
- The toggle round-trips.
- Unavailable products and options are still emitted.
- No history row is appended.

*Projection*
- Run over the seed **and** general fixtures (AC-32, D-381). The fixtures are: a sparse 2-axis grid
  whose flagged default tuple is archived; a 3-axis grid; an axis with no flag; an axis whose flagged
  value is archived.
- Invariant on every fixture: the `isDefault` values resolve to `defaultVariantId`.
- In the sparse fixture, `isDefault` follows `defaultVariantId`'s own values.
- A three-axis product: every emitted variant is reachable by exactly one tuple.
- `TillAxis.kind === 'variant'` and `TillModifierGroup.kind === 'modifier'` everywhere.

*Other*
- Cross-tenant: every new setter called with company B's ids → `NOT_FOUND`, and the row is unchanged.
- The AC-6 / AC-8 / AC-9 scans stay green; no new `DELETE`.

**Gates:**
- an independent `agent-team:code-reviewer` pass. It covers grants, so this counts as a
  **permissions diff**, and the reviewer checks that the column list is the minimum;
- then `agent-team:verifier`;
- then CI on **both** legs, confirming `schema-0006` and `role-separation` executed on Postgres 17
  as `pos_app`.

**Verifier smoke:**
- On fresh PGlite, run `migrate`, seed, then dump `getTillView` as JSON.
- Check Caffè latte: `axes[0].values` is Lille (default) and Stor; `defaultVariantId` is Lille;
  `basePriceInclMinor` is `4000n` (Sødmælk 0 is the default milk); Mælk `defaultOptionIds` holds
  Sødmælk.
- Check *Sandwich med kylling*: its `Uden` group carries `receiptName` "Uden Løg".
- Set Cappuccino unavailable and see `available: false`, still listed.
- Confirm the CI legs.

**On READY:** the driver integrates it alone: it touches migrations (LANES §R-2, "integrates alone").
Expect a number clash with `saft`. Whichever merges second renumbers, following the 0005 header's
site list.

### U-C6 · Danish owner UI + till preview (amended)

| | |
|---|---|
| **Branch / worktree** | `lane/catalogue-u-c6` · `…/pos-worktrees/catalogue-u-c6` |
| **Base** | `lane/catalogue-u-c5` (gated head `9cc8018`) with U-C7's gated head merged in. Once both are on main, use `origin/main`. |
| **ACs** | 22, 23, 25 (PLAN §1), 33 (warning), 35. Keeps 19/20/21 green. |
| **Depends on** | U-C5 and U-C7. |

**Files.** As in PLAN §3:
- `apps/catalogue-admin/pages/*.ts`;
- `text-da.ts`;
- `static/admin.css`;
- `routes.ts` extensions;
- `tests/catalogue/admin/pages.test.ts`, `preview.test.ts`, `text-da.test.ts`.

**New routes**, all `POST` and `kind: 'write'`; AC-21's table test covers them automatically:
- short label (×4);
- default (×2);
- available (×2).

There is **no presentation route** (D-381). The *Fravalg* preset is chosen only on the
create-group form, and on an existing group it is shown read-only.

Short-label inputs carry `maxlength` matching `SHORT_LABEL_MAX`, but the server-side refusal is the
real check.

**Tests (adds to PLAN's list):**
- Each new field renders and posts.
- The *Fravalg* preset creates a removal group with 0/∞ and has no price input.
- *Standard* appears only on size values and on 1/1 groups.
- The tile-limit warning appears at the 13th active product, and the save still succeeds.
- The preview renders `shortLabel ?? name` on tiles and chips, marks defaults, shows "Uden …" chips,
  and greys unavailable items. It still has no `<form>` and is `kind: 'read'`.
- Escaping holds for short labels in element and attribute context, with both hostile strings.

**Gates:**
- dedicated security review (§1 tripwire; D-168's conditions);
- verifier;
- CI on both legs.

**Verifier smoke:**
- **PLAN's AC-25 run:** T1–T4 in a real browser against Café Prøve, with screenshots of each success
  key. Report "completable", never "usable". KR1.3 stays **unmeasured** (S-3).
- **New fields:** set a short label on *Gulerodskage* ("Gulerod") and see it on the preview tile;
  make *Havre* the Mælk default and see the preview mark it; add a *Fravalg* group to *Vegetarsandwich*
  and see "Uden …" chips; untick *Kan sælges* on *Brownie* and see it greyed; push a category to 13
  products and see the warning.
- **Browser:** no CSP violations in the console.

---

## 8. Definition of Ready (tech-lead verification)

| Check | U-C7 | U-C6 |
|---|---|---|
| ACs testable, frozen wording | ✓ §5 (AC-27…AC-34) | ✓ PLAN §1 + AC-33/AC-35 |
| RESEARCH + PLAN passed reviewer check | RESEARCH/PLAN ✓ (D-167). **This amendment:** plan check of `cc36bb2` returned **PASS-WITH-FIXES**, and all ten fixes are folded in (D-381). ✓ | same |
| Contract stub landed | §6 is the stub; U-C7 lands it | U-C7 gated |
| Spike / engine risk retired | Partial unique index and `ADD COLUMN IF NOT EXISTS`, both stock PG. Retired by U-C7's own CI on **both** legs before U-C6 is assigned. No external integration. | U-C7 green both legs |
| Owned paths disjoint from open units | ✓ U-C5 does not touch `src/catalogue/**`; U-C7 does not touch `apps/` | ✓ |
| One open schema branch in the lane | **U-C7 is it** | no schema |
| §1 stop open | none | none (S-1-A answered, D-168) |
| Four risks | Unchanged from PLAN §4. Usability is still instrumented, not measured (S-3). | same |

**DoR for U-C7: met** once the D-381 fixes commit lands. The plan check was PASS-WITH-FIXES, and the
fixes were applied in the same way as D-167's.

---

## 9. Revisit triggers

- **UQ-1 round 1 reports.** Re-read P21 (inline variant group), Q1 (sizes) and Q9 (fast path). If B
  wins, an `inline_axis` flag or the "position 1" rule is the additive next step.
- **A real menu needs per-item defaults or hidden options** (P11). Add override columns to
  `catalogue_product_modifier_group` (D-376).
- **Item 4 opens.** Hand it four things:
  - `TillOption.receiptName` is the **ONLY** source item 4 may use for an option line's
    `description`. Never `name`, and never `shortLabel` (D-381).
  - `shortLabel` is tile and chip text only.
  - **Sparse grids exist.** A value tuple with no emitted variant must be disabled.
  - A `required` 1/1 group with `defaultOptionIds: []` means every option is unavailable, so the
    barista must tap.

  `colourToken` is item 4's own call.
