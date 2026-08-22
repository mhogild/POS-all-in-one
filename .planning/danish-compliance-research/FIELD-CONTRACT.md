# FIELD-CONTRACT — Danish compliance obligations for the event schema

**Level 2 · Roadmap items 1 + 2a · Companion to `RESEARCH.md` and `CONFIRMATIONS.md`.**
**Written:** 2026-08-16 · **Revised in place:** 2026-08-22 by the compliance confirmation pass (2a)
**Status:** ✅ approved as a draft contract 2026-08-16 · ⏳ **confirmation revision awaiting human
approval** (item 2a's exit gate). Item 2b is checked against this document.
**Purpose:** the checklist item 2b's frozen event-log contract is **checked against**, per
item 1 SPEC criterion 8.

---

## How to use this document

Each row is **one testable obligation**, phrased so a reviewer can hold it against item 2's schema
and answer *satisfied / not satisfied* without re-reading the research.

- **ID** — stable reference for item 2's review to cite.
- **Obligation** — what the system must be able to record, show or produce. **Stated as an
  obligation, not a schema.** Column names, types and table layout are item 2's design decision;
  this document deliberately does not make them (SPEC §4, "over-reach into design").
- **Source** — pointer to the finding in `RESEARCH.md` that justifies it, plus the provision.
- **Conf.** — evidence grade carried over from `RESEARCH.md` §0: **A** verbatim provision text ·
  **B** authority-authored guidance · **C** secondary only · **U** unresolved.
- **Freeze?** — whether item 2's contract can be frozen without resolving this.

> ✅ **The global caveat is LIFTED (2026-08-22).** Item 1's *"no source was opened directly"* caveat
> no longer applies. The confirmation pass (item 2a) opened the primary sources directly and
> recorded each retrieval in
> [`.planning/compliance-confirmation-pass/CONFIRMATIONS.md`](../compliance-confirmation-pass/CONFIRMATIONS.md)
> §1. **Grades below now mean what they say, per row.** The one source that stayed unreachable
> (`eur-lex.europa.eu`, behind J-12's withdrawn eIDAS clause) is named individually there; nothing
> in this contract rests on it.
>
> **Read `CONFIRMATIONS.md` §9 before using this file** — eleven findings differ from item 1 and
> five are schema-affecting. Rows changed by the pass are marked **⟳ corrected** or **✖ withdrawn**.

---

## A. Journal obligations — what the electronic journal must record, per transaction

Legal basis: **momsbekendtgørelsen § 64** — **BEK nr 1435 af 29/11/2023**, as amended by BEK nr 1075
af 03/10/2024 — via **momsloven §§ 55 c–55 e**.

> ⚠️ **Citation correction (2026-08-22).** Item 1 cited `retsinformation.dk/eli/lta/2015/808`.
> **That is the wrong document**: in BEK 808/2015, § 64 concerns foreign businesses under the
> non-EU/EU special schemes. The provision below is § 64 of **BEK nr 1435 af 29/11/2023**, read in
> full. § 64 stk. 1 has **exactly 15 numbered requirements** plus stk. 2 and stk. 3 — see
> `CONFIRMATIONS.md` §2.2 for all fifteen verbatim.

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **J-01** | Every **action** through the system is recorded in the electronic journal — not only completed sales. Abandoned, interrupted and non-sale actions are journal events too. | mombek. § 64 nr. 1 (verbatim) | **A** | ✅ |
| **J-02** | The journal records, per transaction, **all information required on the customer receipt** (every R-row in §B below). The journal is a **superset** of the receipt, never a subset. | § 64 nr. 2, 1. pkt. → § 66 | **A** | ✅ |
| **J-03** | The journal records the **erhvervsdrivende's CVR number** per transaction. | § 64 nr. 2 litra a | **A** | ✅ |
| **J-04** ⟳ | The journal records a **consecutive transaction number, unique per erhvervsdrivende (per CVR)**, with no gaps. **Scope corrected:** uniqueness is **per CVR**, *not* per (CVR, register) — that is the *chain's* scope, not the number's (see X-02). SAF-T `nr` adds "unique, sequential **within a journal**". | § 64 nr. 2 litra b · SAF-T §6.1 `nr` | **A** | ✅ |
| **J-05** | The journal records **two distinct timestamps**: purchase **start**, and purchase **completion or discontinuation**. A discontinued purchase is recordable as such. | § 64 nr. 2 litra c | **A** | ✅ |
| **J-06** ⟳ | **Two distinct identifiers, not one.** (a) The **serial number of the sales-registration system**, uniquely identifying *the system* — statutory. (b) **Which cash register** produced the transaction, registers distinguishable within one system — via SAF-T `registerID`, which is also a **signed** field. | § 64 nr. 2 litra e · SAF-T §4.3 `registerID` · FAQ (leverandører) | **A** | ✅ |
| **J-07** ⟳ | The journal identifies **which employee** performed the transaction; employees are distinguishable per transaction. **Upgraded:** SAF-T `empID` is **mandatory** *and* one of the 11 signed fields; the authority FAQ calls it *"et krav"*. | SAF-T §6.1 `empID` (M) · FAQ (erhvervsdrivende) Q9 · signature guideline Table 1 | **A/B** | ✅ |
| **J-08** | The journal records a **digital signature over the transaction data**. | § 64 nr. 1 | **A** | ✅ |
| **J-09** | That signature **includes the previous transaction's signature** (chaining), scoped to the **same company in the same cash register**. | signature guideline **v1.5.2** §2.1 nr. 6 (verbatim) | **B** | ✅ |
| **J-10** | The signature is created **at finalisation of each transaction** (not batched later). | sig. guideline §2.1 nr. 5 · SAF-T §1.5 | **A/B** | ✅ |
| **J-11** | **Every** journalled transaction is signed and appears in the signature trail — nothing sits outside the chain. | sig. guideline §2.3 | **A/B** | ✅ |
| **J-12** ⟳ ✖ | The signing certificate is a Danish **OCES3 organisationscertifikat (VOCES)**, identifying the erhvervsdrivende **or** the system supplier (**either, never both**). ✖ **The "or an eIDAS certificate at corresponding security level" alternative is WITHDRAWN** — no such clause exists in § 64. OCES2 has been invalid since 31/10/2023. | § 64 nr. 1 · sig. guideline §1.5.2 · FAQ (leverandører) | **A** | ✅ |
| **J-13** | Signing uses **RSA-SHA512-3072** via OCES3. Padding **PKCS#1 v1.5** recommended, PSS accepted. **Pin discharged** — full mechanics in `CONFIRMATIONS.md` §6. | sig. guideline §2.4 | **A/B** | ✅ |
| **J-14** | The system contains **no function** (stk. 2), and is **not connectable** to software or hardware (stk. 3), that can **add, edit or delete** information in the electronic journal. Two distinct prohibitions. | § 64 **stk. 2 + stk. 3** (verbatim) | **A** | ✅ |
| **J-15** | **Digital payments are registered automatically** into the journal as part of the transaction. | § 64 nr. 7 | **A** | ✅ (see X-04) |
| **J-16** | **Any voluntary data the system stores** about a transaction is **also** in the journal. Richer data may not be held outside the journal than inside it. | FAQ (leverandører) Q7 (verbatim) | **B** | ✅ |
| **J-17** | **Training / test registrations** (no real sale) are journalled **and** distinguishable as non-sales. | § 64 nr. 13 · SAF-T `trainingID` (M) | **A** | ✅ |

### A.2 Obligations added by the confirmation pass — § 64 nr. 5–15

**These ten rows were missing from item 1's contract.** Freezing without them reproduces exactly the
migration R1 exists to prevent. Source: `CONFIRMATIONS.md` §3.1.

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **J-18** 🆕 | The journal records **the payment method used** (`den anvendte betalingsmetode`) per transaction — a required datum in its own right, distinct from J-15's automatic capture. Value domain: SAF-T payment codes `12001`–`12999`. | § 64 nr. 2 litra d | **A** | ✅ **a column** |
| **J-19** 🆕 | The system produces a **Z-report** (day's turnover) whose generation is **registered in the electronic journal** before sales counters reset. | § 64 nr. 5 | **A** | ✅ event type |
| **J-20** 🆕 | The system produces an **X-report** (turnover to date, no reset). | § 64 nr. 6 | **A** | ✅ event type |
| **J-21** 🆕 | The system records **separate totals per tender type** — cash / card / mobile. | § 64 nr. 8 | **A** | ✅ |
| **J-22** 🆕 | Built-in **clock and date on Danish normal time**, and **every adjustment of system time is itself registered in the electronic journal**. | § 64 nr. 9 | **A** | ✅ event type |
| **J-23** 🆕 | A **printer function** is attached for receipts per § 66, unless the customer has **pre-accepted** digital delivery. | § 64 nr. 10 | **A** | No (capability) |
| **J-24** 🆕 | A receipt is printable **on demand**, with **positive and negative amounts clearly distinguished**. | § 64 nr. 11 | **A** | Partly (see C-04) |
| **J-25** 🆕 | Where the system is **intended for multiple sellers**, transactions **and totals** are recorded **separately per seller**, including sale size and tender type. | § 64 nr. 12 | **A** | ✅ |
| **J-26** 🆕 | Where cash is accepted: **cash drawer** plus **float / vekselkasse** capability (coin and note type breakdown). | § 64 nr. 14 · lov om betalinger § 83 stk. 1 | **A** | Partly |
| **J-27** 🆕 | **If the electronic journal is held by a third party, requirements nr. 2–14 apply unchanged.** A multi-tenant cloud POS *is* the third-party case; hosting does not relax anything. | § 64 nr. 15 | **A** | No new column — **binds the deployment model** |

**Reviewer's one-line test for §A:** *can the schema hold every row above — **all 27**, not the
original 17 — for every transaction, without a later migration?* If any row needs a column that does
not exist at freeze, the contract is not ready.

---

## B. Receipt obligations — what a compliant customer receipt must show

Legal basis: **momsbekendtgørelsen § 66** (simplified invoice content), which **§ 63** permits a
sales-registration receipt to satisfy.

**Stated separately from §A on purpose** (SPEC criterion 3): the two lists are not the same, and
assuming they are under-builds the journal.

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **R-01** | The receipt shows the **issue date** (`udstedelsesdato`). | R§3 · mombek. § 66 stk. 1 nr. 1 | A | ✅ |
| **R-02** | The receipt shows the seller's **name and address**, and the **registration number (CVR)**. **Receipt relaxation:** a kassebon may show **either the name or the registration number**. | R§3 · § 66 stk. 1 nr. 3 + A.B.3.3.1.6 | A/B | ✅ |
| **R-03** | The receipt shows the **quantity and nature of goods**, or the **extent and nature of services**. May be stated **summarily** where itemising is not possible. | R§3 · § 66 stk. 1 nr. 4 | A | ✅ |
| **R-04** | The receipt shows the **total turnover amount** and the **VAT amount payable**, **or** the information necessary to calculate it. | R§3 · § 66 stk. 1 nr. 5 | A | ✅ |
| **R-05** | **VAT presentation:** the VAT amount may be satisfied by stating that **VAT constitutes 20% of the total price including VAT** (= 25% of the price excluding VAT). | R§3 · A.B.3.3.1.6 | B | ✅ |
| **R-06** | **Consecutive number is NOT required on a kassebon** (it *is* required on a simplified invoice: `fortløbende nummer` based on one or more series). This is a receipt-presentation relaxation only — it does **not** relax **J-04**. | R§3 · § 66 stk. 1 nr. 2 + A.B.3.3.1.6 | A/B | ✅ |
| **R-07** | Simplified-invoice form is available for supplies up to **DKK 3,000**, or where the buyer is a private consumer. **A full-invoice path must exist** for business buyers above that. | R§3 | B | ✅ |
| **R-08** | On a **full invoice**, VAT **amount and rate** must each be stated **separately** — the 20%-of-total shortcut (R-05) is not available. | R§3 · A.B.3.3.1.4 | B | ✅ |
| **R-09** | **Training/test receipts** are **clearly labelled** (e.g. *"Training – not valid"*, *"Test not valid"*) so they cannot be mistaken for ordinary receipts. | R§3 | B | ✅ |
| **R-10** | A historical receipt is **re-derivable exactly as issued**, with the tax rule recorded per line. *(Product constraint `PROJECT.md` C7, reinforced by E-05.)* | R§7 · PROJECT.md C7 | — | ✅ |

---

## C. Correction and void obligations

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **C-01** | A mistaken sale is **never deleted or edited**. Correction is a **further recorded transaction** (reversing entry). | R§5 · mombek. § 64 | A | ✅ |
| **C-02** | The **original transaction remains** in the journal and in the signature chain after correction. | R§5 | A | ✅ |
| **C-03** | The **correction is itself** a signed, chained, consecutively-numbered journal transaction — it satisfies all of §A in its own right. | R§5 · R§4 | A/B | ✅ |
| **C-04** | The record distinguishes a **full cancellation** (whole sale price refunded) from a **partial refund** — the VAT consequence differs. | R§5 · momsloven § 27 stk. 5 | B | ✅ |
| **C-05** ✅ | ✅ **RESOLVED (U4 closed, 2026-08-22)** — in two halves. **(a) A transaction-type code IS required:** `transType` is **mandatory** on every `cashtransaction` and must be declared against `Basics` basicType 11, whose predefined domain includes **`11009` Correction**, **`11013` Return products**, **`11006` Return payment**, `11016`/`11017` sale-and-return; `amntTp` (**M**) marks returns **`D`** vs sales **`C`**; `voidTransaction` (**M**) is a boolean cancellation flag; `lineType` (**M**, basicType 5) covers line-level correction. **(b) An explicit reference to the original transaction number is NOT required** — no such element exists in `cashtransaction` or `ctLine` at **any** published version through v1.5.3. `refID` is a booking/identification hint, not a correction pointer. | SAF-T tech. desc. **v1.5.3** §6.1–6.2 · code list **v1.3.0** §2.3 · `CONFIRMATIONS.md` §5 | **A/B** | ✅ **no longer blocks** |

> **C-05 no longer blocks the freeze.** The type code is mandatory and must be built. The
> original-transaction reference is **not a statutory obligation** — item 2b may still carry one as
> a **product** decision (C-04's full-vs-partial VAT distinction and J-24's positive/negative
> receipt rule both still have to be derivable), but it may not be called a compliance requirement,
> nor its absence a gap. **That call belongs to item 2b's spec gate.**

---

## D. Export obligations

Legal basis: **momsbekendtgørelsen § 64**; format published by Skattestyrelsen.

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **E-01** | The system produces a file **directly from the electronic journal** in the **Danish SAF-T format for Cash Register data** (XML). | R§6 · mombek. § 64 | A/B | ✅ |
| **E-02** | The export is deliverable **on commonly available electronic media or by digital transfer to the authorities on request** (an on-demand pull, not a periodic filing). | R§6 | B | ✅ |
| **E-03** | Either one file per cash register **or** one combined file for the whole system — but **registers must be distinguishable** within it, and **employees distinguishable per transaction**. | R§6 | B | ✅ |
| **E-04** | Export hierarchy is `company → location → cash register → cash transaction`. A **location/store dimension is part of the mandated shape** — independently confirming `PROJECT.md` **C5**. | R§6 · R§8.7 | B | ✅ |
| **E-05** | The file header carries **fiscal year** (`YYYY` or `YYYY-YYYY`), **file creation date/time**, and **the version of the software** that generated it. | R§6 · R§8.5 | B | ✅ |
| **E-06** | Transactions are exported **in the order required to verify the signature trail**, and **all** exported transactions are signed. | R§6 · R§4 | B | ✅ |
| **E-07** ⟳ | **Pins recorded (2026-08-22):** technical description **v1.5.3**, signature guideline **v1.5.2**, code list **v1.3.0**, datamodel v1.4.0 — all read live from Skattestyrelsen's supplier page. ⚠️ **Item 1's assumed v1.3.0 technical description is three minor versions stale.** Mitigating fact: `cashtransaction` was compared element-by-element across v1.3.0 → v1.5.3 and is **unchanged in scope, types and mandatory markers**, so no obligation below shifts — but item 2b must cite the current pins and track them. | `CONFIRMATIONS.md` §4.1 | **B** | ✅ **pinned** |
| **E-08** | The **statutory SAF-T export** and the **commercial bookkeeper export** (`PROJECT.md` §7 criterion 3) are **two distinct artifacts**. Shipping the latter does **not** discharge the former. | R§6 | — | ✅ |
| **E-09** ✅ | ✅ **RESOLVED (U3 closed, 2026-08-22).** The `cashtransaction` element list — names, types, cardinality, mandatory/optional — is recorded in full in `CONFIRMATIONS.md` §4.2, with `ctLine` in §4.3 and the `basicType` 10/11/12/13 code domains. **Mandatory:** `nr`, `transID`, `transType`, `transAmntIn`, `transAmntEx`, `amntTp`, `empID`, `transDate`, `transTime`, `ctLine`, `payment`, `signature`, `keyVersion`, `certificateData`, `voidTransaction`, `trainingID`. | SAF-T tech. desc. **v1.5.3** §6.1 · `CONFIRMATIONS.md` §4 | **B** | ✅ **no longer blocks** |
| **E-10** 🆕 | Exported files follow the **naming standard** `Name_ID_Date_Filenumber`, e.g. `SAF-T Cash Register_99999999_20200515234556_1_5.xml`. | SAF-T tech. desc. §1.5 | **B** | ✅ |

---

## E. Retention obligations

Legal basis: **lov om bogføring, LOV nr 700 af 24/05/2022**, read in full 2026-08-22.

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **T-01** | Accounting material is retained **5 years from the end of the accounting year** it relates to. *"Virksomheder skal på betryggende vis opbevare regnskabsmateriale, jf. § 4, i 5 år fra udgangen af det regnskabsår, materialet vedrører."* | **bogføringsloven § 12** (verbatim) · JV A.B.3.1.3 | **A** | ✅ |
| **T-02** ⟳ | Retention is **secure**: material must not be **destroyed, disposed of or distorted**, and must be **secured against errors and misuse**. Digital systems must additionally meet **recognised IT-security standards including user and access management**, and provide **automatic backup**. ⟳ Item 1's phrase *"independent and unambiguous retrieval"* is **not statutory language** and is replaced. | **bogføringsloven §§ 13 and 15 nr. 1–2** | **A** | ✅ |
| **T-03** ✖ | ~~Electronically stored material must be **printable in clear text without processing, calculation or adjustment**.~~ ✖ **WITHDRAWN 2026-08-22.** The full text of LOV 700/2022 was searched for `klar skrift`, `bearbejdning`, `beregning` and `tilpasning` — **no matches** — and JV **A.B.3.1.3** (v3.17, in force 31/07/2026) was read in full and does not contain it. **Do not cite this as current law.** | — (searched, absent) | ✖ | n/a |
| **T-04** | Registrations and vouchers are retained **digitally for 5 years** by the bookkeeping system. *"…en betryggende opbevaring af registreringer og bilag i 5 år."* | **bogføringsloven § 15 nr. 1** (verbatim) | **A** | ✅ |
| **T-05** ⟳ | **Persist the rendered receipt** (decision **D3**) — *rationale re-based*. Its original basis (T-03) is withdrawn, but the decision stands on: **bogføringsloven § 22** (material made available to an authority **within a set deadline regardless of how or where stored**, and deliverable **in a recognised file format** on demand); **§ 64 nr. 10–11** (receipt printable **on demand**, positive/negative amounts distinguished); and **`PROJECT.md` C7 / R-10** (a historical receipt is re-derivable exactly as issued). | bogf. § 22 · mombek. § 64 nr. 10–11 · `CONFIRMATIONS.md` §7.1 | **A/B** | ✅ **ratify at 2b's gate** |
| **T-06** ✅ | ✅ **RESOLVED (U5 closed).** § 12 stk. 2 exempts *"detailhandelsvirksomheders **kassestrimler og tilsvarende interne bilag**"* from the 5-year period, and tax legislation separately requires retail kassestrimler for **at least 1 year** (JV A.B.3.1.4). **The electronic journal is not a kassestrimmel** — § 64 makes it the system of record, and the exemption reaches only the strip and equivalent *internal* vouchers. **5 years stands.** | **bogføringsloven § 12 stk. 2** · JV A.B.3.1.3 | **A** | ✅ |

---

## F. Cross-cutting obligations affecting other constraints

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **X-01** | **Append-only alone does not satisfy tamper-evidence.** The signature + chain (J-08…J-13) is **mandated**, not one optional way to comply. `docs/ARCHITECTURE.md`'s statement to the contrary must be corrected at `/checkpoint`. | R§4 · R§8.1 | A/B | ✅ |
| **X-02** ⟳ | **Two different scopes, corrected 2026-08-22 — item 1 conflated them.** (a) The **consecutive transaction number** is scoped **per CVR** (§ 64 nr. 2 litra b: *"unikt for den erhvervsdrivende (pr. cvr-nummer)"*). (b) The **signature chain** is scoped **per (company, cash register)** (sig. guideline §2.1 nr. 6: *"the last receipt for the same company in the same cash register"*). A per-register-only number would **breach § 64**; a per-CVR-only chain would break the trail. Both remain load-bearing, so the tension with `PROJECT.md` C3 ("no server-generated autoincrement is load-bearing") stands and sharpens: the number must be generated deterministically **per CVR** without a global DB sequence. Answers `ARCHITECTURE.md` open question 3. | § 64 nr. 2 litra b · sig. guideline **v1.5.2** §2.1 nr. 6 · `CONFIRMATIONS.md` §9 D-04 | **A/B** | ✅ |
| **X-03** | Because signing chains onto the previous signature, **transaction finalisation within one register is inherently serialised**. Constrains the concurrency model (`ARCHITECTURE.md` open question 2). | R§4 | B | ✅ |
| **X-04** | **Momsloven § 55 d** requires digital payment solutions to be **integrated** into the registration system. Does not block the schema, but the **tender model must be able to carry a digital-payment reference into the journal from day one**. Interacts with `PROJECT.md` **C2**. | R§8.2 · U8 | A/U | ✅ (design for it) |
| **X-05** ⟳ | ❓ **STILL OPEN (U6) but materially NARROWED 2026-08-22.** Confirmed: *"it is permitted for the business owner to use the **system supplier's certified keypair**"* (sig. guideline §3.2), and **either** the supplier's **or** the trader's certificate is used — **never both** (FAQ leverandører); the trader's own certificate is *recommended* for offline solutions not cloud-connected to the supplier. **So a single supplier VOCES certificate covering many cafés is permissible** — the architectural fork is real but no longer blocking, and D1 is de-risked. What remains open is the **custody design** (key storage, rotation, per-tenant blast radius) under §3.1–3.5's risk-assessment duty. Sequenced as **roadmap item 9**. | sig. guideline **v1.5.2** §3.2 · FAQ (leverandører) · `CONFIRMATIONS.md` §6 | **B** | No for columns; **yes for key design (item 9)** |
| **X-07** 🆕 | **Third-party / cloud-hosted journals get no relaxation:** where the electronic journal is held by a third party, § 64 nr. 2–14 apply in full. Directly binds this product's multi-tenant deployment model. | § 64 nr. 15 | **A** | ✅ |
| **X-06** | ❓ **UNRESOLVED (U7):** how the per-register signature chain survives **offline operation** — an offline register cannot chain onto a sequence it cannot observe. **Largest known threat to `PROJECT.md` C3.** | R§10 U7 | **U** | No — but flag before C3's milestone |

---

## G. Freeze checklist for item 2

Item 2b's frozen contract is checked against this document. It is **ready to freeze** when:

- [x] **U0 closed** — sources opened directly 2026-08-22, each recorded with URL, date read and
      retrieval method; unreachable sources named individually. §0 caveat **lifted**.
      → `CONFIRMATIONS.md` §1
- [x] **U1 closed** — § 64 of **BEK nr 1435 af 29/11/2023** read in full; all **15** numbered
      requirements enumerated; §A reconciled and **ten missing obligations added** (J-18…J-27).
      → `CONFIRMATIONS.md` §2–§3
- [x] **U3 / E-09 closed** — `cashtransaction` element list recorded at pinned **v1.5.3**
      (signature guideline **v1.5.2**, code list **v1.3.0**); §D given real element names.
      → `CONFIRMATIONS.md` §4
- [x] **U4 / C-05 closed** — type code **required**; reference to the original transaction
      **not required**. → `CONFIRMATIONS.md` §5
- [ ] Every row marked **Freeze ✅** is satisfiable by the proposed schema **without a later
      migration** — *item 2b's own check; cannot be ticked here*
- [ ] **X-01 and X-02 are visible in the schema** — signature, previous-signature, **per-CVR**
      consecutive number, **per-register** chain scope, register identity, staff identity,
      store/location key — *item 2b's own check*
- [x] `docs/ARCHITECTURE.md` corrected per **X-01** — **done at checkpoint 2026-08-22**: OCES3 VOCES
      only, the two scopes separated, the citation fixed, the double-hash trap recorded

**Rows blocking the freeze: none.** C-05 and E-09 are resolved; U0 and U1 are closed.

**Four conditions carried into item 2b** (from `CONFIRMATIONS.md` §11, all inside 2b's scope):

1. Build to the **corrected 27-row §A**, not the original 17 — J-18, J-19/J-20 and J-22 touch the schema.
2. Honour **X-02's two scopes**: number per **CVR**, chain per **(company, cash register)**.
3. **D1's dev-key signer is not done until it validates against Skattestyrelsen's signature script**,
   reproducing the double-hash construction and the `;`-joined canonical form
   (`CONFIRMATIONS.md` §6). Driver target is **OCES3 VOCES**, not "OCES or eIDAS-equivalent".
4. **Re-base D3's rationale** on bogføringsloven § 22 + § 64 nr. 10–11 before carrying it into 2b's
   spec — the decision stands, its stated justification does not (T-05, `CONFIRMATIONS.md` §7.1).

---

### Provenance

**Two layers, and they differ in strength — check which one a row rests on before relying on it.**

- **Rows carrying a 2026-08-22 citation** (all of §A, §C, §D, §E, and X-02/X-05/X-07) were
  **confirmed against the primary source, opened directly**. Their retrieval is recorded in
  [`CONFIRMATIONS.md`](../compliance-confirmation-pass/CONFIRMATIONS.md) §1, and the grade in the
  **Conf.** column now reflects what was actually read: **A** = verbatim provision text ·
  **B** = authority-authored guidance · **✖** = withdrawn.
- **Rows still tracing only to `RESEARCH.md` §-numbers** — principally **§B (receipt obligations)**
  — were **deliberately not re-read** by the confirmation pass (item 2a `SPEC.md` §3 puts the
  receipt field list out of scope; `RESEARCH.md` §9 records it as settled). They keep item 1's
  original grades and item 1's original caveat applies **to them alone**.

Rows changed on 2026-08-22 are marked **⟳ corrected**, **✖ withdrawn**, **✅ resolved** or **🆕 new**.
No row is asserted from unsourced recall; where a claim could not be found in its cited source it is
**withdrawn and struck through** rather than softened (T-03, and J-12's eIDAS clause).
