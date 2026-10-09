# PLAN: item 3 · Menu & catalogue admin

**Phase 4 artifact.** Written 2026-10-01 by tech-lead (plan subagent), lane `catalogue`, branch
`lane/catalogue`. **Inputs:** `SPEC.md` (AC-1…AC-26), `RESEARCH.md` (R-1…R-8, §4 unit cut, §6 SPEC
changes), `DISCOVERY.md`, D-140…D-163. **Decisions this phase: D-164…D-166.** Builds against contract
**v1.6.0**; item 3 bumps **no** contract version (D-161).

> **This PLAN is the source of truth for the acceptance criteria.** `SPEC.md` is not edited. Where §1
> below words an AC differently from SPEC §4, the §1 wording wins, and every unit, reviewer and
> verifier works from §1.

**Review amendments (D-167).** The plan review returned PASS-WITH-FIXES (nine findings); all are folded in
below. Search this file for "D-167" to find each change.

**Proto reconciliation (2026-10-04, D-373…D-380).** `RECONCILE-PROTO.md` amends this plan in four
ways. It adds AC-27…AC-35. It amends AC-24 (the seed) and U-C6. It adds unit **U-C7**, an additive
migration `0006_catalogue_presentation` with setters and the till-view projection, which comes before
U-C6. For those items it takes precedence over §1 and §3.

**`proto` re-check (D-154's debt, discharged 2026-10-01).** `git fetch origin`, then
`.planning/checkout-prototype/FINDINGS.md` is **absent on `origin/main` and on `origin/lane/proto`**
(proto holds only `DISCOVERY.md`, head `a769e38`). No "For catalogue" section exists, so D-141's model
stays a logged assumption. Its expected impact is on presentation (U-C6 / item 4), not on the schema.
**U-C6's DoR re-checks** before its UI is frozen; if the section has landed by then, U-C6 reconciles
the screens, and a data-shape conflict goes back to tech-lead before any schema change.

---

## 0. Shape of the phase

```
U-C1 schema + contract stub ──► U-C2 core service ──┐
                           └──► U-C3 modifiers ─────┴──► U-C4 till view, articles, seed, boundaries
                                                              │      ══► lane/catalogue READY (opens item 4)
                                                              └──► U-C5 admin HTTP shell ──► U-C6 Danish UI + preview
                                                                   (built + reviewed; MERGE waits on S-1-A)
```

- **Contract foundation first.** U-C1 lands the whole schema plus the frozen TypeScript contract
  (`src/catalogue/types.ts`, `vat.ts`, `errors.ts`) before any logic unit starts. No later unit
  touches `db/migrations/**`, so the lane has exactly **one** schema-touching branch, and it closes first
  (LANES R-2).
- **Spikes.** No external integration risk exists (no SDK, no auth, no payment). The engine-specific
  constructs (`UNIQUE NULLS NOT DISTINCT`, identity columns, `DISTINCT ON`) are retired by U-C1's own CI
  run on **both** legs, before U-C2/U-C3 are assigned. R-1/R-6 (option lines, zero amounts) were
  probe-retired on PGlite; U-C4's AC-14 test retires them on Postgres 17. That ordering is the spike
  gate for this phase.
- **Plan-time probe (throwaway, outside the repo, 2026-10-01).** §2.1's DDL, extracted from this file,
  applied **twice** on PGlite 0.5.8 after `migrate()`: 10 tables; a duplicate all-NULL base variant, a
  cross-tenant product, `vat_code '2'`, a −1 price, a 0/0 group and a 4th axis were all refused; a 0 price
  and a 1/1 group were accepted; `seq` reads back as `bigint`. **Postgres 17 is unproven** until U-C1's CI.
- **S-1-A** (human, open) blocks only the **merge** of U-C5/U-C6. Both are built and reviewed on their
  own branches and never merged into `lane/catalogue` before the answer (D-164).

## 1. Amended acceptance criteria (source of truth)

Verification: **U** unit test · **DB** integration test on PGlite locally **and** both CI legs ·
**R** code review · **V** verifier on the rendered admin · **CI** both legs green for the exact head.
"Amended" marks a change from SPEC §4, with its source.

| AC | Final wording | Unit | Verify |
|---|---|---|---|
| AC-1 | A category can be created, renamed, reordered, archived and restored. Order persists and is the till view's order. Archiving a category hides it **and its products** from the till view without changing the products' own state; restoring brings them back (D-165). | C2 (C4 for till order) | DB |
| AC-2 | A product is created in an **active** category with a name, one price and a VAT class (default `'1'`), and can later be edited (name, category, class), archived and restored. Moving a product into an **archived** category is refused with `PARENT_ARCHIVED` (D-167). Names are edited **in place, without history** (D-167): `articles.artDesc` is the current name and each sold line keeps its own snapshot description. The sellable unit is the variant: a product with no axes has exactly one variant. | C2 | DB |
| AC-3 | A product takes 0..3 named axes; a 4th is refused by the service **and** by the DB (`axis_position` 1..3, unique per product). Each combination is one variant with its own absolute price and its own `artID`. **Adding an axis** (with ≥ 1 value) archives the current active variants and creates the cross product of **every** existing variant combination (active **and** archived) with the new values. **Adding a value** crosses it with **all** values of the other axes (active and archived). A new variant that involves an archived axis value, or that extends an archived variant, is **created archived**; every new variant is priced at the latest price of the variant it extends (`addAxis`) or at the given price (`addAxisValue`) (D-167). **Archiving a value** archives its variants. **Every restore** (`restoreVariant`, `restoreAxisValue`, `restoreProduct`) restores only variants whose filled-axis count equals the product's current axis count and whose axis values are all active: restoring a variant superseded by a later axis is refused with `VARIANT_SUPERSEDED`, and one with an archived value with `PARENT_ARCHIVED` (D-167). Axes themselves are permanent in M1 (D-165). A variant's class defaults to the product's and can be overridden. T4's grid (S/M/L × sort/hvid) yields 6 variants with 6 distinct `artID`s. | C2 | DB |
| AC-4 | Modifier groups are reusable: one group attaches to many products, with an ordered set of groups per product and ordered options per group. Rule: `0 ≤ min`, and `max ≥ max(min, 1)` or unbounded (`null`); `min ≤` the group's active option count. Violations are refused with a Danish message. Archiving an option that would break `min` is refused. **Detaching a group archives the link row** (no `DELETE`, AC-6); re-attaching restores it (D-165). | C3 | U + DB |
| AC-5 | An option has a name, a delta in integer øre **≥ 0** (negative refused) and its own `artID`. It has no VAT field; its effective class is the sold variant's (D-157). | C3 | U + DB |
| AC-6 | No code path under `src/catalogue/**` or `apps/catalogue-admin/**` issues `DELETE`. Enforced by a source-scan test shown to fail on a planted `DELETE`. Archived rows stay resolvable by id and by `artID`. | C2 (scan), C4 (extends to apps) | U + R |
| AC-7 | **Amended (RESEARCH §6.1).** Prices are VAT-inclusive integer øre (`bigint`) in DKK; no ex-VAT price column; no float on the price path. `parseDanishPrice` accepts `42`, `42,00`, `42,5` → 4200, 4200, 4250 and refuses `42,005`, `-1`, `abc`, `""`, `42.50`, `1.000`. **Price 0 is accepted** for variants and option deltas. | C1 (parser, DDL), C2 | U + DB |
| AC-8 | **Amended (RESEARCH §6.2).** Every change to a variant price or option delta appends one history row holding the **new** amount and `recorded_at`, ordered by identity `seq`. "Old" is the previous row; row 1 is the creation price. Setting an unchanged price appends nothing. The current price is the highest-`seq` row. No service path updates or deletes history (scan test, planted `UPDATE` fails). History survives archiving. Stated in code and docs as **application-layer only — never "DB-protected"**. | C2 (variants), C3 (options) | U + DB |
| AC-9 | `artID` is system-assigned at creation: `'V'`/`'M'` + 32 lowercase hex (33 chars, ≤ 36); category `art_group_id` is `'G'` + 32 hex. Unique per company including archived rows (`UNIQUE (company_id, art_id)` per table; disjoint prefixes make it company-wide). No function or UI field can change it: a planted-failure scan proves no `UPDATE` in `src/catalogue/**` sets `art_id` or `art_group_id` (D-167). Archive-then-recreate with the same name yields a **new** `artID`. | C1 (DB, generator), C2 (service) | DB |
| AC-10 | **Amended (RESEARCH §6.3).** Exactly two classes, as a frozen code constant `VAT_CLASSES` in `src/catalogue/vat.ts` (no class table): `'1'` → standard `'1'`, 2500 bp, `Moms 25%`, default; `'0'` → standard `'0'`, 0 bp, `Moms 0%`, **provisional** (D-158). The DB refuses any other code by `CHECK`; the service refuses it too. No function writes rates or labels. **Every emitted `taxRule` sets `vatCode`.** | C1 (const + CHECK), C2 | U + DB |
| AC-11 | Every catalogue table has `company_id NOT NULL` → `company`, child tables reach parents through composite `(company_id, parent_id)` FKs, and every service function takes `companyId`. Company A cannot read, edit, archive, reorder or attach company B's rows by id. A target id that is missing or foreign gets `NOT_FOUND`. An id inside a reorder list that is missing, unknown, archived or foreign gets `REORDER_MISMATCH`, the **same code for all four**, so a foreign id is indistinguishable from an unknown one (no existence leak; D-167). A direct cross-tenant insert is refused by the DB. | C1 (DB), C2/C3 (service) | DB |
| AC-12 | M1 tables carry no location column. The per-location override (item 14) is a **new** table `catalogue_variant_location_price` (same columns + `location_id`), resolved latest-location-row-else-latest-company-row; `getTillView` gains an optional `locationId`. No existing row or column migrates. | C1 | R |
| AC-13 | **Amended (RESEARCH §6.4, D-166).** `getTillView(db, companyId)` returns the active catalogue in admin order: categories → products → variants, with each product's attached groups in order. Archived rows (and products whose category is archived) are excluded; a product with no active variant is omitted; a group with no active option is omitted. A price edit is visible on the next call. Per variant: `variantId`, `artId`, `description` (product name and axis values joined by `", "`, ≤ 255), `unitPriceInclMinor`, `vatCode`, `taxRule` (a **built `TaxRuleV1`**, the type `finaliseSale` asserts, with `vatCode` set), `categoryId`, `artGroupId`. Per group: `groupId`, `name`, `min`, `max`, ordered options (`optionId`, `artId`, `name`, `deltaInclMinor`). **An option line's tax rule is its variant's `taxRule`** (D-157); it is stated once per variant, not repeated per option. Not supplied: `nr`, `lineId`, `lineType`, `qnt`, `lineAmntExMinor` (item 4, D-155). | C4 | U + DB |
| AC-14 | **Amended (RESEARCH §6.5, D-160).** Seed Café Prøve; script T1 (Chai latte 42,00 + Mælk 1/1) through the service; read the till view; build lines for **Cappuccino + Sødmælk** (Cappuccino carries *Mælk* 1/1, so a choice is required; this also supplies the **0,00** option line) and for **Chai latte + Havre** — **one line per selected option, after its parent**, `qnt` = parent's, `lineAmntIn` = delta × qnt, `taxRule` = the variant's (D-167). Each selection passes `validateModifierSelection` first. `finaliseSale` succeeds; the receipt renders the expected descriptions, amounts and `Moms 25%`. Then edit the price and archive the product: re-rendering the stored sale is **byte-identical** (C7). | C4 | DB |
| AC-15 | Pure `validateModifierSelection(group, chosenOptionIds)` (group = a till-view group or anything with `min`, `max`, `options[].optionId`) accepts/refuses correctly: exactly-one (1/1), up-to-N (0/N), unbounded (0/∞), below min, above max, duplicate option, archived or foreign option. | C3 | U |
| AC-16 | `listArticles(db, companyId)` returns every `artID` ever assigned (archived included), variants and options, each with current description, `categoryId`/`artGroupId` (null for options), `dateOfEntry` source (`createdAt`) and `archived`. | C4 | DB |
| AC-17 | A test fails if any file under `src/core/`, `src/journal/` or `src/receipt/` imports `src/catalogue/`, directly or transitively; if any file under `src/catalogue/` imports anything outside §2.4's **allow-list** (`src/contract/types`, `src/core/tax`, `src/core/money`, `src/format/**`, `src/db/port`, `node:*`; an allow-list, not a deny-list, D-167); and if anything under `apps/catalogue-admin/` reaches `src/core/finalise`, `src/core/correction` or `src/journal/`, directly or transitively. Each check is shown to fail on a planted import. | C4 | U |
| AC-18 | Scripting T1–T4 through the service leaves every `JOURNAL_TABLES` row count unchanged. Catalogue tables are not added to the journal's protected set or to `tools/lint/**`. | C4 | DB |
| AC-19 | The listen host is the module constant `LISTEN_HOST = '127.0.0.1'`; no env var, flag or config changes it (the port may be configured). Tests assert the bound address and scan that the host is not derived from `process.env`/argv. The verifier confirms a connection to the machine's LAN address is refused. | C5 | U + V |
| AC-20 | **Amended (RESEARCH §6.6, D-163; DC-21 strict same-origin; DC-22 CSP + `Connection: close` + hardened clientError).** Before routing, a pure `guard()`: `Host` not `127.0.0.1:<port>` or `localhost:<port>` → **403**; any method other than GET/HEAD with `Origin` missing or not `http://127.0.0.1:<port>` / `http://localhost:<port>` → **403**. No `Access-Control-*` header ever. Every response carries `Content-Security-Policy: default-src 'self'; base-uri 'none'; script-src 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'` *(amended DC-22, BUILD-DECISIONS)*, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` *(amended D-388: `no-referrer` makes a browser send `Origin: null` on same-origin form POSTs, which the guard refuses)*. Every owner-supplied string is HTML-escaped on output by one `escapeHtml` that escapes `& < > " '`. It is tested in **element** context with a stored `<script>` product name and in **attribute** context with a name such as `" autofocus onfocus=alert(1) x="` (D-167). Static files are served from a fixed in-memory allow-list keyed by URL path, with no filesystem path join from request input. | C5 (C6 keeps escaping) | U + R |
| AC-21 | A test enumerates the route table: only catalogue routes and the preview; none sells, refunds, corrects or finalises (D-107). The same test asserts that **every GET route has `kind: 'read'`** and **every `kind: 'write'` route is POST** (D-167); it runs over the full table, so U-C6's additions stay covered. | C5 (C6 extends) | U + R |
| AC-22 | Danish owner UI, prices shown as `42,00 kr`, terms *Kategori, Vare, Variant, Tilvalgsgruppe, Tilvalg, Pris, Moms*. UA-1 presets *Vælg præcis én* / *Vælg op til N* / *Valgfri, så mange de vil*, raw min/max only under *Avanceret*. UA-2 one price, then "Tilføj størrelser/varianter" → price table; Tilvalg in a visibly separate section. UA-3 a group created inline is offered on the next product. UA-4 *Moms 25 %* preselected, no VAT screen. UA-6 price field reads "Gælder fra næste salg". Danish validation errors, no stack traces. Banner: the admin's data resets to Café Prøve on restart (RESEARCH §6.7). | C6 | V |
| AC-23 | Read-only till preview, one tap from a saved product, rendered from `getTillView`; no write controls; issues no state-changing request. | C6 | U + V |
| AC-24 | Seed "Café Prøve": 30–60 active variants across *Varme drikke, Kolde drikke, Kage, Frokost*; reusable *Mælk* group (Sødmælk 0,00 / Havre 5,00 / Soja 5,00, rule 1/1); Cappuccino 38,00 with one size and *Mælk* attached (T2); **no** Chai latte (T1's precondition) and no T-shirt (T4's); only class `'1'`. Loads into a company with no categories; a second call writes nothing. | C4 | DB |
| AC-25 | On the rendered admin against Café Prøve the verifier performs T1, T2, T3, T4 against DISCOVERY §8's success key, with evidence. Proves *completable*, not *usable by owners* (KR1.3 stays **unmeasured**, S-3). | C6 | V |
| AC-26 | Every unit's pushed head is green on **both** CI legs; a leg that did not execute is **unproven**. | all | CI |

**Admin data source (RESEARCH §6.7, folded into SPEC §3 by this PLAN):** the admin process uses an
in-memory PGlite from `createPGliteDriver()`, migrated and seeded on boot; it never calls `createDb()`
and never reads `DATABASE_URL`.

## 2. Frozen contracts (U-C1 lands these; later units implement, never widen)

A coder who needs a change here **stops and escalates to tech-lead** (tech-lead.md, contract
foundation). Adding a *new* function in a unit's own module is not a contract change; changing a
signature or type below is.

### 2.1 Migration `db/migrations/0003_catalogue.sql` — full DDL

Number provisional: `o4` also claims `0003`; the driver renumbers whichever merges second (R-2/R-5).
Plain SQL, idempotent, DDL only: no `ALTER` of an existing table, no `DO $$`, no functions/triggers, no
`INSERT`/`UPDATE`/`DELETE`. One column per line (the `field-contract.test.ts` parser relies on it).

```sql
-- ============================================================================
-- 0003_catalogue.sql — item 3 (menu & catalogue), build unit U-C1.
--
-- Frozen contract: `.planning/menu-catalogue/PLAN.md` §2.1, transcribed here.
--
--  * PLAIN SQL ONLY, IDEMPOTENT (`IF NOT EXISTS` throughout), DDL ONLY. No existing table is
--    altered. The same file applies byte-for-byte to PGlite and Postgres 17.
--  * TENANT KEY EVERYWHERE (AC-11). Every table carries `company_id`; every child reaches its parent
--    through a composite (company_id, parent_id) FK, so the DB itself refuses a cross-tenant attach.
--  * ARCHIVE, NEVER DELETE (AC-6). Rows end with `archived_at`, never with a DELETE.
--  * PRICES ARE VAT-INCLUSIVE bigint ØRE (AC-7). There is no ex-VAT column and no float. The current
--    price is the highest-`seq` history row; there is no current-price column to drift (AC-8).
--  * APPEND-ONLY PRICE HISTORY IS APPLICATION-LAYER ONLY. Nothing in this file stops an UPDATE or
--    DELETE on the *_price tables. Do not describe them as DB-protected.
--  * NO LOCATION COLUMN (AC-12). Per-store prices are a new table in item 14.
--  * Name bounds keep `product + ", " + up to three axis values` within transaction_line.description's
--    255 (0002 §3): 80 + 3 × (2 + 40) = 206.
-- ============================================================================

CREATE TABLE IF NOT EXISTS catalogue_category (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    art_group_id  text        NOT NULL CHECK (art_group_id ~ '^G[0-9a-f]{32}$'),
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (company_id, art_group_id)
);
CREATE INDEX IF NOT EXISTS catalogue_category_company_idx ON catalogue_category (company_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_product (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    category_id   uuid        NOT NULL,
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    vat_code      text        NOT NULL DEFAULT '1' CHECK (vat_code IN ('1', '0')),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    FOREIGN KEY (company_id, category_id) REFERENCES catalogue_category (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_product_category_idx ON catalogue_product (company_id, category_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_option_axis (
    id             uuid        PRIMARY KEY,
    company_id     uuid        NOT NULL REFERENCES company (id),
    product_id     uuid        NOT NULL,
    name           text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    axis_position  smallint    NOT NULL CHECK (axis_position BETWEEN 1 AND 3),
    created_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (product_id, axis_position),
    FOREIGN KEY (company_id, product_id) REFERENCES catalogue_product (company_id, id)
);

CREATE TABLE IF NOT EXISTS catalogue_axis_value (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    axis_id       uuid        NOT NULL,
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    FOREIGN KEY (company_id, axis_id) REFERENCES catalogue_option_axis (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_axis_value_axis_idx ON catalogue_axis_value (company_id, axis_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_variant (
    id               uuid        PRIMARY KEY,
    company_id       uuid        NOT NULL REFERENCES company (id),
    product_id       uuid        NOT NULL,
    art_id           text        NOT NULL CHECK (art_id ~ '^V[0-9a-f]{32}$'),
    axis_value_1_id  uuid,
    axis_value_2_id  uuid,
    axis_value_3_id  uuid,
    vat_code         text        CHECK (vat_code IN ('1', '0')),
    sort_order       integer     NOT NULL CHECK (sort_order >= 0),
    archived_at      timestamptz,
    created_at       timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (company_id, art_id),
    UNIQUE NULLS NOT DISTINCT (product_id, axis_value_1_id, axis_value_2_id, axis_value_3_id),
    CHECK ((axis_value_2_id IS NULL OR axis_value_1_id IS NOT NULL)
       AND (axis_value_3_id IS NULL OR axis_value_2_id IS NOT NULL)),
    FOREIGN KEY (company_id, product_id) REFERENCES catalogue_product (company_id, id),
    FOREIGN KEY (company_id, axis_value_1_id) REFERENCES catalogue_axis_value (company_id, id),
    FOREIGN KEY (company_id, axis_value_2_id) REFERENCES catalogue_axis_value (company_id, id),
    FOREIGN KEY (company_id, axis_value_3_id) REFERENCES catalogue_axis_value (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_variant_product_idx ON catalogue_variant (company_id, product_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_variant_price (
    seq                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id         uuid        NOT NULL REFERENCES company (id),
    variant_id         uuid        NOT NULL,
    amount_incl_minor  bigint      NOT NULL CHECK (amount_incl_minor >= 0),
    currency           text        NOT NULL DEFAULT 'DKK' CHECK (currency = 'DKK'),
    recorded_at        timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (company_id, variant_id) REFERENCES catalogue_variant (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_variant_price_current_idx ON catalogue_variant_price (variant_id, seq DESC);

CREATE TABLE IF NOT EXISTS catalogue_modifier_group (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    min_select    integer     NOT NULL DEFAULT 0 CHECK (min_select >= 0),
    max_select    integer,
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    CHECK (max_select IS NULL OR max_select >= GREATEST(min_select, 1))
);
CREATE INDEX IF NOT EXISTS catalogue_modifier_group_company_idx ON catalogue_modifier_group (company_id);

CREATE TABLE IF NOT EXISTS catalogue_modifier_option (
    id            uuid        PRIMARY KEY,
    company_id    uuid        NOT NULL REFERENCES company (id),
    group_id      uuid        NOT NULL,
    art_id        text        NOT NULL CHECK (art_id ~ '^M[0-9a-f]{32}$'),
    name          text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (company_id, id),
    UNIQUE (company_id, art_id),
    FOREIGN KEY (company_id, group_id) REFERENCES catalogue_modifier_group (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_modifier_option_group_idx ON catalogue_modifier_option (company_id, group_id, sort_order);

CREATE TABLE IF NOT EXISTS catalogue_option_price (
    seq                bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id         uuid        NOT NULL REFERENCES company (id),
    option_id          uuid        NOT NULL,
    amount_incl_minor  bigint      NOT NULL CHECK (amount_incl_minor >= 0),
    currency           text        NOT NULL DEFAULT 'DKK' CHECK (currency = 'DKK'),
    recorded_at        timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (company_id, option_id) REFERENCES catalogue_modifier_option (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_option_price_current_idx ON catalogue_option_price (option_id, seq DESC);

CREATE TABLE IF NOT EXISTS catalogue_product_modifier_group (
    company_id    uuid        NOT NULL REFERENCES company (id),
    product_id    uuid        NOT NULL,
    group_id      uuid        NOT NULL,
    sort_order    integer     NOT NULL CHECK (sort_order >= 0),
    archived_at   timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (product_id, group_id),
    FOREIGN KEY (company_id, product_id) REFERENCES catalogue_product (company_id, id),
    FOREIGN KEY (company_id, group_id) REFERENCES catalogue_modifier_group (company_id, id)
);
CREATE INDEX IF NOT EXISTS catalogue_product_modifier_group_group_idx ON catalogue_product_modifier_group (company_id, group_id);
```

**Rules the DB cannot hold, owned by the service** (C2/C3): `min ≤ active options`; archiving an option
that breaks `min`; a variant's axis values belong to its own product's axes at the matching position;
names are trimmed and NFC-normalised before insert (finalise NFCs line text, so the till description
must already be NFC); `sort_order` is written dense `0..n-1` by every reorder, and ties are broken by
`id` (it is deliberately not `UNIQUE`, so a reorder needs no deferred constraint).

**Fallback (coder-level, pre-authorised):** if either CI leg rejects `UNIQUE NULLS NOT DISTINCT`, replace
that one constraint with two partial unique indexes (`… WHERE axis_value_1_id IS NULL` on `product_id`,
and the full tuple `WHERE axis_value_1_id IS NOT NULL` with `COALESCE` on 2/3) and log it in the unit's
PR body. Nothing else in the DDL may change without tech-lead.

### 2.2 `src/catalogue/types.ts` — the till-view contract (item 4 consumes this)

```ts
import type { MinorUnits } from '../contract/types';
import type { TaxRuleV1 } from '../core/tax';

export type VatClassCode = '1' | '0';

export interface VatClass {
  readonly vatCode: VatClassCode;          // internal code: ctLine/vat/vatCode -> vatCodeDetails
  readonly standardVatCode: '1' | '0';     // code list v1.3.0 §3
  readonly rateBasisPoints: bigint;        // 2500n | 0n
  readonly label: string;                  // 'Moms 25%' | 'Moms 0%'
  readonly provisional: boolean;           // true for '0' (D-158, Q-S5-1)
}

/** max === null means unbounded. */
export interface ModifierRule { readonly min: number; readonly max: number | null; }

export interface TillView {
  readonly companyId: string;
  readonly currency: 'DKK';
  readonly categories: readonly TillCategory[];
}
export interface TillCategory {
  readonly categoryId: string;
  readonly artGroupId: string;             // -> SAF-T basics type 04 (D-161); NOT the uuid
  readonly name: string;
  readonly products: readonly TillProduct[];
}
export interface TillProduct {
  readonly productId: string;
  readonly categoryId: string;
  readonly name: string;
  readonly variants: readonly TillVariant[];            // >= 1
  readonly modifierGroups: readonly TillModifierGroup[];
}
export interface TillVariant {
  readonly variantId: string;
  readonly productId: string;
  readonly categoryId: string;
  readonly artGroupId: string;
  readonly artId: string;
  readonly description: string;            // "Latte, Stor"; <= 255
  readonly axisValues: readonly string[];  // in axis_position order; [] for a no-axis product
  readonly unitPriceInclMinor: MinorUnits;
  readonly vatCode: VatClassCode;          // effective: variant override ?? product class
  readonly taxRule: TaxRuleV1;             // built by buildTaxRule, vatCode set; ALSO the rule of every option line sold with it (D-157)
}
export interface TillModifierGroup {
  readonly groupId: string;
  readonly name: string;
  readonly min: number;
  readonly max: number | null;
  readonly options: readonly TillOption[]; // >= 1, active only, in order
}
export interface TillOption {
  readonly optionId: string;
  readonly groupId: string;
  readonly artId: string;
  readonly name: string;
  readonly deltaInclMinor: MinorUnits;
}

export interface ArticleRow {
  readonly artId: string;
  readonly kind: 'variant' | 'option';
  readonly description: string;            // current; product name + values, or option name
  readonly categoryId: string | null;      // null for options
  readonly artGroupId: string | null;      // null for options
  readonly createdAt: Date;                // item 16 renders dateOfEntry (Copenhagen date)
  readonly archived: boolean;
}

export interface PriceHistoryRow {
  readonly seq: bigint;
  readonly amountInclMinor: MinorUnits;
  readonly recordedAt: Date;
}

/** Shape the selection validator needs; a TillModifierGroup satisfies it. */
export interface SelectionRuleSource {
  readonly min: number;
  readonly max: number | null;
  readonly options: readonly { readonly optionId: string }[];
}
export type SelectionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'BELOW_MIN' | 'ABOVE_MAX' | 'DUPLICATE_OPTION' | 'UNKNOWN_OPTION'; readonly messageDa: string };
```

### 2.3 `src/catalogue/vat.ts` and `src/catalogue/errors.ts` (U-C1)

```ts
// vat.ts
export const VAT_CLASSES: Readonly<Record<VatClassCode, VatClass>>;  // frozen (Object.freeze, deep)
export const DEFAULT_VAT_CODE: VatClassCode;                          // '1'
export function isVatClassCode(value: unknown): value is VatClassCode;
export function taxRuleFor(code: VatClassCode): TaxRuleV1;            // buildTaxRule({label, rateBasisPoints, vatCode})

// errors.ts
export type CatalogueErrorCode =
  | 'NOT_FOUND' | 'INVALID_NAME' | 'INVALID_PRICE' | 'INVALID_VAT_CLASS' | 'AXIS_LIMIT'
  | 'AXIS_VALUES_REQUIRED' | 'INVALID_RULE' | 'RULE_EXCEEDS_OPTIONS' | 'ARCHIVE_BREAKS_MIN'
  | 'REORDER_MISMATCH' | 'PARENT_ARCHIVED' | 'ALREADY_ATTACHED' | 'VARIANT_SUPERSEDED';   // D-167
export class CatalogueError extends Error {
  readonly code: CatalogueErrorCode;
  readonly messageDa: string;   // owner-facing Danish; never a stack trace or SQL
  constructor(code: CatalogueErrorCode, messageDa: string, detail?: string);
}
```

### 2.4 Service signatures (implemented by C2/C3/C4; frozen here)

All take `(db: Db, companyId: string, …)`; every mutation runs in `db.transaction`; ids are
`crypto.randomUUID()` minted by the service. **Error codes for ids (D-167):** a missing or foreign *target* id
(the function's subject or parent argument) throws `NOT_FOUND`. In a `reorder*` list, any id that is missing,
unknown, archived or foreign, or a list that is not exactly the active set, throws `REORDER_MISMATCH`, one
code for all of these, so a foreign id cannot be told from an unknown one. Names are edited in place with no
history; only prices and deltas have history.
Price/delta appends lock the owning variant/option row `FOR UPDATE` first, so `seq` order equals
commit order.

```ts
// src/catalogue/price.ts (C1) — pure
export function parseDanishPrice(text: string): MinorUnits;            // throws INVALID_PRICE
export function formatDanishPrice(amount: MinorUnits): string;         // 4250n -> '42,50 kr'
// src/catalogue/artid.ts (C1) — pure
// src/catalogue/names.ts (C1) — pure: normaliseName(text, maxLen): string  (trim + NFC + length; throws INVALID_NAME)
export function newArtId(kind: 'V' | 'M'): string;
export function newArtGroupId(): string;

// src/catalogue/categories.ts (C2)
export interface CategoryRow { id: string; artGroupId: string; name: string; sortOrder: number; archivedAt: Date | null; }
export function createCategory(db: Db, companyId: string, input: { name: string }): Promise<CategoryRow>;
export function renameCategory(db: Db, companyId: string, categoryId: string, name: string): Promise<void>;
export function reorderCategories(db: Db, companyId: string, orderedIds: readonly string[]): Promise<void>; // exactly the active set
export function archiveCategory(db: Db, companyId: string, categoryId: string): Promise<void>;
export function restoreCategory(db: Db, companyId: string, categoryId: string): Promise<void>;
export function listCategories(db: Db, companyId: string, opts?: { includeArchived?: boolean }): Promise<CategoryRow[]>;

// src/catalogue/products.ts (C2)
export interface VariantRow { id: string; artId: string; axisValueIds: string[]; vatCodeOverride: VatClassCode | null; priceInclMinor: MinorUnits; archivedAt: Date | null; }
export interface AxisRow { id: string; name: string; position: 1 | 2 | 3; values: { id: string; name: string; archivedAt: Date | null }[]; }
export interface ProductDetail { id: string; categoryId: string; name: string; vatCode: VatClassCode; archivedAt: Date | null; axes: AxisRow[]; variants: VariantRow[]; }
export function createProduct(db: Db, companyId: string, input: { categoryId: string; name: string; priceInclMinor: MinorUnits; vatCode?: VatClassCode }): Promise<{ productId: string; variantId: string; artId: string }>;
export function updateProduct(db: Db, companyId: string, productId: string, patch: { name?: string; categoryId?: string; vatCode?: VatClassCode }): Promise<void>;
export function reorderProducts(db: Db, companyId: string, categoryId: string, orderedIds: readonly string[]): Promise<void>;
export function archiveProduct(db: Db, companyId: string, productId: string): Promise<void>;
export function restoreProduct(db: Db, companyId: string, productId: string): Promise<void>;
export function getProduct(db: Db, companyId: string, productId: string): Promise<ProductDetail>;
export function listProducts(db: Db, companyId: string, opts?: { categoryId?: string; includeArchived?: boolean }): Promise<ProductDetail[]>;
export function addAxis(db: Db, companyId: string, productId: string, input: { name: string; values: readonly string[] }): Promise<AxisRow>;
export function renameAxis(db: Db, companyId: string, axisId: string, name: string): Promise<void>;
export function addAxisValue(db: Db, companyId: string, axisId: string, input: { name: string; priceInclMinor: MinorUnits }): Promise<{ valueId: string; variantIds: string[] }>;
export function renameAxisValue(db: Db, companyId: string, valueId: string, name: string): Promise<void>;
export function reorderAxisValues(db: Db, companyId: string, axisId: string, orderedIds: readonly string[]): Promise<void>;
export function archiveAxisValue(db: Db, companyId: string, valueId: string): Promise<void>;
export function restoreAxisValue(db: Db, companyId: string, valueId: string): Promise<void>;
export function archiveVariant(db: Db, companyId: string, variantId: string): Promise<void>;
export function restoreVariant(db: Db, companyId: string, variantId: string): Promise<void>;
export function setVariantPrice(db: Db, companyId: string, variantId: string, priceInclMinor: MinorUnits): Promise<{ changed: boolean }>;
export function setVariantVatOverride(db: Db, companyId: string, variantId: string, vatCode: VatClassCode | null): Promise<void>;
export function getVariantPriceHistory(db: Db, companyId: string, variantId: string): Promise<PriceHistoryRow[]>; // seq ascending

// src/catalogue/modifiers.ts (C3)
export interface OptionRow { id: string; artId: string; name: string; deltaInclMinor: MinorUnits; archivedAt: Date | null; }
export interface GroupDetail { id: string; name: string; rule: ModifierRule; archivedAt: Date | null; options: OptionRow[]; }
export function createModifierGroup(db: Db, companyId: string, input: { name: string; rule: ModifierRule; options?: readonly { name: string; deltaInclMinor: MinorUnits }[] }): Promise<GroupDetail>;
export function updateModifierGroup(db: Db, companyId: string, groupId: string, patch: { name?: string; rule?: ModifierRule }): Promise<void>;
export function archiveModifierGroup(db: Db, companyId: string, groupId: string): Promise<void>;
export function restoreModifierGroup(db: Db, companyId: string, groupId: string): Promise<void>;
export function listModifierGroups(db: Db, companyId: string, opts?: { includeArchived?: boolean }): Promise<GroupDetail[]>;
export function addModifierOption(db: Db, companyId: string, groupId: string, input: { name: string; deltaInclMinor: MinorUnits }): Promise<OptionRow>;
export function renameModifierOption(db: Db, companyId: string, optionId: string, name: string): Promise<void>;
export function setOptionDelta(db: Db, companyId: string, optionId: string, deltaInclMinor: MinorUnits): Promise<{ changed: boolean }>;
export function reorderModifierOptions(db: Db, companyId: string, groupId: string, orderedIds: readonly string[]): Promise<void>;
export function archiveModifierOption(db: Db, companyId: string, optionId: string): Promise<void>;   // ARCHIVE_BREAKS_MIN
export function restoreModifierOption(db: Db, companyId: string, optionId: string): Promise<void>;
export function getOptionPriceHistory(db: Db, companyId: string, optionId: string): Promise<PriceHistoryRow[]>;
export function attachModifierGroup(db: Db, companyId: string, productId: string, groupId: string): Promise<void>;  // appends last; re-attach un-archives the link
export function detachModifierGroup(db: Db, companyId: string, productId: string, groupId: string): Promise<void>;  // sets link archived_at
export function reorderProductModifierGroups(db: Db, companyId: string, productId: string, orderedGroupIds: readonly string[]): Promise<void>;
// src/catalogue/selection.ts (C3) — pure
export function validateModifierSelection(group: SelectionRuleSource, chosenOptionIds: readonly string[]): SelectionResult;

// src/catalogue/till-view.ts, articles.ts, seed.ts (C4)
export function getTillView(db: Db, companyId: string): Promise<TillView>;
export function listArticles(db: Db, companyId: string): Promise<ArticleRow[]>;
export const SEED_COMPANY = { cvr: '12345678', name: 'Café Prøve' } as const;
export function seedCafeProve(db: Db, companyId: string): Promise<{ loaded: boolean }>;  // loaded:false = company already had categories; nothing written

// src/catalogue/index.ts (C4) — the public barrel item 4 and the admin import from
```

**Import rule for `src/catalogue/**`:** it may import only `src/contract/types`, `src/core/tax`,
`src/core/money`, `src/format/**`, `src/db/port` and `node:*`. Never `src/core/finalise`,
`src/core/correction`, `src/journal/**`, `src/receipt/**` (AC-17 enforces it from C4).

## 3. Build units

Common to every unit: work in **its own worktree** off the stated base; Node 24; local green = PGlite
(`npm run check`, `npm run lint:append-only`); **not proven until the pushed head is green on both CI
legs** (`gh run list --branch <branch>`). Test DBs use the existing pattern (`createDb()` →
`resetPublicSchema` → `migrate`, as `tests/core/finalise-fixture.ts` does) so the Postgres leg's shared
database is reset per test. Catalogue tests locate the migration **by suffix** (`/_catalogue\.sql$/` in
`db/migrations/`), never by number. That keeps the lane's own tests out of the renumber, **but the driver's renumber still
touches** `tests/db/migrate.test.ts` (both applied lists), `tests/db/migration-0002.test.ts` (unless U-C1
makes its list a prefix check, below), `docs/ERD.md` (the file must be named; `field-contract.test.ts:582`),
and the migration's own header comment (D-167, correcting D-164's "only `migrate.test.ts`").
Push only `git push origin <branch>`. Gates per R-4: independent `agent-team:code-reviewer` →
`agent-team:verifier` smoke → CI both legs.

**Integration topology (D-164).** Unit branches are cut from `lane/catalogue`. After all four gates,
the lane lead merges the unit `--no-ff` into `lane/catalogue` and marks `lane/catalogue` READY TO MERGE
at that head. When `main` moves, merge `origin/main` into `lane/catalogue` and every open unit branch
(merge, never rebase). U-C5/U-C6 are the exception: they stay on their own branches until S-1-A is
answered *yes*, and are then marked READY themselves.

### U-C1 · Schema + contract stub
- **Branch / worktree:** `lane/catalogue/u-c1` · `C:/Users/magnu/Documents/GitHub/pos-worktrees/catalogue-u-c1`. Base: `lane/catalogue` (this PLAN's commit).
- **Goal:** the 10 tables and the frozen TS contract, merged early so `saft` can add schema and C2/C3 can start. **No service logic** (pure helpers only, no DB access).
- **Files (owned):** `db/migrations/0003_catalogue.sql` (new, §2.1 verbatim); `src/catalogue/types.ts`, `vat.ts`, `errors.ts` (§2.2–2.3); the three tiny pure helpers both C2 and C3 need — `price.ts`, `artid.ts`, `names.ts` (§2.4) — so the parallel units share no unmerged code; `tests/catalogue/price.test.ts`, `artid.test.ts`, `names.test.ts`; `tests/catalogue/support/db.ts` (fixture: migrated DB + two companies A/B, CVRs `12345678`/`87654321`); `tests/catalogue/schema.test.ts`; `tests/catalogue/vat.test.ts`.
- **Shared files dragged along (R-2, this unit only):**
  - `tests/db/migrate.test.ts`: add the 10 tables to `EXPECTED_TABLES` (alphabetical), `0003_catalogue` to both applied lists, `schema_migrations` count `2n` → `3n`. **Also (D-167)** the raw-SQL test at `:226-234` applies **only `0001`** and compares to `EXPECTED_TABLES`; it would fail once the list holds catalogue tables. Change its expectation to `EXPECTED_TABLES` filtered of `schema_migrations` **and of `catalogue_*`** (the 0001+0002 set is unchanged).
  - `tests/db/migration-0002.test.ts:202-205` pins the applied list as exactly `[0001, 0002]` (D-167). Change it to assert the list **starts with** `['0001_event_core', '0002_saft_and_replay_corrections']`, so later migrations, ours or `o4`'s, never touch it again.
  - `docs/ERD.md`: name `db/migrations/0003_catalogue.sql` in the header and provenance; add the 10 tables to the `<!-- erd-tables -->` table; `**16 tables.**` → `**26 tables.**` and fix §1's prose counts; a **new section "The catalogue"** with one `erDiagram` drawing all 10 tables **with attribute blocks listing every column** (the test requires every schema table to have an attribute block: `blocks.size === SCHEMA.size`).
  - `tests/compliance/field-contract.test.ts`: the exact fence pin `toBe(4)` → `toBe(5)`, its comment (five diagrams: whole schema, journal core, dimensions, projections, catalogue) **and the assertion message at `:633`** (`'exactly four erDiagram blocks'` → `'exactly five …'`, D-167). Nothing else in that file.
  - `docs/SAFT-SUFFICIENCY.md`: ctLine rows 4 (`artGroupID`) and 10 (`ppu`) reroute "deferred → item 3" to **item 4**, source named as `catalogue_category.art_group_id` / the till view's unit price (D-161); §6.1 row 12 (`articles`): the cell **keeps its leading `GAP — **F-4**;`** (otherwise `saft-sufficiency.test.ts:684` treats `articles` as emitted and tries to resolve it as carried) and then names the source, `catalogue_variant.art_id` + `catalogue_modifier_option.art_id` via `listArticles`, and emission by **item 16**. **Also (D-167)** the F-4 row of the findings table (`:267`) says "`articles` is **item 3**" in its Finding and Route cells. Reconcile both to "`articles` source data: item 3 (catalogue, U-C1); emission: **item 16**". Keep rows 4 and 10 GAP-led too. Run `tests/compliance/saft-sufficiency.test.ts`.
  - **Not touched:** `docs/CONTRACT.md`, `src/contract/types.ts` (`CONTRACT_VERSION` stays `1.6.0`), `tools/lint/**`, `.github/workflows/**`, `package.json`, `tsconfig.json`.
- **ACs:** 7 (parser), 9 (DB + generator), 10 (const + DB), 11 (DB), 12 (R), and the DDL halves of 3/4/5/8.
- **Tests (`schema.test.ts`, every one on both legs):** all 10 tables exist; file applies twice as raw SQL after `migrate` with no error; cross-tenant attach refused for each composite FK (product→category, axis→product, value→axis, variant→product, variant→axis value, price→variant, option→group, option price→option, link→product, link→group); `art_id`/`art_group_id` format CHECKs refuse wrong prefix/length/uppercase; duplicate `art_id` in one company refused, same `art_id` in two companies accepted; `vat_code` `'2'` refused on product and variant, `NULL` override accepted; `axis_position` 4 refused, duplicate position refused; duplicate axis-value tuple refused **including the all-NULL base variant** (the `NULLS NOT DISTINCT` probe); axis_value_2 without _1 refused; negative price/delta refused, 0 accepted; `currency` `'EUR'` refused; min/max: (0,null) (1,1) (0,3) accepted, (-1,…) (2,1) (0,0) refused; name length 0/81 refused; no table has a column matching `/location|_ex(_|$)|excl/`; no `real|double|float|numeric` column in catalogue tables. `vat.test.ts`: exactly two classes, frozen (mutation throws), `taxRuleFor` passes `assertTaxRuleV1` and sets `vatCode`. Helpers: price parser table (AC-7 accept/refuse lists, plus `0`, `0,00`, surrounding whitespace trimmed, > 7 integer digits refused); `formatDanishPrice` (`0n` → `0,00 kr`, `4250n` → `42,50 kr`, `123456n` → `1.234,56 kr`); `newArtId`/`newArtGroupId` shape and 1 000 draws unique; `normaliseName` trims, NFC-normalises, refuses empty/over-length.
- **Depends on:** nothing. **Parallel:** none (it is the foundation).
- **Verifier smoke:** in the unit worktree, `npm ci && npm run check` (PGlite) green; run `migrate` on a fresh PGlite and print the 26 tables; insert a cross-tenant row by hand and see the FK error; open `docs/ERD.md` rendered (GitHub preview or a Mermaid renderer) and confirm the 5th diagram renders; confirm the pushed head's CI run is green on **both** legs and the Postgres leg actually executed the schema tests (the test count in the log includes `tests/catalogue/schema.test.ts`).
- **On READY:** merge into `lane/catalogue`; mark `lane/catalogue` READY TO MERGE; tell the driver `saft` can follow once it lands.

### U-C2 · Core service: categories, products, axes, variants, prices
- **Branch / worktree:** `lane/catalogue/u-c2` · `…/pos-worktrees/catalogue-u-c2`. Base: `lane/catalogue` with U-C1 merged.
- **Files:** `src/catalogue/categories.ts`, `products.ts`; `tests/catalogue/categories.test.ts`, `products.test.ts`, `variants.test.ts`, `price-history.test.ts`, `tenant-c2.test.ts`, `no-delete.test.ts` + `tests/catalogue/support/sql-scan.ts`.
- **ACs:** 1, 2, 3, 6 (scan over `src/catalogue/**`), 7, 8 (variants), 9 (service), 10 (service), 11 (every C2 function).
- **Tests:** category CRUD + reorder (`REORDER_MISMATCH` on a missing, extra, unknown, archived or foreign id, with the same code and message for each); product create (one variant, price row 1) in an archived category → `PARENT_ARCHIVED`; `updateProduct` moving into an archived category → `PARENT_ARCHIVED`; **restore-hole scenarios (D-167):** (a) archive value M → `addAxis` (colour: sort, hvid) → M×sort and M×hvid exist **archived** at M's latest price → `restoreAxisValue(M)` brings them back active and no other variant changes; (b) a variant archived before an axis was added → `restoreVariant` → `VARIANT_SUPERSEDED`, and `restoreProduct` after `archiveProduct` leaves superseded variants archived; (c) `addAxisValue` crosses archived values of the other axis and creates those combinations archived; T4 grid → 6 variants, 6 distinct `artID`s; 4th axis → `AXIS_LIMIT`; add value → new variants at given price; archive value → its variants archived, restore → back; adding first axis archives the base variant and prices new ones at its price; variant override and effective class; archive+recreate same name → new `artID`; price edit appends one row, same price appends none, history ordered by `seq`, survives archive; **no-DELETE / no-UPDATE-on-history / no-`art_id`-rewrite scan** passes on `src/catalogue/**` and **fails on a planted string** for each of `DELETE`, `UPDATE catalogue_variant_price`, and an `UPDATE … SET … art_id` / `art_group_id` (AC-9, D-167); every exported C2 mutation and read called with company B's target ids by company A → `NOT_FOUND`, and every reorder containing a B id → `REORDER_MISMATCH`, row unchanged.
- **Depends on:** U-C1 in `lane/catalogue`. **Parallel with:** U-C3 (disjoint files; both only read §2 contracts).
- **Verifier smoke:** a short `tsx` script against a fresh PGlite: create a category, a product at `42,5`, a size axis, edit a price twice, print history and the variants; confirm amounts are `bigint` (`typeof`), `artID`s match `^V[0-9a-f]{32}$`; CI both legs.

### U-C3 · Modifier groups, options, attachment, selection validator
- **Branch / worktree:** `lane/catalogue/u-c3` · `…/pos-worktrees/catalogue-u-c3`. Base: `lane/catalogue` with U-C1 merged.
- **Files:** `src/catalogue/modifiers.ts`, `selection.ts`; `tests/catalogue/modifiers.test.ts`, `selection.test.ts`, `option-history.test.ts`, `tenant-c3.test.ts`. Imports the C1 helpers; nothing from C2.
- **ACs:** 4, 5, 8 (options), 11 (every C3 function), 15.
- **Tests:** rule matrix (accept (0,null) (1,1) (0,3) (2,2 with 2 options); refuse min>active options → `RULE_EXCEEDS_OPTIONS`, max<max(min,1) → `INVALID_RULE`); archive option breaking min → `ARCHIVE_BREAKS_MIN`; negative delta → `INVALID_PRICE`; option `artID` `^M…`; one group attached to two products; detach archives the link, re-attach restores at the end; double attach → `ALREADY_ATTACHED`; reorder groups/options; delta history append-only; validator matrix from AC-15 (seven cases, Danish `messageDa` non-empty); cross-tenant attach of B's group to A's product → `NOT_FOUND`.
- **Depends on:** U-C1. **Parallel with:** U-C2.
- **Verifier smoke:** `tsx` script: create *Mælk* 1/1 with three options, attach to two products, archive an option until refused, run the validator on `[]`, `[havre]`, `[havre, havre]`, `[foreign]`; CI both legs.

### U-C4 · Till view, articles, seed, boundaries, real sale
- **Branch / worktree:** `lane/catalogue/u-c4` · `…/pos-worktrees/catalogue-u-c4`. Base: `lane/catalogue` with U-C2 and U-C3 merged.
- **Files:** `src/catalogue/till-view.ts`, `articles.ts`, `seed.ts`, `index.ts` (barrel); `tests/catalogue/till-view.test.ts`, `articles.test.ts`, `seed.test.ts`, `real-sale.test.ts` (AC-14; reuses `tests/core/finalise-fixture.ts` read-only), `import-boundary.test.ts` (AC-17; scans `src/**` and `apps/catalogue-admin/**` if present, resolving relative imports transitively; for `src/catalogue/**` it enforces §2.4's **allow-list** directly: any import outside it fails, D-167), `journal-isolation.test.ts` (AC-18), and extends `no-delete.test.ts` roots to `apps/catalogue-admin/**`.
- **ACs:** 13, 14, 16, 17, 18, 24 (and 6 extended).
- **Tests:** till view order and exclusions (archived category hides its products; product without active variants omitted; group without active options omitted); price edit visible on next call; `taxRule` passes `assertTaxRuleV1` and carries `vatCode`; description ≤ 255 at the max name bounds; `listArticles` includes archived variant and option `artID`s; seed: 30–60 active variants, the four categories, *Mælk* exact, Cappuccino 38,00 single variant, no Chai latte, second call `loaded:false` and row counts unchanged; **AC-14**: T1 scripted, lines built per D-160 for Cappuccino + Sødmælk (0,00) and Chai latte + Havre, each selection validated first, `finaliseSale` ok, receipt contains `Cappuccino`, `Sødmælk`, `Chai latte`, `Havre`, `5,00`, `Moms 25%`, then `setVariantPrice` + `archiveProduct` and re-render is byte-identical; **AC-17** red on a planted `src/core` → `src/catalogue` import, on a planted `src/catalogue` → `src/core/finalise` import, and on a planted `src/catalogue` → `src/receipt/render` import (outside the allow-list) (in a temp fixture tree, not the real one); **AC-18** T1–T4 through the service with all `JOURNAL_TABLES` counts unchanged.
- **Depends on:** U-C2, U-C3. **Parallel:** none inside the lane.
- **Verifier smoke:** run `real-sale.test.ts` alone and read the rendered receipt text it prints; dump `getTillView` for the seed as JSON and check one variant's `taxRule` and `artGroupId` by eye; **CI both legs — this is the Postgres proof of R-1/R-6**, so confirm `real-sale.test.ts` executed on the Postgres leg in the log.
- **On READY:** merge into `lane/catalogue`, mark READY. **This merge opens item 4** (LANES §5) — say so under *For the driver*.

### U-C5 · Admin HTTP shell (S-1-A: build + review now, merge waits)
- **Branch / worktree:** `lane/catalogue/u-c5` · `…/pos-worktrees/catalogue-u-c5`. Base: `lane/catalogue` with U-C4 merged.
- **Files:** `apps/catalogue-admin/main.ts` (boot), `server.ts`, `guard.ts`, `headers.ts`, `html.ts` (`escapeHtml`, layout), `routes.ts` (route table), `forms.ts` (urlencoded body parsing, 64 KiB cap), `static.ts` (a fixed `Map<urlPath, {body, contentType}>` loaded at boot from known files; requests never become filesystem paths); `tests/catalogue/admin/guard.test.ts`, `server.test.ts`, `routes.test.ts`, `escape.test.ts`, `boot.test.ts`.
- **Shared files:** root `package.json` script `"admin": "tsx apps/catalogue-admin/main.ts"` (no new dependency); `tsconfig.json` `include` += `"apps/**/*.ts"` (`proto` likely adds the same line — note in STATUS).
- **Frozen shape:**
  ```ts
  export const LISTEN_HOST = '127.0.0.1';                          // server.ts — a literal, never computed
  export interface AdminDeps { readonly db: Db; readonly companyId: string; }
  export function createAdminServer(deps: AdminDeps): http.Server; // caller listens via listen(port)
  export function listen(server: http.Server, port: number): Promise<{ port: number }>; // always LISTEN_HOST
  export type GuardInput = { method: string; host: string | undefined; origin: string | undefined; port: number };
  export function guard(input: GuardInput): { ok: true } | { ok: false; status: 403 };
  export const SECURITY_HEADERS: Readonly<Record<string, string>>; // the four headers of AC-20
  export interface Route { readonly method: 'GET' | 'POST'; readonly path: string; readonly kind: 'read' | 'write'; readonly handler: Handler; }
  export const ROUTES: readonly Route[];
  ```
  Boot: `createPGliteDriver()` → `migrate(db)` → insert `company` (`SEED_COMPANY`) → `seedCafeProve` → `listen(port)` with port from `ADMIN_PORT` (default `4317`). Writes are `POST` + Post/Redirect/Get. Errors render `CatalogueError.messageDa`; any other error renders a generic Danish 500 page, no stack.
- **ACs:** 19, 20, 21 (and the AC-6 scan now covers `apps/`; AC-17 now covers `apps/`).
- **Tests:** `guard` full matrix (good host × {127.0.0.1, localhost}; bad host, missing host, rebinding host `evil.example:port`, wrong port; GET without Origin ok; POST with no/foreign/`null` Origin → 403; HEAD ok); server on port 0: `address().address === '127.0.0.1'`; raw `http.request` with forged `Host`/`Origin` → 403; every response carries the four headers and **no** `Access-Control-*`; source scan: `LISTEN_HOST` is a string literal and `listen(` is never called with a host from `process.env`/`argv`; `apps/catalogue-admin/**` never mentions `createDb` or `DATABASE_URL`; route table has only catalogue/preview paths and no path or handler name matching `/sale|refund|correct|finali|journal|payment/i`; **every GET route is `kind: 'read'` and every `kind: 'write'` route is POST** (D-167); `escapeHtml` escapes all of `& < > " '`; stored `<script>alert(1)</script>` product name renders escaped in element context and `" autofocus onfocus=alert(1) x="` renders inert inside a `value="…"` attribute; a request for `/static/../package.json` or any path not in the static allow-list → 404; boot test with `DATABASE_URL=postgres://invalid` still boots on PGlite.
- **Depends on:** U-C4. **Gate notes:** dedicated `agent-team:code-reviewer` **security pass** over the whole unit (S-1-A, §1 tripwire). **Security-review checklist (D-167):** the bind is a literal; the guard runs before routing on every request; there are no CORS headers; the four security headers are on every response, error pages included; `escapeHtml` covers `& < > " '` and every interpolation goes through it (element **and** attribute context); GET routes are read-only and writes are POST only; static files are served from a fixed allow-list with no path join; there is no `createDb`/`DATABASE_URL`; no route reaches sale, refund, correction, finalise or journal; the body-size cap holds; no stack traces reach the page. **Merge waits for S-1-A.** Not merged into `lane/catalogue` before the answer.
- **Verifier smoke:** `npm run admin`; `curl -i http://127.0.0.1:4317/` 200 with the four headers; `curl -i -H "Host: evil.example:4317" …` 403; `curl -i -X POST` with no Origin 403; connect to the machine's LAN IP on 4317 → refused (AC-19 V); `DATABASE_URL=postgres://x npm run admin` boots and serves the seed; CI both legs.

### U-C6 · Danish owner UI + till preview (S-1-A: build + review now, merge waits)
- **Branch / worktree:** `lane/catalogue/u-c6` · `…/pos-worktrees/catalogue-u-c6`. Base: `lane/catalogue/u-c5` (its gated head).
- **Files:** `apps/catalogue-admin/pages/*.ts` (categories, product edit with price table, modifier groups, preview), `apps/catalogue-admin/text-da.ts` (all owner strings), `apps/catalogue-admin/static/admin.css` (served same-origin through `static.ts`'s fixed allow-list; no inline script — CSP `default-src 'self'`); extends `routes.ts` (the AC-21 kind/method test covers the new routes automatically); `tests/catalogue/admin/pages.test.ts`, `preview.test.ts`, `text-da.test.ts`.
- **ACs:** 22, 23, 25 (and keeps 20/21 green).
- **Tests:** every page renders with `lang="da"` and only `text-da.ts` strings; prices formatted `42,00 kr`; presets map to (1,1)/(0,N)/(0,null) and raw min/max only under *Avanceret*; new product form has one price field labelled with "Gælder fra næste salg"; *Moms 25 %* preselected; a group created inline appears in the next product's group picker; preview page HTML contains no `<form>`, no `method="post"`, and its route is `kind: 'read'`; escaping holds on every page with both hostile names (element and attribute context).
- **Depends on:** U-C5. **DoR extra:** re-check `FINDINGS.md` "For catalogue" on `origin/main` and `origin/lane/proto` before freezing screens (D-154).
- **Verifier smoke (AC-25):** in a real browser on `http://127.0.0.1:4317`, perform T1, T2, T3, T4 from DISCOVERY §8 against Café Prøve; screenshot each success key (product + price + Moms 25 % + group 1/1 at 0/5/5 in preview; Cappuccino 40,00 in preview; both seen in preview; T-shirt 6 variants with 6 distinct article ids via `listArticles` dump); confirm the browser console shows no CSP violations; restart and see the reset banner + seed. Report "completable", never "usable".

## 4. Definition of Ready, per unit (tech-lead verifies before assigning)

| Check | C1 | C2 | C3 | C4 | C5 | C6 |
|---|---|---|---|---|---|---|
| SPEC ACs testable; amended wording in §1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| RESEARCH + PLAN passed reviewer check | **PASS-WITH-FIXES, fixes applied in `1744632`** (D-167) | ← | ← | ← | ← | ← |
| Contract frozen and landed | §2 *is* C1 | C1 in `lane/catalogue` | C1 in `lane/catalogue` | C2+C3 merged | C4 merged | C5 gated head |
| Spike / engine risk retired | n/a (C1 retires `NULLS NOT DISTINCT`) | C1 green on **both** legs | C1 green on both legs | C2+C3 green both legs | C4 green both legs (R-1/R-6 on Postgres) | C5 gated |
| Owned paths disjoint from open units | ✓ | disjoint from C3 | disjoint from C2 | ✓ | ✓ | ✓ |
| Lane has no other open schema branch | **C1 is it** | no schema | no schema | no schema | no schema | no schema |
| §1 stop open? | — | — | — | — | **S-1-A: merge only** | **S-1-A: merge only** |
| Extra | — | — | — | — | security review pass | FINDINGS re-check |

The four-risk position is unchanged from SPEC §7 (value accepted D-153; usability instrumented, S-3;
feasibility retired by code reading + probe, Postgres residue retired by C1/C4 CI; viability retired
for cost/security/support, compliance limited to recorded classes, Q-S5-1…3 with the human).

## 5. Parallelism

- **C1 alone.** Then **C2 ∥ C3** (two coders, two worktrees, disjoint files, both reading frozen §2).
  Then **C4**, then **C5 → C6**. Max two coders at once; the token cost of more buys nothing here.
- **One open schema-touching branch per lane** is satisfied by construction: only C1 has DDL.
- If item 4's lane opens after C4 merges, it consumes `src/catalogue/index.ts` from `main` only (R-7).

## 6. Phase verification (verifier, after C4 merges into `lane/catalogue`; again after C6 if S-1-A = yes)

- **V-1 Schema.** Fresh DB via `migrate`: 26 tables; `docs/ERD.md` names the catalogue migration and
  draws all 10 tables with attributes; `field-contract` and `saft-sufficiency` tests green.
- **V-2 Tenant isolation.** The cross-tenant suites (`tenant-c2`, `tenant-c3`, composite-FK tests) pass on
  both legs; spot-check one by hand in a `tsx` script.
- **V-3 Append-only / archive-never-delete.** Scans green on the real trees and red on plants; the docs
  and code comments say "application-layer only" and nowhere "DB-protected" (`grep -ri "db-protected"`).
- **V-4 Till view feeds a real sale (AC-14).** Run it; read the receipt; confirm byte-identical re-render
  after price edit + archive — on **both** CI legs.
- **V-5 Boundaries.** AC-17 and AC-18 tests green; `npm run lint:append-only` green and unchanged.
- **V-6 Contract untouched.** `git diff origin/main -- docs/CONTRACT.md src/contract/types.ts src/core src/journal src/receipt` is **empty**.
- **V-7 CI.** The `lane/catalogue` head is green on **both** legs (run id recorded in STATUS); a leg that
  did not run is unproven.
- **V-8 Admin (only after C5/C6 gates; independent of merge).** Smoke steps of C5 and C6, including the
  LAN-IP refusal, forged Host/Origin 403s, CSP present, hostile name escaped, T1–T4 completable.
- **V-9 Honesty.** STATUS/SUMMARY say KR1.3 **unmeasured**, the admin **unmerged pending S-1-A** (until
  answered), and Q-S5-1…3 open.

## 7. Risks carried into build

| Risk | Handling |
|---|---|
| `0003` collides with `o4` | Driver renumbers. Catalogue tests find the file by suffix. The renumber still touches `migrate.test.ts`, `docs/ERD.md` (file named), the migration's header and, unless U-C1's prefix change lands, `migration-0002.test.ts` (D-167). |
| `docs/ERD.md` / `field-contract.test.ts` union with `o4` (prose edits) | C1 touches only the counts, header, table list, the new section and the one fence pin. |
| `tsconfig.json` / `package.json` with `proto` | C5 adds one `include` entry and one script; named in STATUS. |
| `UNIQUE NULLS NOT DISTINCT` on a leg | Pre-authorised fallback in §2.1. |
| Identity `seq` vs commit order under concurrency | Append under `FOR UPDATE` on the owning row (§2.4). |
| Owner-visible names have no history; `articles` shows the current name | Accepted (D-162): sold lines keep their snapshot. **Q-S5-2 is widened** to "must price **or description** changes to articles be journalled?" (D-167; STATUS updated by the lane lead). |
| S-1-A answered *no* | C5/C6 stay unmerged; C1–C4 still deliver item 4's input; KR1.3 session waits for item 5. |
| In-memory admin resets on restart | Banner (AC-22); persistence is an additive later change. |
