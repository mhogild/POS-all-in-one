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
| **11** Transaction codes | `transType` | **yes** (`11001`–`11017`, `11999`) | `journal_transaction.trans_type` | 🛑 **MISSING — finding F-1, §5** |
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
| 3 | `transType` | `IdentificationString36` | M | `1..1` | `journal_transaction.trans_type` — the **pointer**; see F-1 for its missing companion |
| 4 | `transAmntIn` | `Amount2decimals` | M | `1..1` | `journal_transaction.trans_amnt_in_minor` |
| 5 | `transAmntEx` | `Amount2decimals` | M | `1..1` | `journal_transaction.trans_amnt_ex_minor` |
| 6 | `amntTp` | `Debitcredittype` | M | `1..1` | `journal_transaction.amnt_tp` |
| 7 | `empID` | `IdentificationString36` | M | `1..1` | `journal_transaction.emp_id` |
| 8 | `custSupID` | `IdentificationString36` | O | `0..1` | GAP — no customer/supplier register; deferred → unscheduled |
| 9 | `periodNumber` | `Nonnegativeinteger3` | O | `0..1` | GAP — no period table; deferred → unscheduled (see F-4) |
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
| 32 | `trainingID` | `Flag` | M | `1..1` | `journal_transaction.training_id` — ⚠️ **mapped with a defect, F-2** |

**Verdict for AC-14's headline: all 16 mandatory elements are carried.** One of them, `trainingID`,
is carried by a column that cannot faithfully express it (**F-2**). Fourteen optional elements are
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
| 4 | `artGroupID` | `IdentificationString36` | O | `0..1` | GAP — no catalogue; deferred → item 3 |
| 5 | `artID` | `IdentificationString36` | **(M)** | `0..1` | `transaction_line.art_id` |
| 6 | `qnt` | `Amount6decimals` | **(M)** | `0..1` | `transaction_line.qnt` |
| 7 | `lineAmntIn` | `Amount2decimals` | M | `1..1` | `transaction_line.line_amnt_in_minor` |
| 8 | `lineAmntEx` | `Amount2decimals` | M | `1..1` | `transaction_line.line_amnt_ex_minor` |
| 9 | `amntTp` | `Debitcredittype` | M | `1..1` | `transaction_line.amnt_tp` |
| 10 | `ppu` | `Amount6decimals` | O | `0..1` | GAP — price per unit is catalogue data; deferred → item 3 |
| 11 | `costPrice` | `Amount2decimals` | O | `0..1` | GAP — cost price; deferred → item 15 |
| 12 | `costID` | `IdentificationString36` | O | `0..1` | GAP — cost accounting; deferred → unscheduled |
| 13 | `costObjID` | `IdentificationString36` | O | `0..1` | GAP — cost accounting; deferred → unscheduled |
| 14 | `projID` | `IdentificationString36` | O | `0..1` | GAP — project accounting; deferred → unscheduled |
| 15 | `empID` | `IdentificationString36` | O | `0..1` | GAP — per-line seller attribution; deferred → item 5 |
| 16 | `lineAmntInAccID` | `IdentificationString36` | O | `0..1` | GAP — no general ledger; deferred → unscheduled |
| 17 | `cashTransLineDescr` | `String9999` | O | `0..1` | GAP — free-text line note; deferred → item 4 |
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
> correctly includes **`12999` Other**. Contrast **F-3**.

**All three mandatory children and the one `(M)` child are carried.** One optional child is not.

---

## 5. Findings — where the schema cannot produce a mandatory element

**These are findings, not omissions.** U-6 owns documentation and tests; it **does not touch
`db/migrations/**`**. Migration `0002` is already scheduled in **U-S1** and can carry every fix
below; **F-8 leads it** (D-65).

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
| **F-1** | MEDIUM | **`journal_transaction` has no `predefinedBasicID` companion for `trans_type`.** `journal_event` and `transaction_payment` each carry the two-column pointer split; `journal_transaction` carries only the pointer. So the `basics` rows of **`basicType` 11** — the domain that includes `11009` Correction, `11013` Return products, `11006` Return payment, `11016`/`11017` — **cannot be synthesised from our data**, and an exporter would have to infer them in code. **This is the third instance of the `1xxxx` pointer confusion in this project**, and the first that is an omission rather than a miscoding. | Code list v1.3.0 §2 (read 2026-09-05): `basicType` 11 carries `Predef. X`. Tech. desc. v1.5.3 §6.1 `transType`: *"Description of the code MUST be declared as a 'basic' in the 'basics' table … (basicType 11)"*. `FIELD-CONTRACT.md` C-05(a). | **item 16** (E-10) | **U-S1** — add `journal_transaction.saft_predefined_basic_id`, `text`, `CHECK` `11001`–`11999` |
| **F-2** | MEDIUM | **`journal_transaction.training_id` is nullable `text` where SAF-T `trainingID` is a mandatory `Flag` (`xsd:boolean`).** Its sibling mandatory `Flag`, `voidTransaction`, is `boolean NOT NULL DEFAULT false`. A `NULL` cannot render a `1..1` element, and `text` makes "unknown" indistinguishable from "not training" — which is precisely the distinction **J-17** requires. | XSD v1.0.4 line 1127 `<xsd:element name="trainingID" type="Flag"/>`, `Flag` = `xsd:boolean`, `minOccurs` absent. Tech. desc. v1.5.3 §6.1: `Flag` **M** `1..1`. | **item 16** (E-10), and weakens **J-17** | **U-S1** — retype to `boolean NOT NULL DEFAULT false` |
| **F-3** | MEDIUM | **`journal_event.saft_predefined_basic_id`'s `CHECK` excludes `13999` "Other".** The constraint is `BETWEEN 13001 AND 13028`, but the published `basicType` 13 domain also contains **`13999` Øvrige hændelser**, and code list §1.1 directs suppliers to it: *"If no predefined is suitable, please use the 'other' types."* The sibling column on `transaction_payment` is `12001`–`12999` and **does** admit `12999`. Concretely: `sale.started`, `sale.line_added` and `sale.discontinued` have **no** predefined `13xxx` code, so `13999` is their only correct value — and the schema rejects it. | Code list v1.3.0 §2.5 (read 2026-09-05, `-raw`), last row `13999`. `tools/authority/README.md` §Correction 5's table stops at `13028` and is where the ceiling came from. | **J-01** for three of the ten event types | **U-S1** — widen to `13001`–`13999`, or `13001`–`13028` ∪ `13999` |
| **F-4** | MEDIUM | **Five mandatory `company` children have nowhere to live.** `taxRegistrationCountry` (M), `streetAddress` (M `1..U`), `vatCodeDetails` (M `1..1`), `periods` (M `1..U`), `basics` (M `1..1`) — and `articles` (M `1..1`), which is item 3's. `company` holds only `id`, `cvr`, `name`, `created_at`. | XSD v1.0.4 lines 90–318; tech. desc. v1.5.3 §3.1 (read 2026-09-05). | **item 16** (E-10) | **U-S1** for `taxRegistrationCountry` + address; `basics` and `vatCodeDetails` are **item 16** (E-10) design questions (synthesised at export vs stored); `periods` is **item 16**'s; `articles` is **item 3** |
| **F-5** | MEDIUM | **`location` has no address, and `location/streetAddress` is mandatory `1..U`** with mandatory children `streetname`, `number`, `city`, `postalCode`, `country`. `location` holds only `id`, `company_id`, `name`, `created_at`. | XSD v1.0.4 lines 319–337; tech. desc. v1.5.3 §4.1. | **item 16** (E-10) | **U-S1** |
| **F-6** | MEDIUM | **`employee` cannot produce four mandatory `employee` children** — `dateOfEntry` (M), `timeOfEntry` (M), `firstName` (M), `surName` (M). We hold `emp_id` and one nullable `name`. | XSD v1.0.4 lines 247–273; tech. desc. v1.5.3 §3.15. | **item 16** (E-10) | **U-S1**, or **item 5** (staff PIN & authority) where employee records get real |
| **F-7** | LOW | **`journal_event.employee_id` is nullable, but SAF-T `event/empID` is `M 1..1`.** An event recorded without an operator — `system.clock_adjusted` is the obvious one — cannot be exported. | XSD v1.0.4 line 353; tech. desc. v1.5.3 §5.1. | **item 16** (E-10) for `event` | **item 16** (E-10) / **item 7** to decide: require an operator, or define a system pseudo-employee |
| **F-8** | **HIGH** | **`journal_transaction.trans_type` has no length `CHECK`**, while `nr`, `trans_id`, `emp_id` and `art_id` all carry `BETWEEN 1 AND 36`. SAF-T types `transType` as `IdentificationString36`, and `docs/CONTRACT.md` §6 puts `transType` at **field 4 of the 11 signed fields**. Because the canonical form is `;`-joined, an **empty** `trans_type` is representable and produces a signed string **indistinguishable from one whose fields have shifted** — the separator count still reaches ten, so the authority's own `== 10` gate still passes. An over-length value is signed first and rejected by the XSD only at export. **Either is unfixable after signing:** the transaction cannot be re-signed, cannot be `UPDATE`d under append-only, and cannot be exported. | `db/migrations/0001_event_core.sql` l. 218 vs ll. 212/216/233; XSD v1.0.4 line 846; `docs/CONTRACT.md` §6 for the eleven fields and §6.4 for the same hole on `register_id`/`emp_id`, already routed. Same class as U-0's `register_id` cap defect that review caught once already, on a field in the same eleven. | **AC-8**, irrecoverably | **U-S1 — leads migration `0002`** (D-65): add `CHECK (char_length(trans_type) BETWEEN 1 AND 36)` |
| **F-9** | MEDIUM | **`journal_event.saft_event_type` is nullable, but SAF-T `event/eventType` is `M 1..1`.** Both SAF-T columns on `journal_event` are nullable and unpopulated — correct at U-0, which landed no behaviour — but **no `event` row can be exported until whichever unit writes events populates them**, and nothing in the schema forces that. The same is not true of `cashtransaction`, whose mandatory columns are all `NOT NULL`. | XSD v1.0.4 line 348; tech. desc. v1.5.3 §5.1. `docs/CONTRACT.md` §4.1: *"Both are nullable and unpopulated at U-0. U-6 owns the mapping."* §7 below is that mapping; **populating the column is not U-6's**. | `event` export, and therefore **J-19, J-20, J-22** | **U-4** (which writes events) and **item 7**; the `CHECK` cannot be made `NOT NULL` until §7's proposal is landed as constants |

### 5.1 The schema-defect register — the anchor for findings no mapping table reaches

**F-1, F-2, F-3, F-6 and F-8 are assertions about `0001_event_core.sql` itself**, not about a
mapping, and three of them were pinned by nothing at all until independent review deleted them and
watched the suite stay green. Each row below carries a **probe** the test evaluates against the
parsed migration, and the test asserts the probe is **still true** — the defect is still there. Two
consequences, both intended:

* **deleting a finding while the defect stands goes red**, which is the hole review found;
* **fixing the defect and deleting both rows together goes green**, which is what U-S1 should do.
  Fixing it and *leaving* the rows red-flags with *"F-n appears fixed — remove it from §5 and from
  this register."*

<!-- saft-schema-defects -->

| Finding | Probe against `db/migrations/0001_event_core.sql` | Probe key |
|---|---|---|
| **F-1** | `journal_transaction` has no `saft_predefined_basic_id` column | `f1-no-transtype-companion` |
| **F-2** | `journal_transaction.training_id` is not a `NOT NULL boolean` | `f2-training-id-not-boolean` |
| **F-3** | `journal_event.saft_predefined_basic_id`'s `CHECK` stops at `13028`, so `13999` is rejected | `f3-event-code-excludes-13999` |
| **F-6** | `employee` carries none of `date_of_entry`, `time_of_entry`, `first_name`, `sur_name` | `f6-employee-missing-children` |
| **F-8** | `journal_transaction.trans_type` carries no `char_length` `CHECK` | `f8-trans-type-unbounded` |

> The probe key names a function in `tests/compliance/saft-sufficiency.test.ts`. A key the test does
> not implement fails the suite, so a row cannot be added here to silence something without also
> writing the probe that backs it.

### 5.2 The nullable-mandatory register

**A mandatory SAF-T element cannot be produced from a nullable column.** The test derives the
mandatory set from the XSD, resolves each element's column in `0001_event_core.sql`, and asserts
that **every nullable one appears in the table below**. An undeclared nullable mandatory column is a
hard failure — this register is the only way to have one, and each entry carries a finding.

<!-- saft-nullable-mandatory -->

| Element | Column | Finding |
|---|---|---|
| `trainingID` on `cashtransaction` | `journal_transaction.training_id` | **F-2** |
| `empID` on `event` | `journal_event.employee_id` | **F-7** |
| `eventType` on `event` | `journal_event.saft_event_type` | **F-9** |

> **When U-S1's `0002` lands, entries leave this table.** The check is a subset, not an equality, so
> a fix does not turn the suite red in someone else's unit — but a stale entry here is dead weight
> and should be removed with the migration that retires it.

### 5.3 Residues — real, and not findings

| ID | Residue | Why it is not a finding |
|---|---|---|
| **R-A** | **`transaction_line.tax_rule`'s jsonb shape is not pinned by any frozen document.** `ctLine/vat` has one mandatory child, `vatAmnt`, plus `vatCode`, `vatPerc`, `vatAmntTp`, `vatBasAmnt`, `accID`. Sufficiency here depends on a shape **U-4** will choose. | The column exists and jsonb can hold it. Naming it stops "we have a column" being mistaken for "we have the data". |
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
| 3 | `taxRegistrationCountry` | `Countrycode` | M | `1..1` | GAP — **F-4**; deferred → U-S1 |
| 4 | `taxRegIdent` | `String50` | O | `0..1` | `company.cvr` — *"If taxRegistrationCountry is DK: Danish CVR-number"* |
| 5 | `streetAddress` | `<structure>` | M | `1..U` | GAP — **F-4**; deferred → U-S1 |
| 6 | `postalAddress` | `<structure>` | O | `0..U` | GAP — deferred → unscheduled |
| 7 | `customersSuppliers` | `<structure>` | O | `0..1` | GAP — deferred → unscheduled |
| 8 | `generalLedger` | `<structure>` | O | `0..1` | GAP — deferred → unscheduled |
| 9 | `vatCodeDetails` | `<structure>` | M | `1..1` | GAP — **F-4**; deferred → **item 16** (E-10) |
| 10 | `periods` | `<structure>` | M | `1..U` | GAP — **F-4**; deferred → **item 16** (E-10) |
| 11 | `employees` | `<structure>` | M | `1..U` | `employee` — partial; four mandatory children missing, **F-6** |
| 12 | `articles` | `<structure>` | M | `1..1` | GAP — **F-4**; deferred → item 3 |
| 13 | `basics` | `<structure>` | M | `1..1` | GAP — **F-1** and **F-4**; deferred → **item 16** (E-10) |
| 14 | `location` | `<structure>` | M | `1..U` | `location` — §6.2 |

### 6.2 `location` — 3 children

<!-- saft-table: location -->

| # | Element | Type (XSD v1.0.4) | Req | Rep. | Carried by |
|---|---|---|---|---|---|
| 1 | `name` | `String100` | O | `0..1` | `location.name` |
| 2 | `streetAddress` | `<structure>` | M | `1..U` | GAP — **F-5**; deferred → U-S1 |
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
| 2 | `eventType` | `IdentificationString36` | M | `1..1` | `journal_event.saft_event_type` — the **pointer** (`basicType` 6, 13 or 14); the standard code sits on `journal_event.saft_predefined_basic_id` |
| 3 | `transID` | `IdentificationString36` | **(M)** | `0..1` | derived — the reverse of `journal_transaction.event_id`. Mandatory for `13010`–`13016`, `13019`, `13028`; of our ten event types only the three that produce a transaction are affected, and for those the link exists |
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
| `correction.recorded` | — | ⚠️ **no `basicType` 13 code fits.** A correction is a *transaction*, not an event: its code is `11009` on `basicType` **11**, which is F-1's missing column. |
| `sale.finalised` | **13012** | Sales receipt — *when* an event row is also written for the receipt |
| `sale.started`, `sale.line_added`, `sale.discontinued` | **13999** | Øvrige hændelser — ⚠️ **rejected by the current `CHECK`, see F-3** |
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
* **No claim that the export is valid.** It is not, today: **F-1 and F-4 through F-7** each block a
  mandatory element, and **F-8 is HIGH and irrecoverable once a transaction is signed**. What is proven is the `cashtransaction` subtree, which is what AC-14 asks for.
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
