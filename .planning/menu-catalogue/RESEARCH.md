# RESEARCH: item 3 · Menu & catalogue admin

**Phase 3 artifact.** Written 2026-10-01 by tech-lead (research subagent), lane `catalogue`, branch
`lane/catalogue`. **Inputs:** `SPEC.md` §6 (R-1…R-8), `DISCOVERY.md`, D-140…D-159. **Decisions this
phase: D-160…D-163.** Builds against contract **v1.6.0**. Read-only: no production file was changed.
One throwaway probe ran and was deleted (§R-6).

**Sources opened for this phase** (all local, vendored and checksummed under `tools/authority/`):
- `SAF-T.xsd` v1.0.4 (inside `saf-t.zip`)
- technical description **v1.5.3** (`technical-description-v153.pdf`, read with `pdftotext`)
- code list **v1.3.0** (`code-list-v130.pdf`)
- the authority's sample export (`saf-t-sample-export.zip`, 2023-12-20)

Line numbers for the PDFs refer to the `pdftotext -layout` text. The `-raw` text is cited where noted.

---

## 0. Headline answers

| Q | Answer | Decision |
|---|---|---|
| **R-1** | Each selected modifier option becomes **its own `ctLine`**, with its own `artID`. This includes zero-delta options. 2b already accepts this shape: the probe finalised and rendered such a sale. | D-160 |
| **R-2** | `artGroupID` **points** at a `basics` row of `basicType` **04**. That type has **no** predefined domain, so it needs one column and no `predefinedBasicID` companion. **Item 4** adds `artGroupID`/`ppu` to `transaction_line`. Item 3 makes **no** journal-table change and **no** contract bump. | D-161 |
| **R-3** | Price history is two append-only tables, ordered by an identity `seq`. "Old" is the previous row. A per-location override is a new table in item 14, and no existing row is touched. | D-163 |
| **R-4** | `artID` is a system-generated kind prefix plus 32 hex characters (≤ 36). `articles` = (`artID`, `dateOfEntry`, `artGroupID`?, `artDesc`). Renaming after a sale is acceptable, because the line keeps its own description. | D-162 |
| **R-5** | `node:http` with server-rendered HTML and **no new dependency**. The server binds a hard-coded `127.0.0.1`. The DB is an **in-memory PGlite** that is migrated and seeded on boot. The admin never calls `createDb()`, so `DATABASE_URL` is never read. AC-20 also needs anti-framing headers and output escaping. | D-163 |
| **R-6** | **Yes.** `finaliseSale` accepts a 0,00 line, and also an all-zero sale. So AC-7 accepts price 0. Proven on PGlite only; CI proves Postgres through AC-14. | — |
| **R-7** | The recorded set is **exactly** {`1` = 25 %, `0` = 0 %}. ✓ `ctLine/vat/vatCode` is the **internal** code: it points into `vatCodeDetails`, which maps it to `standardVatCode`. The catalogue therefore carries both fields. One discrepancy was found in the authority's sample (§R-7). It needs no new S-5. | D-162 |
| **R-8** | The first schema unit is one **DDL-only** migration, `0003_catalogue.sql` (number provisional, because `o4` also claims `0003`). It contains 10 new tables, no `ALTER` on any existing table, and no contract bump. The drag-along list is in §R-8. | D-163 |
| proto | `FINDINGS.md` is **still absent**, both on `origin/main` and on `origin/lane/proto` (fetched 2026-10-01). `lane/proto` holds only `DISCOVERY.md`. D-141 and D-154 stand, and PLAN re-checks. | — |

---

## R-1 · Priced modifier in the journal: own `ctLine` (D-160)

**What 2b supports today:**
- `FinaliseLineInput` (`src/core/finalise.ts:589-610`) is a flat line with these fields: `nr`, `lineId`, `lineType`, `description`, `amntTp`, both amounts, `qnt`, `artId` and `taxRule`.
- Nothing nests and nothing links one line to another.
- `ctLine` has 23 children, and none of them is a modifier or a parent reference (`docs/SAFT-SUFFICIENCY.md` §3, rows 1–23).
- Technical description v1.5.3 §3.18 (td.txt:1411-1413) allows folding: *"If several articles are combined in one ctLine use artGroupID if appropriate. In addition, cashTransLineDescr can be used to describe the article."* So folding is **permitted**. It is not required.

**Why own line:**
1. **A partial refund joins on the original line's `lineId`** (`src/core/correction.ts:59-65`, `:587-592`; D-107 #1). Only a line of its own lets someone refund the oat milk without refunding the drink. A folded line can only be refunded whole or by amount.
2. **Each option keeps its `artID`.** SAF-T makes `artID` mandatory when the transaction relates to articles (SUFFICIENCY §3 row 5), and per-article counts stay possible. A folded line could carry only the parent's `artID`.
3. **The VAT cross-check stays per line.** It runs at ingress (`assertVatMatchesRate`, `finalise.ts:557-581`). A folded line would sum a 25 % drink and its extra into one amount pair. That works only while Q-S5-3 is "no", and own lines do not depend on that answer.

**Probe (throwaway, deleted).** A vitest file under `tests/core/` reused `finalise-fixture.ts` and ran on PGlite. It finalised a chai latte at 42,00 with "+ Sødmælk" at 0,00 and "+ Havre" at 5,00 as three lines. Each line had its own `artId` and `STANDARD_RATE`, and the header was 47,00 / 37,60. It succeeded, and the receipt rendered the three lines with VAT grouped once (`Moms 25%`, base 37,60, VAT 9,40).

**Shape item 4 builds (the AC-14 test uses it):**
- **One line per selected option**, immediately after its parent line.
- `artId` = the option's `artID`.
- `qnt` = the parent's `qnt`.
- `lineAmntIn` = delta × qnt.
- `lineAmntEx` is derived at line level (§7.11).
- `taxRule` = the sold variant's effective rule (D-157).
- `description` = the option name. The probe passed it with leading spaces as an indent, and the renderer printed `+ Sødmælk` with those spaces gone, so item 4 cannot indent with spaces.

**Zero-delta options get a line too.** That keeps the shape uniform, gives the barista what was chosen, and keeps the count by `artID`.

**Flags for item 4 and item 5 (not item 3's to settle):**
- **(a)** The journal has **no parent link**. Which line an option belongs to is implied only by adjacent `nr`s. If item 4/5 needs "refunding a drink also refunds its extras", that is a payload v2 field or a refund-UI rule.
- **(b)** Whether a 0,00 line is receipt noise is a presentation question for `proto` or item 4.

## R-2 · `artGroupID` and `ppu` (D-161)

**`artGroupID` POINTS.** Three sources say so:
- Code list v1.3.0 §2 (codelist.txt:98): `04 Article Group codes · M · Varegruppekoder · artGroupID`. The **Predef.** column is blank for 04, so there are no `04xxx` codes.
- Technical description §6.2: *"Article group ID… Description of the code must be stated as a 'basic' in the 'basics' table with a unique basicID. (BasicType = 4)"*.
- Technical description §3.18 (td.txt:1431-1433) and §5.5: *"Description of the code MUST be stated in 'basics'"*.

That is the `lineType` / `basicType 05` case (SUFFICIENCY §1 table): **one column, with no `predefinedBasicID` companion**, because there is no predefined domain. Item 16 emits one `basics` row per category (`basicType 04`, `basicID` = the category's `art_group_id`, `basicDesc` = the category name).

**Source of `artGroupID`.** Each category carries its own system-assigned `art_group_id`, generated the same way as `artID` (D-162). It is not the row uuid. That keeps the exported identifier separate from the internal key.

**Who lands the line columns: item 4.** Four reasons:
- `sale.finalised` payload v1 is closed (CONTRACT §7.7). Adding fields means payload v2, two new `transaction_line` columns and a contract bump.
- Item 3 has no caller that writes lines.
- Item 3 landing them would put an `ALTER` on a journal table into the same merge window as `o4`'s trigger migration on those same tables (`origin/lane/o4` PLAN, `0003_journal_immutability`). That is a guaranteed conflict and needs the backfill rule `o4` is writing.
- Item 4 writes the line, so it owns its shape (D-155).

Item 3 supplies the **source data** in the till view: `categoryId` and `artGroupId` per variant, and the unit price.

> **New dependency, for item 4 and the driver.** Z-report `reportArtGroups/reportArtGroup` is
> **mandatory** `1..U` with mandatory `artGroupID` (technical description §5.5, td.txt:2165-2180). A
> Z report that breaks sales down by article group must therefore read the group **off the
> journal line**. Reading today's catalogue would break C7 the moment an item moves category. That
> makes `artGroupID` on the line effectively required before Z reports (items 6/7), not optional
> polish.

**`ppu`** is `Amount6decimals`, optional, "Price per unit", in technical description §6.2. Whether it is inclusive or exclusive of VAT is **not stated** in v1.5.3, and the authority's sample does not emit it. That is for item 4 to settle when it lands the column. Item 3 supplies the inclusive unit price, which is the only price it stores (D-145).

**Modifier lines' `artGroupID`.** Options belong to no category. The recommendation to item 4 is the parent variant's category; omitting it is also schema-valid.

## R-3 · Price history and the per-store shape (D-163)

- **Two tables:** `catalogue_variant_price` and `catalogue_option_price`.
  - Columns: `seq bigint GENERATED ALWAYS AS IDENTITY` (PK), `company_id`, the FK, `amount_incl_minor bigint NOT NULL CHECK (≥ 0)`, `currency text NOT NULL DEFAULT 'DKK'`, `recorded_at timestamptz NOT NULL DEFAULT now()`.
  - The **current** price is the row with the highest `seq` for that FK, read with `DISTINCT ON`. `seq` orders the rows rather than the timestamp, because two edits in one transaction share `now()`.
- **"Old" is derived from the previous row** rather than stored (see the SPEC change in §6). Row 1 is the creation price.
- **There is no current-price column** on `catalogue_variant`. A cached copy is a second source that can drift.
- **Append-only is application-layer only.** It rests on two tests: no service path issues `UPDATE`/`DELETE` on these tables, and a planted statement fails the scan. It must never be described as DB-protected (O-4's lesson; AC-8).
- **Per-location override (item 14, D-149):** a new table `catalogue_variant_location_price`, with the same columns plus `location_id`. Resolution is: the latest row for this location if one exists, otherwise the latest company row. `getTillView` gains an optional `locationId`. No existing row or column is migrated, and M1 tables carry no location column (AC-12).

## R-4 · `artID` format, `articles`, rename (D-162)

**The `articles` structure** (XSD v1.0.4 lines 274-290; technical description §3.17/3.18):
- `articles` is mandatory `1..1`.
- `article` is `1..U`. An empty catalogue therefore makes an invalid file; that is item 16's to handle.
- Its children:

| Field | Type | Req | Source |
|---|---|---|---|
| `artID` | IdentificationString36 | M | `catalogue_variant.art_id` / `catalogue_modifier_option.art_id` |
| `dateOfEntry` | xsd:date | M | the row's `created_at`, as a Copenhagen date (rendered by item 16) |
| `artGroupID` | IdentificationString36 | O | the variant's category `art_group_id`; omitted for options |
| `artDesc` | String999 | M | the current product name + variant values, or the option name |

The technical description adds: *"It is not necessary to include all articles present in the cash
register system"* (§3.18). `listArticles` returns every `artID` ever assigned (AC-16), and the exporter
filters to the period.

**`artID` format and generator:**
- **Variants:** `'V' + 32 lowercase hex` (from `crypto.randomUUID()` with the dashes removed, 33 chars).
- **Modifier options:** `'M' + 32 hex`.
- **Categories:** `'G' + 32 hex` for `art_group_id`.
- The DB pins each format with a CHECK (`^V[0-9a-f]{32}$` and so on). Because the prefixes differ, the namespaces are disjoint, so `UNIQUE (company_id, art_id)` on each table gives company-wide uniqueness across both article tables (AC-9). No shared registry table is needed.
- **Random rather than a per-company counter:** a counter needs a lock and a table, and it collides when catalogues are later edited offline on several devices (C4/C5). Owners never see the id (D-156), and the receipt does not print it (verified in the probe output).

**Rename after sale is acceptable:**
- `articles` carries one `artDesc` per `artID`, with no history.
- The sold line keeps its own snapshot `description` (`transaction_line.description`, added by migration `0002`, `0002_saft_and_replay_corrections.sql:189-206`, for R-03).
- An auditor sees what was sold on the line and the article's current name in `articles`.
- **Guard (UI, AC-22):** renaming is offered as a correction. "Sell something different" is steered to archive-and-create, which mints a new `artID` (AC-9).

This is a reading of the XSD's shape, not of a statute, so it is not S-5.

## R-5 · Admin stack (D-163)

- **Server:**
  - `node:http` with no framework, and **no new runtime dependency**. Root `package.json` keeps only `pglite` and `pg`.
  - HTML is server-rendered from template strings through one `escapeHtml` helper.
  - Forms use plain `POST` with Post/Redirect/Get, and any client JS stays minimal.
  - Run with `tsx` (already a dev dependency) from a new `"admin"` script.
  - `tsconfig.json` `include` gains `apps/**/*.ts`. Both of these are **shared root files**, so name them in STATUS (LANES R-2). `proto` will likely add `apps/` too.
- **Tests:** Vitest collects only `tests/**/*.test.ts` (`vitest.config.ts`), so admin tests go under `tests/catalogue/admin/` (lane-owned).
- **Bind:**
  - `server.listen(port, '127.0.0.1')`, with the host a module constant.
  - The port may be configurable; the host never is.
  - Tests:
    - **U:** start on port 0 and assert `server.address().address === '127.0.0.1'`.
    - **U:** a source scan asserts the host is not derived from `process.env` or argv.
    - **V:** the verifier connects from the LAN IP and is refused (AC-19).
- **Guards** (AC-20, run before routing in one pure function `guard({method, host, origin, port})`):
  - `Host` must be exactly `127.0.0.1:<port>` or `localhost:<port>`, otherwise **403**. This blocks DNS rebinding.
  - Any method other than GET/HEAD requires `Origin` equal to `http://127.0.0.1:<port>` or `http://localhost:<port>`, otherwise **403**. A missing `Origin` also gets 403. Current browsers send `Origin` on same-origin form POSTs, so a legitimate submit passes.
  - No `Access-Control-*` headers, ever.
  - Testing: a unit test on the function covers the full matrix, and an integration test sends raw `http.request` calls with forged `Host`/`Origin` to an ephemeral-port server.
- **Two vectors AC-20 does not cover** (a SPEC change, §6):
  1. **Clickjacking.** A foreign page can frame the admin. A click inside the frame is a same-origin POST, so the `Origin` check passes it. Fix: `Content-Security-Policy: frame-ancestors 'none'` plus `X-Frame-Options: DENY`.
  2. **Stored XSS.** A product named `<script>…` would run as same-origin and bypass every `Origin` check. Fix: escape every owner string on output, plus `Content-Security-Policy: default-src 'self'; form-action 'self'`. Add `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.

  Both are cheap. Both belong in the code-reviewer's scope for the HTTP unit, and both strengthen S-1-A (§5).
- **DB:**
  - The admin calls `createPGliteDriver()` (`src/db/pglite.ts:59`) directly. It **never** calls `createDb()` (`src/db/port.ts`), which would connect to whatever `DATABASE_URL` names. An admin with no auth must not be pointable at a real database by an env var.
  - `createPGliteDriver()` takes no data directory, so the store is **in-memory**.
  - On boot the admin calls `migrate()`, inserts one company, and seeds Café Prøve. A restart therefore resets to the seed. That is what the DISCOVERY §8 protocol wants: each participant starts from the same menu. The UI says so in a banner.
  - Persistence (an optional `dataDir`) is an additive change to a shared file, deferred until someone needs it.
  - The seed company uses CVR `12345678`, the authority's own sample-file CVR and the test fixtures' CVR. No real business is named.

## R-6 · Zero-amount lines: accepted (probe)

- **Code:**
  - `assertMinorUnits` refuses only `< 0n` (`src/core/money.ts:115`).
  - The DB CHECKs are `>= 0` on both line amounts (`0001_event_core.sql:344-345`), on the header (`:240-241`) and on payments (`:395`).
  - `assertVatMatchesRate` with ex = in = 0 gives lo = hi = vat = 0 and passes (`finalise.ts:557-581`).
- **Probe (PGlite, deleted).** A sale whose only line was 0,00 (header 0/0, a cash payment of 0,00) finalised and rendered `TOTAL inkl. moms (DKK) 0,00`. The 0,00 modifier line in R-1 also passed.
- **Consequence for AC-7:** price **0 is accepted** for variants (free water) and for option deltas (sødmælk).
- **Not yet proven:** the Postgres leg. No code path branches by driver, and the constraints are identical, but CI proves it only when AC-14's test (which includes a 0,00 option line) runs on both legs.
- **Note for item 4:** an all-zero sale is finalisable. Whether a till should *allow* one is item 4's question.

## R-7 · VAT classes → `TaxRuleV1` (D-162)

**The recorded set is exactly {`1` = 25 %, `0` = 0 %}.** Two sources:
- `CONFIRMATIONS.md` **§4.3**, last bullet (line 262): *"Standard VAT codes: `1` = 25 % · `0` = 0 %."*
- Code list v1.3.0 **§3** (codelist.txt:239-252).

The spec's "§4" is precisely §4.3. ✓

**`vatCode` points; it does not hold the standard code.**
- XSD v1.0.4 lines 205-226 and technical description §3.11: `vatCodeDetail` = (`vatCode` *"Internal VAT code used by the cash register system"*, String20; `dateOfEntry`; `vatDesc`?; `standardVatCode` *"Corresponding VAT code according to the overview of standard codes"*).
- `ctLine/vat/vatCode` therefore refers to a `vatCodeDetail` row. That is the CLAUDE.md pointer pattern again, and it needs **two** values.
- Choosing internal codes equal to the standard ones is legitimate. It is the technical description's own example (`vatCode 1` → `standardVatCode 1`).

**Mapping:**

| class (internal `vatCode`) | `standardVatCode` | `buildTaxRule` input | label |
|---|---|---|---|
| `'1'` (default) | `'1'` | `{ label: 'Moms 25%', rateBasisPoints: 2500n, vatCode: '1' }` | recorded (2b's own label) |
| `'0'` | `'0'` | `{ label: 'Moms 0%', rateBasisPoints: 0n, vatCode: '0' }` | **provisional** (D-158, Q-S5-1) |

Both pass `buildTaxRule` (`src/core/tax.ts:275-311`, `vatCode` ≤ 20 characters). The probe finalised a mixed 25 % / 0 % sale, and the receipt grouped `Moms 25%` and `Moms 0%` separately.

**The catalogue always sets `vatCode`,** unlike 2b's test fixture `STANDARD_RATE`. Without it, item 16 cannot connect a line to `vatCodeDetails`.

**Representation (AC-10):**
- The classes live in a frozen code constant, `src/catalogue/vat.ts` (internal code, `standardVatCode`, `rateBasisPoints`, label).
- The DB adds `CHECK (vat_code IN ('1','0'))` on `catalogue_product.vat_code` and on the nullable override `catalogue_variant.vat_code`.
- There is **no** class table. A global table would contradict AC-11 ("every catalogue table has `company_id`"). A per-company copy would let classes drift between tenants. And "no function writes class rates or labels" is true trivially when they are code.
- A label change (Q-S5-1) is a reviewed code change, which is the same cost D-158 priced.

**Finding, recorded and not acted on.** The authority's **sample export** (2023-12-20) maps `vatCode 1` → `standardVatCode 25` (sample XML, around line 132). That contradicts both pinned documents: code list v1.3.0 §3 has 25 % = `1`, and technical description v1.5.3 §3.11 uses `1` in its example. The sample predates both pins and is not normative; the pinned documents win under the pinning rule. This touches only item 16's `vatCodeDetails` output, not item 3's internal codes, and it adds **no new S-5**. It goes to the saft lane via STATUS.

**Sharpening Q-S5-1 (no new question).** Code list §3 annotates code `0` with momsloven **§ 13 og 34**. That puts both exempt (*momsfri*, § 13) and zero-rated (§ 34) supplies under one standard code. This is the evidence that the "Moms 0 %" vs "momsfri" label question is real, and it belongs with the advisor.

## R-8 · First schema unit (D-163)

**Number.** Name it `db/migrations/0003_catalogue.sql`; the next free number on `origin/main` is `0003`. `origin/lane/o4` is building `0003_journal_immutability.sql` with contract 1.7.0, so whichever merges second gets renumbered by the driver (R-2/R-5). `saft` and `proto` have no migration.

**Contents.** DDL only: `CREATE TABLE` / `CREATE INDEX`, no `DO $$` (P-D9), no `ALTER` of any existing table. Every table has:
- `company_id uuid NOT NULL REFERENCES company(id)`
- `UNIQUE (company_id, id)`
- **composite FKs** `(company_id, parent_id) → parent (company_id, id)`, so the DB itself refuses a cross-tenant attach (AC-11 in depth)
- `created_at timestamptz NOT NULL DEFAULT now()`

The tables:

| Table | Key columns |
|---|---|
| `catalogue_category` | `id`, `company_id`, `art_group_id` (CHECK `^G[0-9a-f]{32}$`, UNIQUE per company), `name`, `sort_order int`, `archived_at` |
| `catalogue_product` | `id`, `company_id`, `category_id`, `name`, `vat_code` (CHECK `IN ('1','0')`), `sort_order`, `archived_at` |
| `catalogue_option_axis` | `id`, `company_id`, `product_id`, `name`, `position smallint CHECK (position BETWEEN 1 AND 3)`, `UNIQUE (product_id, position)` → the 4th axis is refused in the DB |
| `catalogue_axis_value` | `id`, `company_id`, `axis_id`, `name`, `sort_order`, `archived_at` |
| `catalogue_variant` | `id`, `company_id`, `product_id`, `art_id` (CHECK `^V…`, UNIQUE per company), `axis_value_1_id`/`_2_id`/`_3_id` nullable FKs, `UNIQUE NULLS NOT DISTINCT (product_id, axis_value_1_id, axis_value_2_id, axis_value_3_id)`, `vat_code` nullable override (same CHECK), `sort_order`, `archived_at` |
| `catalogue_variant_price` | per R-3 |
| `catalogue_modifier_group` | `id`, `company_id`, `name`, `min_select int CHECK (≥ 0)`, `max_select int NULL` (= unbounded), `CHECK (max_select IS NULL OR max_select >= GREATEST(min_select, 1))`, `archived_at` |
| `catalogue_modifier_option` | `id`, `company_id`, `group_id`, `art_id` (CHECK `^M…`, UNIQUE per company), `name`, `sort_order`, `archived_at` |
| `catalogue_option_price` | per R-3 (`CHECK (amount_incl_minor ≥ 0)` is the "delta ≥ 0" rule) |
| `catalogue_product_modifier_group` | `company_id`, `product_id`, `group_id`, `position`; PK `(product_id, group_id)` |

That is **10 tables**: category, product, option_axis, axis_value, variant, variant_price, modifier_group, modifier_option, option_price and product_modifier_group.

Other constraints:
- **Rules that need a row count stay in the service:** `min ≤ active options`, "archiving an option would break `min`", and "variant values belong to that product's axes".
- **`NULLS NOT DISTINCT`** needs PG ≥ 15. CI runs Postgres 17, and PGlite 0.5.x is newer. If either leg rejects it, the fallback is a service check plus a partial index; that is a coder-level detail.
- **No ex-VAT column anywhere** (AC-7). **No location column** (AC-12).

**Drag-along, all in the same unit** (LANES R-2, verified against today's files):
1. `tests/db/migrate.test.ts`:
   - `EXPECTED_TABLES` (`:46-63`): add the 10 tables, keeping alphabetical order.
   - Both applied-list assertions (`:207-210`, `:218-221`).
   - The `schema_migrations` count (`:223`, `2n` → `3n`).
   - A raw-SQL "apply twice" idempotency test for the new file, matching `0001`'s (`:226-`). `CREATE TABLE IF NOT EXISTS` is needed.
2. `docs/ERD.md`:
   - Name `db/migrations/0003_catalogue.sql`; `field-contract.test.ts:579-589` fails otherwise.
   - Add the 10 tables to the `<!-- erd-tables -->` list (`:339`), which is tested both ways (`:564-571`).
   - Update the bold count `**16 tables.**` → `**26 tables.**` (`:29`; tested at `:573-577`).
   - If entities are drawn with attribute blocks, every column must match (`:591-627`). The cheapest option is a separate catalogue diagram drawn with attributes.
   - Union-merge risk: `o4` adds no table, but it also edits ERD prose.
3. `docs/SAFT-SUFFICIENCY.md`:
   - §3 rows 4 (`artGroupID`) and 10 (`ppu`): reroute the GAP from "item 3" to **item 4**, with the source named as the catalogue (D-161).
   - §6.1 row 12 (`articles`): the source is now the catalogue tables, and emission is **item 16**.
   - `saft-sufficiency.test.ts` checks that a routed item exists on ROADMAP and that a cell naming `table.column` resolves against the schema. Its only schema probe (`f6-employee-missing-children`, `:534`) is unaffected.
4. **No** `docs/CONTRACT.md` or `src/contract/types.ts` change. The till-view contract is frozen as TypeScript types in `src/catalogue/` (the contract stub, §4), and no journal shape changes.
5. **No** `.github/workflows` change, and no new npm dependency in this unit.
6. The `field-contract.test.ts` parser (`:136-167`) skips table-level lines starting with `unique` / `check` / `constraint` / `foreign` / `primary`, so the composite constraints above parse. Write column lines `name type …` on one line each, as `0001` does.

**Never** add catalogue tables to `tools/lint/no-journal-mutation.ts` (owned by `o4`; AC-18). AC-6's no-`DELETE` check and AC-8's no-`UPDATE` check are lane-owned tests under `tests/catalogue/`.

---

## 4. Recommended build-unit cut (contract and schema foundation first)

| Unit | Content | ACs | Depends on | Gate notes |
|---|---|---|---|---|
| **U-C1 · schema + contract stub** | the `0003_catalogue.sql` DDL; the R-8 drag-along; DB-constraint tests under `tests/catalogue/schema.test.ts` (tenant composite FK, `art_id` format/unique, `vat_code` CHECK, axis ≤ 3, prices/deltas ≥ 0, min/max CHECK); `src/catalogue/types.ts` (the `TillView`, `TillVariant`, `TillModifierGroup`, `TillOption`, `ArticleRow` types) and `src/catalogue/vat.ts` (the frozen class constant) | AC-9 (DB half), 10 (DB half), 11 (DB half), 12 | — | **Small and READY early, so `saft` can follow.** No logic beyond the constant. The only schema-touching branch the lane has open. |
| **U-C2 · core service** | categories, products, axes/variants, prices + history, archive/restore, the `artID` generator, the Danish price parser (`42` / `42,00` / `42,5`) | 1, 2, 3, 6, 7, 8, 9, 10, 11 | C1 | Tenant tests for every function |
| **U-C3 · modifiers** | groups, options, attach/order, `validateModifierSelection` | 4, 5, 15 | C1 (can run in parallel with C2: separate modules, frozen types) | |
| **U-C4 · till view + articles + seed + boundaries** | `getTillView`, `listArticles`, the Café Prøve seed, the import-boundary test, the journal-isolation test, the AC-14 real-sale test (R-1 shape, includes a 0,00 option line) | 13, 14, 16, 17, 18, 24 | C2, C3 | **The merge that opens item 4** (LANES §5). AC-14 on both CI legs is the Postgres proof for R-6. |
| **U-C5 · admin HTTP shell** | the `node:http` server, the 127.0.0.1 bind, the guard, the security headers, escaping, the route table, boot (in-memory PGlite + migrate + seed) | 19, 20 (+ §6 additions), 21 | C4 | **The S-1-A gate:** build and review may proceed, but **merge waits** for the human's answer on S-1-A (D-159). Dedicated code-reviewer security pass. Touches root `package.json` (script) and `tsconfig.json`. |
| **U-C6 · Danish owner UI + preview** | screens, presets (UA-1…6), `42,00 kr` formatting, read-only preview | 22, 23, 25 | C5 | Verifier runs T1–T4 on the rendered admin (AC-25). |

AC-26 (CI on both legs) applies to every unit.

**Integration risks that need a real spike before dependent units:**
- None external: there is no SDK and no auth.
- The only engine-specific construct is `UNIQUE NULLS NOT DISTINCT`, which U-C1's own CI run retires on both legs.
- R-1 and R-6 were retired by the probe on PGlite. U-C4's AC-14 retires them on Postgres.

## 5. Risks

| Risk | Severity | Handling |
|---|---|---|
| **S-1-A**: an unauthenticated write surface reachable by any page in the owner's browser | high (security in substance) | Raised by the lead (commit `e601cf9`). R-5 adds two vectors AC-20 misses: clickjacking and stored XSS. **Only U-C5's merge is blocked**; U-C1…C4 do not depend on it. |
| Migration number collision with `o4` (`0003`) | certain, cheap | Driver renumbers at merge (R-2). Both lanes edit `migrate.test.ts` and `ERD.md`. |
| `apps/` and `tsconfig.json` collision with `proto` | likely, cheap | Name it in STATUS. |
| Postgres divergence (`NULLS NOT DISTINCT`, `DISTINCT ON`, identity columns) | low | All three are standard PG ≥ 15. Unproven until U-C1/U-C4 CI is green on both legs. |
| The journal has no parent link for option lines | medium, item 4/5's | Flagged (R-1 b). |
| Z reports need `artGroupID` on the line | medium, item 4 → 6/7 | Flagged (R-2). |
| The admin store is in-memory (a restart wipes the owner's edits) | accepted for M1 | A UI banner. Persistence is additive. |
| KR1.3 still unmeasured | — | S-3, human-run (SPEC §0). Unchanged. |

## 6. What changes SPEC (proposed for the lead; PLAN applies)

1. **AC-7:** "whether 0 is accepted depends on R-6" → **price 0 is accepted** for variants and option deltas.
2. **AC-8:** "a history row (old, new, timestamp)" → a row holding the **new** price and `recorded_at`, ordered by `seq`. "Old" is the previous row, and row 1 is the creation price. This satisfies the same intent and leaves one fewer field that can disagree.
3. **AC-10:** it is satisfied by a code constant plus a DB CHECK, with **no class table** (D-162). Each class also carries `standardVatCode`. Every `taxRule` the till view emits **sets `vatCode`**.
4. **AC-13:** per variant, add **`artGroupId`** (the category's `art_group_id`) next to `categoryId`. `artGroupID` is a pointer, and its value is not the category uuid.
5. **AC-14:** the line shape is fixed by D-160: one line per selected option, zero-delta included.
6. **AC-20:** add these:
   - `Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; form-action 'self'`
   - `X-Frame-Options: DENY`
   - `X-Content-Type-Options: nosniff`
   - `Referrer-Policy: no-referrer`
   - HTML-escaping of every owner string, tested with a stored `<script>` product name
7. **R-5 → SPEC §3:** the admin uses an in-memory PGlite seeded on boot and never reads `DATABASE_URL`.

## 7. For the driver and other lanes (lead to copy into STATUS)

- **`saft` lane / item 16 — ctLine `nr` vs `lineID`.**
  - Technical description v1.5.3 §6.2 (td-raw.txt, "Children" under 6.2) defines `ctLine/nr` as the ***transaction* number** (*"also used as reference to the cash-transaction - nr - element… same as the number stated on the issued receipt"*). It defines `lineID` as *"Transaction line number… unique sequential number within a transaction"*.
  - The authority's sample does exactly this: both lines of transaction 1 carry `<nr>1</nr>`, with `lineID` 1 and 2.
  - `docs/SAFT-SUFFICIENCY.md` §3 maps `nr` ← `transaction_line.nr` (the per-line `'1'…'n'`) and `lineID` ← `transaction_line.line_id` (caller text, e.g. `'L1'` in the fixtures).
  - The writer should emit `ctLine/nr` ← `journal_transaction.nr` and `lineID` ← `transaction_line.nr`. That is a mapping fix, not a schema change.
  - Not item 3's to fix. Reported so item 16 does not inherit it.
- **`saft` lane / item 16 — `standardVatCode`.** The sample export says `25`, while the pinned code list v1.3.0 says `1` (§R-7). Use the pinned value.
- **Item 4 lane, when it opens:**
  - Land `artGroupID`/`ppu` on `transaction_line` (payload v2, contract bump).
  - Settle whether `ppu` is inclusive or exclusive of VAT.
  - Mint distinct `lineId`s (CONTRACT §7.14).
  - Decide on parent-linking of option lines and on presenting 0,00 lines (R-1).
- **Shared files U-C5 touches:** root `package.json` (an `admin` script) and `tsconfig.json` (`include` `apps/**/*.ts`).
