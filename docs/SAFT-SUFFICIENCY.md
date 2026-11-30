# SAF-T sufficiency — a proof, not a writer

**Item 2b, build unit U-6.** Discharges SPEC **AC-14** and decision **D2**.

> **D2, in the words of SPEC §2: *"SAF-T sufficiency proof, not the writer."*** No XML writer ships
> here. **E-10** — the writer, schema validation and the `Name_ID_Date_Filenumber` naming standard —
> is its own later item. This document answers one question: **can the frozen schema hold everything
> the Danish SAF-T Cash Register format requires, or can it not?** Where it cannot, the gap is
> recorded loudly and a test names it. *Under-building stays visible; that is the whole purpose of
> R1.*

**Scope required by AC-14:** all **16 mandatory `cashtransaction` elements** plus **`ctLine`**, over
the mandated export hierarchy `company → location → cash register → cash transaction` (E-04).
`cashregister/event` and `cashtransaction/payment` are covered beyond that minimum, because
**J-15, J-18, J-19, J-20 and J-22 export through them** and a proof that stopped short of them would
not be a proof of anything those obligations need.

---

## 0. The four pins, and which one is authoritative for *this* document

| Document | Pin | Vendored as | Read | Used here for |
|---|---|---|---|---|
| **SAF-T XSD** (`SAF-T.xsd`) | **v1.0.4** | `tools/authority/saf-t.zip` | **2026-09-05** | ⭐ **Element names, types, and every repetition below.** Authoritative. |
| Technical description | **v1.5.3** (March 2025) | `tools/authority/technical-description-v153.pdf` | **2026-09-05**, `pdftotext -raw` | **The `Req` column only** — the conditional `(M)` cases the XSD cannot express |
| Code list | **v1.3.0** (June 2024) | `tools/authority/code-list-v130.pdf` | **2026-09-05**, `pdftotext -raw` | The `basicType` / `predefinedBasicID` domains in §2 |
| Signature guideline | **v1.5.2** | `tools/authority/signature-guideline-v152.pdf` | not opened by U-6 — via **S-2**, 2026-09-02 | `signature` / `keyVersion` / `certificateData` semantics |

### 0.1 Four extraction traps, every one of which has already produced a wrong value here

1. ⚠️ **Two XSD versions are vendored and they differ semantically.** `saf-t.zip` holds **v1.0.4**
   and is what this document is built from. `xsd-schema-definition-v103.zip` holds **v1.0.3** and is
   **provenance only**. `Decimal8` loses `minInclusive="0"` in v1.0.4 — and `Decimal8` types
   `vatPerc` — so a **negative VAT percentage is schema-invalid under v1.0.3 and schema-valid under
   v1.0.4**. **They must not be diffed as a cross-check**; that manufactures false discrepancies.
   (`tools/authority/README.md` §Correction 4.) The test asserts the parsed schema's own
   `doc:Version/doc:Number` is `1.0.4`, so a swapped archive fails rather than silently changing the
   answer.
2. ⚠️ **Built from the XSD, not the PDF.** Technical description §6.2 interleaves its columns under
   `pdftotext`, and **not cosmetically**: read from the PDF, `ctLine`'s `vat` and `savings` come out
   as `0..U` / `0..1` — the **exact reverse** of the XSD's `0..1` / `0..U`. Every `Rep.` value below
   is machine-read from the XSD. The PDF supplies the `Req` column and nothing else.
3. ⚠️ **`pdftotext -layout` is wrong on the Code list, not merely lossy** — it reports `13008` as
   *"Open cash drawer"* when `13008` is the **X report**. Every code cited here was extracted with
   **`-raw`** and cross-checked against technical description v1.5.3 §5.2.
4. ⚠️ **A third PDF/XSD divergence, found by this unit's own test.** Technical description v1.5.3
   §3.1 states `company/periods` and `company/employees` as **`1..1`**. **XSD v1.0.4 declares both
   `maxOccurs="unbounded"` — `1..U`** (lines 227 and 247). The table in §6.1 below follows the XSD,
   because the XSD governs. This was not caught by reading; it was caught by the test asserting the
   document against the machine-read schema, which is the argument for building it that way.

### 0.2 How to read the `Req` and `Rep.` columns

* **`Req`** — from technical description v1.5.3: **`M`** mandatory · **`(M)`** mandatory *if
  applicable*, with the condition stated · **`O`** optional. **The XSD cannot express `(M)`**; every
  such element is `minOccurs="0"` there.
* **`Rep.`** — from the XSD, machine-derived: `1..1`, `0..1`, `1..U`, `0..U`.
* **`Carried by`** — a `` `table.column` `` we already have · a `` `table` `` where a whole element
  maps to a row · `derived —` where it is computed at export from something we do hold · or
  **`GAP —`**, which means *we cannot produce this element today* and obliges an entry in §5.

> ⚠️ **`Carried by` is verified structurally, not semantically, and a green suite does not mean the
> mapping is *right*.** The test resolves every name in that column against
> `0001_event_core.sql` — the table exists, the column exists, and a mandatory element does not rest
> on a nullable column. It cannot tell whether the column is the *correct* one: re-pointing
> `trainingID` at `journal_transaction.currency`, a real and non-null column, stays green. That
> limit is inherent to a mapping document, so **the `Carried by` column is a human assertion**, and
> a later reader should not read green as agreement. Every row was checked by eye against the XSD
> when written, and again at independent review.

---

## 1. The pointer rule — read this before any `basicType` mapping

**This project has now been bitten by the same confusion three times**, in three different phases,
and the third instance is found by *this* document.

SAF-T does not put the `1xxxx` standard codes on the elements that appear to carry them. The element
carries a **supplier-chosen `basicID`**, which *points at* a `basics` row; the standard code lives on
**that row**, as `predefinedBasicID`. The authority's own sample export proves it:

```xml
<payment><paymentType>101</paymentType><paidAmnt>50.00</paidAmnt><empID>1002</empID></payment>
<basic><basicType>12</basicType><basicID>101</basicID>
       <predefinedBasicID>12001</predefinedBasicID><basicDesc>Kontantbetaling</basicDesc></basic>
```

A `CHECK (payment_code BETWEEN 12001 AND 12999)` on `paymentType` would have **rejected the
authority's own file**.

Code list **v1.3.0 §2**'s own table settles which elements are pointers, and into which
`basicType` — including a **`Predef.`** column marking which `basicType`s have a standard domain at
all:

| `basicType` | Pointing XML element | Has a predefined domain? | Our column | Our companion `predefinedBasicID` column |
|---|---|---|---|---|
| **05** Ticketline codes | `lineType` | **no** | `transaction_line.line_type` | **not needed** — no predefined domain exists |
| **11** Transaction codes | `transType` | **yes** (`11001`–`11017`, `11999`) | `journal_transaction.trans_type` | ✅ `journal_transaction.saft_predefined_basic_id` — added by migration `0002` §4 |
| **12** Payment codes | `paymentType` | **yes** (`12001`–`12011`, `12999`) | `transaction_payment.payment_type` | ✅ `transaction_payment.saft_predefined_basic_id` |
| **13** Event codes | `eventType` | **yes** (`13001`–`13028`, `13999`) | `journal_event.saft_event_type` | ✅ `journal_event.saft_predefined_basic_id` |

> **The general rule, so there is not a fourth instance:** wherever a document names a `1xxxx` code,
> check whether the element **holds** it or **points at** it. *Almost always it points* — and a
> pointer whose `basicType` has a predefined domain needs **two** columns, not one.

---

## 2. `cashtransaction` — all 32 children, all 16 mandatory ones accounted for

**Parent:** `auditfile/company/location/cashregister/`. **`Req` `(M)`, `Rep.` `0..U`** —
*"Mandatory if available."* Carried by **`journal_transaction`**.

**The 16 mandatory elements E-09 names are exactly the union of** the 14 the XSD makes mandatory
(`minOccurs` absent) **and** the two the technical description marks `(M)` while the XSD leaves
`minOccurs="0"` — **`ctLine` and `payment`**. The test re-derives that split from the XSD rather
than trusting this sentence; **`ctLine` and `payment` are the only two `(M)` elements in the 16.**

<!-- saft-table: cashtransaction -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `nr` | `IdentificationString36` | M | `1..1` | `journal_transaction.nr` |
| 2 | `transID` | `IdentificationString36` | M | `1..1` | `journal_transaction.trans_id` |
| 3 | `transType` | `IdentificationString36` | M | `1..1` | `journal_transaction.trans_type` — the **pointer**, bounded at `IdentificationString36` by migration `0002` §1. Its `basicType` 11 companion column was added by §4 of the same migration; see §5.4 |
| 4 | `transAmntIn` | `Amount2decimals` | M | `1..1` | `journal_transaction.trans_amnt_in_minor` |
| 5 | `transAmntEx` | `Amount2decimals` | M | `1..1` | `journal_transaction.trans_amnt_ex_minor` |
| 6 | `amntTp` | `Debitcredittype` | M | `1..1` | `journal_transaction.amnt_tp` |
| 7 | `empID` | `IdentificationString36` | M | `1..1` | `journal_transaction.emp_id` |
| 8 | `custSupID` | `IdentificationString36` | O | `0..1` | GAP — no customer/supplier register; deferred → unscheduled |
| 9 | `periodNumber` | `Nonnegativeinteger3` | O | `0..1` | GAP — optional and not emitted per transaction; periods are company master data since `0006` §4 (`accounting_period`), not linked to a transaction; deferred → unscheduled |
| 10 | `transDate` | `xsd:date` | M | `1..1` | `journal_transaction.trans_date` |
| 11 | `transTime` | `xsd:time` | M | `1..1` | `journal_transaction.trans_time` |
| 12 | `bookDate` | `xsd:date` | O | `0..1` | GAP — booking/table reference; deferred → item 6 |
| 13 | `bookTime` | `xsd:time` | O | `0..1` | GAP — booking/table reference; deferred → item 6 |
| 14 | `invoiceID` | `IdentificationString36` | O | `0..1` | GAP — credit sales are not on the roadmap; deferred → unscheduled |
| 15 | `refID` | `String9999` | O | `0..1` | GAP — table number / system reference; deferred → item 6 |
| 16 | `desc` | `String9999` | O | `0..1` | GAP — free-text transaction note; deferred → unscheduled |
| 17 | `ctLine` | `<structure>` | **(M)** | `0..U` | `transaction_line` — §3. Optional only when `predefinedBasicID` ∈ {11005, 11007, 11010, 11011} |
| 18 | `vat` | `<structure>` | O | `0..U` | derived — summed at export from `transaction_line.tax_rule`; VAT is carried per line by AC-3/C7, not per transaction |
| 19 | `savings` | `<structure>` | O | `0..U` | GAP — no loyalty/savings scheme; deferred → unscheduled |
| 20 | `discount` | `<structure>` | O | `0..U` | GAP — deferred → item 5 (manager PIN gates discounts) |
| 21 | `raise` | `<structure>` | O | `0..U` | GAP — gratuity/tip (`10001`); deferred → unscheduled |
| 22 | `rounding` | `<structure>` | O | `0..1` | GAP — cash rounding; deferred → item 4 |
| 23 | `payment` | `<structure>` | **(M)** | `0..U` | `transaction_payment` — §4. Optional only when `predefinedBasicID` ∈ {11007, 11010, 11011, 11013, 11014} |
| 24 | `signature` | `String999` | M | `1..1` | `journal_transaction.signature` |
| 25 | `keyVersion` | `String50` | M | `1..1` | `signing_key.key_version` via `journal_transaction.signing_key_id` |
| 26 | `certificateData` | `xsd:string` | M | `1..1` | `signing_key.certificate_pem` via `journal_transaction.signing_key_id` |
| 27 | `receiptNum` | `Nonnegativeinteger3` | O | `0..1` | GAP — receipts issued is not counted; deferred → item 12 |
| 28 | `receiptCopyNum` | `Nonnegativeinteger3` | O | `0..1` | GAP — copies issued is not counted; deferred → item 12 |
| 29 | `receiptProformaNum` | `Nonnegativeinteger3` | O | `0..1` | GAP — pro forma ("bill, please"); deferred → item 6 |
| 30 | `receiptDeliveryNum` | `Nonnegativeinteger3` | O | `0..1` | GAP — delivery receipts are a credit-sale artefact; deferred → unscheduled |
| 31 | `voidTransaction` | `Flag` | M | `1..1` | `journal_transaction.void_transaction` |
| 32 | `trainingID` | `Flag` | M | `1..1` | `journal_transaction.training_id` — `boolean NOT NULL` since migration `0002` §6 |

**Verdict for AC-14's headline: all 16 mandatory elements are carried.** Until migration `0002`
one of them, `trainingID`, was carried by a column that could not faithfully express it; §6 of that
migration retyped it to `boolean NOT NULL`. Fourteen optional elements are
not carried; **none of them can invalidate an export**, because every one is `O` in v1.0.4.

> ⚠️ **`amntTp` is not one of the 11 signed fields.** A return and an equivalent sale therefore
> differ in the signed string only by `nr`, `transID`, date and time. That follows from AC-8's frozen
> field list and is not fixable here (`docs/CONTRACT.md` §6.3); it is repeated because a reader of a
> *sufficiency* document is exactly the reader who would otherwise assume the signature encodes
> direction.

---

## 3. `ctLine` — all 23 children

**Parent:** `cashtransaction`. Carried by **`transaction_line`**. `artID` and `qnt` are `(M)`:
mandatory when the transaction relates to articles, optional only when `predefinedBasicID` ∈
{11005, 11007, 11010, 11011}.

<!-- saft-table: ctLine -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `nr` | `IdentificationString36` | M | `1..1` | `transaction_line.nr` |
| 2 | `lineID` | `IdentificationString36` | M | `1..1` | `transaction_line.line_id` |
| 3 | `lineType` | `IdentificationString36` | M | `1..1` | `transaction_line.line_type` — pointer into `basicType` 05, which has **no** predefined domain |
| 4 | `artGroupID` | `IdentificationString36` | O | `0..1` | `transaction_line.art_group_id` (`0011`, item 4 U-K6) — snapshotted from `catalogue_category.art_group_id`, a pointer to a basics type 04 row (D-161); NULL on option lines and before `0011`. Emitted by the writer (lane saft X-1, D-336): one basicType 04 row per distinct value, described by the category's current name; written BEFORE `artID` (XSD order) |
| 5 | `artID` | `IdentificationString36` | **(M)** | `0..1` | `transaction_line.art_id` |
| 6 | `qnt` | `Amount6decimals` | **(M)** | `0..1` | `transaction_line.qnt` |
| 7 | `lineAmntIn` | `Amount2decimals` | M | `1..1` | `transaction_line.line_amnt_in_minor` |
| 8 | `lineAmntEx` | `Amount2decimals` | M | `1..1` | `transaction_line.line_amnt_ex_minor` |
| 9 | `amntTp` | `Debitcredittype` | M | `1..1` | `transaction_line.amnt_tp` |
| 10 | `ppu` | `Amount6decimals` | O | `0..1` | `transaction_line.ppu` (`0011`, item 4 U-K6) — the VAT-inclusive unit price as sold (D-414): the variant's unit price, or an option's delta; NULL before `0011`. Emitted by the writer verbatim (lane saft X-1, D-336), after `amntTp` (XSD order) |
| 11 | `costPrice` | `Amount2decimals` | O | `0..1` | GAP — cost price; deferred → item 15 |
| 12 | `costID` | `IdentificationString36` | O | `0..1` | GAP — cost accounting; deferred → unscheduled |
| 13 | `costObjID` | `IdentificationString36` | O | `0..1` | GAP — cost accounting; deferred → unscheduled |
| 14 | `projID` | `IdentificationString36` | O | `0..1` | GAP — project accounting; deferred → unscheduled |
| 15 | `empID` | `IdentificationString36` | O | `0..1` | GAP — per-line seller attribution; deferred → item 5 |
| 16 | `lineAmntInAccID` | `IdentificationString36` | O | `0..1` | GAP — no general ledger; deferred → unscheduled |
| 17 | `cashTransLineDescr` | `String9999` | O | `0..1` | `transaction_line.description` — **emitted when present**, verbatim; NULL omits it, with no fallback (item 16 P3-2, J-44) |
| 18 | `lineDate` | `xsd:date` | O | `0..1` | GAP — per-line date; deferred → unscheduled |
| 19 | `lineTime` | `xsd:time` | O | `0..1` | GAP — per-line time; deferred → unscheduled |
| 20 | `vat` | `<structure>` | O | `0..1` | `transaction_line.tax_rule` — **the rule as applied, on the line** (AC-3, C7, R-10). ⚠️ shape not pinned: residue **R-A** |
| 21 | `savings` | `<structure>` | O | `0..U` | GAP — no loyalty scheme; deferred → unscheduled |
| 22 | `discount` | `<structure>` | O | `0..U` | GAP — deferred → item 5 |
| 23 | `raise` | `<structure>` | O | `0..U` | GAP — gratuity/tip; deferred → unscheduled |

**All six unconditionally-mandatory children and both `(M)` children are carried.** The remaining
fifteen are `O`.

> ⚠️ **Rows 20 and 21 are the trap.** The XSD says `vat` is `0..1` and `savings` is `0..U`. Read out
> of technical description §6.2 with `pdftotext`, the two come out **reversed**. The values above are
> machine-read from the XSD by the test, not transcribed by hand.

---

## 4. `payment` — all 7 children

**Parent:** `cashtransaction`. Carried by **`transaction_payment`**. Discharges **J-18**, J-21, X-04.

<!-- saft-table: payment -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `paymentType` | `IdentificationString36` | M | `1..1` | `transaction_payment.payment_type` — the **pointer** (`basicType` 12) |
| 2 | `paidAmnt` | `Amount2decimals` | M | `1..1` | `transaction_payment.amount_minor` |
| 3 | `empID` | `IdentificationString36` | M | `1..1` | `transaction_payment.emp_id` — a real column, not an inference from the transaction |
| 4 | `curCode` | `Currencycode` | O | `0..1` | `transaction_payment.cur_code` — `NULL` means the transaction's own currency |
| 5 | `exchRt` | `Amount6decimals` | O | `0..1` | `transaction_payment.exch_rt` |
| 6 | `paymentRefID` | `String999` | **(M)** | `0..1` | `transaction_payment.digital_payment_ref` |
| 7 | `accID` | `IdentificationString36` | O | `0..1` | GAP — no general ledger (`generalLedger` is `O`); deferred → unscheduled |

> **`paymentRefID` is `(M)`, and this is the one conditional flag with a compliance consequence.**
> Technical description v1.5.3 §6.8: *"Mandatory for integrated solutions including: 12002, 12003,
> 12011"* — debit card, credit card, mobile-phone apps. That is **X-04 / momsloven § 55 d** stated in
> the format itself: the moment a payment terminal is integrated (**roadmap item 10**), the terminal's
> transaction ID becomes a **mandatory** SAF-T element. The column exists from the first migration for
> exactly that reason.
>
> **`saft_predefined_basic_id` is the `12xxx` domain and it is `12001`–`12999` in the schema**, which
> correctly includes **`12999` Other**. The `13xxx` sibling on `journal_event` stopped at `13028`
> and rejected `13999`; migration `0002` §5 widened it to match.

**All three mandatory children and the one `(M)` child are carried.** One optional child is not.

---

## 5. Findings — where the schema cannot produce a mandatory element

**These are findings, not omissions.** U-6 owns documentation and tests; it **does not touch
`db/migrations/**`**. Migration `0002` (build unit **U-S1**) has since landed and
closed four of them — **F-1, F-2, F-3 and F-8** — migration `0006` (item 16, build unit
**S-U-A**) closed **F-5** and narrowed **F-4** (item 16's articles adapter **A-U-1** narrowed it again),
and migration `0008` (item 16, build unit **S-U-6**) closed **F-9**. All six are recorded in **§5.4**
rather than deleted. The three below are still open.

> 🛑 **This paragraph used to claim every finding had a pending test naming it, "so none of them
> can quietly disappear." That was false, and independent review proved it by deleting each row in
> turn: F-1, F-3, F-6 and F-8 could all be removed with the suite green.** F-3, F-6 and F-8 were
> named in no test at all, because they are assertions about `CHECK` clauses and column types that
> the migration parser did not read. In a unit whose entire purpose is that nothing is silently
> unmapped, that was the one claim that had to be true.
>
> **What is true now, and it is asserted rather than described.** Every `F-n` in the table below
> must be cited from a place the test actually reads — a `Carried by` cell in one of §2, §3, §4 or
> §6's tables, the **schema-defect register in §5.1**, or the nullable-mandatory register in §5.2.
> §5.1 is new and exists for exactly the findings that had no other anchor. An uncited finding fails
> the suite; so does a citation to a finding that is not in the table. **Deleting any of the nine now
> goes red.**

<!-- saft-findings -->

| ID | Sev. | Finding | Evidence | Blocks | Route |
|---|---|---|---|---|---|
| **F-4** | MEDIUM | **Narrowed by `0006` (S-U-A, 2026-10-04) and again by A-U-1 (item 16, 2026-10-04): one mandatory `company` fact remains unguaranteed.** `taxRegistrationCountry` (M `1..1`) has a column, `company.tax_registration_country`, but it is **nullable with no default** (D-303: a `DK` default would be a fabricated fact), so a company without one cannot export (§5.2). Closed by `0006`, the writer or A-U-1 and no longer part of this finding: `streetAddress` (`company_address`), `periods` (`accounting_period`), `basics` (writer-synthesised; 05/12 descriptions from `saft_basic`, falling back to the mapping's D-413 vocabulary for the till's own pointers), `vatCodeDetails` (writer-synthesised from the lines' tax rules, D-199), `articles` (catalogue `art_id`s read via `listArticles`, A-U-1, D-309). | XSD v1.0.4 lines 90–318; tech. desc. v1.5.3 §3.1 (read 2026-09-05). | **item 16** (E-10) | **item 16** (E-10): the operator enters the country (no default, ever) |
| **F-6** | MEDIUM | **Met from `employee` (`0009`) for every employee with a row: the export now reads it (lane saft S-U-5, PLAN §6.5).** `productionMasterData` selects `emp_id`, `first_name`, `sur_name` and `created_at` (never `role`, `deactivated_at` or `name`). `firstName`/`surName` are copied verbatim, and `dateOfEntry`/`timeOfEntry` are `created_at` rendered in Europe/Copenhagen (D-450). Only referenced employees reach the file (D-196), deactivated ones included (J-75). The row stays because the named gap `F-6` still fails closed for a referenced `empID` with no detail. **Residues:** names have no history, so an old window shows the current name (advisor S5-26). The S-3 personal-data check is owed before real staff are onboarded (J-76). | XSD v1.0.4 lines 247–273; tech. desc. v1.5.3 §3.15. | **item 16** (E-10) | **item 16** (E-10): closed in the export by lane saft S-U-5 (`src/export/employees.ts`). The columns came from **item 5** (S-U1a, D-450…D-455) |
| **F-7** | LOW | **`journal_event.employee_id` is nullable, but SAF-T `event/empID` is `M 1..1`.** An event recorded without an operator — `system.clock_adjusted` is the obvious one — cannot be exported. | XSD v1.0.4 line 353; tech. desc. v1.5.3 §5.1. | **item 16** (E-10) for `event` | **item 16** (E-10) / **item 7** to decide: require an operator, or define a system pseudo-employee |

### 5.1 The schema-defect register — the anchor for findings no mapping table reaches

**This register is empty today.** Its last entry, **F-6**, left with item 5's employee master-data
migration (S-U1a), which added the columns the probe looked for; F-6 itself stays open in §5 as an
**export gap**, anchored by §6.1 row 11. F-1, F-2, F-3 and F-8 left the same way when `0002` closed
them — three of those were pinned by nothing at all until independent review deleted them and
watched the suite stay green. The register and its machinery stay, for the next finding that is an
assertion about the migrations themselves rather than about a mapping. Each row below carries a **probe** the test evaluates against
**every** migration in `db/migrations/`, in order, and the test asserts the probe is **still true** — the defect is still there. Two
consequences, both intended:

* **deleting a finding while the defect stands goes red**, which is the hole review found;
* **fixing the defect and deleting both rows together goes green**, which is what U-S1 did for
  F-1, F-2, F-3 and F-8, and item 5's S-U1a did for F-6's probe (F-6 stayed in §5, re-anchored as an export gap).
  Fixing it and *leaving* the rows red-flags with *"F-n appears fixed — remove it from §5 and from
  this register."*

<!-- saft-schema-defects -->

| Finding | Probe against the EFFECTIVE schema (every file in `db/migrations/`, in order) | Probe key |
|---|---|---|

> The probe key names a function in `tests/compliance/saft-sufficiency.test.ts`. A key the test does
> not implement fails the suite, so a row cannot be added here to silence something without also
> writing the probe that backs it.

### 5.2 The nullable-mandatory register

**A mandatory SAF-T element cannot be produced from a nullable column.** The test derives the
mandatory set from the XSD, resolves each element's column in the effective schema, and asserts
that **every nullable one appears in the table below**. An undeclared nullable mandatory column is a
hard failure — this register is the only way to have one, and each entry carries a finding.

<!-- saft-nullable-mandatory -->

| Element | Column | Finding |
|---|---|---|
| `empID` on `event` | `journal_event.employee_id` | **F-7** |
| `taxRegistrationCountry` on `company` | `company.tax_registration_country` | **F-4** |

> **F-9's row left with `0008` (item 16, S-U-6, 2026-10-04).** `journal_event.saft_event_type` had been
> populated for every event 2b writes since 2026-09-30, but the *column* stayed nullable, and this
> register is about the column. `0008 §1` makes it `NOT NULL`, so `event/eventType` no longer rests on
> a nullable column and needs no entry here (F-9 is in §5.4).
>
> **U-S1's `0002` landed, and `trainingID` left this table** because `training_id` is no longer nullable. The check is a subset, not an equality, so
> a fix does not turn the suite red in someone else's unit — but a stale entry here is dead weight
> and should be removed with the migration that retires it.

### 5.4 Resolved by migration — `0002` (build unit U-S1), `0006` (build unit S-U-A) and `0008` (build unit S-U-6)

**Kept rather than deleted.** Four of the original nine findings were closed by
`db/migrations/0002_saft_and_replay_corrections.sql`, a fifth, F-5, by
`db/migrations/0006_saft_master_data.sql` (item 16), and a sixth, F-9, by
`db/migrations/0008_journal_event_saft_event_type_not_null.sql` (item 16). They are recorded here because *why a column
looks the way it does* is the thing this project has repeatedly lost, and because a reviewer who
finds `saft_predefined_basic_id` on `journal_transaction` should be able to trace it to the
`basicType` 11 pointer rule rather than guess.

**Every claim below is proved by a real INSERT** — in `tests/db/migration-0002.test.ts` for `0002`'s
in `tests/export/master-data-schema.test.ts` for `0006`'s and in
`tests/db/migration-saft-event-type.test.ts` for `0008`'s — an accepted value and a rejected one for
each, never by reading the migration's text.

<!-- saft-resolved -->

| Finding | Was | Now | Migration section |
|---|---|---|---|
| **F-1** | `journal_transaction` had no `predefinedBasicID` companion for `transType`, so `basicType` 11's domain — `11009` Correction, `11013` Return products — could not be synthesised. The **third** instance of the `1xxxx` pointer confusion, and the first that was an omission. | `saft_predefined_basic_id text CHECK (… BETWEEN 11001 AND 11999)`, mirroring both siblings. | §4 |
| **F-2** | `training_id` was nullable `text` where SAF-T `trainingID` is a mandatory `Flag` (`xsd:boolean`, `M 1..1`); `text` made "unknown" indistinguishable from "not training", which is the distinction **J-17** needs. | `boolean NOT NULL`. **No backfill and no `DEFAULT`** — see the migration's §6 for why both are deliberate. | §6 |
| **F-3** | `journal_event.saft_predefined_basic_id` was `BETWEEN 13001 AND 13028` and rejected **`13999` Øvrige hændelser**, which code list §1.1 directs suppliers to and which is the only correct code for `sale.started`, `sale.line_added` and `sale.discontinued`. | `BETWEEN 13001 AND 13999`, mirroring the `12xxx` sibling that already admitted `12999`. | §5 |
| **F-5** | `location` had no address, while `location/streetAddress` is mandatory `1..U` with mandatory children `streetname`, `number`, `city`, `postalCode`, `country`; `location` held only `id`, `company_id`, `name`, `created_at`. | `location_address` (1..U per location, XSD facets as CHECKs, composite tenant FK to `location`, archive never delete); the export emits a location's unarchived rows (D-303). | `0006` §2 |
| **F-8** | **HIGH.** `trans_type` carried no length `CHECK` while its siblings in the same eleven signed fields all did, so an empty or 40-character value was storable — signed, chained, and unfixable afterwards. | `CHECK (char_length(trans_type) BETWEEN 1 AND 36)`, and it **leads** the migration (D-65). | §1 |
| **F-9** | `journal_event.saft_event_type` was nullable, but SAF-T `event/eventType` is `M 1..1` (XSD v1.0.4 :348). Every 2b writer populated it (`finaliseSale`, `recordCorrection` and replay write the event type verbatim, O-20), but nothing in the schema forced a *future* event writer (item 7) to. | `NOT NULL`, and `JournalEventInput.saftEventType` is required (contract 1.11.0), so an omission fails `tsc` before `23502`. The migration **refuses** a journal already holding a NULL and **never backfills** (a backfill rewrites an append-only row). | `0008` §1 |

> **F-4, F-6 and F-7 remain open** (F-9 was closed by `0008`, S-U-6). §5 used to route F-4, F-5 and F-6 to U-S1, which did
> not address them. **D-84 re-routed them:** F-4's `taxRegistrationCountry` and address and F-5's
> `location` address went to **item 16** (E-10), and F-6's employee names and entry date go to
> **item 5**. They are new master data, not corrections to the frozen schema. Item 16's `0006`
> (S-U-A) then closed F-5 and narrowed F-4 to the nullable country and `articles`; item 16's A-U-1
> then narrowed it to the nullable country alone. Item 5's employee master-data migration (S-U1a)
> then gave `employee` the columns F-6 named, turning F-6 from a schema defect into an export gap
> (lane saft S-U-5 reads them). The remaining
> failing and pending tests stay, so the gaps stay visible.

### 5.3 Residues — real, and not findings

| ID | Residue | Why it is not a finding |
|---|---|---|
| **R-A** | **`transaction_line.tax_rule`'s jsonb shape is not pinned by any frozen document.** `ctLine/vat` has one mandatory child, `vatAmnt`, plus `vatCode`, `vatPerc`, `vatAmntTp`, `vatBasAmnt`, `accID`. Sufficiency here depended on a shape **U-4** would choose. ✅ **Chosen by U-4a (2026-09-23):** `TaxRuleV1` (`src/core/tax.ts`, `TAX_RULE_SCHEMA_VERSION = 1`), and `deriveCtLineVat` derives a `CtLineVat` from a stored line: `vatPerc` from the rule's `rateBasisPoints`, `vatAmnt = lineAmntIn − lineAmntEx`, `vatBasAmnt = lineAmntEx`, `vatAmntTp` from the line's `amntTp`, and `vatCode` / `accID` when the rule carries them. **So `ctLine/vat` — including its one mandatory child `vatAmnt` — is now derivable from recorded data.** Still not claimed: that `vatCode` / `accID` are *populated* (they are optional on the rule), or that the result validates — that needs the writer (item 16). | The column exists, the shape is pinned in code, and the derivation is tested (U-4a). What remains is emission, not data. |
| **R-B** | **`journal_event.payload`'s jsonb shape is likewise unpinned**, and it is what `event/eventText` and the whole `eventReport` sub-tree (§5.2–§5.28, mandatory when representing an X/Z report with `predefinedBasicID` 13008/13009) would have to be built from. | Same. `eventReport` is **item 7**'s (day-end reporting & Z-report); 2b ships the *event types*, not the reports. |
| **R-C** | **`journal_event` stores no Europe/Copenhagen rendering of `occurred_at`**, so `eventDate`/`eventTime` must be derived at export — where `journal_transaction` deliberately stores `trans_date`/`trans_time` because they must reproduce byte-for-byte in year four. | Events are **not signed**, so a re-derivation cannot break a signature. Recorded because the asymmetry is deliberate and would otherwise look like an oversight. |
| **R-D** | **`Currencycode` in XSD v1.0.4 enumerates only `DKK` and `EUR`**; our `CHECK` is the looser ISO-4217 shape `^[A-Z]{3}$`. | Deliberate (`docs/CONTRACT.md` §4.3): a too-tight `CHECK` on our own storage is the `register_id` mistake repeated. **Policing it is the export boundary's job — E-10's**, and this document is where that hand-off is written down. |

---

## 6. The hierarchy — `company → location → cash register`

Covered because E-04 makes it the **mandated** export shape and AC-14 names it as the scope. Every
`GAP` here has a finding in §5.

### 6.1 `company` — 14 children

<!-- saft-table: company -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `companyIdent` | `IdentificationString36` | M | `1..1` | `company.cvr` — the café's 8-digit CVR, and what reaches `companyIdent` in the signed string |
| 2 | `companyName` | `String100` | M | `1..1` | `company.name` |
| 3 | `taxRegistrationCountry` | `Countrycode` | M | `1..1` | `company.tax_registration_country` (`0006` §1) — nullable, no default, so **F-4** (§5.2) |
| 4 | `taxRegIdent` | `String50` | O | `0..1` | `company.cvr` — *"If taxRegistrationCountry is DK: Danish CVR-number"* |
| 5 | `streetAddress` | `<structure>` | M | `1..U` | `company_address` (`0006` §2) — unarchived rows, in `company_address.sort_order` |
| 6 | `postalAddress` | `<structure>` | O | `0..U` | GAP — deferred → unscheduled |
| 7 | `customersSuppliers` | `<structure>` | O | `0..1` | GAP — deferred → unscheduled |
| 8 | `generalLedger` | `<structure>` | O | `0..1` | GAP — deferred → unscheduled |
| 9 | `vatCodeDetails` | `<structure>` | M | `1..1` | `transaction_line.tax_rule` — writer-synthesised, one row per rate used, `vatCode` minted `VAT<bp>` (D-199) |
| 10 | `periods` | `<structure>` | M | `1..U` | `accounting_period` (`0006` §4) — rows overlapping the export window (D-302) |
| 11 | `employees` | `<structure>` | M | `1..U` | `employee` — `empID` from `employee.emp_id`, `firstName` from `employee.first_name`, `surName` from `employee.sur_name`, `dateOfEntry`/`timeOfEntry` rendered from `employee.created_at` in Europe/Copenhagen (D-450); all NOT NULL since item 5's employee master-data migration (S-U1a). Read by the export since lane saft S-U-5 (referenced employees only; no `employeeRole`); **F-6** remains only as the fail-closed gap for a referenced `empID` with no row |
| 12 | `articles` | `<structure>` | M | `1..1` | `catalogue_variant.art_id` + `catalogue_modifier_option.art_id` (`0005`), read via `listArticles` (item 16 A-U-1, D-309) — every article the window's lines reference; `artDesc` is the catalogue's current description from `listArticles` (for a removal-group option "Uden <name>", the receipt line's text, D-312), `artGroupID` omitted |
| 13 | `basics` | `<structure>` | M | `1..1` | rows the writer synthesises from the journal's pointers: types 11 and 13 with code and description from the S-5 mapping; types 05 and 12 with `basicDesc` from the operator-entered `saft_basic` row (`0006` §5) when present, else from the mapping's built-in D-413 vocabulary (`lineType article`; payment `CASH`/`CARD_MANUAL`/`CASH_ROUNDING`); type 12's predefined code from the payment row (D-304) — NULL in production, so gap `PAYMENT_PREDEFINED` stays advisor-owned (B-saft-1) |
| 14 | `location` | `<structure>` | M | `1..U` | `location` — §6.2 |

### 6.2 `location` — 3 children

<!-- saft-table: location -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `name` | `String100` | O | `0..1` | `location.name` |
| 2 | `streetAddress` | `<structure>` | M | `1..U` | `location_address` (`0006` §2) — the location's unarchived rows (closed by `0006`, §5.4) |
| 3 | `cashregister` | `<structure>` | M | `1..U` | `cash_register` — §6.3 |

### 6.3 `cashregister` — 4 children

<!-- saft-table: cashregister -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `registerID` | `String100` | M | `1..1` | `cash_register.register_id` — **`String100`, not `IdentificationString36`**; one of the 11 signed fields |
| 2 | `regDesc` | `String999` | O | `0..1` | GAP — deferred → unscheduled |
| 3 | `event` | `<structure>` | **(M)** | `0..U` | `journal_event` — §6.4 |
| 4 | `cashtransaction` | `<structure>` | **(M)** | `0..U` | `journal_transaction` — §2 |

> **`cash_register` carries a second identifier that SAF-T has no element for.**
> `system_serial_number` discharges **J-06 (a)** — momsbekendtgørelsen § 64 nr. 2 litra e's *serial
> number of the sales-registration system*. `registerID` discharges **J-06 (b)**. The statute wants
> both; SAF-T carries only one. That is not a gap in our schema — it is the reason the two columns
> exist and are never collapsed.

### 6.4 `event` — 8 children

Beyond AC-14's required scope. Covered because **J-19 (Z-report), J-20 (X-report) and J-22
(clock adjustment)** export here and nowhere else.

<!-- saft-table: event -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `eventID` | `IdentificationString36` | M | `1..1` | `journal_event.event_id` — a canonical UUID is exactly 36 characters |
| 2 | `eventType` | `IdentificationString36` | M | `1..1` | `journal_event.saft_event_type` — the **pointer** (`basicType` 6, 13 or 14); the standard code is not this element's: it sits on the pointed-at *basics* row (for `basicType` 13, the event's nullable *saft_predefined_basic_id*, §1) |
| 3 | `transID` | `IdentificationString36` | **(M)** | `0..1` | derived — the reverse of `journal_transaction.event_id`. Mandatory for `13010`–`13016`, `13019`, `13028`; of our sixteen event types (since `0012`) only the three that produce a transaction are affected, and for those the link exists |
| 4 | `empID` | `IdentificationString36` | M | `1..1` | `employee.emp_id` via `journal_event.employee_id` — ⚠️ nullable, **F-7** |
| 5 | `eventDate` | `xsd:date` | M | `1..1` | derived — `journal_event.occurred_at` rendered to Europe/Copenhagen; residue **R-C** |
| 6 | `eventTime` | `xsd:time` | M | `1..1` | derived — `journal_event.occurred_at` rendered to Europe/Copenhagen; residue **R-C** |
| 7 | `eventText` | `String9999` | O | `0..1` | `journal_event.payload` — residue **R-B** |
| 8 | `eventReport` | `<structure>` | **(M)** | `0..1` | GAP — mandatory when representing an X/Z report (`predefinedBasicID` 13008 / 13009); deferred → item 7. Residue **R-B** |

---

## 7. The `predefinedBasicID` values 2b may use, and where they come from

**U10 is closed.** Every value below is read from Code list **v1.3.0 §2.5**, extracted with
`pdftotext -raw` (2026-09-05) and cross-checked against technical description v1.5.3 §5.2
(*"predefinedBasicID 13008 or 13009"* for X/Z reports). **No code here is inferred.**

| Our event type | `predefinedBasicID` | Code list name |
|---|---|---|
| `report.x_generated` | **13008** | X report |
| `report.z_generated` | **13009** | Z report |
| `training.registration` | **13017** / **13023** / **13024** | Training receipt · Training mode on · Training mode off |
| `void.recorded` | **13028** | Void receipt |
| `correction.recorded` | — | ⚠️ **no `basicType` 13 code fits.** A correction is a *transaction*, not an event: its code is `11009` on `basicType` **11**. ⚠️ **Corrected 2026-09-30:** 11009 is **not stored** in 2b. `journal_transaction.saft_predefined_basic_id` (added by migration `0002` §4) is the column that will one day carry it, but U-4b and U-4d leave it **NULL** (O-20) — `transType` is a *pointer* at a `basics` row, and item 16 emits those rows. Until then the value is **derived**, not read: a row with `correction_kind` set (`full_cancellation` / `partial_refund`) is a correction. |
| `sale.finalised` | **13012** | Sales receipt — *when* an event row is also written for the receipt |
| `sale.started`, `sale.line_added`, `sale.discontinued` | **13999** | Øvrige hændelser — ✅ admitted since migration `0002` §5 |
| `drawer.opened`, `drawer.closed` | **13999** | Øvrige hændelser — item 7 (D-630, D-840), `pendingAdvisor`, each on its own `basics` row; **not** 13005/13006, because a drawer *session* (float declared, count taken) is not a physical opening we can observe (S5-38). Journal-only: no `transID`, no `eventReport`. |
| `system.clock_adjusted` | — | ⚠️ **no published code.** The `basicType` 13 domain has no clock/time-adjustment entry. § 64 nr. 9 requires the adjustment be journalled; SAF-T v1.5.3 offers only `13999`. Recorded, not invented. |

> **Nothing in this table may be widened by inference.** `SAFT_PREDEFINED_BASIC_ID` in
> `src/contract/types.ts` currently maps only the three the authority's table names for our event
> types; the rows above marked `13012`, `13028` and `13999` are **this document's proposal**, not a
> landed constant, and belong to whichever unit populates the column.

---

## 8. What this document deliberately does **not** do

* **No XML writer, no schema validation, no file naming.** D2. **E-10** owns all three, and it is
  now **roadmap item 16** — *"SAF-T Cash Register export — the statutory writer"*, Milestone 2, a
  **GA blocker** (added 2026-09-06, D-64, because this document found it had no item at all).
* **No claim that the export is valid.** It is not, today: **F-4, F-6 and F-7** each still block a
  mandatory element. **F-1, F-2, F-3 and F-8 were closed by migration `0002`**, and **F-5 by `0006`** (§5.4) — including
  F-8, which was HIGH and would have been irrecoverable once a transaction was signed. What is
  proven is the `cashtransaction` subtree, which is what AC-14 asks for.
* **No migration.** U-6 does not touch `db/migrations/**`. Every finding is routed.
* **No re-reading of the statute.** Provision citations here are carried from item 2a's confirmation
  pass with their read dates; see `docs/COMPLIANCE-MAP.md` §5 on citation hygiene (**U14**).
* **Nothing about the commercial bookkeeper export.** **E-08**: it is a *different artifact* and
  shipping it does not discharge the statutory SAF-T export.

---

### Provenance

Built 2026-09-05/06 at `build/2b-u6-compliance`. Element names, types and every repetition are
machine-read at test time from **`SAF-T.xsd` v1.0.4** inside `tools/authority/saf-t.zip` — the test
inflates the archive itself and parses the schema, so this document cannot drift from the pinned
XSD without going red. `Req` flags are hand-read from **technical description v1.5.3** (March 2025),
`pdftotext -raw`, read 2026-09-05. Codes are from **Code list v1.3.0**, `pdftotext -raw`, read
2026-09-05.

Re-checked at the item-2b checkpoint, 2026-09-30, against `docs/CONTRACT.md` **v1.6.0** and the tree after
U-4d (merge `2cd1222`): F-9 (populated, still nullable), R-A (shape chosen by U-4a, `ctLine/vat` derivable)
and §7's correction row (11009 derived from `correction_kind`, not stored) were brought up to the built
code. Phase verification V-8 (2026-09-30) confirmed 16 mandatory elements + `ctLine` accounted for.

Brought up to `db/migrations/0006_saft_master_data.sql` (item 16, build unit S-U-A, lane `saft`,
2026-10-04; contract 1.10.0 at merge): F-5 closed and moved to §5.4; F-4 narrowed to the nullable
`company.tax_registration_country` (now in §5.2) and `articles`; §6.1 `taxRegistrationCountry`,
`streetAddress`, `vatCodeDetails`, `periods` and `basics` and §6.2 `streetAddress` re-pointed at their
carriers. `PAYMENT_PREDEFINED` is not a schema finding here: it is an S5-1-family reading (D-304).

Brought up to item 16's articles adapter (build unit A-U-1, lane `saft`, 2026-10-04; PLAN §6.2, D-309;
no contract change): §6.1 `articles` re-pointed from `GAP — F-4` at the catalogue's `art_id` columns
(`0005`), read via `listArticles`; F-4 narrowed to the nullable `company.tax_registration_country` only.

Brought up to `db/migrations/0008_journal_event_saft_event_type_not_null.sql` (item 16, build unit S-U-6,
lane `saft`, 2026-10-04; contract 1.11.0 at merge): F-9 closed and moved to §5.4; its §5.2 register row
removed; `journal_event.saft_event_type` is `NOT NULL` in the parsed model.
