# RESEARCH — Danish compliance research spike

**Level 2 · Roadmap item 1 · Retires R1 (partially — see §11).** Phase 2 of 3.
**Written:** 2026-08-18 · **Status:** ⏳ awaiting human review (this review *is* the exit gate)
**Input:** `.planning/danish-compliance-research/SPEC.md` (approved 2026-08-16)
**Sibling output:** `.planning/danish-compliance-research/FIELD-CONTRACT.md` (SPEC criterion 8)
**Next phase:** `/checkpoint` — there is no `/plan` or `/build` for item 1.

> **This is engineering input, not a compliance ruling** (SPEC §3). It tells item 2 what the event
> schema must be able to carry. It does not certify that anything we build is lawful.

---

## 0. Read this first — the confidence bar was not met, and why

SPEC §5 sets the bar: *primary sources cited with the date read*. **No primary text was read this
pass.** `WebFetch` is blocked for every domain by this environment's egress proxy, including all
three primary hosts:

```
retsinformation.dk   → EGRESS_BLOCKED
skat.dk              → EGRESS_BLOCKED
info.skat.dk         → (same host policy as skat.dk)
```

`WebSearch` still reaches those hosts and returns extracted content from them, so the findings
below are real and specific — but they are **extracts of primary-source pages, not paragraphs
read in context**. Every finding therefore carries a provenance grade:

| Grade | Meaning | Count |
|---|---|---|
| **P-read** | Primary text read verbatim, section located in context | **0** |
| **P-extract** | Content extracted by search from a named primary-source page; URL captured; text not read in context | most of §§1–7 |
| **S** | Secondary source (industry/advisory), never load-bearing on its own | flagged inline |

**What this costs.** Under SPEC criterion 9 a claim without a read primary source is an *unknown*.
Applying that literally would mark this whole document unknown, which would be true but useless.
So instead: the findings are presented at P-extract, the gap is stated once here, and it is carried
as **U-0**, the first unknown in §10 — the one that gates the verdict in §11.

**How to lift it:** allow `retsinformation.dk`, `skat.dk` and `info.skat.dk` in this environment's
network policy, then re-run `/research` in a fresh window. That pass is a verification pass over
this document, not a rediscovery — roughly an hour, not a day. It is the cheapest thing on this
roadmap and it is the difference between freezing a schema on a citation and freezing it on a
search result.

**Read the rest of this document as: "this is almost certainly what the rules say, and here is
exactly what it does to item 2."** That is genuinely enough to *shape* the schema. §11 says
whether it is enough to *freeze* it.

---

## 1. The sales-registration obligation, and what triggers it *(SPEC criterion 1)*

**The rule.** Danish VAT law lets the tax administration require a business to use a digital sales
registration system, and the VAT executive order sets what such a system must do.

| | |
|---|---|
| **Enabling statute** | **Momsloven § 55 c**, in force **1 July 2021** — empowers Skatteforvaltningen to order a business to use a digital sales registration system. `P-extract` |
| **The operative requirements** | **Momsbekendtgørelsen** (bekendtgørelse om merværdiafgift), the paragraph on digital sales registration systems — see the §-number caveat below. `P-extract` |
| **Sector mandate (the one that binds a café)** | From **1 January 2024**, businesses whose **main activity** falls in named sectors **and** whose turnover is **under DKK 10,000,000** must use a compliant digital sales registration system. `P-extract` |

**Named sectors include** cafés, pubs/bars, discotheques and similar; pizzerias, grill bars, ice
cream shops and similar; restaurants; kiosks/convenience stores and small grocers. **Our primary
user (PROJECT.md §2 — a Danish café or small restaurant) is squarely inside this.** `P-extract`

Two consequences that are easy to miss:

- **The threshold binds the small, not the large.** Turnover *under* DKK 10m triggers it. This is
  aimed at cash-intensive small business; our target user does not grow out of it by succeeding
  modestly.
- **Online orders are in scope.** Sales taken through the business's own website or a platform
  (Just Eat, Foodora are named) must be registered in the same system, the same way as counter
  sales. `P-extract` — *this reaches our roadmap: item 4's checkout is not the only entry point the
  journal must serve.*

> ⚠️ **§-number caveat.** SKAT's own pages cite the requirement as **momsbekendtgørelsen § 64** in
> some places and **§ 63** in others. Momsbekendtgørelsen has been re-issued and amended repeatedly
> (base **BEK nr 808 af 30/06/2015**; amended by **BEK nr 2246 af 30/11/2021** among others), and
> paragraph numbers move between consolidations. **The § number is an unknown (U-1); the substance
> is not.**

---

## 2. What the electronic journal must record *(SPEC criterion 2)*

The governing sentence — *"alle handlinger via salgsregistreringssystemer skal registreres i
systemets elektroniske journal"* — is broader than "every sale". **Every action**, explicitly
including opening and closing the cash drawer. `P-extract`

The journal's per-transaction content is defined **by reference**: it must hold the information
that goes on a simplified invoice or till receipt (§3 below), **plus** two things the receipt does
not carry. `P-extract`

### Per-transaction, in the journal

| # | Element | Note |
|---|---|---|
| J1 | Everything required on the receipt | The §3 list, in full — by reference |
| J2 | **CVR number** of the business | Required in the journal even where the receipt may show name *or* CVR |
| J3 | **Consecutive transaction number, unique per CVR** | Unbroken sequence; uniqueness scoped to the business, not the device |
| J4 | **Cash-register identity** | The system must distinguish between registers within one system |
| J5 | **Employee identity** | Must be possible to tell which employee performed each transaction |
| J6 | **Digital signature** over the transaction, chained | See §4 |

### Beyond transactions — actions that are also journal events

| # | Event | Note |
|---|---|---|
| J7 | Cash drawer **opened / closed** | Named explicitly. A no-sale drawer open is a journal event. |
| J8 | **Returns / credit notes** | SAF-T event `13013 "Return receipt"`; line code `11013 "Return products"` |
| J9 | **Training / test transactions** | Must be marked as such, and the printed receipt must say so (§3) |

> **Impact on item 2 — this is the biggest single finding for the schema.** Our event log was
> designed around *sales* (PROJECT.md §3, ARCHITECTURE.md sequence diagram). The obligation is
> around *actions*. A cash drawer opening with no sale attached still has to land in the log, with
> staff attribution and its place in the signature chain. **The event log is not a sale log with
> extras — it is a till-action log of which sales are one kind.** That is a naming and modelling
> decision item 2 should make deliberately, on day one, not discover in item 7.

**Also load-bearing:** J5 (employee identity) is required from the *first* compliant transaction.
Our roadmap puts **staff PIN & authority at item 5**, two items *after* the sellable slice at item 4
(ROADMAP.md Milestone 1). The schema must carry a staff reference from item 2 even though the UI to
populate it properly does not exist until item 5. **This does not reorder the roadmap — it puts a
required field in the item-2 contract with a stub-able source.** Flagged again in §8.

---

## 3. What a compliant receipt must show *(SPEC criterion 3)*

Kept deliberately separate from §2, per SPEC criterion 3. Danish law distinguishes a **full
invoice**, a **simplified invoice** (permitted up to **DKK 3,000**), and a **kassebon** (till
receipt). A café at the counter issues a kassebon. `P-extract` — Den juridiske vejledning
A.B.3.3.1.6.

### Simplified invoice — required content

| # | Element |
|---|---|
| R1 | **Issue date** (udstedelsesdato) |
| R2 | **Consecutive number** identifying the document |
| R3 | Supplier's **name and CVR/SE number** |
| R4 | **Quantity and nature** of goods / scope and nature of services |
| R5 | **Total turnover amount** |
| R6 | **The VAT amount payable** — or the information needed to compute it, which may be satisfied by stating that **VAT is 20% of the total inc. VAT** (equivalently 25% of the ex-VAT price) |

### Kassebon (till receipt) — the delta

A kassebon must carry **the same information as a simplified invoice, except**: `P-extract`

- **the consecutive number (R2) is not required** on the printed receipt, **and**
- **name *or* registration number** may be shown — not necessarily both (R3 relaxed).

> ⚠️ **Do not read the kassebon relaxations as schema relaxations.** R2 is dropped from the *paper*,
> but J3 (a consecutive number unique per CVR) is required *in the journal*, and the signature chain
> in §4 is keyed on receipt number. **The number must exist and be recorded whether or not it is
> printed.** Same for CVR: optional on paper, mandatory in the journal (J2). Two lists, two rules —
> which is exactly why SPEC criterion 3 insisted they be enumerated separately.

**Additionally required on the printed receipt:**

| # | Element |
|---|---|
| R7 | A **training/test receipt must be clearly marked** as not valid — e.g. *"Test – ikke gyldig"* / *"Træning – ikke gyldig"* `P-extract` |

**VAT presentation.** 25% standard rate; the 20%-of-gross formulation is an *allowed presentation*,
not a different rate. **PROJECT.md C7 already requires the tax rule to be recorded per line so a
receipt is re-derivable — that constraint is confirmed as necessary, not merely prudent**, because
a receipt must be reproducible exactly as issued years later (§7).

---

## 4. Tamper-evidence — what it actually requires *(SPEC criterion 4)*

**This is the finding that changes item 2's design, and it is the one to verify first.**

Three obligations, stacked: `P-extract`

1. **No mutation surface.** The sales registration system **may not have features** that allow
   information in the electronic journal to be added, edited or deleted.
2. **No mutation surface by adjacency.** It **may not be interconnected or integrated** with
   software or hardware that would make such adding, editing or deleting possible.
3. **Cryptographic proof, chained.** Transaction data in the journal must be **digitally signed with
   a Danish OCES certificate** identifying the business owner or the system supplier, so integrity
   can be verified at audit. The signature covers **the data of that receipt *plus the signature of
   the previous receipt*** for the same company in the same cash register. Signature algorithm per
   SKAT's guideline: **RSA-SHA512, 3072-bit, via OCES**. Receipts must be exported in the same order
   so the chain can be walked. `P-extract`

### Does PROJECT.md C3's append-only design satisfy this?

**Partially — and the gap is specific.** SPEC criterion 4 demands this be answered plainly:

| Obligation | Append-only event log alone | Verdict |
|---|---|---|
| No edit/delete of journal data | ✅ That is precisely what append-only gives us | **Satisfied in design** |
| Unbroken, per-CVR consecutive numbering | ⚠️ C3 forbids server autoincrement being load-bearing; client-generated IDs are *not* a consecutive sequence | **Additional mechanism needed** |
| Integrity provable to a third party | ❌ Append-only is a *convention we keep*, not evidence an auditor can verify | **Not satisfied** |
| Per-receipt signature chained to the previous | ❌ Nothing in C3 or ARCHITECTURE.md provides this | **Not satisfied — new work** |

**Plain answer: the append-only log is necessary but not sufficient.** It satisfies immutability;
it does not satisfy provable integrity. A hash/signature chain over the journal, with an OCES key,
is a **separate, mandatory mechanism** that item 2 must design the log to accommodate — every event
needs a slot for its signature and for the predecessor signature it chains to, and the chain has a
defined scope (**per company, per cash register**).

**Three consequences the plan must absorb:**

- **A signature chain is order-dependent; C3's offline-first design is not.** A client-generated,
  idempotent, replayable event that may arrive late fits badly with "sign over the previous
  receipt's signature in this register." These are in genuine tension. It is resolvable —
  per-register chains, sign at the register, never re-sign on replay — but **it is a design problem
  item 2 must solve deliberately, and it is exactly the class of thing PROJECT.md R2 called the
  whole bet.** This is the strongest argument in this document for not freezing the contract on
  unverified findings.
- **An OCES certificate is an operational dependency, not just a field.** Certificate acquisition,
  storage, renewal and — critically — **whose certificate** (ours as supplier, or the café's as
  operator) are real questions. The supplier-vs-operator split is explicitly **out of scope** for
  this spike (SPEC §3), which means **we now know the schema needs a signer identity we cannot yet
  attribute.** See U-4 and §10.
- **"May not be integrated with software that permits deletion" reaches our architecture.** A
  Postgres event table that any operator with database access can `DELETE FROM` deserves a hard look
  against obligation 2. This is a plan-phase question for item 2, not a research answer.

---

## 5. Corrections and voids *(SPEC criterion 5)*

**Corrections are reversing entries, never deletions** — consistent with §4's prohibition on
removing journal data. `P-extract`

| Case | Required handling |
|---|---|
| Goods returned | A **credit note** is issued to the customer and registered as a journal event — SAF-T `predefinedBasicID 13013 "Return receipt"`, with line code `11013 "Return products"` (previously sold goods returned) |
| Erroneous sale | Reversed by a new, oppositely-signed registration referencing the original — **the original registration remains in the journal** |
| Training / test | Registered and marked as such; the receipt must say it is not valid (R7) |

**What the record must retain:** both sides. The original transaction stays; the correction is its
own numbered, signed journal entry that points at what it reverses.

> **Impact on item 2.** This is a direct fit for the event-sourced core — a `Reversed` /
> `Refunded` event referencing a prior event id is the natural shape, and PROJECT.md §7 criterion 2
> already demands corrections be recoverable in sequence. **No tension here; the architecture was
> right.** The schema requirement is a *typed link from a correcting event to the event it
> corrects*, plus the correction's own place in the §4 signature chain.

⚠️ **Weakest section in this document.** The search that returned the return/credit-note codes was
clean, but a parallel search on Danish correction principles surfaced material from an unrelated
reporting regime (indberetning), which I have excluded rather than mixed in. The *shape* is
well-supported; **the detailed rules for voiding a line mid-sale, versus voiding a completed
receipt, are not established here.** See U-3.

---

## 6. Export format *(SPEC criterion 6)*

**Resolved to a named target — and it is mandated, not merely accepted.** `P-extract`

- The sales registration system must be able to **generate a file directly from the electronic
  journal in SAF-T format** (OECD Standard Audit File – Tax), and stored information must be
  deliverable digitally to Skatteforvaltningen at or immediately after a control visit.
- The Danish profile is **"Dansk SAF-T format til digital salgsregistrering" / "Danish SAF-T format
  for Cash Register data"** — a published XML schema with its own documentation, technical
  description and **code list** (VAT codes, `BasicType`/`PreDefinedBasicID` group codes used inside
  `cashtransaction` and `ctLine` elements). UTF-8 XML.
- Where information is held electronically, the tax administration may require it **in a recognised
  file format**, electronically or submitted digitally.

**Published versions seen (currency unresolved — see U-2):** documentation v1.2.1; technical
description v1.2.1 and v1.3.0; code list v1.2.1 (June 2023) and v1.3.0 (June 2024); digital-signature
guideline v1.3.0, v1.4.0 and **v1.5.1**.

> **Impact on the export port (ARCHITECTURE.md `EXP`).** The port was drawn for a *bookkeeper*
> export (ROADMAP item 7). **There are two consumers, not one:** the bookkeeper's export, and a
> statutory SAF-T Cash Register file for the tax authority. The second has a fixed schema we do not
> control, it names its own element and code vocabulary, and **its ordering is load-bearing** —
> receipts must export in signature-chain order (§4).
>
> **This is a genuine argument for shaping item 2's event fields to SAF-T's vocabulary from the
> start.** Not adopting SAF-T as the internal model — that would be over-reach, and SPEC §4 warns
> against exactly that — but ensuring every SAF-T-required element has *somewhere to come from* in
> the log. A field with no source is a migration across the append-only table later, which is the
> precise failure item 1 exists to prevent.

---

## 7. Retention *(SPEC criterion 7)*

| Question | Finding | Grade |
|---|---|---|
| **How long** | **Minimum 5 years from the end of the accounting year** the material relates to — SKAT states this for digital sales registration data specifically; bogføringsloven **§ 12** sets the same 5-year rule for accounting material generally | `P-extract` |
| **In what form** | Electronic storage is on the same footing as paper under the current bogføringslov — no separate electronic regime, and the old geographic restriction was not carried forward. Must remain retrievable and be producible in a recognised file format on demand (§6) | `P-extract` |
| **Third-party storage** | If a third party (i.e. **us**, as a cloud POS) stores it, the business must ensure it is stored reliably for the whole period and **not deleted or disposed of** | `P-extract` |

> ⚠️ **One unresolved tension, and it matters.** Retail businesses have historically only had to keep
> **cash register tapes and similar internal vouchers for one year** from the signing of the annual
> accounts, against the general 5 years. **Is a compliant electronic journal a "kassestrimmel"
> (1 year) or core accounting material (5 years)?** SKAT's digital-sales-registration material says
> **5 years**, which is the conservative and almost certainly correct reading for the e-journal. But
> the two rules coexist and I have not read either in context. **Design for 5 years** — the cost of
> being wrong in that direction is storage; the cost of being wrong the other way is destroyed
> evidence. Carried as **U-5**.

**Impact:** retention is not an item-2 schema field, but it is an item-2 *constraint on deletion* —
and it lands on us, not only the café, because we hold the data (PROJECT.md §2 cloud model). No
retention-driven hard delete, no "tidy up old events" job, ever, without a rule that knows about the
5-year floor.

---

## 8. What this does to item 2 — the summary the plan actually needs

| # | Finding | Effect on the frozen contract |
|---|---|---|
| 1 | Journal covers **all actions**, not just sales (§2, J7) | Model the log as till-actions; sales are one type. Naming decision, day one. |
| 2 | **Consecutive number unique per CVR** (J3) | A second identity axis alongside C3's client-generated ids. Both are needed; they are not the same thing. |
| 3 | **Cash-register identity** required (J4) | A register/device key on every event — alongside C5's tenant key. |
| 4 | **Employee identity** required (J5) | Staff reference in the item-2 contract, though item 5 owns the UI. |
| 5 | **Signature chain, per register, RSA-SHA512-3072 via OCES** (§4) | New mechanism. Slots for own-signature and predecessor-signature. **In tension with offline replay — design it deliberately.** |
| 6 | Corrections are **reversing entries with a link to the original** (§5) | Typed correction event referencing a prior event id. Fits the architecture as designed. |
| 7 | **SAF-T Cash Register export is mandatory**, with fixed vocabulary and chain ordering (§6) | Every SAF-T element needs a source in the log. Export port has two consumers. |
| 8 | **VAT presentable as 20% of gross**; receipt re-derivable years later (§3, §7) | Confirms C7 (rule recorded per line) as a requirement, not a preference. |
| 9 | **5-year retention, on us as data holder** (§7) | No hard deletes. Constrains operations, not the schema. |

**Net:** the architecture in `docs/ARCHITECTURE.md` survives this research — append-only events with
projections is the right spine, and §5 confirms it. **What it lacks is the cryptographic layer, and
three identity fields it does not currently carry.** Neither is a rewrite; both are cheap now and
expensive after the log has rows in it. That is exactly the outcome item 1 was created to produce.

---

## 9. Sources

All URLs captured **2026-08-18**. **None were read verbatim** — see §0. Listed with what each
supports.

### Primary — legislation (retsinformation.dk, Skatteministeriet / Erhvervsstyrelsen)

| Source | Supports |
|---|---|
| Momsbekendtgørelsen (bekendtgørelse om merværdiafgift), base **BEK nr 808 af 30/06/2015** — https://www.retsinformation.dk/eli/lta/2015/808 | §§1–3, 6 |
| **BEK nr 2246 af 30/11/2021**, ændring af momsbekendtgørelsen — https://www.retsinformation.dk/eli/lta/2021/2246 | §1 |
| **2019/1 LSF 21**, Skatteministeriet (momsloven § 55 c) — https://www.retsinformation.dk/eli/ft/201912L00021 | §1 |
| Bogføringsloven, Erhvervsstyrelsen vejledning — https://erhvervsstyrelsen.dk/vejledning-bogfoeringsloven · §§ 12 og 15 supplement — https://erhvervsstyrelsen.dk/supplement-til-vejledning-om-bogfoeringsloven-ssss-12-og-15 | §7 |

### Primary — tax administration (Skattestyrelsen / Den juridiske vejledning)

| Source | Supports |
|---|---|
| **A.B.3.3.1.6** Forenklede fakturaer og kasseboner — https://info.skat.dk/data.aspx?oid=2068791 | §3 |
| **A.B.3.3.1.4** Fakturaens indhold – fuld faktura — https://info.skat.dk/data.aspx?oid=2068789 | §3 |
| **A.B.3.1.3** Opbevaring af bogførings- og regnskabsmateriale — https://info.skat.dk/data.aspx?oid=2062750 | §7 |
| **A.B.3.3.3.4** Opbevaring og lageropgørelse — https://info.skat.dk/data.aspx?oid=2068798 | §7 |
| Krav til digital salgsregistrering for visse brancher (EN) — https://skat.dk/en-us/businesses/new-requirements-for-electronic-sales-registration-systems-for-certain-sectors-in-2024 | §§1, 2, 4 |
| For leverandører af system til digital salgsregistrering — https://skat.dk/erhverv/nye-krav-til-digital-salgsregistrering-for-visse-brancher-i-2024/for-leverandoerer-system-til-digital-salgsregistrering | §§1, 2, 4, 6 |
| FAQ for erhvervsdrivende, 27-03-2024 — https://skat.dk/media/vfhnlpm1/faq-ofte-stillede-spoergsmaal-27-03-2024-for-erhvervsdrivende.pdf | §§1, 2, 5 |
| FAQ for leverandører, 2025-07-04 — https://skat.dk/media/ixlo2nw3/2025-07-04-faq-leverandoerer.pdf | §§2, 4 |
| FAQ (13) — https://skat.dk/media/zx1pji4o/ofte-stillede-spoergsmaal-faq-13.pdf?id=153989 | §§5, 7 |

### Primary — the SAF-T Cash Register technical corpus

| Source | Supports |
|---|---|
| Dokumentation, Dansk SAF-T format til digital salgsregistrering **v1.2.1** — https://skat.dk/media/tq2pmdxk/dansk-saf-t-format-dokumentation-v121.pdf | §6 |
| Technical description, Danish SAF-T format for Cash Register data **v1.3.0** — https://skat.dk/media/c0gb3juf/technical_description_danish-saf-t-format-for-cash-register-data-v130.pdf | §6 |
| Technical description **v1.2.1** — https://skat.dk/media/hgedf3ez/technical_description_danish-saf-t-format-for-cash-register-data-v121.pdf?id=153991 | §6 |
| Code list **v1.3.0** (June 2024) — https://skat.dk/media/skmjttne/code_list_danish-saf-t-format-for-cash-register-data-v130.pdf | §§5, 6 |
| Code list **v1.2.1** (June 2023) — https://skat.dk/media/fbph14tj/code_list_danish-saf-t-format-for-cash-register-data-v_121.pdf?id=153981 | §§5, 6 |
| Guideline for implementing digital signature **v1.5.1** — https://skat.dk/media/0uielrgx/guideline-for-implementing-digital-signature-in-digital-cash-registers-v151.pdf | §4 |
| Guideline **v1.4.0** — https://skat.dk/media/2dxhn10x/danish-cash-register-act-guideline-for-implementing-digital-signature-v140.pdf | §4 |
| Guideline **v1.3.0** — https://skat.dk/media/xsmdk0ng/guideline-for-implementing-digital-signature-in-digital-cash-registers-130.pdf | §4 |

### Secondary — consulted, load-bearing on nothing

Dansk Erhverv (2021) on ML § 55 c; PwC DK (2023) on the three Erhvervsstyrelsen bekendtgørelser;
kompasbank *navigator* on tightened sales-registration rules. Used only to locate primary material.

---

## 10. Unknowns *(SPEC criterion 10)*

SPEC criterion 10 says an empty unknowns section is itself a review failure. It is not empty, and
**U-0 is not a formality** — it is the reason §11 reads the way it does.

| # | Unknown | What it takes to resolve | Blocks freezing the schema? |
|---|---|---|---|
| **U-0** | **No primary text was read.** All of §§1–7 is search-extracted from primary pages, not read in context. | Allow `retsinformation.dk`, `skat.dk`, `info.skat.dk` through the egress policy; re-run `/research` as a verification pass over this document. ~1 hour. | **YES** — see §11 |
| **U-1** | The **§ number** in momsbekendtgørelsen (§ 63 vs § 64) and which consolidation is in force. | Read the current momsbekendtgørelse on retsinformation. Same unblock as U-0. | No — substance is unaffected; citations are wrong until fixed |
| **U-2** | **Which SAF-T / signature-guideline version is currently mandated.** Versions 1.2.1 → 1.5.1 are all published; the binding one is unidentified. | Read the current guideline + technical description. | **YES, partially** — element names and the signature spec come from the version in force |
| **U-3** | **Correction mechanics in detail** — voiding a line mid-sale vs voiding a completed receipt; exactly what the correcting entry must carry. | Read the code list `BasicType`/`PreDefinedBasicID` tables and the FAQ correction section. | **YES** — §5's shape is safe, the field list is not |
| **U-4** | **Whose OCES certificate** — ours as supplier or the café's as operator — and what that implies for key custody in a multi-tenant cloud POS. | Deliberately out of scope per SPEC §3 (vendor/registration regime). Resolve in the roadmap item SPEC §6 recommends adding. | **No for the schema, YES for the product** — the log needs a signer-identity field either way; who fills it is a business question |
| **U-5** | **Retention: 5 years vs the 1-year cash-register-tape rule** for the e-journal specifically. | Read bogføringsloven § 12 and A.B.3.1.3 in context. | No — design for 5 years; being wrong costs storage only |
| **U-6** | **Full SAF-T required-element list.** We know the format and its vocabulary exist; we do not have the element-by-element list of what a `cashtransaction` / `ctLine` must contain. | Read the technical description + code list PDFs. | **YES** — this is the concrete list item 2's contract must be checkable against |
| **U-7** | Whether obligation §4.2 (no integration with software permitting deletion) constrains **operator/DBA access to the Postgres event table**. | Read the requirement in context; likely an item-2 `/plan` question rather than a research one. | No — but it is a real design question, not a hypothetical |

---

## 11. Verdict on item 2 *(SPEC criterion 11)*

> ### ⛔ **These specific unknowns must resolve first: U-0, U-2, U-3, U-6.**
>
> **The schema may not freeze on these findings yet.**

**Why, stated plainly.** This pass did real work and the findings are specific enough to *shape*
item 2 — §8 is directly actionable and I would build against it. But item 1 exists for one reason:
the event log is append-only, so a missed required field is the most expensive migration in the
system (SPEC §1). The four blocking unknowns are all of the form *"we know the obligation exists,
we do not have its exact field list"* — **U-6 most of all: we cannot yet check a frozen contract
against a required-element list we have not seen.** That is precisely the failure mode item 1 was
written to prevent, and approving a freeze here would spend item 1's entire value to save about an
hour.

**What is *not* blocked.** Everything in §8 is safe to design toward now. The tension in §4 between
a per-register signature chain and C3's replayable offline events is the single hardest thing item 2
must solve, and **it can be worked on immediately** — it is a design problem, not a fact problem.
If work must proceed before the verification pass lands, that is the right thing to spend it on.

**The cheapest path to a green verdict:**

1. **Unblock egress** for `retsinformation.dk`, `skat.dk`, `info.skat.dk` — the human owns this.
2. **Re-run `/research`** in a fresh window as a *verification pass over this document*: confirm
   §§1–7, resolve U-1/U-5 in passing, and extract the U-6 element list from the SAF-T technical
   description and code list.
3. **Re-issue the verdict** on the verified document. On current evidence I expect it to read *"the
   schema may freeze"* — nothing here suggests the picture is wrong, only that it is unconfirmed.

**If egress cannot be unblocked at all**, the honest alternative is to buy the answer rather than
guess it: a single review by a Danish accountant or a compliance vendor against §§1–8 of this
document. SPEC §5 records external sign-off as a pre-launch gate, not a schema-freeze blocker —
**this would be the one circumstance that promotes it.**

---

## Sign-off

| Gate | Owner | Status |
|------|-------|--------|
| RESEARCH.md reviewed; findings and unknowns accepted | human | ☐ **pending** |
| Verdict in §11 accepted (blocks item 2 until U-0/U-2/U-3/U-6 resolve) | human | ☐ **pending** |
| `FIELD-CONTRACT.md` reviewed as the checklist item 2 is tested against | human | ☐ **pending** |

**This review is item 1's exit gate** (SPEC preamble). Item 2 does not start until the two verdict
rows above are signed.
