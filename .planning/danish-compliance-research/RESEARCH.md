# RESEARCH — Danish compliance research spike

**Level 2 · Roadmap item 1 · Retires R1.** Phase 2 (`/research`). Owner: this window.
**Written:** 2026-08-16 · **Status:** ✅ approved by human 2026-08-16 (exit gate passed)
**Input:** `.planning/danish-compliance-research/SPEC.md` · `PROJECT.md` §5 C1/C3, §6 R1
**Outputs:** this file + `.planning/danish-compliance-research/FIELD-CONTRACT.md`
**Next:** human review → `/checkpoint`. There is no `/plan` or `/build` for item 1.

> **Not legal advice.** This is engineering input with citations, per SPEC §3.

---

## 0. Read this first — the evidence caveat that qualifies every line below

**No source in this document was opened directly.** This session's container routes all outbound
traffic through an egress proxy that returned `403 Forbidden` / `EGRESS_BLOCKED` for **every**
external domain attempted, including all of:

`skat.dk` · `info.skat.dk` · `retsinformation.dk` · `erhvervsstyrelsen.dk` · `ft.dk` ·
`danskelove.dk` · `elov.dk` · `tax.dk` · `pwc.dk` · `martinsen.dk` · `eur-lex.europa.eu` ·
`en.wikipedia.org`

(Verified two ways: the `WebFetch` tool returned `EGRESS_BLOCKED` for each, and `curl` through the
proxy returned `HTTP/1.1 403 Forbidden` on the `CONNECT` tunnel. A non-`.dk` control domain failed
identically, so this is a blanket egress policy, not a Denmark-specific block.)

Everything below was recovered through the **search channel**, which runs server-side and returns
page *summaries* plus URLs. That channel did surface verbatim Danish statutory wording in several
places, and those are marked as such — but I did not read the underlying documents, so **no claim
here carries a true "date read" in the sense SPEC §5 requires.**

**What this means for the spec's confidence bar.** SPEC criterion 9 says a claim without a
primary-source citation is marked an unknown rather than softened. Applied literally, that would
turn this entire document into one unknown, which would be true but useless. Instead every finding
below carries an explicit **evidence grade**, and the verdict in §9 is set by the grades — the
weakest links are named, costed, and treated as blocking. The remediation is cheap and specific
(§10, U0).

| Grade | Meaning |
|---|---|
| **A** | Verbatim provision text surfaced through the search channel, attributable to a named section. Strong — but still not personally opened. |
| **B** | Authority-authored document (Skattestyrelsen guidance, Den juridiske vejledning) summarised, with the provision named. |
| **C** | Secondary only (advisory firms, vendors). Per SPEC §5, **never load-bearing on its own** — every C claim below is also listed as an unknown in §10. |
| **U** | Not established. |

**Retrieval date for all sources: 2026-08-16.**

---

## 1. The obligation, and what triggers it — *SPEC criterion 1*

**Denmark obliges a café/restaurant below a turnover ceiling to run a digital sales registration
system (`digitalt salgsregistreringssystem`) with an electronic journal.** The chain is
momsloven → momsbekendtgørelsen, not a standalone "cash register act".

### The statutory hooks (grade A — verbatim wording surfaced)

| Provision | Text as surfaced | What it does |
|---|---|---|
| **Momsloven § 55 c** | *"Told- og skatteforvaltningen kan give en virksomhed et påbud om at benytte et digitalt salgsregistreringssystem."* | Individual **order** power — SKAT can compel one named business. |
| **Momsloven § 55 d** | *"Virksomheder, der modtager digital betaling via en eller flere digitale betalingsløsninger, og som skal benytte et digitalt salgsregistreringssystem, skal integrere den eller de forskellige typer af digitale betalingsløsninger i salgsregistreringssystemet."* | Digital payment solutions **must be integrated into** the registration system. See §8 — this one bites on our payment port. |
| **Momsloven § 55 e** | *"Skatteministeren kan fastsætte regler om, at virksomheder med en årlig omsætning under 10 mio. kr. inden for visse brancher skal benytte et digitalt salgsregistreringssystem."* | The **sector mandate** authority — the basis for the 2024 rules. |

### Who it binds, and from when (grade B/C)

- **From 1 January 2024**, businesses in named sectors with **annual turnover under DKK 10 million**
  must use a compliant digital sales registration system. *(B — stated on Skattestyrelsen's own
  business-facing pages and FAQ PDFs; corroborated across multiple independent advisory sources.)*
- **Sectors named:** cafés, bars/værtshuse, discotheques and similar; pizzerias, grill bars, ice
  cream bars and similar; restaurants; and convenience stores / kiosks / købmænd. *(B/C — the
  sector wording is consistent across sources but I could not open the implementing
  bekendtgørelse to read the exact **branchekode** list. Flagged U2.)*
- **Branchekoder were renumbered on 1 January 2025**, reportedly *without* changing which
  activities are covered. *(C — flagged U2.)*

> **This binds our primary user directly.** `PROJECT.md` §2 defines the MVP customer as a Danish
> café or small restaurant, one location, 2–10 staff. That is inside the named sectors and, at
> that size, under the DKK 10m ceiling. The obligation is not hypothetical or "later" — it is the
> operating condition of the product's first customer.

**Note the direction of the threshold.** The mandate is aimed at businesses **under** DKK 10m, not
over. Our target segment is squarely in scope; there is no "too small to matter" exemption
established in the sources (a lower turnover floor is rumoured in secondary material but was not
verified — U2).

**Split of duty.** The obligation to *have and use* a compliant system falls on the **erhvervsdrivende**
(the café). Our exposure as the **supplier** of that system is deliberately out of scope per SPEC
§3 and remains an open product-existence question — see §11 and SPEC §6.

---

## 2. What the electronic journal must record — *SPEC criterion 2*

**The system requirements live in `momsbekendtgørelsen § 64`** (not § 63 — § 63 is the rule letting
a sales-registration receipt stand in for a simplified invoice). This correction matters: several
secondary sources say "§ 63" and are wrong or imprecise.

Enumerated as fields, per transaction:

| # | Journal must record | Grade | Source pointer |
|---|---|---|---|
| J1 | **Every action** through the system is logged to the electronic journal — not only completed sales | A | mombek. § 64 nr. 1 |
| J2 | **All the information required on a simplified invoice / customer receipt** (i.e. the whole § 66 list — see §3) | A | mombek. § 64 nr. 2, referring to § 66 |
| J3 | **The business's CVR number**, per transaction | A | mombek. § 64 nr. 2 |
| J4 | **A consecutive transaction number, unique per business (per CVR)** | A/B | mombek. § 64; restated in the SAF-T technical description |
| J5 | **Timestamp of purchase start** and **of completion or discontinuation** — two distinct time points, and an abandoned sale is itself a recordable event | A/B | mombek. § 64; SAF-T technical description |
| J6 | **Which cash register** the transaction belongs to — registers must be distinguishable within one system; the register's **serial number** is its unique identifier | B | Skattestyrelsen supplier guidance; SAF-T technical description |
| J7 | **Which employee** performed the transaction — the system must distinguish between employees | B | Skattestyrelsen supplier guidance |
| J8 | **A digital signature over the transaction data**, plus **the previous transaction's signature** (chaining) — see §5 | A/B | mombek. § 64 nr. 1; signature guideline v1.4/v1.5.1 |
| J9 | **Digital payments registered automatically** into the journal as part of the transaction | A/B | momsloven § 55 d; mombek. § 64 |
| J10 | **Any voluntary data the system stores** must *also* be in the journal — you may not keep richer data outside the journal than inside it | B | Skattestyrelsen supplier guidance |

**J10 is a design constraint, not a footnote.** It forecloses the pattern of writing a thin
"compliance record" alongside a fat internal one. If our event log carries modifiers, tab identity
or discount reasons, the journal/export must carry them too.

**Integrity requirement attached to the journal (grade A):** the system must not contain — and must
not be connectable to software or hardware providing — any function that can **add, edit or delete**
information in the electronic journal.

---

## 3. What the receipt must show — *SPEC criterion 3*

Kept deliberately separate from §2, per SPEC criterion 3. The receipt list derives from
**momsbekendtgørelsen § 66** (simplified invoice), which § 63 lets a till receipt satisfy.

**A simplified invoice must contain (grade A — verbatim enumeration surfaced):**

1. `udstedelsesdato` (issue date)
2. `fortløbende nummer, der bygger på én eller flere serier, og som identificerer fakturaen`
3. `den registrerede virksomheds (sælgerens) registreringsnummer, navn og adresse`
4. `mængden og arten af de leverede varer eller omfanget og arten af de leverede ydelser`
5. `det samlede omsætningsbeløb samt det betalingspligtige afgiftsbeløb, eller de nødvendige
   oplysninger til beregning af afgiftsbeløbet`

**A kassebon (till receipt) differs in exactly two ways (grade A/B — Den juridiske vejledning
A.B.3.3.1.6):**

- the **consecutive number is not required** on the receipt itself, **and**
- the business may print **either its name or its registration number** (not necessarily both).

**VAT presentation (grade B):**

- VAT may be shown as an amount, **or** satisfied by stating that *VAT constitutes 20% of the total
  price including VAT* (equivalent to 25% of the price excluding VAT).
- On a **full** invoice, by contrast, VAT amount and VAT rate must always be stated separately.
- The nature of the supply may be stated **summarily** where itemising is not possible.

**Threshold (grade B):** a simplified invoice may be used for supplies up to **DKK 3,000**, or where
the buyer is a private consumer. Above that, to a business buyer, a full invoice is owed — so the
receipt renderer needs a full-invoice path, not only a kassebon path.

**Training / test receipts (grade B):** registrations where no real sale occurs (staff training and
similar) must produce receipts **clearly labelled** — e.g. *"Training – not valid"* / *"Test not
valid"* — such that they cannot be mistaken for ordinary receipts. They are still journalled.

> **The two lists are not the same, and the difference is load-bearing.** The journal is a superset:
> it needs the receipt fields *plus* CVR, transaction number, both timestamps, register identity,
> employee identity, and the signature chain. Anyone who models "receipt fields = journal fields"
> will under-build the journal.

---

## 4. Tamper-evidence — *SPEC criterion 4* — **and the headline finding**

### What is actually required

A specific mechanism **is mandated**, not merely offered as one way to comply:

| Element | Requirement | Grade |
|---|---|---|
| **Signature** | Transaction data in the electronic journal must be **digitally signed** with an **OCES certificate**, or a certificate under the **eIDAS regulation** at a security level corresponding to the current OCES standard or higher | A (mombek. § 64 nr. 1) |
| **Identity bound** | The certificate must identify **the erhvervsdrivende or the supplier** of the system | A |
| **Algorithm** | **RSA-SHA512-3072 via OCES** | B (Skattestyrelsen signature guideline) |
| **Chaining** | Each receipt's signature covers **that receipt's data plus the previous receipt's signature**, for the **same company in the same cash register** | B (signature guideline v1.4 / v1.5.1) |
| **When** | The signature is created **on finalisation of each transaction** | B |
| **Coverage** | **All** transactions exported to SAF-T must be signed and must appear in the signature trail — nothing may sit outside the chain | B |
| **Export order** | Receipts must be exported **in the order that makes the signature trail verifiable** | B |
| **Immutability** | No function, and no connectable software/hardware, may add, edit or delete journal information | A |
| **Key custody** | The supplier must ensure the **private key is their unique knowledge** and is properly protected in the software environment | B |

### Does `PROJECT.md` C3's append-only design satisfy it?

**No — it is necessary but not sufficient.** This is the answer SPEC criterion 4 demands, stated
plainly:

- **What C3 already gets right:** append-only, never mutating a sale in place, projections derived
  from the stream, client-generated IDs, idempotent replay. That satisfies the *immutability* and
  *unbroken sequence* half of the obligation and is exactly the right spine.
- **What C3 is missing entirely:** a **cryptographic signature per transaction**, **chained to the
  previous transaction's signature**, scoped **per (CVR, cash register)**, produced at transaction
  finalisation, using a **certificate the system supplier holds and protects**.

`docs/ARCHITECTURE.md` states the append-only log satisfies "the tamper-evident audit trail Danish
rules require". **On these findings that statement is wrong as written** and should be corrected at
`/checkpoint`. Append-only proves *we did not rewrite our own database*. The rules additionally
require proof verifiable *by an auditor who does not trust our database at all* — which is what the
chained signature provides.

**Three consequences the schema cannot dodge:**

1. **The event log needs signature columns from the first migration** — `signature`,
   `previous_signature` (or an explicit chain-head marker), and the certificate/key identifier in
   force. Adding these later is precisely the append-only migration R1 exists to prevent.
2. **The chain is scoped per cash register, not globally.** This directly answers
   `docs/ARCHITECTURE.md` open question 3: the "unbroken sequence" guarantee is per-register, which
   is *far* cheaper under concurrent staff than a single global sequence — but it means a register
   identity must exist in the domain model on day one, even though milestone 1 ships one store.
   Note the tension with C3's "no server-generated autoincrement is load-bearing": a per-register
   consecutive number **is** load-bearing here, and it is a legal requirement rather than a design
   preference. It must be generated deterministically per register, not by a global DB sequence.
3. **Signing is on the write path.** The signature is created at finalisation and covers the
   previous signature, so transaction finalisation within one register is **inherently serialised**.
   That is a real constraint on the concurrency model (ARCHITECTURE open question 2) and on any
   future offline-first design — an offline register cannot chain into a sequence it cannot see.
   **This is the single biggest interaction between compliance and C3's offline ambition**, and it
   is not resolved here.

---

## 5. Corrections and voids — *SPEC criterion 5*

**Answered in principle, not yet in representation.**

- **Deletion is out of the question (grade A).** The system must not be able to delete or edit
  journal information. A mistaken sale therefore **cannot** be removed; it can only be answered by a
  **further recorded transaction** — a reversing entry. This is consistent with C3's append-only
  model and requires no change to it.
- **The record must retain both sides (grade A, by construction):** the original transaction stays
  in the journal and in the signature chain, and the correction is itself a signed, chained,
  numbered transaction. Both are exported.
- **Training/test registrations** must be distinguishable and labelled on the receipt (§3).
- **VAT treatment of returns (grade B):** momsloven § 27, stk. 5 covers goods taken back in
  circumstances amounting to cancellation of the transaction — i.e. the full sale price refunded.
  There is an administrative practice permitting VAT adjustment on partial refunds for goods
  returned within 1 year. *(Peripheral to the schema, but it tells us a correction must record
  whether it was a full cancellation or a partial refund, since the VAT consequence differs.)*

**What is not established (U4):** whether SAF-T defines a *specific mandated transaction type code*
for a void/return/correction (the code list defines `BasicType` group codes with a second-level
`PreDefinedBasicID`, but I could not open the enumeration), and whether a correction must carry an
explicit pointer to the original transaction number. **This is a field-level gap** — it decides
whether the event log needs a `corrects_transaction_no` column and a constrained type enum. Cheap
to close; blocking on the schema freeze.

---

## 6. Export format — *SPEC criterion 6* — **resolved to a named target**

**A format is mandated: the Danish SAF-T format for Cash Register data** (OECD Standard Audit File –
Tax, Danish cash-register variant), as an **XML** file produced **directly from the electronic
journal**. *(Grade A/B — momsbekendtgørelsen § 64 requires SAF-T production; Skattestyrelsen
publishes the Danish variant's spec.)*

- **Delivery:** exportable to commonly available electronic media, or transferred digitally to the
  authorities **on request**. (A pull, on demand — not a periodic filing.)
- **Granularity:** optional whether one file per cash register or a single combined XML covering the
  whole system — **but registers must be distinguishable within it**, and employees must be
  distinguishable per transaction.
- **Structure path observed:** `auditfile/company/location/cashregister/cashtransaction` — i.e.
  company → location → register → transaction. Note **location** sits above register: a store/tenant
  dimension is in the mandated export shape, which independently vindicates `PROJECT.md` **C5**
  (carry the store key from the first migration).
- **Header content:** fiscal year (`YYYY` or `YYYY-YYYY` for a split year), file creation date/time,
  and the **version of the software** that produced the file. *(So the build must record its own
  version into exports — a small thing that is annoying to retrofit.)*
- **Versioning is live:** Danish SAF-T Cash Register documentation exists at **v1.2.1** (2023) and
  **v1.3.0** (2024), with a matching code list per version and a separate digital-signature
  guideline at **v1.3.0 / v1.4.0 / v1.5.1**. **We must pin a version and track its revisions.**

**Implication for the export port (`docs/ARCHITECTURE.md`, `EXP`):** the port is no longer
"bookkeeper CSV, shape TBD". It has **two distinct obligations** that must not be conflated:

1. **SAF-T Cash Register XML** — statutory, shape fixed by Skattestyrelsen, produced from the
   journal, signature trail intact and ordered.
2. **The bookkeeper-friendly export** of `PROJECT.md` §7 success criterion 3 — commercial, shape
   ours.

These are different artifacts with different consumers. Milestone 1 must not ship (2) and assume it
covers (1).

---

## 7. Retention — *SPEC criterion 7*

- **5 years** from the end of the accounting year the material relates to, stored securely, with
  unambiguous retrieval possible throughout the period. *(Grade B — bogføringsloven, per
  Erhvervsstyrelsen guidance and Den juridiske vejledning A.B.3.1.3.)*
- Restated in the sales-registration context as **"registrations and documents must be stored
  digitally for at least five years."** *(C/B.)*
- The bookkeeping act **no longer distinguishes electronic from paper** material, and the former
  geographic restriction on storage was not carried forward. Electronically stored material must be
  **printable in clear text without processing, calculation or adjustment**.

> **"Printable in clear text without processing" has teeth for an event-sourced system.** If a
> receipt exists only as a *projection to be recomputed* from events, an auditor could argue it is
> not retrievable without processing. `PROJECT.md` §7 criterion 2 already wants a receipt
> re-derivable exactly as issued — this pushes further, toward **persisting the rendered receipt
> (or a deterministic, signed rendering) alongside the events**, not only the ingredients. Worth a
> decision at item 2, not a discovery at audit.

**Unresolved nuance (U5):** older guidance carried a **1-year** retention for retailers' till rolls
(`kassestrimler`) and similar internal documents, against 5 years for accounting material generally.
Whether the modern electronic journal is ever treated as the short-retention category is **not**
established. Default to **5 years** and treat the 1-year rule as inapplicable until someone reads
the provision — the failure mode is asymmetric (over-retaining is cheap; under-retaining is not).

---

## 8. Findings that change decisions already recorded in `PROJECT.md` / `ARCHITECTURE.md`

Called out separately because these are the expensive ones to discover late.

| # | Finding | What it touches | Effect |
|---|---|---|---|
| **8.1** | Signature + chaining is mandated; append-only alone is insufficient | C3, R2, `ARCHITECTURE.md` "the one idea" | **Schema-changing.** Signature columns and per-register chain must exist at freeze. `ARCHITECTURE.md`'s claim that append-only satisfies the Danish requirement is **incorrect as written** and must be fixed at `/checkpoint`. |
| **8.2** | Momsloven § 55 d requires **digital payment solutions to be integrated** into the registration system, with digital payments auto-registered into the journal | **C2** (payments start unintegrated) | **Tension, not yet a contradiction.** C2 ships cash + *manually confirmed* card behind a payment port. If the café takes MobilePay/card through a terminal that our system does not receive, § 55 d is arguably unmet *by the operator's overall setup*. C2's honest admission ("not yet a complete till") acquires a compliance dimension. **Does not block the schema** — but the tender model must be able to carry a digital-payment reference into the journal from day one. |
| **8.3** | Employee attribution per transaction is a **legal** requirement | C6, staff identity | Staff attribution is not merely a product feature to be sequenced — it is journal content (J7). Every appended sale event needs a staff identity, from the first migration. |
| **8.4** | Register identity + serial number is journal and export content | C5, ARCHITECTURE q3 | A `cash_register` entity must exist in milestone 1 even with one store and one register. Sequence and chain are scoped to it. |
| **8.5** | Export header must carry the **producing software version** | build/release | Record app version into exports; trivial now, irritating later. |
| **8.6** | Retention wants material **printable in clear text without processing** | event sourcing | Argues for persisting rendered receipts, not only recomputable projections. |
| **8.7** | SAF-T shape is `company/location/cashregister/transaction` | C5 | Multi-tenant-shaped data confirmed correct by the mandated export shape. |

---

## 9. Verdict on item 2 — *SPEC criterion 11*

> ### ⛔ **These specific unknowns must resolve before the event schema freezes.**
> **Not because little is known — but because what is now known is enough to prove the previously
> assumed schema shape was wrong.**

The research changed the answer rather than merely confirming it: `ARCHITECTURE.md` assumed
append-only *was* the tamper-evidence story, and it is not (§4). Freezing an append-only event log
today — with no signature, no previous-signature chain, no per-register consecutive number — would
create exactly the append-only migration that R1 exists to prevent.

**Three things block the freeze. All are cheap; none needs new research skill, only reachable
sources:**

| Blocker | What it decides | Cost to close |
|---|---|---|
| **U0** — nothing was read directly | Whether any of the above survives contact with the actual text | Unblock egress, or a human opens ~8 named URLs (§10). **~1 hour.** |
| **U1** — full enumeration of momsbekendtgørelsen § 64 | The complete mandatory journal field list. I have nr. 1 and nr. 2 verbatim and the rest in outline; the widely-cited "15 requirements" were never enumerated item-by-item from an authority source | One document read. |
| **U3** — SAF-T Cash Register element list (pin v1.3.0) | The actual element names, cardinality and types the journal must be able to emit — i.e. the column list | Two PDFs read (technical description + code list). |

**What does *not* block the freeze:** the sector/turnover trigger (§1), the receipt field list (§3),
retention (§7), and the correction-by-reversing-entry principle (§5). These are settled well enough
to build against.

**Recommended sequencing** — this is a recommendation, the call is the human's at the review gate:

1. Close U0/U1/U3 (an afternoon with reachable sources).
2. **Then** freeze item 2's contract, checked against `FIELD-CONTRACT.md`.
3. Do **not** re-run `/research` for this. It is a verification pass on named documents, not a new
   spike.

**One judgement worth stating plainly:** if the human decides the schema should freeze now on the
strength of §4's signature/chaining finding alone — accepting that exact field names will be
confirmed after — that is a defensible call, **provided** the signature, previous-signature,
register-scoped consecutive number, staff identity and store/location columns are all present. The
shape is established with much higher confidence than the names. What is *not* defensible is
freezing the pre-research shape.

---

## 10. Unknowns — *SPEC criterion 10*

| ID | Unknown | What would resolve it | Blocks schema freeze? |
|---|---|---|---|
| **U0** | **Nothing was read directly** — all sources blocked by this environment's egress proxy | Allowlist `skat.dk`, `info.skat.dk`, `retsinformation.dk`, `erhvervsstyrelsen.dk`, `tax.dk`, `danskelove.dk`, `elov.dk` for a follow-up session; **or** a human opens the URLs in §12 and confirms | **YES** — it qualifies every row below |
| **U1** | Full enumeration of momsbekendtgørelsen **§ 64** (the "15 requirements" as actual numbered items) | Read § 64 in the consolidated momsbekendtgørelse | **YES** |
| **U2** | Exact **branchekoder**, the precise turnover measurement basis, any lower floor, and whether a phase-in/exemption applies | Read the bekendtgørelse issued under momsloven § 55 e | No — affects *whether a given café* is bound, not what the schema holds |
| **U3** | **SAF-T Cash Register element list** at a pinned version (v1.3.0): element names, cardinality, types | Read the technical description + code list PDFs | **YES** |
| **U4** | Whether a **mandated transaction-type code** exists for void/return/correction, and whether a correction must reference the original transaction number | Read the SAF-T code list (`BasicType` / `PreDefinedBasicID` enumerations) | **YES** — decides a column |
| **U5** | Whether the electronic journal is ever the **1-year** (`kassestrimmel`) retention category rather than 5-year | Read bogføringsloven retention provisions + A.B.3.1.3 | No — default to 5 years |
| **U6** | **Certificate custody** for a multi-tenant cloud POS: the guideline says the *supplier* must hold the private key as "their unique knowledge". Does one supplier certificate cover all customer cafés, or is one required per erhvervsdrivende/CVR? | Read the signature guideline v1.5.1 §on key management; likely needs Skattestyrelsen contact | No for column shape — **YES** for the key-management design, and it is a genuine architectural fork |
| **U7** | How the **per-register signature chain** survives offline operation (C3's funded later milestone) — an offline register cannot chain onto a sequence it cannot observe | Design spike once U3/U6 are closed | No — but it is the largest known threat to C3 |
| **U8** | Whether **momsloven § 55 d** integration duty is discharged by the operator's terminal setup or requires our software to ingest the payment | Read § 55 d preparatory works / SKAT guidance | No — but it constrains the payment port's contract (R3) |
| **U9** | Exact consolidated **momsbekendtgørelse number/date** currently in force (an amending BEK nr. 1075/2024 was seen in the index; the consolidated number was not confirmed) | Open the consolidated order | No — citation hygiene |

**This section is deliberately not empty** (SPEC criterion 10 treats an empty one as a review
failure). U0 is unusual — an environment failure rather than a gap in the public record — and it is
the one I would fix first.

---

## 11. Integration risks needing a real spike before anything depends on them

Per `/research` step 3 — flagged here, owned by whoever plans the work that rests on them.

1. **OCES / eIDAS certificate acquisition and custody (U6).** Third-party dependency on a
   certificate authority, with a key-management design attached. A cloud POS holding a signing key
   "as their unique knowledge" on behalf of many cafés is a security design problem, not a config
   step. **Needs an end-to-end spike: obtain a test certificate, sign a transaction, verify the
   chain.** Nothing should depend on assumed behaviour here.
2. **SAF-T XML validation against Skattestyrelsen's schema.** Produce one file from a real event
   stream and validate it, including signature-trail order. Until a file validates, "we can export
   SAF-T" is unproven.
3. **The signing write-path and concurrency (§4, consequence 3).** Serialised finalisation per
   register interacts with tab latency under concurrent staff (ARCHITECTURE open question 2) and
   with offline-first (U7).
4. **Payment integration duty under § 55 d (8.2, U8).** Feeds R3; the payment port's contract should
   be designed knowing the journal must receive digital payment data.

---

## 12. Sources

All retrieved **2026-08-16**, all via the search channel; **none opened directly** (§0). URLs are
recorded so the human can open exactly these at the review gate.

**Statutory / regulatory (primary)**
- Momsloven §§ 55 c, 55 d, 55 e — `https://danskelove.dk/momsloven/55c` · `/55d` · `/55e`;
  `https://www.elov.dk/momsloven/paragraf/55c/` · `/55e/`
- Momsbekendtgørelsen § 63 (receipt in lieu of simplified invoice), **§ 64** (system requirements),
  § 66 (simplified invoice content) — `https://www.elov.dk/momsbekendtgoerelsen/` ·
  `https://www.elov.dk/momsbekendtgoerelsen/paragraf/66/`
- Momsbekendtgørelsen, consolidated + amendment — `https://www.retsinformation.dk/eli/lta/2015/808` ·
  `https://www.retsinformation.dk/eli/lta/2024/1075` (**blocked**)
- Lovforslag 2019/1 LSF 21, Skatteministeriet (digitale salgsregistreringssystemer) —
  `https://www.retsinformation.dk/eli/ft/201912L00021` (**blocked**)
- Bogføringsloven (retention) — `https://danskelove.dk/bogføringsloven` ·
  `https://erhvervsstyrelsen.dk/vejledning-bogfoeringsloven` (**blocked**)

**Authority guidance (primary, authority-authored)**
- Den juridiske vejledning **A.B.3.3.1.6** *Forenklede fakturaer og kasseboner* —
  `https://info.skat.dk/data.aspx?oid=2068791` · mirror `https://tax.dk/jv/ab/A_B_3_3_1_6.htm`
- Den juridiske vejledning **A.B.3.3.1.4** *Fakturaens indhold – fuld faktura* —
  `https://info.skat.dk/data.aspx?oid=2068789`
- Den juridiske vejledning **A.B.3.1.3** *Opbevaring af bogførings- og regnskabsmateriale* —
  `https://info.skat.dk/data.aspx?oid=2062750`
- Skattestyrelsen, supplier guidance —
  `https://skat.dk/erhverv/nye-krav-til-digital-salgsregistrering-for-visse-brancher-i-2024/for-leverandoerer-system-til-digital-salgsregistrering`
- Skattestyrelsen (EN), *New requirements for electronic sales registration systems for certain
  sectors in 2024* —
  `https://skat.dk/en-us/businesses/new-requirements-for-electronic-sales-registration-systems-for-certain-sectors-in-2024`
- Skattestyrelsen FAQ (erhvervsdrivende, 27-03-2024) —
  `https://skat.dk/media/vfhnlpm1/faq-ofte-stillede-spoergsmaal-27-03-2024-for-erhvervsdrivende.pdf`
- Skattestyrelsen FAQ (leverandører, 04-07-2025) —
  `https://skat.dk/media/ixlo2nw3/2025-07-04-faq-leverandoerer.pdf`

**Technical specifications (primary, authority-authored) — the documents U1/U3/U4 need**
- *Guideline for implementing digital signature in digital cash registers* **v1.5.1** —
  `https://skat.dk/media/0uielrgx/guideline-for-implementing-digital-signature-in-digital-cash-registers-v151.pdf`
- *Danish Cash Register Act – guideline for implementing digital signature* **v1.4.0** —
  `https://skat.dk/media/2dxhn10x/danish-cash-register-act-guideline-for-implementing-digital-signature-v140.pdf`
- *Technical description: Danish SAF-T format for Cash Register data* **v1.3.0** —
  `https://skat.dk/media/c0gb3juf/technical_description_danish-saf-t-format-for-cash-register-data-v130.pdf`
- *Code list: Danish SAF-T format for Cash Register data*, **v1.3.0** (June 2024) —
  `https://skat.dk/media/skmjttne/code_list_danish-saf-t-format-for-cash-register-data-v130.pdf`
- *Dokumentation: Dansk SAF-T format til digital salgsregistrering* **v1.2.1** —
  `https://skat.dk/media/tq2pmdxk/dansk-saf-t-format-dokumentation-v121.pdf`

**Secondary (grade C — corroboration only, never load-bearing per SPEC §5)**
- Beierholm, *Påbud om salgsregistreringssystem for visse brancher*
- BDO, *Nye krav fra årsskiftet: Digitale salgsregistreringssystemer*
- PwC Denmark, *Værd at vide om det kommende krav til digitale kasseapparater*
- HORESTA, *Ny lov om salgsregistrering stiller nye krav til dit kassesystem*
- FSR – danske revisorer, *Nye krav til digitale salgsregistreringssystemer*
- Dansk Erhverv; Dansk Industri Handel; Nets; Dinero

---

## 13. Exit gate

- [x] All 11 SPEC acceptance criteria addressed (1 §1 · 2 §2 · 3 §3 · 4 §4 · 5 §5 · 6 §6 · 7 §7 ·
      8 `FIELD-CONTRACT.md` · 9 §0+§12 · 10 §10 · 11 §9)
- [x] `FIELD-CONTRACT.md` written
- [x] Unknowns listed with cost and blocking status; section is non-empty
- [x] Verdict on item 2 present (§9)
- [x] Stayed read-only — no production file edited; `ARCHITECTURE.md` correction is **recommended**
      in §4/§8.1, not applied
- [x] **Human reviews and approves** — 2026-08-16

**What this approval binds.** Item 1 is retired and R1 is closed *as researched*. The findings in
§1–§8 and the verdict in §9 are settled input to item 2, not open for relitigation.

**What it does not bind.** Approval of this research is **not** authorisation to freeze the event
schema. §9's verdict — that **U0, U1, U3 and U4 must resolve first** — is part of what was
approved, not an objection overridden by it. Item 2 opens with those four confirmations, then
freezes against `FIELD-CONTRACT.md` §G.
