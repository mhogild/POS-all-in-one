# Architecture — POS-all-in-one

> **Status: seed, not a design.** Written at `/new-project` (Level 1) only to inform roadmap
> ordering. Component boundaries here are deliberate and load-bearing; the internals are not
> decided. solution-lead fleshes this out at the first `/checkpoint`, from what was actually built.
> **A stale diagram is a bug** — see `.claude/skills/diagrams/SKILL.md`.
>
> Derived from `PROJECT.md` §5 (constraints) and §6 (risks).
>
> **Checkpoint 2026-08-16 (item 1).** Still a seed — no code exists yet, so nothing here is
> "from what was actually built." This pass folded in the compliance findings that item 1 produced:
> a **correction** to the tamper-evidence claim (see the callout below), signing added to the
> component and critical-path views, the export port split into its statutory and commercial
> outputs, and the open-questions list re-scored (1 and 3 answered, 5–7 added).

## The one idea

Everything hangs off an **append-only sale event log**, with all readable state (tabs, totals,
reports, receipts) as **projections** over it. This single choice pays for three things at once:

- **half** of the tamper-evidence Danish rules require — the immutability half (PROJECT.md C1, R1);
- **future offline-first** sync — replayable, idempotent, client-generated IDs (C3, R2),
- **re-derivable historical receipts**, because the tax rule is recorded on the event (C7).

If any part of the system mutates a sale in place, that is an architecture violation, not a detail.

> ### ⚠️ Corrected at checkpoint, 2026-08-16 — append-only is **not** sufficient on its own
>
> This section previously claimed the append-only log delivers "the tamper-evident audit trail
> Danish rules require." **That was wrong**, and item 1's compliance research established why
> (`.planning/danish-compliance-research/RESEARCH.md` §4).
>
> **Momsbekendtgørelsen § 64 mandates a specific mechanism**, not merely an outcome: each
> transaction's data must be **digitally signed** (OCES, or eIDAS at corresponding security level
> or higher; RSA-SHA512-3072), and each signature must **chain onto the previous transaction's
> signature**, scoped per **(CVR, cash register)**, created **at transaction finalisation**.
>
> Append-only proves *we did not rewrite our own database*. The rules additionally require proof
> verifiable by an auditor **who does not trust our database at all**. That is what the chained
> signature provides, and nothing in the original design supplied it.
>
> **The event log therefore carries signature material as first-class content**, not as an
> add-on: `signature`, `previous_signature` (or an explicit chain-head marker), the certificate/key
> identifier in force, the per-register consecutive number, register identity, and staff identity.
> See `.planning/danish-compliance-research/FIELD-CONTRACT.md` §A.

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
        SIGN["Signing + chaining<br/>OCES/eIDAS · per register<br/>MANDATED (mombek. § 64)"]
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
    Note over C,L: on finalisation — sign(transaction ‖ prev signature),<br/>per (CVR, cash register). Mandated, not optional.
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

Updated at checkpoint 2026-08-16 against item 1's findings.

1. ✅ **Answered (with residue).** What the Danish e-journal obliges the event schema to contain
   (R1) — see `.planning/danish-compliance-research/RESEARCH.md` and `FIELD-CONTRACT.md` §A.
   **Residue:** four confirmations (U0, U1, U3, U4) still gate the schema freeze — see ROADMAP
   item 2's entry conditions.
2. ⬜ Whether projections rebuild synchronously in-transaction or asynchronously — affects tab
   latency under concurrent staff. **Now interacts with signing:** finalisation is serialised per
   register regardless of how projections rebuild.
3. ✅ **Answered.** The unbroken-sequence guarantee is **per (CVR, cash register)**, not global —
   materially cheaper under concurrent staff than a single global sequence. Two consequences: a
   `cash_register` entity must exist in milestone 1 even with one store and one register; and the
   per-register consecutive number **is** load-bearing business logic, in tension with C3's "no
   server-generated autoincrement is load-bearing" — so it must be generated deterministically per
   register, never by a global DB sequence.
4. ⬜ Kitchen surface as a browser page vs a printed ticket first.
5. 🆕 **How does the per-register signature chain survive offline operation?** An offline register
   cannot chain onto a sequence it cannot observe. Largest known threat to C3's funded offline-first
   milestone (`RESEARCH.md` U7). Must be answered before milestone 3, and ideally understood before
   the event contract freezes.
6. 🆕 **Certificate custody for a multi-tenant cloud POS** — one supplier certificate across all
   customer cafés, or one per erhvervsdrivende/CVR? The signature guideline requires the supplier to
   hold the private key as "their unique knowledge", properly protected (`RESEARCH.md` U6). Needs a
   real end-to-end spike: obtain a test certificate, sign a transaction, verify the chain.
7. 🆕 **Does momsloven § 55 d's duty to integrate digital payment solutions bite on us or on the
   operator's terminal setup?** Constrains the payment port's contract (R3) and sits in tension with
   C2's "payments start unintegrated" (`RESEARCH.md` §8.2, U8).
