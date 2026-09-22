# Architecture — POS-all-in-one

> **Status: seed, not a design.** Written at `/new-project` (Level 1) only to inform roadmap
> ordering. Component boundaries here are deliberate and load-bearing; the internals are not
> decided. solution-lead fleshes this out at the first `/checkpoint`, from what was actually built.
> **A stale diagram is a bug** — see the `agent-team:diagrams` skill.
>
> Derived from `PROJECT.md` §5 (constraints) and §6 (risks).
>
> **Checkpoint 2026-08-16 (item 1).** Still a seed — no code exists yet, so nothing here is
> "from what was actually built." This pass folded in the compliance findings that item 1 produced:
> a **correction** to the tamper-evidence claim (see the callout below), signing added to the
> component and critical-path views, the export port split into its statutory and commercial
> outputs, and the open-questions list re-scored (1 and 3 answered, 5–7 added).
>
> **Checkpoint 2026-08-22 (item 2a).** Item 1's findings were written from **search summaries**;
> item 2a opened the primary sources directly and **corrected five schema-affecting points**. This
> pass discharges the correction `FIELD-CONTRACT.md` §G carried here as *"still outstanding"*, and
> applies the confirmed text: the certificate is **OCES3 VOCES only** (the eIDAS alternative did not
> exist), the consecutive number and the signature chain have **two different scopes**, the
> provision is **§ 64 of BEK nr 1435 af 29/11/2023** (item 1 cited the wrong bekendtgørelse), and
> three further journalled facts are mandated. Source:
> `.planning/compliance-confirmation-pass/CONFIRMATIONS.md`.
>
> **Checkpoint 2026-09-01 (item 9).** Still a seed — no code exists yet. This pass closes **open
> question 6** (certificate custody) to a decision and turns it into a **structural constraint on
> the signing port**: the certificate + key are resolved **per `(company, cash register)`**, never a
> global constant, even though in Milestone 1 every lookup returns the same supplier certificate.
> That indirection is what keeps Milestone 3's offline fork (open question 5) a config change rather
> than a fleet-wide re-signing migration. Two identities now coexist inside one signature — the
> **certificate** is *us*, `companyIdent` is the **café's CVR**. Open question 9 is added for chain
> continuity across certificate rotation. Source:
> `.planning/vendor-registration-regime/FINDINGS.md` (§3.2, §4.1).

## The one idea

Everything hangs off an **append-only sale event log**, with all readable state (tabs, totals,
reports, receipts) as **projections** over it. This single choice pays for three things at once:

- **half** of the tamper-evidence Danish rules require — the immutability half (PROJECT.md C1, R1);
- **future offline-first** sync — replayable, idempotent, client-generated IDs (C3, R2),
- **re-derivable historical receipts**, because the tax rule is recorded on the event (C7).

If any part of the system mutates a sale in place, that is an architecture violation, not a detail.

> ### ⚠️ Corrected 2026-08-16 (item 1), **confirmed and re-corrected 2026-08-22** (item 2a)
>
> This section once claimed the append-only log delivers "the tamper-evident audit trail Danish
> rules require." **That was wrong.** Item 1 established why; item 2a then read the provision itself
> and confirmed the finding **verbatim at the highest grade** — while correcting three details item 1
> got wrong.
>
> **Momsbekendtgørelsen § 64 mandates a specific mechanism**, not merely an outcome: each
> transaction's data must be **digitally signed** (**RSA-SHA512-3072**) and each signature must
> **chain onto the previous transaction's signature**, created **at transaction finalisation — never
> batched**.
>
> Append-only proves *we did not rewrite our own database*. The rules additionally require proof
> verifiable by an auditor **who does not trust our database at all**. That is what the chained
> signature provides, and nothing in the original design supplied it.
>
> **Three corrections from reading the source** (`CONFIRMATIONS.md` §9 — all schema-affecting):
>
> - **The provision is § 64 of BEK nr 1435 af 29/11/2023.** Item 1 cited BEK 808/2015, whose § 64
>   is about foreign businesses under the special schemes. Every §A row rested on that citation.
> - **The certificate is OCES3 VOCES — only.** The "or eIDAS at corresponding security level"
>   alternative **does not appear in the provision** and is withdrawn; OCES2 has been invalid since
>   31/10/2023. This narrows the signing port's driver contract rather than widening it.
> - **Two scopes, not one.** The **consecutive number** is unique per **CVR**; the **signature
>   chain** is scoped per **(company, cash register)**. Item 1 conflated them into "(CVR, cash
>   register)". Collapsing them into one key would breach § 64 nr. 2 litra b.
>
> **The event log therefore carries signature material as first-class content**, not as an
> add-on: `signature`, `previous_signature` (chain head = the literal one-character string `0`), the
> certificate/key identifier in force, the per-CVR consecutive number, register identity, and staff
> identity. § 64 additionally requires **payment method per transaction**, **X/Z-report generation**
> and **every clock adjustment** to be journalled events — obligations the first draft of §A missed.
> See `FIELD-CONTRACT.md` §A (now **27 rows**, not 17).
>
> ⚠️ **Implementation trap, recorded here because it is invisible in prose:** Skattestyrelsen's own
> reference code signs **SHA-512(SHA-512(message))** — it digests the message, then passes that
> digest to a signer that hashes again. A textbook-correct single-hash signature **cannot be
> verified by the authority**. `CONFIRMATIONS.md` §6 has the exact canonical form and both traps.

## Component view

```mermaid
flowchart TB
    subgraph client["Client — tablet-first PWA (C4)"]
        POS["POS surface<br/>order · tab · split · pay"]
        ADMIN["Back-office surface<br/>menu · prices · VAT class"]
        KDS["Kitchen surface<br/>ticket display"]
        RPT["Day-end surface<br/>shift · cash count · Z-report"]
    end

    subgraph api["API — one service, no microservices at this size"]
        CMD["Command handlers<br/>validate → append"]
        QRY["Query handlers<br/>read projections"]
        AUTH["Staff identity<br/>PIN · per-action authority (C6)"]
    end

    subgraph core["Domain core — the bet (R2)"]
        LOG[("Event log<br/>append-only · client IDs<br/>idempotent replay")]
        PROJ["Projections<br/>tabs · totals · reports"]
        TAX["Tax engine<br/>rule recorded per line (C7)"]
        SIGN["Signing + chaining<br/>OCES3 VOCES · RSA-SHA512-3072<br/>chain per (company, register)<br/>cert+key resolved PER TENANT<br/>MANDATED (mombek. § 64)"]
    end

    subgraph ports["Ports — boundaries chosen now, drivers added later"]
        PAY["Payment port (C2)"]
        DEV["Device port (C4)"]
        EXP["Export port (C1)<br/>two distinct outputs"]
    end

    subgraph drivers["Drivers — milestone 1 vs later"]
        CASH["cash + manual card<br/>M1"]
        TERM["terminal / MobilePay<br/>later"]
        BROW["browser print<br/>M1"]
        USB["USB printer · drawer<br/>later, desktop shell"]
        BOOK["bookkeeper export<br/>commercial · M1"]
        SAFT["SAF-T Cash Register XML<br/>statutory · shape fixed by SKAT"]
    end

    POS & ADMIN & KDS & RPT --> CMD & QRY
    CMD --> AUTH
    CMD --> TAX --> SIGN --> LOG
    LOG --> PROJ --> QRY
    CMD --> PAY
    CMD --> DEV
    QRY --> EXP
    PAY -.-> CASH
    PAY -.-> TERM
    DEV -.-> BROW
    DEV -.-> USB
    EXP -.-> BOOK
    EXP -.-> SAFT

    classDef later stroke-dasharray: 5 5
    class TERM,USB later
```

**Note the two export drivers.** The statutory **SAF-T Cash Register XML** and the commercial
**bookkeeper export** are different artifacts for different consumers. Shipping the second does not
discharge the first (`RESEARCH.md` §6, `FIELD-CONTRACT.md` E-08).

Dashed drivers are deliberately absent from milestone 1 (PROJECT.md C2, C4). The **ports** exist
in milestone 1 regardless — that is what makes their arrival an implementation rather than a
redesign (R3).

## Critical path — a sale, from first tap to closed tab

```mermaid
sequenceDiagram
    autonumber
    actor S as Server (PIN)
    participant P as POS surface
    participant C as Command handler
    participant T as Tax engine
    participant L as Event log
    participant J as Projections
    participant K as Kitchen surface

    S->>P: add items to a tab
    P->>C: AppendOrderLines {clientEventId, staffId, tabId}
    C->>T: price + VAT class per line
    T-->>C: line totals, tax rule recorded on the line
    C->>L: append OrderLinesAdded (idempotent on clientEventId)
    L-->>J: project → open tab, running total
    J-->>K: routed ticket items
    J-->>P: tab state

    Note over S,P: later — possibly a different staff PIN (C6)
    S->>P: split the bill, take payment
    P->>C: SettleTab {clientEventId, splits[], tenders[]}
    C->>C: manager PIN if discount/void present
    C->>L: append TenderCaptured ×N, SaleClosed
    Note over C,L: on finalisation — sign(prev signature ‖ transaction fields)<br/>chain per (company, register) · number per CVR<br/>Mandated, never batched
    L-->>J: project → receipt, Z-report totals
    J-->>P: receipt (re-derivable, unbroken sequence)
```

The replayability of this path is the acceptance test for R2: the same event stream must always
produce byte-identical projections.

**Signing sits on the write path, and that has a cost.** Because each signature covers the previous
one, **finalisation within a single register is inherently serialised**. That is a real constraint
on concurrency (open question 2 below) and the largest known threat to offline-first (question 5).

## Candidate stack — proposed, not decided

Stack is tech-lead's call at the first `/plan`; recorded here only so the roadmap's estimates and
ordering mean something.

| Layer | Candidate | Why it fits the constraints |
|-------|-----------|------------------------------|
| Client | TypeScript + React, PWA, tablet-first | C4 one codebase; a later Tauri/Electron shell wraps it for USB hardware |
| API | TypeScript (Node) — one deployable | Same language across the codebase; the system is not big enough to justify services |
| Store | Postgres — event table + projection tables | Append-only writes and derived reads in one transactional store; no second technology to operate |
| Desktop shell | Tauri or Electron, later milestone | C4; deferred until hardware needs it |

**Deliberately not chosen now:** an event-store product, a message broker, a microservice split, or
a mobile-native client. Each is a plausible later step and none is needed to satisfy C1–C7.

## Open questions

Re-scored at checkpoint 2026-08-22 against item 2a's confirmations, and again at checkpoint
2026-09-01 against item 9's findings (6 answered, 5 sharpened, 9 added).

1. ✅ **Answered — residue now discharged.** What the Danish e-journal obliges the event schema to
   contain (R1). The four confirmations that gated the schema freeze (**U0, U1, U3, U4**) are
   **all closed** by item 2a; `CONFIRMATIONS.md` §11 records the verdict *"the event contract may
   freeze"*, subject to human approval. Authority: `FIELD-CONTRACT.md` §A as revised (27 rows).
2. ⬜ Whether projections rebuild synchronously in-transaction or asynchronously — affects tab
   latency under concurrent staff. **Now interacts with signing:** finalisation is serialised per
   register regardless of how projections rebuild.
3. ✅ **Answered — and corrected 2026-08-22 to two distinct scopes.** Neither guarantee is global:
   - the **consecutive transaction number** is unique per **CVR** (§ 64 nr. 2 litra b);
   - the **signature chain** links *"the last receipt for the same company in the same cash
     register"* — per **(company, cash register)**.

   Item 1 recorded a single "(CVR, cash register)" scope; **that conflation is the correction.**
   Consequences: a `cash_register` entity must exist in milestone 1 even with one store and one
   register; the consecutive number **is** load-bearing business logic, in tension with C3's "no
   server-generated autoincrement is load-bearing", so it must be generated deterministically,
   never by a global DB sequence — and its **per-CVR** uniqueness domain spans registers, which is
   the harder of the two constraints.
4. ⬜ Kitchen surface as a browser page vs a printed ticket first.
5. ⬜ **How does the per-register signature chain survive offline operation?** An offline register
   cannot chain onto a sequence it cannot observe. Largest known threat to C3's funded offline-first
   milestone (`RESEARCH.md` U7). Must be answered before milestone 3, and ideally understood before
   the event contract freezes. **Unchanged by item 2a** — the guideline does not address it.
   **Sharpened 2026-09-01 by item 9:** the *certificate model* is the fork. Skattestyrelsen
   recommends the **trader's own** certificate for offline solutions not cloud-connected to the
   supplier, so an offline register may need to sign under a different subject than an online one.
   Question 6's per-tenant resolution is precisely what keeps that a configuration change.
6. ✅ **Answered 2026-09-01 — closed to a decision, and it became a structural constraint.**
   Certificate custody for a multi-tenant cloud POS is **supplier-held OCES3 VOCES**, with the
   certificate subject modelled as **per-tenant configuration**. The cost argument that seemed to
   decide this is dead — an organisationscertifikat is **20 kr**, so "one is cheaper than many"
   decides nothing. The real driver is **blast radius**: signaturvejledning v1.5.2 §3.5 obliges the
   supplier to rectify or **withdraw the system from the market** on key compromise, which under a
   genuinely shared certificate is fleet-wide by construction.

   **What this obliges of the signing port**, and it is not optional:
   - Certificate + private key are resolved **per `(company, cash register)`**. In Milestone 1 every
     lookup returns the supplier certificate. **No `SUPPLIER_CERT` global, nothing baked into the
     signer's construction** — this is the one condition with a real migration cost if skipped.
   - **Two identities coexist in one signature and must not be collapsed:** the **certificate**
     identifies *us* (the leverandør, permitted by § 64 nr. 1's *"eller leverandøren"*); the signed
     string's **`companyIdent`** is the **café's CVR**. Different values, different meanings.
   - Key custody is a supplier obligation: *"the private key is the supplier's unique knowledge,
     properly protected in the software environment"* — storage, access control, rotation and
     revocation are ours to run. → `FINDINGS.md` §3–§4.

   The end-to-end spike is now **procurable and unblocked**: free MitID Erhverv integration test
   environment, 20 kr for a real certificate, no lead-time barrier (`FINDINGS.md` §5).
7. ⬜ **Does momsloven § 55 d's duty to integrate digital payment solutions bite on us or on the
   operator's terminal setup?** Constrains the payment port's contract (R3) and sits in tension with
   C2's "payments start unintegrated" (`RESEARCH.md` §8.2, U8). **Not re-read by item 2a** — out of
   its scope, still open.
8. 🆕 **Does our signer reproduce Skattestyrelsen's double-hash construction byte-for-byte?**
   Not a design question — an **acceptance test**. The authority publishes a signature validation
   script and a sample `saf-t.zip`, and names "not using it" as a classic pitfall. **D1's dev-key
   signer is not done until it validates against that script** (`CONFIRMATIONS.md` U11). Belongs to
   item 2b, recorded here because it constrains the signing port's shape.
9. 🆕 **Does the signature chain survive certificate rotation, and how?** OCES3 certificates expire
   every **3 years**; the journal must be retained **5**. So a `(company, register)` chain
   *necessarily* spans more than one certificate within its own retention window. Does the chain
   continue across the boundary or re-seed? Must superseded certificates stay retrievable for
   verification? Do signatures made before a revocation survive it? **No source answers this**
   (`FINDINGS.md` §4.1, U16 — the reading there is inference from field semantics, not a stated
   rule). 2b's job is **not** to resolve it, but the schema must not foreclose it: `keyVersion` is
   load-bearing, and **chain segment boundaries must be representable**.

> **The ERD is `docs/ERD.md`.** It was item 2b's deliverable (U-6), drawn from the frozen event
> contract, and is machine-checked against every migration in `db/migrations/` (currently `0001`
> and `0002`) by `tests/compliance/field-contract.test.ts`. This note used to say no ERD existed,
> which was true before 2b.
