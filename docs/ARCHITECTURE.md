# Architecture — POS-all-in-one

> **Status: seed, not a design.** Written at `/new-project` (Level 1) only to inform roadmap
> ordering. Component boundaries here are deliberate and load-bearing; the internals are not
> decided. solution-lead fleshes this out at the first `/checkpoint`, from what was actually built.
> **A stale diagram is a bug** — see `.claude/skills/diagrams/SKILL.md`.
>
> Derived from `PROJECT.md` §5 (constraints) and §6 (risks).

## The one idea

Everything hangs off an **append-only sale event log**, with all readable state (tabs, totals,
reports, receipts) as **projections** over it. This single choice pays for three things at once:

- the **tamper-evident audit trail** Danish rules require (PROJECT.md C1, R1),
- **future offline-first** sync — replayable, idempotent, client-generated IDs (C3, R2),
- **re-derivable historical receipts**, because the tax rule is recorded on the event (C7).

If any part of the system mutates a sale in place, that is an architecture violation, not a detail.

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
    end

    subgraph ports["Ports — boundaries chosen now, drivers added later"]
        PAY["Payment port (C2)"]
        DEV["Device port (C4)"]
        EXP["Export port (C1)"]
    end

    subgraph drivers["Drivers — milestone 1 vs later"]
        CASH["cash + manual card<br/>M1"]
        TERM["terminal / MobilePay<br/>later"]
        BROW["browser print<br/>M1"]
        USB["USB printer · drawer<br/>later, desktop shell"]
        BOOK["bookkeeper export<br/>M1"]
    end

    POS & ADMIN & KDS & RPT --> CMD & QRY
    CMD --> AUTH
    CMD --> TAX --> LOG
    LOG --> PROJ --> QRY
    CMD --> PAY
    CMD --> DEV
    QRY --> EXP
    PAY -.-> CASH
    PAY -.-> TERM
    DEV -.-> BROW
    DEV -.-> USB
    EXP -.-> BOOK

    classDef later stroke-dasharray: 5 5
    class TERM,USB later
```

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
    L-->>J: project → receipt, Z-report totals
    J-->>P: receipt (re-derivable, unbroken sequence)
```

The replayability of this path is the acceptance test for R2: the same event stream must always
produce byte-identical projections.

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

## Open questions this seed cannot answer

1. What the Danish e-journal obliges the event schema to contain (R1) — blocks freezing the log
   contract.
2. Whether projections rebuild synchronously in-transaction or asynchronously — affects tab
   latency under concurrent staff.
3. The receipt-numbering scheme's exact unbroken-sequence guarantee under concurrency.
4. Kitchen surface as a browser page vs a printed ticket first.
