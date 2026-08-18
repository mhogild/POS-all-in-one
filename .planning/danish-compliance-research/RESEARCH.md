# RESEARCH — Danish compliance research spike

**Level 2 · Roadmap item 1 · Retires R1 (attempted).** Owner: this window.
**Written:** 2026-08-18 · **Status:** ⚠️ **BLOCKED — confidence bar not met**
**Input:** `.planning/danish-compliance-research/SPEC.md` (approved 2026-08-16)
**Output of this phase:** this file + `FIELD-CONTRACT.md` (draft, unverified)
**Verdict (SPEC criterion 11):** **The schema may NOT freeze on these findings.** See §7.

---

## 0. Read this first — what this document is, and is not

This window could not reach a single primary source. Every Danish legal-source host is blocked
by this environment's network egress policy:

| Host | Needed for | Result |
|---|---|---|
| `retsinformation.dk` (also `www.`) | the lov and bekendtgørelse texts themselves | `EGRESS_BLOCKED` |
| `skat.dk` | SKAT's supplier requirements + FAQ | `EGRESS_BLOCKED` |
| `erhvervsstyrelsen.dk` | bogføringslov guidance, digital-system bekendtgørelser | `EGRESS_BLOCKED` |
| `pwc.dk`, `en.wikipedia.org` | secondary corroboration / control probe | `EGRESS_BLOCKED` |

`WebFetch` is blocked for **every** domain tested, including a neutral control. Only `WebSearch`
worked, and it returns a **search engine's synthesis of snippets** from vendor blogs, accountancy
marketing pages and bank newsletters — never the statutory text.

`SPEC.md` §5 sets the bar: *"Secondary sources may point the way but never carry a load-bearing
claim on their own; where one is all that exists, the claim is downgraded to an unknown."*

**Every finding below is secondary-only. Therefore every finding below is formally an UNKNOWN.**
This document is a **verification map**, not a set of verified findings: it says what the rules
appear to require, and names the exact primary document and section someone must read to confirm
each line. That is the honest deliverable from this environment, and per SPEC criterion 10 an
honest unknown with a stated cost was always an acceptable outcome. A confident-looking findings
list would not have been.

**Provenance grades used below**
- **P** — primary source read (issuing authority / statutory text). **Count in this document: 0.**
- **S** — secondary source via search summary. Points the way; carries no load.
- **U** — unknown. All S-grade items are downgraded to U per SPEC §5.

---

## 1. Verification pass over the claims the project already asserts

This was the framing asked for: the repo already rests on compliance claims. Here is their status.

| # | Existing claim | Where asserted | Status after this pass |
|---|---|---|---|
| V1 | "Danish rules oblige cafés and restaurants to run a *digital sales registration system* with a tamper-evident electronic journal" | `PROJECT.md` §1.1 | **Directionally corroborated (S), unverified.** Secondary sources consistently describe exactly this, effective 2024-01-01, for named sectors incl. cafés/restaurants. The claim's *shape* survives; its *scope* (see U1) does not — a turnover ceiling appears to exist that PROJECT.md does not mention. |
| V2 | "the Bookkeeping Act pushes businesses toward digital, exportable, auditable records" | `PROJECT.md` §1.1 | **Directionally corroborated (S), unverified.** Consistent across sources. |
| V3 | "one design decision satisfies both the Danish e-journal obligation and the future offline sync" (append-only events ⇒ e-journal compliance) | `PROJECT.md` C3 | **⚠️ Likely INSUFFICIENT — the most important finding in this document.** See §4. Append-only appears to be necessary but not sufficient; a cryptographic signing obligation appears to sit on top of it. This claim should be softened in `PROJECT.md` regardless of how the rest resolves. |
| V4 | "the **tamper-evident audit trail** Danish rules require" | `docs/ARCHITECTURE.md` L15 | Same as V3. Under-specified as written. |
| V5 | "25% moms with reduced/zero cases handled as data not code" | `PROJECT.md` C1 | **Not examined.** VAT *rates* were out of this spike's scope; only VAT *presentation on the receipt* was in scope, and that is U6. |
| V6 | PROJECT.md's own disclaimer: *"Nothing in this document should be treated as a compliance ruling until that research lands"* | `PROJECT.md` §1.1 | **Still fully in force.** This research did not land. The disclaimer must not be removed at checkpoint. |

**The verification pass's own verdict:** PROJECT.md was honest to flag R1 rather than guess, and
nothing found here contradicts its direction. But **C3's confidence is not earned**, and item 2
would inherit that unearned confidence directly into the frozen schema. That is precisely the
failure mode this spike existed to prevent.

---

## 2. What the sources appear to say (all S ⇒ all U)

### 2.1 The obligation and its trigger — *SPEC criterion 1*

| Element | What secondary sources say | Grade |
|---|---|---|
| Obligation | Businesses in certain sectors must use a **digital sales registration system** that records all transaction/sales data electronically, stores it automatically, prints receipts, and can export digitally to SKAT on an inspection visit | S ⇒ U |
| Sectors | Consistently listed as four sector groups: shops/grocers/24-hour kiosks; restaurants/pizzerias/grill bars/ice-cream shops; **cafés**, bars, nightclubs | S ⇒ U |
| Threshold | Annual turnover **under DKK 10m** — note the direction: sources say the duty binds *below* the ceiling, which is counter-intuitive and is exactly the kind of detail a snippet gets backwards | S ⇒ U |
| In force from | **2024-01-01** | S ⇒ U |
| Enforcement | Inspections; fines escalating by DKK 10,000 per repeat failure | S ⇒ U |
| Legal home | Pointers to Skatteministeriet bekendtgørelser around **BEK nr 1502 / 1507 af 19/10/2020**, and to skattekontrol/moms law. **Not confirmed which instrument is currently operative** | S ⇒ U |

### 2.2 Electronic journal contents — *SPEC criterion 2*

Sources agree the journal's content is defined **by reference**: it must carry what a simplified
invoice / cash receipt shows, **plus** per-transaction additions. Enumerated as far as snippets go:

- Operator's **CVR number**
- **Consecutive transaction number**, unique per operator
- **Time the purchase started**
- **Time the purchase completed or was cancelled**
- ...**plus every field required on the receipt** (§2.3)
- Every **action** performed on or through the system is logged, not only completed sales

Grade: S ⇒ U. **This list is explicitly incomplete** — sources describe "15 technical
requirements" and none enumerated all 15.

### 2.3 Receipt (kassebon / forenklet faktura) fields — *SPEC criterion 3*

Kept separate from §2.2 as the SPEC demands. Sources distinguish two tiers:

**Simplified invoice** (sales under DKK 3,000 incl. VAT): CVR number · issue date · invoice
number · type of goods · total amount incl. VAT.

**Cash receipt (kassebon):** business name **or** CVR number · issue date · type of goods ·
total amount incl. VAT.

Grade: S ⇒ U. **VAT presentation is unresolved** — see U6. Sources say full invoices state the
VAT amount separately, and say receipts state a total "including VAT", but none states whether a
kassebon must break the VAT amount out. The SPEC called this out specifically; it is not answered.

### 2.4 Tamper-evidence — *SPEC criterion 4* — **the load-bearing gap**

Two distinct obligations appear, and the project currently accounts for only the first:

1. **Immutability.** The system must not contain, and must not be connectable to, software or
   hardware permitting information in the electronic journal to be added, edited or deleted.
   *An append-only event log is a good fit for this half.*
2. **Cryptographic signing.** Transaction data in the electronic journal must be **digitally
   signed with a Danish OCES certificate** identifying the operator (or the system supplier), so
   integrity can be verified at inspection; an OCES certificate is also described as needed to
   sign an XML file produced on SKAT's request.

Grade: S ⇒ U — but note the asymmetry of risk. If (2) is real, then **`PROJECT.md` C3's
"one design decision satisfies both" is false**, and the event schema must carry signature
material (per-event or per-chain signature, certificate/key identifier, signing timestamp,
probably a hash chain linking predecessor to successor). Retrofitting a signature column and a
chain into an append-only log after it ships is the exact migration this spike was funded to
avoid.

**This single item is the reason the verdict in §7 is what it is.**

### 2.5 Corrections and voids — *SPEC criterion 5*

Partially implied, never stated. Sources establish that deletion is impossible and that the
**time of cancellation** is journalled — which together imply corrections are recorded as
reversing entries rather than removals, and that a cancelled/voided sale remains in the journal.
No source stated what the record must retain *about* the correction (reason, operator, link to
the reversed transaction, authorising staff member). Grade: S ⇒ U, **and materially incomplete.**

### 2.6 Export format — *SPEC criterion 6*

Resolves to a **named target**: the system must be able to produce a file **directly from the
electronic journal in SAF-T** (Standard Audit File – Tax, the OECD standard), described as
SKAT's standard file format for reporting sales-registration data; XML, signed with OCES.
Grade: S ⇒ U.

*Implication for our export port either way:* the port must be able to emit a **schema-fixed,
signed, machine-validated file over a date range** — not a friendly CSV for a bookkeeper. That is
a stronger constraint than `PROJECT.md` §3's "bookkeeper-ready export" implies, and it argues for
treating SAF-T as the export port's primary contract with CSV as a convenience on top.
**Which SAF-T version/schema** is unknown and is a schedule risk (U7).

### 2.7 Retention — *SPEC criterion 7*

**5 years from the end of the financial year** the material relates to, stored digitally
(business or third party), with ongoing backups. Grade: S ⇒ U. What counts as "regnskabsmateriale"
for a POS event log specifically — raw events, projections, receipts, or all three — was not
established, and it decides how much we are obliged to keep and in what form.

---

## 3. Integration risks this raises for the build (SPEC §4 / research step 3)

| Risk | Why it is a spike, not a task |
|---|---|
| **OCES certificate issuance and signing** | A third-party PKI dependency on the critical path of *every sale write*, involving certificate procurement, storage, rotation, and an offline story (C3 promises offline-first later — what signs a sale recorded offline?). This needs a real end-to-end spike before item 2 freezes anything, per the Definition of Ready. |
| **SAF-T generation** | A fixed external schema we do not control and have not seen. Cheap if the event log carries the right fields from day one; a migration if not. |
| **Supplier vs operator split** | Several requirements read as binding the *supplier* of the system (us), not only the café. `SPEC.md` §3 scoped this out and §6 carries it as an open roadmap gap — this pass **raises its urgency**: if the OCES signing duty lands on the supplier, it is an architectural requirement, not a paperwork one. |

---

## 4. Unknowns — *SPEC criterion 10*

Every one of these blocks the schema freeze unless marked otherwise.

| # | Unknown | What resolves it | Blocks freeze? |
|---|---|---|---|
| **U1** | Does the duty bind our target café at all? Exact sectors, the DKK 10m threshold and its direction, exemptions | Read the operative bekendtgørelse's scope provision on `retsinformation.dk`; cross-check SKAT's business page | No — but it decides whether the product's premise holds |
| **U2** | The complete enumerated journal field list (the "15 requirements" in full) | SKAT's supplier page + the bekendtgørelse's annex | **Yes** |
| **U3** | **Is OCES signing genuinely mandatory, on whom, and over what unit** (per transaction / per batch / per export)? | The bekendtgørelse's integrity provisions + SKAT supplier guidance | **Yes — highest priority** |
| **U4** | Whether a hash chain / sequence guarantee is mandated, or merely one way to satisfy immutability | Same as U3 | **Yes** |
| **U5** | What a correction must retain: reason, operator identity, link to the reversed transaction | Bekendtgørelse provisions on corrections/annullering | **Yes** |
| **U6** | Whether a kassebon must show the VAT **amount** separately, or only a VAT-inclusive total | `momsbekendtgørelsen` ch. 12 (forenklede fakturaer og kasseboner); SKAT's juridiske vejledning A.B.3.3.1.6 | **Yes** |
| **U7** | Which SAF-T version/schema, and whether the cash-register SAF-T differs from the bookkeeping SAF-T | SKAT's technical documentation | **Yes** |
| **U8** | What exactly must be retained for 5 years for a POS (events / projections / receipt renderings) and in what form | `bogføringsloven` retention provisions + Erhvervsstyrelsen guidance | **Yes** |
| **U9** | Which instrument is currently operative and unamended as of 2026-08 (BEK 1502/1507 of 2020 vs. later) | `retsinformation.dk` consolidated version | **Yes — a 2020 text may well be superseded** |
| **U10** | Whether the obligation binds us as supplier as well as the café as operator | `SPEC.md` §6 carried item; raised in urgency by §3 above | No for the schema; **yes** for the product |

**Cost to resolve U1–U9:** one work session by someone with unrestricted network access, or a
Danish accountant/POS-compliance advisor. It is cheap. It is only blocked here, not blocked
in principle.

---

## 5. How to unblock this (concrete)

1. **Allow-list the hosts** `retsinformation.dk`, `www.retsinformation.dk`, `skat.dk`,
   `info.skat.dk`, `erhvervsstyrelsen.dk` in this environment's egress policy, then re-run
   `/research` for this feature. This is the cheapest path and needs a human with access to the
   environment settings.
2. Or **paste the primary texts into the repo** (e.g. `.planning/danish-compliance-research/sources/`)
   and re-run — the analysis is ready to go the moment the text is readable.
3. Either way, resolve **U3 first**. It is the one unknown that changes the shape of the schema
   rather than its contents.

---

## 6. Draft field contract

`.planning/danish-compliance-research/FIELD-CONTRACT.md` exists and satisfies criterion 8's
*structure*, but **every obligation in it is marked UNVERIFIED** and each points back to an
unknown above. It is a checklist for the verification session, **not** a contract item 2 may
build against yet.

---

## 7. Verdict — *SPEC criterion 11*

> **These specific unknowns must resolve first: U2, U3, U4, U5, U6, U7, U8, U9.**
> The schema may **not** freeze on these findings.

The determining reason is **U3/U4**: if the electronic journal must be cryptographically signed
and chained, the event schema needs signature and chain fields from its first migration, and
`PROJECT.md` C3's claim that append-only alone satisfies the e-journal obligation is wrong. That
is a change of shape, not of detail — exactly the expensive discovery this item was funded to
make early. Item 1 has, in that narrow sense, done its job: it found the risk. It has not
retired it.

**Item 2 does not start until a re-run of this phase reaches primary sources and this line
changes.**

---

## Sign-off

| Gate | Owner | Status |
|------|-------|--------|
| Human review of RESEARCH.md | human | ☐ **pending** |
| R1 retired | — | ☐ **NOT retired** — spike blocked, see §0 |

**Sources consulted.** All via `WebSearch` result summaries on 2026-08-18; none fetched, none
primary. Listed for the re-run's benefit, not as citations: skat.dk (blocked, surfaced in
results), retsinformation.dk (blocked), fsr.dk, horesta.dk, bdo.dk, beierholm.dk, pwc.dk,
dinero.dk, kompasbank.dk, insights.nets.eu, danpay.dk, tax.dk, jurabibliotek.ai.
**No URL in this list was successfully opened.**
