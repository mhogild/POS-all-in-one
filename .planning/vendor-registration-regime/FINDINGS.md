# FINDINGS — Vendor & registration regime (roadmap item 9)

**Level 2 · Roadmap item 9 · Phase:** `/agent-team:research` · **Written:** 2026-08-27
**Input:** `.planning/vendor-registration-regime/SPEC.md` (approved 2026-08-27)
**Status:** ⏳ awaiting human review

> **The question, answered in one line.** *Yes, we may lawfully sell this software to a Danish café;
> no authority licenses, approves or registers POS suppliers under the VAT rules — but a **different**
> statute (bogføringsloven § 19) does impose a pre-market registration duty on suppliers of digital
> **bookkeeping** systems, and whether we fall inside it is the one question this pass could not close.*

Grades follow item 1's scale: **A** = verbatim statutory/authority text quoted · **B** = authority
guidance · **C** = secondary.

---

## 0. Retrieval record — *criterion 9*

All retrievals **2026-08-27**, **local session, direct HTTPS** (`curl`, MinGW, no `HTTP(S)_PROXY`
set — egress verified empty at session start). PDFs extracted with `pdftotext -enc UTF-8`; every
quotation below was read from extracted text of the linked file, never from a search summary.
`skat.dk`, `retsinformation.dk`, `erhvervsstyrelsen.dk` and `mitid-erhverv.dk` were all reachable.

| # | Source | Version / date | URL | Read? |
|---|---|---|---|---|
| **V-01** | Skattestyrelsen **supplier landing page** *System til digital salgsregistrering* | live 2026-08-27 | `skat.dk/erhverv/nye-krav-til-digital-salgsregistrering-for-visse-brancher-i-2024/for-leverandoerer-system-til-digital-salgsregistrering` | ✅ |
| **V-02** | Skattestyrelsen **FAQ — for udviklere og leverandører** | 04/07/2025 | `skat.dk/media/ixlo2nw3/2025-07-04-faq-leverandoerer.pdf` | ✅ |
| **V-03** | **Revisionsvejledning** til ISAE 3000-erklæring (DSRS) | **v1.1** (current) | `skat.dk/media/xy4d32i4/vejledning-dsrs-revisionserklaering-v11.pdf` | ✅ |
| **V-04** | Revisionsvejledning, superseded | v1.0 (cites old § 63) | `skat.dk/media/mt0fdr2s/vejledning-dsrs-revisionserklaering-v1.pdf` | ✅ |
| **V-05** | **Momsbekendtgørelsen** (consolidated) | BEK nr 1435 af 29/11/2023 | `retsinformation.dk/eli/lta/2023/1435/pdf` | ✅ |
| **V-06** | Momsbekendtgørelsen (amending) | BEK nr 1075 af 03/10/2024 | `retsinformation.dk/eli/lta/2024/1075/pdf` | ✅ |
| **V-07** | **Momsloven** (consolidated) | LBK nr 209 af 27/02/2024 | `retsinformation.dk/eli/lta/2024/209/pdf` | ✅ |
| **V-08** | **Lov om bogføring** | LOV nr 700 af 24/05/2022 | `retsinformation.dk/eli/lta/2022/700/pdf` | ✅ |
| **V-09** | **BEK om krav til digitale standard bogføringssystemer** | BEK nr 97 af 26/01/2023 | `retsinformation.dk/eli/lta/2023/97/dan/pdf` | ✅ |
| **V-10** | Guideline: digital signature in digital cash registers | **v1.5.2** (current) | `skat.dk/media/i4xilbvg/guideline-for-implementing-digital-signature-in-digital-cash-registers-v152.pdf` | ✅ |
| **V-11** | Erhvervsstyrelsen — *Ikke-registrerede digitale bogføringssystemer* | updated 11/02/2026 | `erhvervsstyrelsen.dk/ikke-registrerede-digitale-bogfoeringssystemer` | ✅ |
| **V-12** | MitID Erhverv — **Certifikater** | live 2026-08-27 | `mitid-erhverv.dk/avanceret/certifikater/` | ✅ |
| **V-13** | MitID Erhverv — **Bestil organisations-/systemcertifikat** | live 2026-08-27 | `mitid-erhverv.dk/support/vejledning/anvendelse/brugeradministrator/certifikater/bestil-et-organisationscertifikat/` | ✅ |
| **V-14** | MitID Erhverv — **Priser og fakturaer** | live 2026-08-27 | `mitid-erhverv.dk/om-mitid-erhverv/priser-og-fakturaer/` | ✅ |
| **V-15** | Skattestyrelsen FAQ (older variant, cross-check) | undated "FAQ 13" | `skat.dk/media/zx1pji4o/ofte-stillede-spoergsmaal-faq-13.pdf` | ✅ |

**Named individually as NOT read** (criterion 9 forbids a blanket caveat):

| Source | Status | Reason | Consequence |
|---|---|---|---|
| The **amending bekendtgørelse that rewrote momsbekendtgørelsen § 65** into branchekoder (hearing closed 28/11/2024, `hoeringsportalen.dk/Hearing/Details/69289`) | ❌ **not read** | Could not resolve its BEK number: retsinformation's `documentsearch` API returns 0 results for every query tried, and its document pages are a JS SPA that `curl` cannot render. The høringsportal page links the draft PDF but the fetch returned only metadata. | **U14.** § 64's *number* is confirmed current by authority pages read today (V-01, V-03); its *consolidated text* pin is not re-verified. Citation hygiene for 2b, not a blocker. |
| `elov.dk` / `jurabibliotek.ai` (law mirrors) | ❌ not read | Secondary mirrors of statutes read directly at V-05/V-07/V-08. | None — primary sources read instead. |
| Den juridiske vejledning **A.C.3.5.4.4** *Ordensbøder i momsloven* | ⚠️ not read | Surfaced in search; would give indicative *bøde levels*, not the liability rule. The statutory penalty provisions themselves were read (V-05 § 140, V-07 §§ 77, 81). | Fine **amounts** are unquantified — noted in §6.1. |
| **DSRS Erklæringsskabelon v1.1** (`.docx`) | ⚠️ not read | The 15 kontrolmål it enumerates are 2b's concern, not this pass's. Its *voluntariness and existence* were established from V-01 and V-03. | None for this pass. |

---

## 1. The searched-for negative — *criterion 1*

**What was searched, and where.** The vendor-facing surface was enumerated, not sampled:

1. **Skattestyrelsen's supplier landing page** (V-01) — read end to end, including every linked
   document title and href.
2. **The supplier FAQ** (V-02, 20 questions) and an older FAQ variant (V-15) — read in full.
3. **The ISAE 3000 audit guideline** (V-03/V-04) — read in full, both versions.
4. **The statutory chain**, read directly rather than via commentary: momsloven §§ 55 c, 55 d, 55 e,
   77, 81 (V-07); momsbekendtgørelsen §§ 64, 65, 140 (V-05); and the amending order V-06 in full.
5. **Erhvervsstyrelsen** (V-11) and **virk.dk** — reachable (HTTP 200 with a browser UA; the bare
   403 seen on first contact is UA-filtering, not an egress block).
6. A keyword sweep of the whole retrieved corpus for `skal|krav om` within 60 characters of
   `registrer|godkend|autoris|licens|certificer|anmeld`. **Every hit was about registering
   *transactions* in the journal — not about registering the *supplier*.**

### 1.1 Under the VAT rules: there is no supplier regime, and the authority says so itself

This is a **searched-for negative that the authority states affirmatively**, which is stronger than
an absence of evidence:

> **"Det skal bemærkes, at Skatteforvaltningen ikke medvirker til udfærdigelsen af de enkelte ISAE
> 3000 erklæringer. En sådan erklæring er derfor ikke ensbetydende med, at det digitale
> salgsregistreringssystem er godkendt af Skattestyrelsen, da Skattestyrelsen ikke godkender disse."**
> — V-01 (**grade A**, authority's own live page). *"…Skattestyrelsen does not approve these."*

Corroborated three ways:

- **The verification script is not an approval.** *"Verifikationsscriptet kan ikke anses for en
  godkendelse af de enkelte leverandørers digitale salgsregistreringssystemer."* (V-01, **A**) — and
  in the FAQ: *"Ved udlevering af scriptet eller efterfølgende kørsel af scriptet uden fejl, medfører
  det ikke Skatteforvaltningens godkendelse af leverandørens løsning."* (V-02 q2, **A**).
- **The ISAE 3000 route is opt-in.** V-01 heads the section *"**Mulighed for** ISAE3000-certificering"*
  and the guideline is written *"for leverandører af salgsregistreringssystemer, **der ønsker at
  dokumentere**, at deres salgsregistreringssystem overholder kravene"* (V-03, **A**). *Wish to* — a
  commercial assurance instrument a customer may demand, not a statutory gate.
- **The statute is silent on suppliers.** Momsbekendtgørelsen § 64 opens *"Digitale
  salgsregistreringssystemer skal opfylde følgende krav"* — it regulates **the system's properties**,
  and names the supplier exactly once in fifteen numbered requirements (nr. 1, *"eller
  leverandøren"*). There is no notification, registration, approval, licensing or fit-and-proper
  provision anywhere in §§ 64–65, and none in momsloven §§ 55 c–e (V-05, V-07, **A**).

> **Verdict on criterion 1, VAT limb: NEGATIVE, established rather than assumed (grade A).** No
> obligation to register, certify, license, notify or be approved as a supplier of a digital sales
> registration system exists under the VAT rules. We looked, at the places listed above, and there is
> nothing there.

### 1.2 ⚠️ But a supplier registration regime *does* exist in Danish law — under a different statute

The negative above is real but **narrower than the question the SPEC asked**. Searching the
vendor-facing surface for *salgsregistreringssystemer* finds nothing; searching Danish law for
supplier duties finds this:

> **Bogføringsloven § 19, stk. 1** — *"Udbydere af digitale bogføringssystemer har pligt til at sikre,
> at systemerne opfylder kravene til digitale bogføringssystemer efter § 15 … Udbyderne har endvidere
> pligt til at **anmelde systemerne, inden de markedsføres her i landet**, til **Erhvervsstyrelsen**
> med henblik på registrering efter § 20."* (V-08, **grade A**)

**§ 20** then has Erhvervsstyrelsen *check* notified systems against § 15 and enter conforming ones
in a **public register**; § 20 stk. 2 imposes a continuing duty to stay conforming *"herunder i
forbindelse med opdateringer og ændringer"*. That is a genuine pre-market registration regime with a
regulator, a public list, and an ongoing obligation — exactly the shape the SPEC was hunting for.

**Does it catch us?** The definitions are uncomfortably close:

> **§ 2 nr. 6** — *"**Digitalt bogføringssystem:** En digital service eller software, som indeholder
> funktioner, hvorved virksomheder kan **registrere transaktioner og opbevare registreringer og
> bilag** … på en server hos en udbyder eller en anden tredjepart."*
> **§ 2 nr. 7** — *"**Udbyder** …: En virksomhed, som markedsfører … et digitalt bogføringssystem her
> i landet **på ensartede vilkår til en ubestemt kreds af virksomheder**."* (V-08, **A**)

Read literally, a multi-tenant cloud POS that records transactions and stores them on our servers,
sold on uniform terms to any café, satisfies **both** limbs.

**Three things point the other way**, and they are substantive rather than convenient:

1. **§ 15's content requirements presuppose an accounting package**, not a till: nr. 3 requires
   support for *"automatisk fremsendelse og modtagelse af e-fakturaer"* and *"kontering i
   overensstemmelse med en offentlig standardkontoplan"* (V-08, **A**). A POS does neither, and a
   requirement it is structurally incapable of meeting is a poor fit for a regime it was meant to be
   inside.
2. **The implementing order narrows the verb.** BEK 97/2023 § 2 defines the system as one where
   businesses *"**bogføre** transaktioner"* — *post to accounts* — where the Act says *"**registrere**
   transaktioner"*. A till registers; it does not post (V-09, **A**).
3. **The two regimes are administered separately and deliberately.** Sales registration sits with
   Skattestyrelsen under momsloven; bookkeeping systems sit with Erhvervsstyrelsen under
   bogføringsloven. Neither body's guidance cross-references the other as capturing the same product.

**This is not resolved, and per SPEC §5 it will not be resolved by inference.** The reading that we
are outside § 19 is the better one, but it rests on purposive interpretation against a literal
definition we plainly satisfy — precisely the situation the SPEC said to price rather than settle.
Tracked as **U15**. It does **not** block 2b (it bears on go-to-market, not on the event schema), and
it is the **single highest-value question to put to a Danish advisor**.

> **A product boundary just became compliance-load-bearing.** `PROJECT.md` §79–80 already says: *"Not
> a full ERP / accounting package … We do not do double-entry ledgers, payroll, or supplier
> invoicing. We integrate with the bookkeeper's tool."* That line was written as scope discipline. It
> is now the **main argument that bogføringsloven § 19 does not apply to us.** Adding a ledger,
> e-invoicing, or standardkontoplan posting would move us toward § 15's subject-matter and should not
> be done without re-opening this question. Worth restating in `PROJECT.md` in those terms.

---

## 2. The supplier / operator split, obligation by obligation — *criterion 2*

| # | Obligation | Provision | Falls on | Grade |
|---|---|---|---|---|
| 1 | **Duty to *use* a compliant system** (sector mandate) | momsbek. **§ 65**; momsloven **§ 55 e** | **Erhvervsdrivende** — *"Virksomheder inden for følgende brancher skal benytte…"* | A |
| 2 | **Duty to obey an individual order** to use one | momsloven **§ 55 c** | **Erhvervsdrivende** — *"kan give en virksomhed et påbud"* | A |
| 3 | **Duty to integrate digital payment solutions** | momsloven **§ 55 d**; momsbek. **§ 64 nr. 7** | **Erhvervsdrivende** in the Act (*"Virksomheder … skal integrere"*); **the system** in the order. **Joint in practice** — the operator owes it, we must make it possible. | A |
| 4 | **The 15 system requirements** (journal, SAF-T, X/Z, clock, printer, multi-seller, storage at third party…) | momsbek. **§ 64 nr. 1–15** | **The *system*.** Stated impersonally: *"Digitale salgsregistreringssystemer skal opfylde følgende krav."* No duty-holder is named. Reaches the **erhvervsdrivende** through § 65's duty to *use* a compliant system, and through § 140's penalty. | A |
| 5 | **No add/edit/delete functionality; no couplable software that permits it** | momsbek. **§ 64 stk. 2–3** | **The *system*** — in substance a **design duty on us**, since only the supplier can satisfy it. Enforced against the operator. | A |
| 6 | **Journal kept at a third party must still meet nr. 2–14** | momsbek. **§ 64 nr. 15** | **The *system*** — squarely our multi-tenant cloud. Cloud hosting does not dilute any requirement. | A |
| 7 | **Signing certificate identifying trader *or* supplier** | momsbek. **§ 64 nr. 1** | **Either — explicitly.** See §2.1. | A |
| 8 | **Obtaining the OCES3 certificate** | V-02 q10 | **Either.** *"…kan både den erhvervsdrivende eller leverandøren anskaffe og anvende deres OCES3-certifikat."* | B |
| 9 | **Private-key custody, risk assessment, storage, accountability** | V-10 §§ 3.1–3.4 | **Supplier**, named: *"great responsibility rests with the software vendors"*; *"The **software vendor** must do a risk assessment"* | B |
| 10 | **On key compromise: notify the CA, rectify or withdraw the system from market** | V-10 § 3.5 | **Supplier**, named. The only market-facing consequence anywhere that lands on us. | B |
| 11 | **Pre-market notification + registration** | bogføringsloven **§ 19–20** | **Supplier (*udbyder*)** — *if* we are a digital bookkeeping system. **Unresolved — U15.** | A (text) / ⚠️ (applicability) |
| 12 | **Making records available to authorities, liquidators, trustees** | bogføringsloven **§ 19, stk. 2** | **Supplier** — same conditional as #11. | A / ⚠️ |
| 13 | **Retention of the journal** | bogføringsloven § 22 (per 2a §7.1) | **Erhvervsdrivende**; discharged in practice through our storage. | — (carried from 2a) |

### 2.1 § 64 nr. 1's *"eller leverandøren"*, addressed explicitly — *criterion 2 requires this*

> *"Transaktionsdata i den elektroniske journal skal signeres digitalt med et OCES-certifikat, som
> identificerer **den erhvervsdrivende eller leverandøren** af det digitale salgsregistreringssystem,
> så integriteten af data i den elektroniske journal kan verificeres i forbindelse med kontrol."*
> (V-05 § 64 nr. 1, **grade A** — full verbatim text, first time in this project's record.)

Three points the wording settles, and one it does not:

- **It is a genuine either/or, never both.** V-02 q10: *"Bemærk, at der kun skal anvendes **enten**
  leverandørens **eller** den erhvervsdrivendes certifikat **og ikke begge**."* (**A**) — confirming
  item 2a §6.
- **The *reason* the supplier option exists** is now on the record: *"Med ændringen i
  momsbekendtgørelsens § 64 er der mulighed for, at **filen sendes elektronisk til Skattestyrelsen af
  leverandøren**, og signeres med dennes OCES-certifikat."* (V-02 q10, **B**.) The supplier-held model
  is designed for the cloud-connected, supplier-submits arrangement — which is exactly ours.
- **The certificate subject is not the `companyIdent` field.** The certificate may identify *us*;
  the signed string's `companyIdent` is the **café's CVR** regardless (V-10 §4.2, per 2a §6). Two
  different identities in one signature. **They must not be collapsed in 2b's contract.**
- **What it does not settle:** whether choosing the supplier certificate transfers any § 64
  obligation to us. It does not say so, and no provision does. On the text, the operator remains the
  duty-holder and we remain a contractual supplier — the certificate choice is a technical election,
  not a transfer of liability.

---

## 3. U6 closed to a decision — the certificate model — *criterion 3*

### 3.1 The trade-off, with the cost argument removed

Item 2a established supplier-held is *permissible*. The decision turns on blast radius, offline
capability, and onboarding friction — **not on cost**, which this pass can now price:

> An **organisationscertifikat costs DKK 20 (ex. moms) per issuance**; joining MitID Erhverv is
> **DKK 0**; certificates are valid **3 years** and renewable (V-14, V-12, **grade A**).

At 20 kr per café, "one certificate is cheaper than many" is **not** a real argument. Any decision
resting on issuance cost should be discarded.

| | **Supplier-held** (our VOCES) | **Trader-held** (café's own) |
|---|---|---|
| Permitted? | ✅ V-10 §3.2, V-02 q10 | ✅ default reading of § 64 nr. 1 |
| Authority preference | Designed for cloud-connected / supplier-submits (V-02 q10) | **Recommended** where the solution is *"offline … ikke forbundet til leverandøren via cloud"* (V-02 q10, **B**) |
| Onboarding | None — café signs up and sells | Each café needs MitID Erhverv, a brugeradministrator, and an ordered certificate **before first sale** |
| Issuance cost | 20 kr, once | 20 kr per café — immaterial |
| **Blast radius of key compromise** | ⚠️ **Entire fleet.** Per V-10 §3.5 every café's system simultaneously *"no longer fulfils the requirements"*, and we must rectify or **withdraw from market** | One café |
| Expiry / revocation | Fleet-wide continuity event every 3 years | Per-café, staggered naturally |
| Who holds the private key in *our* cloud | Us | **Still us**, unless it genuinely stays on the café's terminal |

The last row is the one that decides it. In a cloud product, a trader-held certificate whose key we
hold **gives us the custody burden of the supplier model and the onboarding friction of the trader
model, while keeping only part of the blast-radius benefit**. Trader-held only genuinely pays off
when the key never leaves the café's own hardware — i.e. the offline case the authority names.

### 3.2 Recommendation

> ### ✅ **Supplier-held OCES3 VOCES (our organisationscertifikat) for Milestone 1** — with the certificate subject modelled as **per-tenant configuration, never a global constant**.

Rationale: it matches the cloud-connected arrangement the option was written for, removes a hard
onboarding gate in front of every first sale, and costs nothing extra. The blast-radius exposure is
real and is answered by the custody controls in §4, not by switching models.

**The architectural condition is the important half.** The signing port must resolve the
certificate + key **per `(company, cash register)`** through a lookup, even though every lookup
returns the same supplier certificate in Milestone 1. Concretely: no `SUPPLIER_CERT` global, no
certificate baked into the signer's constructor; `certificateData` and `keyVersion` are per-tenant
resolved values that happen to coincide today.

**What this implies for Milestone 3 / U7** — *criterion 3 requires this explicitly:* the offline
terminal is exactly the case where Skattestyrelsen recommends the **trader's own** certificate. If
Milestone 3 ships genuine offline operation, some tenants will need trader-held certificates. If the
certificate is a per-tenant value from the start, that is **configuration**; if it is a constant,
that is the migration R1 exists to prevent — reached at the worst possible time, with live cafés and
an unbroken signature chain that must not break. **The cost of keeping the door open now is one
indirection. The cost of not doing so is a fleet-wide re-signing problem that cannot be solved
retroactively.**

---

## 4. Key custody, to implementable depth — *criterion 4*

All from **V-10 § 3** (grade B — authority guideline), read in full.

**The duty, verbatim:** *"The systems vendor must ensure that the private key used to create the
signature is their **unique knowledge and is properly protected in the software environment**."*
(V-10 §2, referring to §3.)

| Requirement | What V-10 actually says | What it means for a multi-tenant cloud |
|---|---|---|
| **Risk assessment** (§3.1) | Vendor **must** do one covering (a) key used by POS software *at customers*, (b) key *on vendor premises*. *"The conclusions and actions taken **must be documented**."* | A written, versioned artifact — not a design note. Produce it before GA; it is also the natural evidence for an ISAE 3000 erklæring if a customer ever demands one. |
| **Storage** (§3.3) | Keys *"should never be stored in plaintext"*; humans prevented from viewing plaintext; minimise time in plaintext **in volatile memory**; *"ideally processed within secure cryptographic modules"*; access limited to privileged persons | Points hard at a **KMS/HSM that signs without exporting the key**. Since only ~200 bytes are signed per transaction, remote signing is entirely practical — there is no throughput argument for holding raw key material in app memory. |
| **Accountability** (§3.4) | *"identification of those that have access to, or control of, cryptographic keys throughout their lifecycles"*; at minimum account for **all individuals who can view plaintext keys** | An access log over key operations, and a named list of humans with access. If the KMS never exports, that list is ideally **empty** — the cheapest way to satisfy §3.4 is to make plaintext access impossible. |
| **Distribution** (§3.2) | Keys transported over secure channels only. *"Sharing of secret keys with other parties **must not be done**, unless stated by an industry agreement with the participation of the Danish Tax Authority."* Business owner using the supplier's keypair is **permitted**, and any such internal transfer *"must be carried out adhering to the OCES CA rules and regulations"* | Under the supplier-held model **the key never leaves us**, so the sharing prohibition is satisfied trivially — a further point in its favour. ⚠️ The "industry agreement" clause is opaque; see **U17**. |
| **Compromise** (§3.5) | *"If a key is compromised, the cash register system **no longer fulfils the requirements** … The supplier must, **without undue delay**, notify the CA … and **rectify the deficiency or withdraw the cash register system from the market**."* | The sharpest consequence in the whole record, and it lands **on us**. Needs a written runbook before GA: detect → notify CA (MitID Erhverv / IN Groupe) → revoke → re-issue → re-key every tenant → resume chains. |

### 4.1 Journal continuity across expiry, rotation and revocation — the gap

The guideline says what to do about a compromised key. **It does not say what happens to an existing
signature chain when the certificate behind it is rotated, expires or is revoked** — and the chain is
defined to run *"the last receipt for the same company in the same cash register"* (V-10 §2.1 nr. 6,
per 2a §6), with no re-seeding rule for a key change.

What the format gives us to work with: `keyVersion` is a mandatory per-transaction field alongside
`certificateData` and `signature` (2a §6, V-02). The evident intent is that a verifier follows
`keyVersion` to the right certificate. That reading is **strongly implied but nowhere stated**, and
three practical questions follow from it:

- Does the chain **continue unbroken** across a key change (new `keyVersion`, `previous_signature`
  still the prior receipt's), or must it re-seed with `'0'`?
- Must a **superseded certificate** remain retrievable for the full retention period so historical
  transactions stay verifiable? (Almost certainly yes — otherwise five-year-old journals become
  unverifiable — but "almost certainly" is not a specification.)
- On **revocation**, do already-signed transactions remain valid (signed while the certificate was
  good), or does revocation taint the trail?

Certificates last **3 years** (V-12), so **every deployment will hit this**, and the mandatory
5-year retention means a rotation boundary sits inside every café's retention window. Tracked as
**U16**. It does not block 2b's schema — `keyVersion` is already a required column either way — but
2b **must not assume** one unbroken chain per `(company, register)` for all time. The safe design is
to make chain-segment boundaries *representable*, and resolve the semantics before the first
rotation, not at it.

---

## 5. The OCES3 VOCES acquisition path — *criterion 5*

| Question | Answer | Grade |
|---|---|---|
| **Issuer** | **MitID Erhverv**, operated by **Digitaliseringsstyrelsen** (certificate operations by **IN Groupe**). OCES2/NemID certificates were blocked **31/10/2023**; **OCES3 is the standard** (V-01, V-12) | A |
| **Which certificate** | **Organisationscertifikat** — represents the organisation, *"indeholder typisk kun organisationens navn, CVR-nummer og en e-mailadresse"*. (A **systemcertifikat** is a specialisation identifying a specific system.) This is the OCES3 successor to VOCES and satisfies § 64 nr. 1's "identifies the supplier" (V-12) | A |
| **Prerequisites** | The organisation must be joined to MitID Erhverv (CVR + MitID-based enrolment), and the order is placed by a user holding the **brugeradministrator** role. Ordering is self-service in the MitID Erhverv UI (V-12, V-13) | A |
| **Cost** | **Tilslutning 0 kr. · Organisationscertifikat 20 kr. ex moms per issuance** · users 1–3 free, 20 kr each beyond · advanced support (certificates/API) **1.077 kr/hour**, urgent **1.797 kr/hour** (V-14) | A |
| **Validity / renewal** | **3 years**, renewable in-product ("Forny certifikat"); can be revoked ("spærre") by the administrator (V-12, V-13) | A |
| **Lead time** | **Not published.** Self-service ordering with retrieval by e-mail or in-product notification implies same-day-to-days, not weeks — but no SLA is stated. Practically bounded by MitID Erhverv **enrolment**, not by issuance. See **U18** | C (inference, flagged) |
| **🔑 Test certificate for development?** | **YES.** MitID Erhverv publishes an **integrationstestmiljø**: *"Opret en testorganisation i integrationstestmiljøet, hvor I kan teste udstedelse af certifikater"* (V-12) | A |

> ### The item 1 §11 risk-1 spike is procurable, cheap, and unblocked.
> It needs a MitID Erhverv test organisation (free), or a real organisationscertifikat for **20 kr**.
> There is **no procurement barrier, no meaningful cost, and no long lead time** — the only
> prerequisite is that the company is enrolled in MitID Erhverv with a brugeradministrator.
> This retires the acquisition half of the risk. The *signing-correctness* half stays open and is
> owned by 2b (2a's U11 / condition 3).

**Update to 2a's condition 3:** the validation script has moved — V-01 records *"Scriptet er ændret
til **version 1.0.9** den **12. juni 2026**"*, with a separate **krypterings-verifikationsscript**
that *"tester udelukkende signatur-algoritmen og certifikat"*. That second script is the sharper
instrument for the double-hash trap (2a §6 trap 1). 2b should validate against **v1.0.9**, not
whatever 2a saw.

---

## 6. Consequences of non-compliance — *criterion 6*

### 6.1 The operator

| Consequence | Provision | Detail | Grade |
|---|---|---|---|
| **Daily coercive fines** | **momsloven § 77** | *"Told- og skatteforvaltningen kan pålægge **ejeren af en virksomhed eller den ansvarlige daglige ledelse** heraf **daglige bøder** for manglende efterlevelse af påbud udstedt i medfør af … § 55 c, stk. 1, § 55 d … eller regler udstedt i medfør af § 55 e. Dagbøderne ifaldes, indtil påbuddet eller pligten efterkommes. De daglige bøder skal udgøre **mindst 1.000 kr. pr. dag**."* | A |
| **Criminal fine** | **momsloven § 81** | *"Med bøde straffes den, som forsætligt eller groft uagtsomt … overtræder … § 55 d …"* (nr. 2) and *"undlader at efterkomme et påbud efter … § 55 c, stk. 1, eller en pligt efter regler udstedt i medfør af § 55 e"* (nr. 5) | A |
| **Criminal fine, order breach** | **momsbek. § 140** | *"Medmindre højere straf er forskyldt efter momslovens § 81, straffes med **bøde** den, der **forsætligt eller groft uagtsomt** … overtræder … **§§ 62-64** … i denne bekendtgørelse."* | A |

Note the mental-element threshold: **§ 140 and § 81 both require intent or gross negligence.** A café
that bought in good faith a system it reasonably believed compliant is not obviously caught. § 77's
daily fines carry no such threshold but require an **order** first — so the realistic sequence is
*order → non-compliance → ≥1.000 kr/day until fixed*, rather than a fine out of nowhere.

**Fine levels are not quantified here.** The indicative *ordensbøde* levels live in Den juridiske
vejledning A.C.3.5.4.4, named in §0 as not read.

### 6.2 The supplier — us

**No statutory penalty in momsloven or momsbekendtgørelsen attaches to the supplier.** §§ 77, 81 and
§ 140 address the business, its owner, or its daily management. We are not a duty-holder there.

Our exposure is of three other kinds:

1. **Market withdrawal on key compromise** (V-10 §3.5) — the concrete one. Not a fine; an obligation
   to *"rectify the deficiency or withdraw the cash register system from the market"*, plus notify the
   CA without undue delay. Under a supplier-held certificate this is **fleet-wide by construction**.
2. **Contractual and commercial.** If our system causes a café to breach, the loss is theirs and the
   claim is against us on ordinary contract/product terms. This is the real financial exposure and it
   is unbounded by anything in the VAT rules. It is also the reason customers ask for ISAE 3000
   erklæringer even though nobody requires them.
3. **Conditional: bogføringsloven.** If **U15** resolves against us, § 19's duties attach — including
   marketing without notification, which is a breach at the moment of first sale.

> **The asymmetry the SPEC named (§1) is confirmed, and it is the right way round.** The binding risk
> is **not** "may we sell it" — we may. It is **"would buying it harm our customer"**: a café running
> a non-conforming system faces ≥1.000 kr/day and criminal fines, while we face no statutory penalty
> at all. That is precisely why the § 64 conformance work is existential to the product rather than
> merely regulatory hygiene, and why it belongs ahead of features.

---

## 7. Verdict on item 2b — *criterion 7*

> ### ✅ **CLEAR WITH CONDITIONS.** 2b may freeze the event contract. The certificate model is **supplier-held OCES3 VOCES**, modelled per-tenant.

Nothing found in this pass blocks the event schema. The one genuinely unresolved question (**U15**,
bogføringsloven § 19) bears on go-to-market, not on what the journal records — and it is not made
better or worse by 2b proceeding.

**The conditions, each checkable at 2b's spec gate:**

1. **Certificate subject is per-tenant configuration, not a constant.** The signing port resolves
   certificate + key per `(company, cash register)`. In Milestone 1 every lookup returns the supplier
   certificate. No `SUPPLIER_CERT` global; nothing baked into the signer's construction. *(§3.2 — the
   one condition with a real migration cost if skipped.)*
2. **Do not collapse the two identities.** The **certificate** identifies *us* (the leverandør); the
   signed string's **`companyIdent`** is the **café's CVR**. Two different values, two different
   meanings, in one signature. *(§2.1)*
3. **`keyVersion` is load-bearing, and chain segments must be representable.** 2b must not assume one
   unbroken signature chain per `(company, register)` for all time; certificates expire every 3 years
   inside a 5-year retention window. Resolving the semantics is **U16**, not 2b's job — but the
   schema must not foreclose it. *(§4.1)*
4. **Validate against script v1.0.9 (12/06/2026)**, and use the separate
   **krypterings-verifikationsscript** for the double-hash construction. This *replaces* 2a's
   condition 3 wording, which predates the update. *(§5)*
5. **Carry 2a's four conditions unchanged** — corrected 27-row §A, D-04's two scopes, the signing
   spike's acceptance test, and D3's re-based rationale. Nothing here disturbs them.

**What this verdict does not authorise.** It does not decide tables, types or module boundaries; it
does not ratify D1–D3 (2b's own gate); it does not resolve U15, U16 or U17; and it is **not legal
advice** — see §9.

---

## 8. Remaining unknowns — *criterion 8*

| ID | Unknown | Cost to close | Blocks 2b? |
|---|---|---|---|
| **U15** | ⚠️ **Whether POS-all-in-one is a "digitalt bogføringssystem" under bogføringsloven § 2 nr. 6, triggering § 19's pre-market notification to Erhvervsstyrelsen.** The literal definition fits; § 15's content and BEK 97/2023's *"bogføre"* point away. §1.2 | Written enquiry to Erhvervsstyrelsen, **plus** the Danish advisor. Days to weeks. | **No.** Bears on go-to-market, not the schema. ⚠️ **Blocks GA** if it resolves against us. **Highest-value question for the advisor.** |
| **U16** | **Journal continuity across certificate expiry / rotation / revocation** — does the chain continue or re-seed; must superseded certificates stay retrievable for 5 years; do revoked-but-then-valid signatures survive. §4.1 | Query `digital.salg@sktst.dk` (support: Mon/Wed 10–12, Thu 14–16, +45 72 37 78 97) | **No** — `keyVersion` is required regardless. But 2b must keep segment boundaries representable (condition 3). |
| **U17** | What V-10 §3.2's *"industry agreement with the participation of the Danish Tax Authority"* is, and whether the supplier-held model needs any notification to or agreement with Skattestyrelsen | Same enquiry as U16 | **No.** Supplier-held keeps the key with us, so the sharing prohibition is not engaged. |
| **U14** | **Which bekendtgørelse rewrote momsbekendtgørelsen § 65 into branchekoder** (effective 01/01/2025), and whether it also touched § 64. Retsinformation's search API and SPA both defeated retrieval. §0 | Open the høringsportal draft (`Hearing/Details/69289`), or browse retsinformation manually | **No** — § 64's number is confirmed current by authority pages read today. **Citation hygiene**: 2b should not cite "BEK 1435/2023 § 64" as *the* consolidated text without this. |
| **U18** | **Certificate issuance lead time** — no SLA published; self-service ordering implies same-day-to-days, gated by MitID Erhverv enrolment rather than issuance | Order one in the free integration test environment and time it | **No.** Cost is 20 kr; the spike is unblocked either way. |
| **U6** | ✅ **CLOSED** by §3.2 — supplier-held, per-tenant modelled. | — | — |
| **U2** | ⏩ **Partially closed opportunistically** (SPEC §3 permits): § 65's branchekoder are now known — **47.11.10, 47.11.20, 56.11.10, 56.11.90, 56.12.00, 56.30.10, 56.30.20**, with door-to-door and internet retail excluded for 47.11.10/47.11.20 and supermarkets excluded for 47.11.20 (V-01, **B**). The **DKK 10m turnover ceiling** (momsloven § 55 e) and the exact measurement basis remain open. | Read § 65 as amended (see U14) | No |
| **U7 / U8** | Carried unchanged. U7 (offline chaining) is now **sharper**: §3.2 shows the certificate model is the fork, and keeping it per-tenant is what keeps Milestone 3 cheap. | — | No |

*This section is deliberately not empty, per item 1's convention. **U15 is the one I would close first**
— it is the only finding in this pass that could invalidate the milestone rather than delay it.*

---

## 9. What this pass is not

**Engineering input with citations, not a compliance ruling** — SPEC §5, restated. Two places where
that caveat is doing real work rather than sitting decoratively:

- **U15** is a genuine statutory ambiguity. The reading that we sit outside bogføringsloven § 19 is
  the better one, but it is *interpretation against a literal definition we satisfy*. It has been
  priced, not resolved.
- **§4.1's `keyVersion` reading** is inference from field semantics, not a stated rule.

Item 1 already flagged **external professional sign-off** as a pre-launch gate. This pass sharpens
the question for that advisor rather than replacing them. **The three questions worth an advisor's
time, in order:** U15, then U16, then whether choosing the supplier certificate carries any transfer
of § 64 liability (§2.1's open half — nothing suggests it does, and no provision says so).

## 10. Scope compliance — *criterion 10*

**No code was written.** No schema, migration, stub, scaffolding or test. The pass stayed read-only
with respect to production files. One planning artifact was written — **this file**. `SPEC.md` §7's
approval box was ticked to record the human approval that authorised the pass. 2b's design was not
touched; certificate *procurement* was documented, not performed; U7 and U8 were not reopened beyond
criterion 3's Milestone 3 implication.

## 11. Exit gate

- [x] Searched-for negative established, with what was searched recorded (§1)
- [x] Supplier/operator split enumerated; *"eller leverandøren"* addressed explicitly (§2)
- [x] U6 closed to a **decision** with trade-offs and the Milestone 3 implication (§3)
- [x] Key custody stated to implementable depth, incl. rotation/revocation gap (§4)
- [x] OCES3 acquisition path documented, test certificate confirmed to exist (§5)
- [x] Consequences of non-compliance recorded, operator and supplier (§6)
- [x] Verdict on 2b written in one of the three permitted forms (§7)
- [x] Unknowns listed with cost to close and whether each blocks 2b (§8)
- [x] Every source recorded with URL, date, retrieval method; unreachable ones named individually (§0)
- [x] No code (§10)
- [ ] **Human reviews these findings** ← *item 9's exit gate*
