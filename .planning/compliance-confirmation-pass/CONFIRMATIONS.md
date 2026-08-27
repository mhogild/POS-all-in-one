# CONFIRMATIONS — Compliance confirmation pass (roadmap item 2a)

**Level 2 · Roadmap item 2a · Gates item 2b.** Phase: `/research`.
**Written:** 2026-08-22 · **Status:** ✅ **approved by human 2026-08-27** — exit gate passed, item 2b is open
**Inputs:** `.planning/compliance-confirmation-pass/SPEC.md` ·
`.planning/danish-compliance-research/RESEARCH.md` (§9 verdict, §10 unknowns, §12 sources) ·
`.planning/danish-compliance-research/FIELD-CONTRACT.md`
**Outputs:** this file + an in-place revision of `FIELD-CONTRACT.md`.

> **Headline.** U0, U1, U3 and U4 are **all closed**. Sources were opened directly for the first
> time in this project. The pass found **five schema-affecting corrections**, of which three are
> load-bearing: item 1 cited the **wrong consolidated bekendtgørelse**, the SAF-T version item 2b
> was told to pin is **three minor versions stale**, and **T-03 — the sole stated basis for
> decision D3 — does not exist in current law.** §A was also missing **ten** obligations that
> § 64 imposes. The event contract may freeze, on the terms in §11.

---

## 1. Retrieval record — U0 closed · *criterion 1*

**How this pass got egress.** Not by the environment change in `SPEC.md` §6. This session runs
**locally on the human's own Windows machine** (MinGW/`msys`, no `HTTP(S)_PROXY` set, egress via a
Danish ISP address), so there is no agent proxy in the path at all. The `Default` cloud
environment's network-access setting is **untested and still unverified** — if a later session runs
in the cloud, `SPEC.md` §6 remains the procedure to apply. Retrieval method below is therefore
recorded as **"local session, direct HTTPS"**, not "allowlisted agent session".

All retrievals **2026-08-22**. `pdftotext` was used for PDF extraction; every quotation below was
read from the extracted text of the linked file, not from a search summary.

| # | Source | Version / date | URL | Read? | How |
|---|---|---|---|---|---|
| S-01 | Momsbekendtgørelsen (consolidated) | **BEK nr 1435 af 29/11/2023** | `retsinformation.dk/eli/lta/2023/1435/pdf` | ✅ | local session, direct HTTPS |
| S-02 | Momsbekendtgørelsen (amending) | BEK nr 1075 af 03/10/2024 | `retsinformation.dk/eli/lta/2024/1075/pdf` | ✅ | local session, direct HTTPS |
| S-03 | Momsbekendtgørelsen (superseded) | BEK nr 808 af 30/06/2015 | `retsinformation.dk/eli/lta/2015/808/pdf` | ✅ | local session, direct HTTPS |
| S-04 | Lov om bogføring | **LOV nr 700 af 24/05/2022** | `retsinformation.dk/eli/lta/2022/700/pdf` | ✅ | local session, direct HTTPS |
| S-05 | Technical description, Danish SAF-T for Cash Register data | **v1.5.3** (current) | `skat.dk/media/wwpnsxp0/…-v153.pdf` | ✅ | local session, direct HTTPS |
| S-06 | Technical description, same | v1.3.0 (Dec 2023) | `skat.dk/media/c0gb3juf/…-v130.pdf` | ✅ | local session, direct HTTPS |
| S-07 | Code list, Danish SAF-T for Cash Register data | **v1.3.0** (Jun 2024, current) | `skat.dk/media/skmjttne/…-v130.pdf` | ✅ | local session, direct HTTPS |
| S-08 | Guideline: digital signature in digital cash registers | **v1.5.2** (current) | `skat.dk/media/i4xilbvg/…-v152.pdf` | ✅ | local session, direct HTTPS |
| S-09 | Guideline: digital signature, same | v1.5.1 (Mar 2025) | `skat.dk/media/0uielrgx/…-v151.pdf` | ✅ | local session, direct HTTPS |
| S-10 | Guideline: digital signature, same | v1.4.0 | `skat.dk/media/2dxhn10x/…-v140.pdf` | ✅ | local session, direct HTTPS |
| S-11 | Dansk SAF-T datamodel | v1.4.0 | `skat.dk/media/dqsfpjjy/…-v140.pdf` | ✅ | local session, direct HTTPS |
| S-12 | Dansk SAF-T format dokumentation | v1.2.1 | `skat.dk/media/tq2pmdxk/…-v121.pdf` | ✅ | local session, direct HTTPS |
| S-13 | Skattestyrelsen FAQ — leverandører | 04/07/2025 | `skat.dk/media/ixlo2nw3/…-faq-leverandoerer.pdf` | ✅ | local session, direct HTTPS |
| S-14 | Skattestyrelsen FAQ — erhvervsdrivende | 27/03/2024 | `skat.dk/media/vfhnlpm1/faq-…-erhvervsdrivende.pdf` | ✅ | local session, direct HTTPS |
| S-15 | Skattestyrelsen supplier landing page | live 2026-08-22 | `skat.dk/erhverv/nye-krav-til-digital-salgsregistrering…/for-leverandoerer…` | ✅ | local session, direct HTTPS |
| S-16 | Den juridiske vejledning **A.B.3.1.3** *Opbevaring af bogførings- og regnskabsmateriale* | JV 2026-2, version 3.17 (in force 31/07/2026) | `info.skat.dk/data.aspx?oid=2062750` | ✅ | local session, direct HTTPS |

**Sources named individually as NOT read** (criterion 1 forbids a blanket caveat):

| Source | Status | Reason | Consequence |
|---|---|---|---|
| `eur-lex.europa.eu` (eIDAS Reg. 910/2014, behind **J-12**) | ❌ **not read** | Not an egress block: DNS resolves, TCP connects, TLS negotiates, then the origin closes the connection; `--http1.1` returns `503`. Origin-side refusal of this client. | **None.** J-12's eIDAS clause is withdrawn on other grounds (§3) — the provision names OCES only. Nothing now rests on eIDAS text. |
| Den juridiske vejledning **A.B.3.3.1.6** / **A.B.3.3.1.4** (receipt content) | ⚠️ **not re-read** | Deliberate. `SPEC.md` §3 puts the receipt field list out of scope; `RESEARCH.md` §9 records it as settled. | §B rows keep item 1's grades unchanged and are **not** re-graded by this pass. Flagged in §10 as carried. |
| `elov.dk`, `danskelove.dk` (law mirrors) | ❌ **not read** | `elov.dk` now 302-redirects to `jurabibliotek.ai`; `danskelove.dk` returns `500`. Both are **secondary mirrors** of statutes read directly at S-01/S-04. | None — primary source read instead, which is strictly better. |
| Lovforslag 2019/1 LSF 21 (preparatory works) | ⚠️ **not read** | Only bears on U8 (§ 55 d integration duty), explicitly out of scope. | None for this pass. |

**U0 verdict: CLOSED.** The `FIELD-CONTRACT.md` §0 global caveat is **lifted** and replaced by
per-row grades. No row now inherits "nothing was opened".

---

## 2. U1 closed — momsbekendtgørelsen § 64 enumerated · *criterion 2*

### 2.1 First, a citation correction that changes the source of truth

`RESEARCH.md` §12 cites the momsbekendtgørelse as `retsinformation.dk/eli/lta/2015/808`.
**That document's § 64 is about something else entirely** — it reads *"Udenlandske virksomheder,
der er omfattet af særordninger for ikkeetablerede afgiftspligtige personer…"* (foreign businesses
under the non-EU/EU special schemes). BEK 808/2015 predates the digital-sales-registration regime;
in it, §§ 63–66 are ordinary invoicing provisions.

**The provision actually in force** is § 64 of **BEK nr 1435 af 29. november 2023**, established
from the amending order BEK nr 1075 af 03/10/2024, whose §1 opens: *"I momsbekendtgørelsen,
bekendtgørelse nr. 1435 af 29. november 2023, foretages følgende ændringer"* (in force 15/10/2024;
it does not touch § 64). The signature guideline (S-08/S-09) §1.2 cites an intermediate
consolidation, **BEK nr 2246 af 30/11/2021**, with materially identical § 64 stk. 1 wording.

> **U9 is closed as a by-product.** Current consolidated momsbekendtgørelse =
> **BEK nr 1435 af 29/11/2023**, as amended by BEK nr 1075 af 03/10/2024.

### 2.2 The "15 requirements" — they exist, and here they are

§ 64 stk. 1 has **exactly 15 numbered items**, plus stk. 2 and stk. 3. The widely-cited figure is
correct. Item 1 had nr. 1 and nr. 2 verbatim and the rest "in outline"; **nr. 5–15 were not in
`FIELD-CONTRACT.md` at all.**

Opening words: *"§ 64. Digitale salgsregistreringssystemer skal opfylde følgende krav:"*

| # | Danish (verbatim, S-01) | What it obliges |
|---|---|---|
| **1** | *"Alle handlinger via salgsregistreringssystemer skal registreres i systemets elektroniske journal (logges). Transaktionsdata i den elektroniske journal skal signeres digitalt med et OCES-certifikat, som identificerer den erhvervsdrivende eller leverandøren af det digitale salgsregistreringssystem, så integriteten af data i den elektroniske journal kan verificeres i forbindelse med kontrol."* | All actions logged; transaction data signed with an **OCES certificate** identifying the trader **or the supplier**. |
| **2** | *"Den elektroniske journal skal indeholde de oplysninger, som også skal indeholdes på en forenklet faktura eller en kassebon til kunden, jf. § 66. For hver transaktion skal den elektroniske journal desuden indeholde: a) …cvr-nummer. b) Et fortløbende transaktionsnummer, som skal være unikt for den erhvervsdrivende (pr. cvr-nummer). c) Tidspunktet for købets start og afslutning/afbrydelse. d) Den anvendte betalingsmetode. e) Serienummeret på det digitale salgsregistreringssystem, som unikt identificerer salgsregistreringssystemet."* | Journal ⊇ receipt (§ 66), **plus** CVR, per-CVR consecutive transaction number, start + completion/interruption times, **payment method used**, **system serial number**. |
| **3** | *"…skal kunne producere en fil direkte fra den elektroniske journal i SAF-T format."* | SAF-T file produced **directly from the journal**. |
| **4** | *"Filen … skal kunne udlæses på almindeligt tilgængelige elektroniske medier eller på anden vis kunne overføres digitalt til myndighederne på forlangende."* | On-demand export to common media or digital transfer. |
| **5** | *"…skal kunne danne en rapport med dagens omsætning der, efter registrering i den elektroniske journal, nulstiller salgstællerne m.v. (en Z-rapport)."* | **Z-report**, and its generation is itself journalled before counters reset. |
| **6** | *"…skal kunne danne en rapport med omsætning indtil dannelse uden nulstilling af salgstællere m.v. (en X-rapport)."* | **X-report** (no reset). |
| **7** | *"Digitale betalingsmidler som betalingskort, mobilbetaling m.v. skal være koblet til salgsregistreringssystemet på en sådan måde, at betaling med digitale betalingsmidler automatisk registreres … som en del af den elektroniske journal."* | Digital payments **auto-registered** into the journal. |
| **8** | *"…skal kunne registrere særskilte totaler for de anvendte betalingsmidler, dvs. totaler for henholdsvis kontantbetaling, betaling med kort og mobilbetaling m.v."* | **Separate totals per tender type.** |
| **9** | *"Der skal være indbygget ur og dato, der er justeret i forhold til dansk normaltid. Alle justeringer af tidsangivelse i systemet skal registreres i den elektroniske journal."* | Clock on Danish normal time; **every clock adjustment is a journal entry**. |
| **10** | *"Der skal være tilknyttet en printerfunktion … jf. § 66, hvis den erhvervsdrivende ikke kan sende kassebonen digitalt til et system, som kunden på forhånd har accepteret."* | Printer function unless pre-accepted digital receipt delivery exists. |
| **11** | *"Der skal kunne udskrives en kassebon på forlangende, hvorpå der klart skelnes mellem positive og negative beløb."* | Receipt on demand, **positive vs negative amounts clearly distinguished**. |
| **12** | *"Salgsregistreringssystemer, der er beregnet til at blive benyttet af flere sælgere, skal kunne registrere transaktioner og totaler separat for hver sælger, herunder salgets størrelse samt type betalingsmiddel."* | Multi-seller systems: **per-seller** transactions and totals. |
| **13** | *"Undervisning og lignende registreringer uden salg skal medføre kasseboner, der er tydeligt mærket med f.eks. »test ikke gyldig« eller »undervisning – ikke gyldig«, og sådanne kasseboner må ikke kunne forveksles med ordinære kasseboner."* | Training/test receipts clearly labelled and unmistakable. |
| **14** | *"Når en virksomhed modtager kontanter, jf. § 83, stk. 1, i lov om betalinger, skal salgsregistreringssystemet være udstyret med: a) En kasseskuffe … b) Mulighed for vekselkasse (opgørelse over mønt- og seddeltyper)."* | Cash drawer + float capability where cash is accepted. |
| **15** | *"Opbevares den elektroniske journal hos tredjemand, skal kravene i nr. 2-14 ligeledes opfyldes."* | **Third-party/cloud-hosted journals must still satisfy nr. 2–14.** |

**Stk. 2:** *"Det digitale salgsregistreringssystem må ikke indeholde funktioner, der gør det muligt
at tilføje, redigere eller slette oplysninger."*
**Stk. 3:** *"Det digitale salgsregistreringssystem må ikke kunne sammenkobles eller integreres med
software eller hardware, der gør det muligt at tilføje, redigere eller slette oplysninger i den
elektroniske journal."*

> **nr. 15 is the single most product-relevant line in the provision** and it was absent from item
> 1's contract. A multi-tenant cloud POS *is* the "tredjemand" case. It does not add new fields —
> it removes any argument that hosting the journal off-premises relaxes nr. 2–14.

---

## 3. §A journal rows reconciled against § 64 · *criterion 3*

Every existing `FIELD-CONTRACT.md` §A row, marked **confirmed** / **corrected** / **withdrawn**.

| ID | Verdict | Basis read | Note |
|---|---|---|---|
| **J-01** | ✅ **confirmed** — grade **A** | § 64 nr. 1 | *"Alle handlinger"* is verbatim. Item 1's reading was right. |
| **J-02** | ✅ **confirmed** — grade **A** | § 64 nr. 2, 1. pkt. | Journal ⊇ receipt (§ 66) confirmed verbatim, including "superset" framing. |
| **J-03** | ✅ **confirmed** — grade **A** | § 64 nr. 2 litra a | |
| **J-04** | ✅ **confirmed**, grade **A/B → A**; **scope corrected** | § 64 nr. 2 litra b | Uniqueness is **per CVR**, not per (CVR, register). SAF-T `nr` adds "unique, sequential **within a journal**". See §9 D-04. |
| **J-05** | ✅ **confirmed**, grade **A/B → A** | § 64 nr. 2 litra c | *"købets start og afslutning/afbrydelse"* — two timestamps, discontinuation included. Exactly as item 1 had it. |
| **J-06** | ⚠️ **corrected**, grade **B → A** | § 64 nr. 2 litra e | The statute mandates the serial number **of the sales-registration system**, uniquely identifying *the system*. Per-**register** identity comes from SAF-T `registerID` (S-05 §4.3) + FAQ S-14 Q9 (*"skelne mellem forskellige kasseapparater inden for samme system"*), not from § 64. Both obligations exist; they are **two different keys**. |
| **J-07** | ✅ **confirmed**, grade **B → A/B** | SAF-T `empID` **M** (S-05 §6.1); FAQ S-14 Q9 | Not in § 64. But `empID` is a **mandatory** SAF-T element *and* a mandatory signature input, and S-14 states *"det er et krav at kunne skelne mellem hvilke medarbejdere, der har forestået de forskellige transaktioner"*. Stronger than item 1 graded it. |
| **J-08** | ✅ **confirmed** — grade **A** | § 64 nr. 1 | |
| **J-09** | ✅ **confirmed**, grade **B** (unchanged) | S-08 §2.1 nr. 6 | *"the signature from previous receipt must be derived from the signature value from the last receipt for the same company in the same cash register."* Verbatim; chaining scope confirmed. |
| **J-10** | ✅ **confirmed**, grade **B → A/B** | S-08 §2.1 nr. 5; S-05 §1.5 | *"must be created and recorded in the electronic journal when finalizing the transaction. Not by batch processing."* |
| **J-11** | ✅ **confirmed**, grade **B → A/B** | S-08 §2.3 | *"all transactions that are exported to …/cashtransaction must be given a signature … therefore always be included in the signature trail."* |
| **J-12** | ⚠️ **corrected** — the **eIDAS alternative is withdrawn** | § 64 nr. 1; S-08 §1.5.2 | The provision names **OCES only**; no eIDAS-equivalence clause exists in it. S-08 narrows further: the certificate must be **OCES3**, specifically a **VOCES / organisationscertifikat**; OCES2 was invalidated 31/10/2023. **Schema-affecting for the signing port's driver contract.** |
| **J-13** | ✅ **confirmed**, grade **B → A/B**; **now pinnable** | S-08 §2.4 | RSA-SHA512-3072 confirmed. `⚠️ pin at U3` is **discharged** — see §6. |
| **J-14** | ✅ **confirmed** — grade **A** | § 64 **stk. 2 + stk. 3** | Item 1 folded both into one row. They are two distinct prohibitions: *no such function in the system* (stk. 2) and *not connectable to software/hardware that enables it* (stk. 3). Kept as one row, both sentences now cited. |
| **J-15** | ✅ **confirmed**, grade **A/B → A** | § 64 nr. 7 | |
| **J-16** | ✅ **confirmed**, grade **B** (unchanged) | FAQ S-13 Q7 | *"såfremt at systemet lagrer data af frivillig karakter, skal den elektroniske journal også indeholde disse data."* Item 1's row was right and is now sourced. |
| **J-17** | ✅ **confirmed**, grade **B → A** | § 64 nr. 13; SAF-T `trainingID` **M** | Statutory *and* a mandatory SAF-T flag. |

**Nothing in §A was withdrawn outright.** One clause (J-12's eIDAS alternative) is withdrawn; two
rows (J-04, J-06) had their **scope** corrected.

### 3.1 Obligations § 64 imposes that §A missed — **ten new rows** · *criterion 3, second half*

| New ID | Obligation | Source | Conf. | Schema-affecting? |
|---|---|---|---|---|
| **J-18** | The journal records **the payment method used** (`den anvendte betalingsmetode`) per transaction — distinct from J-15's *automatic capture of digital payments*. This is a required per-transaction datum in its own right. | § 64 nr. 2 litra d | **A** | ✅ **yes — a column** |
| **J-19** | The system produces a **Z-report** (day's turnover) whose generation is **registered in the electronic journal** before sales counters reset. | § 64 nr. 5 | **A** | ✅ yes — a journalled event type |
| **J-20** | The system produces an **X-report** (turnover to date, no reset). | § 64 nr. 6 | **A** | ✅ yes — a journalled event type |
| **J-21** | The system records **separate totals per tender type** (cash / card / mobile). | § 64 nr. 8 | **A** | ✅ yes — reporting over the tender model |
| **J-22** | Built-in **clock on Danish normal time**, and **every adjustment of the system's time is itself registered in the electronic journal**. | § 64 nr. 9 | **A** | ✅ **yes — a journalled event type**, and a constraint on clock handling |
| **J-23** | A **printer function** is attached for receipts per § 66, unless the customer has pre-accepted digital delivery. | § 64 nr. 10 | **A** | No (capability) |
| **J-24** | A receipt is printable **on demand**, with **positive and negative amounts clearly distinguished**. | § 64 nr. 11 | **A** | Partly — constrains receipt rendering; interacts with C-04 |
| **J-25** | Where the system is **intended for multiple sellers**, transactions **and totals** are recorded **separately per seller**, including sale size and tender type. | § 64 nr. 12 | **A** | ✅ yes — reinforces J-07 and adds per-seller totals |
| **J-26** | Where cash is accepted: **cash drawer** and **float/vekselkasse** capability (coin/note type breakdown). | § 64 nr. 14 | **A** | Partly — a float record; SAF-T has `reportEmpOpeningChangeFloat` |
| **J-27** | **If the electronic journal is held by a third party, nr. 2–14 apply unchanged.** | § 64 nr. 15 | **A** | No new column — but it **binds the cloud deployment model** and forecloses "hosted ⇒ relaxed". |

> **Ten missed obligations out of a 17-row contract.** This is the concrete answer to `SPEC.md` §5's
> "risk — the pass is skipped as *just re-reading*". Freezing on item 1's §A would have shipped an
> event log with no tender-method field, no report events, and no clock-adjustment event.

---

## 4. U3 closed — SAF-T element list at a pinned version · *criterion 4*

### 4.1 The version pin — and why it is **not** v1.3.0

`SPEC.md` criterion 4 said *"v1.3.0 unless the pass justifies otherwise."* **The pass justifies
otherwise.** Skattestyrelsen's live supplier page (S-15, read 2026-08-22) links these as current:

| Artifact | **Pin** | Item 1 assumed | Status |
|---|---|---|---|
| Technical description, Danish SAF-T for Cash Register data | **v1.5.3** | v1.3.0 | v1.3.0 is **three minor versions stale**; v1.4.0, v1.4.1, v1.5.0, v1.5.1, v1.5.2, v1.5.3 all exist |
| Guideline for implementing digital signature | **v1.5.2** | v1.5.1 | v1.5.1 superseded |
| Code list | **v1.3.0** | v1.3.0 | ✅ current — no newer code list is published |
| Dansk SAF-T datamodel | v1.4.0 | — | supporting |

**The reassuring half of that finding:** the `cashtransaction` element set is **byte-for-byte
identical in scope between v1.3.0 and v1.5.3** — same 33 child elements, same mandatory markers on
every load-bearing one, and §1.5's signature-scope wording is unchanged. The signature guideline's
canonical field order is likewise identical in v1.5.1 and v1.5.2. **So no confirmation in this
document changes because of the version correction** — but item 2b must cite **v1.5.3 / v1.5.2 /
code list v1.3.0**, and `E-07`'s version-tracking obligation now has real numbers to track.

### 4.2 `cashtransaction` element list — v1.5.3 §6.1 · **E-09 RESOLVED**

Parent: `auditfile/company/location/cashregister/`. Repetitions `1..U`.
**M** = mandatory · **(M)** = mandatory if applicable · **O** = optional.

| Element | Type | Req | Rep | Meaning (as published) |
|---|---|---|---|---|
| `nr` | IdentificationString36 | **M** | 1..1 | Transaction number; **unique, sequential within a journal**; same as the number on the issued receipt |
| `transID` | IdentificationString36 | **M** | 1..1 | Other unique internal sequential ID; may equal `nr` |
| `transType` | IdentificationString36 | **M** | 1..1 | Transaction type; description **MUST** be declared in `Basics` (basicType 11) |
| `transAmntIn` | Amount2decimals | **M** | 1..1 | Amount incl. VAT — `"0.00"` when none; **may not be empty or omitted** |
| `transAmntEx` | Amount2decimals | **M** | 1..1 | Amount excl. VAT — same rule |
| `amntTp` | Debitcredittype | **M** | 1..1 | `D`/`C`. **Revenue increase (sale) = `C`; revenue decrease (return) = `D`** |
| `empID` | IdentificationString36 | **M** | 1..1 | Employee who performed the transaction (→ `employee.empID`, §3.15) |
| `custSupID` | IdentificationString36 | O | 0..1 | Customer/supplier reference |
| `periodNumber` | Nonnegativeinteger3 | O | 0..1 | |
| `transDate` | xsd:date | **M** | 1..1 | |
| `transTime` | xsd:time | **M** | 1..1 | |
| `bookDate` / `bookTime` | xsd:date / xsd:time | O | 0..1 | Booking (e.g. restaurant table) |
| `invoiceID` | IdentificationString36 | O | 0..1 | For credit sales / delivery receipts |
| `refID` | String9999 | O | 0..1 | **System-specific identifying reference** — the doc's examples are *"Bord 17"*, a table or booking reference. **Not a correction pointer** (see §5) |
| `desc` | String9999 | O | 0..1 | Further description |
| `ctLine` | structure | **M** | 1..U | Transaction lines (§6.2) |
| `vat` | structure | O | 0..U | |
| `savings` / `discount` / `raise` | structure | O | 0..U | |
| `rounding` | structure | O | 0..1 | |
| `payment` | structure | **M** | 1..U | **Payment(s) for this transaction** — the SAF-T carrier for J-18 |
| `signature` | String999 | **M** | 1..1 | **The digital RSA signature of the cashtransaction** |
| `keyVersion` | String50 | **M** | 1..1 | Key version from the **OCES3** certificate |
| `certificateData` | String | **M** | 1..1 | The OCES certificate **without private key**, PEM X.509, `-----BEGIN/END CERTIFICATE-----` included |
| `receiptNum` | Nonnegativeinteger3 | O | 0..1 | Receipts issued |
| `receiptCopyNum` | Nonnegativeinteger3 | O | 0..1 | Copy receipts |
| `receiptProformaNum` | Nonnegativeinteger3 | O | 0..1 | Pro-forma receipts |
| `receiptDeliveryNum` | Nonnegativeinteger3 | O | 0..1 | Delivery receipts |
| `voidTransaction` | Flag | **M** | 1..1 | **Whether the transaction has been cancelled** — boolean `true`/`false` |
| `trainingID` | Flag | **M** | 1..1 | **Whether this is a training transaction** — boolean `true`/`false` |

`ctLine` (§6.2) mandatory children: `nr`, `lineID` (unique sequential **within a transaction**),
`lineType` (**M**, → `Basics` basicType 5), `lineAmntIn`, `lineAmntEx`, `amntTp`; `artID` and `Qnt`
are **(M)** when the transaction relates to articles. `empID` is **optional** at line level.

**Export hierarchy confirmed:** `auditfile → company → location → cashregister → cashtransaction`.
**E-04's location/store dimension is real** and independently reconfirms `PROJECT.md` **C5**.

**File-naming standard (S-05 §1.5), previously unrecorded:**
`Name_ID_Date_Filenumber` → `SAF-T Cash Register_99999999_20200515234556_1_5.xml`.

### 4.3 Code lists — the enumerations item 2b maps onto (code list **v1.3.0**)

`basicType` groups (16 total). Four carry predefined second-level codes: **10** raise, **11**
transaction, **12** payment, **13** event. *"Data should be translated when possible to one of the
predefined. If no predefined is suitable, please use the 'other' types."*

- **Transaction codes (11):** `11001` Cash sale · `11002` Credit sale · `11003` Purchase ·
  `11004` Payment · `11005` Receiving payment · **`11006` Return payment** · `11007` Cash
  declaration · `11008` Cash difference · **`11009` Correction** *(Korrigere kvittering/kassebon)* ·
  `11010` Out Payment · `11011` In Payment · `11012` Trade-in/exchange · **`11013` Return products**
  · `11014` Inventory/stock · `11015` Cash and credit sale · **`11016` Cash sale and return** ·
  **`11017` Credit sale and return** · `11999` Other.
- **Payment codes (12):** `12001` Cash · `12002` Debit card (Dankort) · `12003` Credit card ·
  `12004` Bank account · `12005` Gift token · `12006` Customer card · `12007` Loyalty/stamps ·
  `12008` Bottle deposit *(pant)* · `12009` Check · `12010` Credit note · **`12011` Mobile phone
  apps / MobilePay** · `12999` Other. **This is J-18's value domain.**
- **Event codes (13):** POS start/shutdown, employee log in/out, open/close cash drawer, POS update,
  **X report**, **Z report**, suspend/resume transaction, sales/return/copy/pro-forma/delivery/
  training receipts, cash withdrawal, journal export to external storage, price change, price
  look-up, training mode on/off, memory full, emergency mode on/off, **`13028` Void receipt**,
  `13999` Other. **This is the value domain for J-19, J-20 and J-22's journalled events.**
- **Standard VAT codes:** `1` = 25 % · `0` = 0 %.

> ⚠️ **One extraction caveat, stated rather than hidden.** In the code-list PDF, section 2.5's
> `PredefinedBasicID` column is typographically misaligned with its description column for the
> block `13003`–`13025`; the **set** of event codes above is reliable, but the **exact numeric ID
> for individual mid-range event codes is not** from this reading. `13001`, `13002` and `13028` are
> unambiguous. Item 2b must re-read §2.5 against the XSD in `saf-t.zip` before hard-coding mid-range
> event IDs. Cost: minutes. Tracked as **new unknown U10** (§10).

---

## 5. U4 closed — the correction question, answered unambiguously · *criterion 5*

`SPEC.md` criterion 5 asks two things and demands no ambiguity, because **this decides a column**.

### 5.1 Is there a mandated transaction-type code for void/return/correction? — **YES, required**

Three independent mandatory mechanisms, not one:

1. **`transType`** is **M** on every `cashtransaction`, and its description *"MUST be declared in the
   'Basics' table (basicType 11)"*. The predefined domain contains **`11009` Correction**,
   **`11013` Return products**, **`11006` Return payment**, **`11016`/`11017`** sale-and-return.
2. **`amntTp`** is **M**, with the published rule *"An increase in revenue (such as sales) is to be
   marked as `C`, while a decrease in revenue (such as returns) is to be marked as `D`."*
3. **`voidTransaction`** is a **mandatory boolean** on every `cashtransaction`.

At line level, **`lineType`** is **M** (basicType 5), whose own example enumerates *"Sale,
correction, returns, booking, deposit, gift certificate, etc."*

### 5.2 Must a correction reference the original transaction number? — **NO, not required**

**Searched exhaustively and found absent.** Neither `cashtransaction` (§6.1) nor `ctLine` (§6.2)
contains any element referencing a prior transaction — **in v1.3.0 or in current v1.5.3**. The
element sets were compared across both versions; no `origTransID`, `refTransID`, `correctedNr` or
equivalent has ever existed. The one candidate, **`refID`**, is defined as *"Description on how this
transaction can be identified, a system specific reference … can also be the table number in a
restaurant, or other booking reference"* — a booking/identification hint, **not** a correction
pointer.

> ### C-05 resolves to:
> - **Transaction-type code for void/return/correction — REQUIRED.** (`transType` + `amntTp` +
>   `voidTransaction`, all mandatory.)
> - **Explicit reference to the original transaction number — NOT REQUIRED** by Danish SAF-T at
>   any published version through v1.5.3.
>
> **C-05 no longer blocks the freeze.**

**What this does *not* say.** Not-required is not not-advisable. § 64 nr. 11 requires a receipt that
*clearly distinguishes positive from negative amounts*, and C-04's full-cancellation-vs-partial-
refund VAT distinction still has to be derivable. Item 2b may carry an original-transaction
reference **as a product decision**; what it may no longer do is call it a statutory obligation, or
treat its absence as a compliance gap. **That call belongs to 2b's spec gate, and this pass
deliberately does not make it** (`SPEC.md` §5, "risk — scope creep into design").

---

## 6. Signature mechanics, to implementable depth · *criterion 6*

Everything below is from **S-08 (guideline v1.5.2)**, cross-checked against **S-09 (v1.5.1)** and
**S-05 §1.5** — the three agree.

| Question (criterion 6) | Answer |
|---|---|
| **Algorithm** | **RSA-SHA512-3072.** Padding: **PKCS#1 v1.5 recommended** (*"has proven to work more consistently"*); **PSS accepted**. |
| **Exactly which bytes are covered** | The 11 fields of "Table 1: Mandatory transaction data", in the published order, joined by `;`. Formally: `previous_signature;nr;transID;transType;transDate;transTime;empID;transAmntIn;transAmntEx;registerID;companyIdent` — this exact string appears in S-08 §4.2. Equivalent to S-05 §1.5's *"all data reported in the element cashtransaction … in addition to the company's CVR number"*. |
| **Canonical form** | UTF-8. Separator `;`. Amounts: **exactly two decimals, `.` as decimal separator, no thousand separators, no leading/trailing spaces**. `transDate` `YYYY-MM-DD`; `transTime` `hh:mm:ss`; if timezone offsets are used they must appear **identically** in the signature and in the SAF-T file. `companyIdent` = the 8-digit CVR, String100, no surrounding spaces. **Every signed value must be byte-identical to the value exported to the SAF-T XML** — S-08 §4.2 names this as the most common implementation failure. |
| **How the previous signature is incorporated** | As the **first field** of the string, carrying the **Base-64 signature value of the previous receipt** — scoped to *"the last receipt for **the same company in the same cash register**"* (S-08 §2.1 nr. 6). |
| **How the first transaction seeds the chain** | *"When the previous receipt does not have a signature, for example after a fresh install, the signature value must be set to **'0' – number zero**."* (S-08 §2.1 nr. 7.) Literally the one-character string `0`. |
| **Encoding of the stored signature** | Base-64 of the raw signature bytes → SAF-T `signature` (String999). Key version in `keyVersion`; the OCES3 certificate **without private key**, PEM X.509 with BEGIN/END markers, in `certificateData`. All three **mandatory**, at `company/location/cashregister/cashtransaction`. |
| **When** | At **finalisation of each transaction**, never batched (S-08 §2.1 nr. 5; § 64 nr. 1). |
| **Ordering in the export** | Transactions exported in chain order under `Company → Location → CashRegister` so the trail can be verified (S-08 §2.2). Confirms **X-03**: finalisation within one register is inherently serialised. |

**Authority's reference implementation** (S-08 §2.4.7) — the interop contract in practice:

```python
message_to_sign = '0;123456789;11334455;CASHSAL;2023-10-21;04:22:29;1003;1250.00;1000.00;123.45678-A;123456789'
message_to_sign_sha512 = hashlib.sha512(bytes(message_to_sign, 'utf-8')).digest()
signature = private_key.sign(message_to_sign_sha512, padding.PKCS1v15(), hashes.SHA512())
```

> ### ⚠️ Two implementation traps in the authority's own guideline — carry both into 2b
>
> **1. The reference code hashes twice, and you must match it.** `hashlib.sha512(...).digest()`
> produces the digest, and `private_key.sign(digest, …, hashes.SHA512())` hashes that digest
> *again*. The value actually signed is **SHA-512(SHA-512(message))**, not SHA-512(message). A
> textbook-correct `sign(message, …, SHA512())` produces a signature Skattestyrelsen **cannot
> verify**. The verification snippet in §2.4.6 is symmetric, so the scheme is self-consistent — but
> only if the double hash is reproduced. **This is the highest-risk detail in D1**, and it is
> invisible unless you read the code sample.
>
> **2. The C example contradicts the Python example.** S-08 §2.4.8 updates the hash context with the
> previous signature and then the plaintext — i.e. **no `;` between the previous signature and the
> rest**, unlike §2.4.6 and §4.2. Trust the **Python example and the §4.2 format string**; they
> agree with each other and with the worked example. Treat the C snippet as erroneous.
>
> **Mitigation, and it is cheap:** Skattestyrelsen publishes a **signature validation script** and a
> sample `saf-t.zip` (S-15), and names not using it as *"classic pitfall 4.1"*. Item 2b's
> signing-port spike must validate the dev-key signer against that script before anything depends
> on it.

**Certificate reality check for D1** (bonus finding; bears on U6/item 9, not decided here):
S-08 §3.2 — *"It is however permitted for the business owner to use the system supplier's certified
keypair for the signing process."* FAQ S-13 — *"der skal kun anvendes enten leverandørens eller den
erhvervsdrivendes certifikat og ikke begge"* (**either** the supplier's **or** the trader's
certificate, **never both**), with the trader's own certificate *recommended* for offline solutions
not connected to the supplier by cloud. **A single supplier VOCES certificate covering many cafés is
permissible.** This materially de-risks D1 and narrows U6 — the custody design remains item 9's.

---

## 7. Retention wording — **T-03 could not be confirmed, and is withdrawn** · *criterion 7*

Criterion 7 asked for the *"printable in clear text without processing, calculation or adjustment"*
requirement to be **quoted from its source**, because **decision D3 rests on it**. It cannot be.

**What was searched.** The full text of **LOV nr 700 af 24/05/2022 (lov om bogføring)** — the
bookkeeping act in force — was extracted and searched for `klar skrift`, `bearbejdning`,
`beregning` and `tilpasning`. **Zero matches.** Den juridiske vejledning **A.B.3.1.3** (S-16,
version 3.17, in force from 31/07/2026) was read in full; it does not contain the phrase either.

**What the sources *do* say:**

| Row | Verdict | Actual text |
|---|---|---|
| **T-01** | ✅ **confirmed — grade B → A** | Bogføringsloven **§ 12**: *"Virksomheder skal på betryggende vis opbevare regnskabsmateriale, jf. § 4, i 5 år fra udgangen af det regnskabsår, materialet vedrører."* A.B.3.1.3 restates it. |
| **T-02** | ⚠️ **corrected — grade B → A, wording replaced** | The statutory duty is **§ 13**: *"Virksomheder skal sikre, at regnskabsmaterialet ikke ødelægges, bortskaffes eller forvanskes, ligesom det skal sikres mod fejl og misbrug."* Item 1's phrase *"independent and unambiguous retrieval throughout the whole period"* **is not statutory language** and is withdrawn. **§ 15 nr. 1–2** adds the real system duties: secure retention of registrations and vouchers for 5 years, recognised IT-security standards **including user and access management**, and **automatic backup**. |
| **T-03** | ❌ **WITHDRAWN as a current-law citation** | No such wording in LOV 700/2022 or A.B.3.1.3. It appears to descend from the **repealed** bookkeeping act; this pass could not verify that provenance (retsinformation's `documentsearch` endpoint ignores its `q` parameter, so full-text search was unavailable, and the repealed consolidation was not located by ELI). Stated as unverified rather than guessed. |
| **T-04** | ✅ **confirmed — grade B/C → A** | Bogføringsloven **§ 15 nr. 1**: digital bookkeeping systems must support *"en betryggende opbevaring af registreringer og bilag i 5 år."* |
| **T-06 / U5** | ✅ **resolved — and the resolution is favourable** | Bogføringsloven **§ 12 stk. 2**: *"Opbevaringsperioden i stk. 1 gælder ikke for detailhandelsvirksomheders kassestrimler og tilsvarende interne bilag."* A.B.3.1.3 notes tax legislation separately requires retail businesses to keep kassestrimler **at least 1 year** (→ A.B.3.1.4). **The electronic journal is not a kassestrimmel** — § 64 makes it the system of record, and § 12 stk. 2 exempts only the strip and equivalent *internal* vouchers. **5 years stands**, and item 1's "default to 5 years" is now a finding rather than a precaution. |

### 7.1 What this does to decision D3

**D3 (persist the rendered receipt) loses its stated justification but survives on a better one.**
`SPEC.md` §4 grounds D3 solely in T-03. With T-03 withdrawn, D3 must be re-based, and there is a
sound basis available:

- **Bogføringsloven § 22** (via A.B.3.1.3): businesses must make accounting material available to a
  public authority **within a set deadline, regardless of how and where it is stored**, and the
  authority *"kan efter § 22, stk. 1, nr. 2, forlange, at regnskabsmaterialet udleveres i et
  anerkendt filformat."*
- **§ 64 nr. 10–11** — a compliant receipt must be printable **on demand**, with positive and
  negative amounts clearly distinguished.
- **`PROJECT.md` C7 / R-10** — a historical receipt must be re-derivable exactly as issued.
- **D3's own cost argument** is untouched: storage plus a rendering-determinism test, with an
  asymmetric failure mode.

> **This is a rationale change, not a decision reversal.** D3's conclusion still looks right; the
> sentence justifying it in `SPEC.md` §4 is wrong and must not be carried into 2b unamended.
> **Flagged for ratification at item 2b's spec gate**, per `SPEC.md` §4 ("ratifiable — not settled").

---

## 8. `FIELD-CONTRACT.md` revision · *criterion 8*

Revised **in place** at `.planning/danish-compliance-research/FIELD-CONTRACT.md` — not superseded,
not copied to a new path. Changes applied:

1. **§0 global caveat lifted.** The *"no source was opened directly"* block is replaced by a
   confirmation banner pointing at this file, with per-row grades now meaning what they say.
2. **Legal-basis headers corrected** to **BEK nr 1435 af 29/11/2023** throughout.
3. **Every §A row re-graded** per §3 above; **J-04, J-06, J-12** corrected in place.
4. **Ten new rows J-18 … J-27** added to §A.
5. **C-05 resolved** — the ❌ blocks marker cleared, the answer recorded.
6. **E-09 resolved**; **E-07** given the real pins (tech desc **v1.5.3**, signature guideline
   **v1.5.2**, code list **v1.3.0**).
7. **§E rewritten** — T-01/T-02/T-04 re-graded, **T-03 struck through and marked withdrawn**,
   T-06/U5 resolved.
8. **§G checklist ticked** with the two remaining items explained.
9. **Provenance** section updated to point at this document for every regraded row.

---

## 9. Delta report — where confirmed sources differ from item 1 · *criterion 9*

**The delta is not empty.** Eleven differences; **five are schema-affecting.**

| # | Item 1 said | Source actually says | Schema-affecting? |
|---|---|---|---|
| **D-01** | Momsbekendtgørelsen = `eli/lta/2015/808`; § 64 = system requirements | BEK 808/2015 § 64 is about **foreign special schemes**. The provision is § 64 of **BEK nr 1435 af 29/11/2023** | ⚠️ **Not directly** — but it invalidated the citation every §A row rested on, and made item 1's §64 reading unverifiable until now |
| **D-02** | §A holds the journal obligations (17 rows) | § 64 imposes **ten further obligations** (J-18…J-27) | ✅ **YES — at least 3 columns/event types** (payment method, X/Z report events, clock-adjustment events) |
| **D-03** | Pin SAF-T **v1.3.0** | Current is **v1.5.3**; signature guideline **v1.5.2** | ⚠️ **No** — `cashtransaction` is unchanged across the range, verified element by element. Citation-only |
| **D-04** | J-04: consecutive number unique **per business (per CVR)**; X-02: number **and** chain scoped per **(CVR, cash register)** | § 64 nr. 2 litra b scopes the **number** to **CVR only**. S-08 §2.1 nr. 6 scopes the **chain** to **(company, cash register)**. SAF-T adds `nr` unique **within a journal** | ✅ **YES** — two different scopes were conflated. The number is per-CVR; the chain is per-register. A per-register-only number would breach § 64 |
| **D-05** | J-12: OCES **or an eIDAS certificate at corresponding security level or higher** | § 64 nr. 1 names **OCES only**. S-08 §1.5.2 narrows to **OCES3 VOCES/organisationscertifikat**; OCES2 invalid since 31/10/2023 | ✅ **YES** — narrows D1's driver contract; removes a fallback item 1 believed existed |
| **D-06** | T-03: *"printable in clear text without processing, calculation or adjustment"* | **Not present** in LOV 700/2022 or A.B.3.1.3 | ✅ **YES — it is D3's sole stated basis** (§7.1) |
| **D-07** | T-02: retention permits *"independent and unambiguous retrieval"* | Statute says **not destroyed/disposed/distorted, secured against errors and misuse** (§ 13), plus IT-security, access control and **automatic backup** (§ 15) | ⚠️ Not a column — but it changes the **non-functional** contract |
| **D-08** | U5 open: journal might be 1-year `kassestrimmel` | § 12 stk. 2 exempts only **kassestrimler and equivalent internal vouchers**; the journal is the system of record. **5 years** | No — confirms the assumed default |
| **D-09** | J-06: register serial number is the register's unique identifier | § 64 nr. 2 litra e mandates the serial number **of the system**; per-register identity is SAF-T `registerID` | ⚠️ Mild — **two keys, not one** |
| **D-10** | J-07 (employee identity) graded **B** | SAF-T `empID` is **mandatory** *and* a signed field; FAQ S-14 calls it *"et krav"* | No — strengthens an existing row |
| **D-11** | U4 might mandate a correction→original reference | **No such element exists** at any published version | ✅ **YES — it un-decides a column.** The column is now optional design, not obligation |

**Deltas that vindicate item 1** (worth stating, since criterion 9 cuts both ways): the headline
finding — **signature + chaining is mandated, append-only alone is not tamper-evidence (X-01)** — is
**confirmed verbatim** at the highest grade. So are J-01, J-02, J-03, J-05, J-15 and the
correction-by-reversing-entry principle. Item 1's *shape* held; its *citations, completeness and
version pins* did not.

---

## 10. Remaining unknowns · *criterion 10*

**Carried, unchanged, non-blocking** (per `SPEC.md` §3): **U2** (branchekoder/turnover trigger),
**U6** (certificate custody → item 9, now **narrowed** by §6's finding), **U7** (offline chaining),
**U8** (§ 55 d integration duty). **U5 is now closed** (§7). **U9 is now closed** (§2.1).

**New unknowns surfaced by reading:**

| ID | Unknown | Cost to close | Blocks 2b? |
|---|---|---|---|
| **U10** | Exact numeric `PredefinedBasicID` values for mid-range **event codes `13003`–`13025`** — the code-list PDF's column alignment is unreliable there (§4.3) | Minutes: read §2.5 against the XSD in `saf-t.zip` (S-15) | **No** — the event *set* is known; only the integer literals are unconfirmed. Blocks the SAF-T mapping table's event rows, not the schema |
| **U11** | Whether Skattestyrelsen's **signature validation script** accepts the double-hash construction as read (§6, trap 1) | One spike: sign a known vector, run the script | **No for columns — YES for D1's spike.** This is the D1 acceptance test |
| **U12** | What changed in the technical description **between v1.3.0 and v1.5.3** outside `cashtransaction` (`event`/`eventReport`/`cashregister` were not diffed element-by-element) | One focused diff pass | **No** — `cashtransaction` was diffed and is unchanged; the event structures matter for D2's mapping table, not the event-log freeze |
| **U13** | Provenance of the T-03 wording (which repealed provision, if any, carried it) | Locate the repealed bookkeeping act | **No** — D3 is re-based on § 22 regardless (§7.1) |

**Environmental, carried forward:** the `Default` **cloud** environment's network access is still
**unverified**; this pass succeeded only because it ran locally. Item 9 reads the same sources and
will hit the original wall if it runs in the cloud without the `SPEC.md` §6 change.

---

## 11. Verdict on item 2b · *criterion 11*

> ### ✅ **The event contract may freeze on these confirmations** — with four conditions.
>
> All four blockers are closed. **U0**: sources opened directly, individually recorded, one
> irrelevant source named as unread. **U1**: § 64 enumerated item-by-item from the provision's own
> text; the 15 requirements are real. **U3 / E-09**: the `cashtransaction` element list is recorded
> at a justified pin, with mandatory/optional markers. **U4 / C-05**: answered unambiguously in both
> halves. No remaining unknown blocks the schema.

**The four conditions, all cheap and all inside 2b:**

1. **Build to the corrected §A — all 27 rows, not 17.** J-18 (payment method), J-19/J-20 (X/Z report
   events) and J-22 (clock-adjustment events) are the three that touch the schema. Freezing on the
   17-row contract would produce exactly the migration R1 exists to prevent.
2. **Honour D-04's two scopes.** Consecutive transaction number **per CVR**; signature chain **per
   (company, cash register)**. They are different keys and must not be collapsed.
3. **D1's dev-key signer is not done until it validates against Skattestyrelsen's script** (U11),
   reproducing the double-hash construction and the exact `;`-joined canonical form. The signing
   port's driver contract targets **OCES3 VOCES**, not "OCES or eIDAS-equivalent" (D-05).
4. **Re-base D3's rationale on bogføringsloven § 22 + § 64 nr. 10–11** before it is carried into 2b's
   spec (§7.1). The decision stands; the justification in `SPEC.md` §4 does not.

**What this verdict does not authorise.** It does not settle whether the event log carries an
original-transaction reference (§5.2 — now a product call), it does not decide table shape, types or
module boundaries, and it does not ratify D1–D3 — those remain item 2b's spec gate, per `SPEC.md` §4.

---

## 12. Scope compliance · *criterion 12*

**No code was written.** No schema, no migration, no stub, no package scaffolding, no test. The pass
stayed read-only with respect to production files. Two planning artifacts were written or amended,
both mandated by `SPEC.md`: **this file** (new) and **`FIELD-CONTRACT.md`** (revised in place).
Source documents were downloaded to the session scratchpad, outside the repository.

**Out-of-scope temptations declined**, for the record: §5.2 resolved *whether an obligation exists*
and explicitly refused to decide the column; §4.2 records SAF-T elements as obligations without
proposing tables or types; §7.1 corrects D3's rationale without reopening D3.

---

## 13. Exit gate

- [x] **U0 closed** — every §12 source recorded with URL, date read, and retrieval method; unread sources named individually with reasons (§1)
- [x] **U1 closed** — § 64 enumerated item-by-item from the provision's own text; the "15 requirements" shown to exist (§2)
- [x] **Every §A row reconciled** — confirmed / corrected / withdrawn, plus ten missing obligations added (§3)
- [x] **U3 closed** — SAF-T element list at a justified pin; **E-09 resolved** (§4)
- [x] **U4 closed** — **C-05 resolved** in both halves, unambiguously (§5)
- [x] **Signature mechanics** to implementable depth, incl. byte scope, canonical form, chaining, chain seed, encoding (§6)
- [x] **Retention** — T-01 quoted verbatim; **T-03 shown not to exist** and withdrawn, with D3 re-based (§7)
- [x] **`FIELD-CONTRACT.md` revised in place**; §0 caveat lifted; §G ticked (§8)
- [x] **Delta report** — eleven deltas, five schema-affecting; non-empty and explicit (§9)
- [x] **Remaining unknowns** listed with cost and blocking status; four new ones recorded (§10)
- [x] **Verdict on item 2b written** (§11)
- [x] **No code** (§12)
- [x] **Human reviewed and approved — 2026-08-27.** Item 2a's exit gate is passed; item 2b's schema freeze is unblocked.

**What approval will bind.** That the four blockers are closed, that §3's corrected 27-row §A is the
contract item 2b is checked against, and that item 2b may open. **D1–D3 remain the agent team's
calls, ratifiable at 2b's spec gate** — with the explicit note that **D3's stated rationale is
withdrawn and re-based** (§7.1), and **D1's driver contract is narrowed to OCES3 VOCES** (D-05).

**What it will not bind.** Approval is not a compliance ruling. This is engineering input with
citations, per item 1's SPEC §3.
