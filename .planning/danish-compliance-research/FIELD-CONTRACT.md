# FIELD-CONTRACT (draft) — Danish compliance obligations for the event schema

**Level 2 · Roadmap item 1 · Companion to `RESEARCH.md`.** **Written:** 2026-08-16
**Status:** ✅ **approved as a draft contract, 2026-08-16** — approved alongside `RESEARCH.md`.
Item 2 is checked against this document. Rows marked **U** remain unresolved and are **not**
requirements; the four blockers in §G still gate the schema freeze.
**Purpose:** the checklist item 2's frozen event-log contract is **checked against**, per
SPEC criterion 8.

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

> ⚠️ **Global caveat.** Per `RESEARCH.md` §0, **no source was opened directly** — this environment's
> egress proxy blocked every authority and law-mirror domain. Every row inherits that caveat. Rows
> marked **U** are open questions, not requirements, and must not be built to as if settled.

---

## A. Journal obligations — what the electronic journal must record, per transaction

Legal basis: **momsbekendtgørelsen § 64** (system requirements), via **momsloven §§ 55 c–55 e**.

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **J-01** | Every **action** through the system is recorded in the electronic journal — not only completed sales. Abandoned, interrupted and non-sale actions are journal events too. | R§2 J1 · mombek. § 64 nr. 1 | A | ✅ |
| **J-02** | The journal records, per transaction, **all information required on the customer receipt** (every R-row in §B below). The journal is a **superset** of the receipt, never a subset. | R§2 J2 · mombek. § 64 nr. 2 → § 66 | A | ✅ |
| **J-03** | The journal records the **erhvervsdrivende's CVR number** per transaction. | R§2 J3 · mombek. § 64 nr. 2 | A | ✅ |
| **J-04** | The journal records a **consecutive transaction number, unique per business (per CVR)**, with no gaps in the sequence. | R§2 J4 · mombek. § 64 | A/B | ✅ |
| **J-05** | The journal records **two distinct timestamps**: purchase **start**, and purchase **completion or discontinuation**. A discontinued purchase is recordable as such. | R§2 J5 · mombek. § 64 | A/B | ✅ |
| **J-06** | The journal identifies **which cash register** produced the transaction; registers are distinguishable within one system; the register's **serial number** is its unique identifier. | R§2 J6 · R§6 | B | ✅ |
| **J-07** | The journal identifies **which employee** performed the transaction; employees are distinguishable per transaction. | R§2 J7 · R§8.3 | B | ✅ |
| **J-08** | The journal records a **digital signature over the transaction data**. | R§4 · mombek. § 64 nr. 1 | A | ✅ |
| **J-09** | That signature **includes the previous transaction's signature** (chaining), scoped to the **same company in the same cash register**. | R§4 · signature guideline v1.4/v1.5.1 | B | ✅ |
| **J-10** | The signature is created **at finalisation of each transaction** (not batched later). | R§4 | B | ✅ |
| **J-11** | **Every** journalled transaction is signed and appears in the signature trail — nothing sits outside the chain. | R§4 | B | ✅ |
| **J-12** | The signing certificate is an **OCES certificate, or an eIDAS certificate at a security level corresponding to current OCES or higher**, identifying the erhvervsdrivende or the system supplier. | R§4 · mombek. § 64 nr. 1 | A | ✅ |
| **J-13** | Signing uses **RSA-SHA512-3072 via OCES**. | R§4 · signature guideline | B | ⚠️ pin at U3 |
| **J-14** | The system contains **no function**, and is **not connectable** to software or hardware, that can **add, edit or delete** information in the electronic journal. | R§2 · R§4 · mombek. § 64 | A | ✅ |
| **J-15** | **Digital payments are registered automatically** into the journal as part of the transaction. | R§2 J9 · momsloven § 55 d | A/B | ✅ (see X-04) |
| **J-16** | **Any voluntary data the system stores** about a transaction is **also** in the journal. Richer data may not be held outside the journal than inside it. | R§2 J10 | B | ✅ |
| **J-17** | **Training / test registrations** (no real sale) are journalled **and** distinguishable as non-sales. | R§3 · R§5 | B | ✅ |

**Reviewer's one-line test for §A:** *can the schema hold every row above, for every transaction,
without a later migration?* If any row needs a column that does not exist at freeze, the contract
is not ready.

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
| **C-05** | ❓ **UNRESOLVED (U4):** whether SAF-T mandates a **specific transaction-type code** for void/return/correction, and whether a correction must carry an **explicit reference to the original transaction number**. | R§5 U4 | **U** | ❌ **blocks** |

> **C-05 decides a column.** If a correction must point at the transaction it corrects, the event
> log needs that reference from the first migration. Do not freeze without an answer.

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
| **E-07** | A **pinned SAF-T version** is recorded and tracked (v1.2.1 (2023) and v1.3.0 (2024) both exist, each with its own code list; signature guideline versions v1.3.0/v1.4.0/v1.5.1). | R§6 | B | ⚠️ pin at U3 |
| **E-08** | The **statutory SAF-T export** and the **commercial bookkeeper export** (`PROJECT.md` §7 criterion 3) are **two distinct artifacts**. Shipping the latter does **not** discharge the former. | R§6 | — | ✅ |
| **E-09** | ❓ **UNRESOLVED (U3):** the **element-level field list** of SAF-T Cash Register at a pinned version — names, cardinality, types. | R§10 U3 | **U** | ❌ **blocks** |

---

## E. Retention obligations

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **T-01** | Accounting material is retained **5 years from the end of the accounting year** it relates to. | R§7 · bogføringsloven, A.B.3.1.3 | B | ✅ |
| **T-02** | Retention is **secure**, permitting **independent and unambiguous retrieval** throughout the whole period. | R§7 | B | ✅ |
| **T-03** | Electronically stored material must be **printable in clear text without processing, calculation or adjustment**. | R§7 | B | ✅ |
| **T-04** | Registrations and documents in the sales-registration context are stored **digitally** for at least five years. | R§7 | B/C | ✅ |
| **T-05** | **Design consequence of T-03:** a receipt that exists **only** as a recomputable projection is arguably not retrievable "without processing". Item 2 should **decide explicitly** whether to persist the rendered receipt (or a deterministic signed rendering) alongside the events. | R§7 | — | ✅ decide |
| **T-06** | ❓ **UNRESOLVED (U5):** whether the electronic journal could fall in the older **1-year** `kassestrimmel` category rather than 5-year. **Default to 5 years** — the failure mode is asymmetric. | R§10 U5 | **U** | No |

---

## F. Cross-cutting obligations affecting other constraints

| ID | Obligation | Source | Conf. | Freeze? |
|---|---|---|---|---|
| **X-01** | **Append-only alone does not satisfy tamper-evidence.** The signature + chain (J-08…J-13) is **mandated**, not one optional way to comply. `docs/ARCHITECTURE.md`'s statement to the contrary must be corrected at `/checkpoint`. | R§4 · R§8.1 | A/B | ✅ |
| **X-02** | The **consecutive number and signature chain are scoped per (CVR, cash register)** — not globally. Answers `ARCHITECTURE.md` open question 3. Note the tension with `PROJECT.md` C3 ("no server-generated autoincrement is load-bearing"): a per-register consecutive number **is** load-bearing and legally required, so it must be generated deterministically per register rather than by a global DB sequence. | R§4 · R§8.4 | A/B | ✅ |
| **X-03** | Because signing chains onto the previous signature, **transaction finalisation within one register is inherently serialised**. Constrains the concurrency model (`ARCHITECTURE.md` open question 2). | R§4 | B | ✅ |
| **X-04** | **Momsloven § 55 d** requires digital payment solutions to be **integrated** into the registration system. Does not block the schema, but the **tender model must be able to carry a digital-payment reference into the journal from day one**. Interacts with `PROJECT.md` **C2**. | R§8.2 · U8 | A/U | ✅ (design for it) |
| **X-05** | ❓ **UNRESOLVED (U6):** **certificate custody** for a multi-tenant cloud POS — one supplier certificate for all cafés, or one per erhvervsdrivende/CVR? The guideline requires the supplier to hold the private key as "their unique knowledge", properly protected. | R§10 U6 · R§11.1 | **U** | No for columns; **yes for key design** |
| **X-06** | ❓ **UNRESOLVED (U7):** how the per-register signature chain survives **offline operation** — an offline register cannot chain onto a sequence it cannot observe. **Largest known threat to `PROJECT.md` C3.** | R§10 U7 | **U** | No — but flag before C3's milestone |

---

## G. Freeze checklist for item 2

Item 2's frozen contract is checked against this document. It is **ready to freeze** when:

- [ ] **U0 closed** — the sources in `RESEARCH.md` §12 have actually been opened and these rows
      confirmed (the blanket caveat in §0 is lifted)
- [ ] **U1 closed** — momsbekendtgørelsen **§ 64** read in full; §A reconciled against its actual
      enumeration
- [ ] **U3 / E-09 closed** — SAF-T Cash Register element list read at a pinned version; §D given
      real element names
- [ ] **U4 / C-05 closed** — correction/void representation decided (type code + reference to
      original)
- [ ] Every row marked **Freeze ✅** is satisfiable by the proposed schema **without a later
      migration**
- [ ] **X-01 and X-02 are visible in the schema** — signature, previous-signature, per-register
      consecutive number, register identity, staff identity, store/location key
- [ ] `docs/ARCHITECTURE.md` corrected per **X-01** (at `/checkpoint`)

**Rows currently blocking:** **C-05**, **E-09** — plus the global **U0** and **U1**.

---

### Provenance

Every row traces to a numbered finding in `RESEARCH.md`, which in turn lists its source URL in
`RESEARCH.md` §12. No row is asserted from unsourced recall; where a claim had only secondary
support or none, it is marked **U** and listed as an unknown rather than softened into a
requirement (SPEC criterion 9).
