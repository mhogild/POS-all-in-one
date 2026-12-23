# ROADMAP.md — POS-all-in-one

**Level 1 artifact.** Derived from `PROJECT.md` (do not edit one without re-deriving the other).
Owner: product-manager; kept true by solution-lead at every `/checkpoint`.
**Written:** 2026-08-15 · **Status:** ✅ ordering signed off 2026-08-16

Each item below is one future **opportunity** — a bounded Level-2 slice that runs the full pipeline
`/discovery → /spec → /research → /plan → /build → /review → /checkpoint`. **Never spec more than one
item at a time.**

> **⚠ Team v1.2 (2026-08-27) added two gates upstream of this list.** An item may not reach `/spec`
> until it traces to an objective + key result in `.planning/STRATEGY.md` and its `DISCOVERY.md`
> verdict is *validated*. ✅ **`STRATEGY.md` exists since 2026-09-15** (D-88; retail first-class, D-89).
> Items 1, 2a, 9 and 2b closed before or during its writing, with no prediction to check (2b's
> `OUTCOME.md`: *too early to tell*); items **3, 4 and 6** are where value and usability are
> genuinely untested, and they get no waiver.

> **Numbers are IDs, not sequence positions** (since 2026-08-27). The running order is carried by
> the ▶ marker and the diagram below, not by the column. **Item 9 ran before 2b** — it depended on
> nothing, it read the same authority sources item 2a proved reachable from a local session, and
> its certificate-model answer was an **input** to 2b's contract rather than a consequence of it.
> Freezing the schema before deciding whose key signs it would have been the wrong order. ✅ **The
> resequence paid**: item 9 closed U6 to a decision that 2b now builds against, and added a
> per-tenant certificate condition that would have cost a migration to retrofit. Its ID stays 9 so
> every existing cross-reference keeps resolving.

## Ordering principle

Sequenced by **dependency and risk**, not by feature appeal. The two rules that produced this order:

1. **Retire a named risk before building on it.** R1 (Danish compliance) constrains the event
   schema, so it comes before the schema. R2 (the event core) is what everything reads from, so it
   comes before every feature.
2. **Reach a sellable slice early.** Item 4 is the first point where a café could take money for a
   coffee. Items 5–7 are elaborations on a working till, in descending order of how badly a real
   café needs them.

---

## Milestone 1 — a real café can run a real day

| # | Feature | Retires / depends on | Done when |
|---|---------|----------------------|-----------|
| **1** | ✅ **Danish compliance research spike** — **DONE 2026-08-16** | **R1 retired.** | ✅ Findings written up and human-approved: `.planning/danish-compliance-research/RESEARCH.md` + `FIELD-CONTRACT.md`. **No code**, as specified. **Headline: append-only alone does not satisfy Danish tamper-evidence — signing + chaining is mandated.** Four confirmations (U0/U1/U3/U4) carried into item 2's entry conditions. |
| **2a** | ✅ **Compliance confirmation pass** — **DONE, approved 2026-08-27** | Closes **U0/U1/U3/U4** — all four **closed**. Needs 1. **Blocks 2b.** | ✅ Sources opened directly for the first time in this project (16 primary documents, each with URL, date read and retrieval method); § 64 enumerated; SAF-T pinned at **v1.5.3**; the correction question answered both ways. `FIELD-CONTRACT.md` revised in place, §0 caveat **lifted**, §A grown **17 → 27 rows**. Verdict written: **the event contract may freeze**, on four conditions. **No code**, as specified. ✅ **Approved by the human 2026-08-27 — item 2b is open.** `.planning/compliance-confirmation-pass/CONFIRMATIONS.md` (§13 exit gate) + `SUMMARY.md`. |
| **9** | ✅ **Vendor & registration regime — may we legally sell this?** — **RESEARCH DONE 2026-08-27** · ⏳ **at its human gate** | Retires the last **business-viability** risk in Milestone 1. Depends on nothing. | ✅ **Yes — we may sell it.** No authority licenses, approves or registers POS suppliers under the VAT rules, and Skattestyrelsen states it affirmatively (*"Skattestyrelsen godkender ikke disse"*), established by a **recorded search**, grade **A**. **U6 closed to a decision:** supplier-held **OCES3 VOCES**, certificate subject modelled **per-tenant** — the driver is blast radius (guideline v1.5.2 §3.5 obliges market withdrawal on key compromise), not cost (a certificate is 20 kr). Verdict on 2b: **clear with conditions** (five). ⚠️ **But the negative is narrower than the question** — **bogføringsloven § 19** imposes a real pre-market notification duty on suppliers of digital *bookkeeping* systems, and whether a POS is caught is genuinely ambiguous. **Priced, not resolved: U15.** **No code**, as specified. `.planning/vendor-registration-regime/FINDINGS.md` (§7 verdict, §8 unknowns) + `SUMMARY.md`. |
| **2b** | ✅ **Event core & sale contract** — **DONE 2026-09-30** | **R2 retired.** Needed 2a + 9. Blocks everything below. | ✅ Append-only journal, per-CVR gap-free numbering, per-(company, register) signature chain, money as integers, tax rule on the line, deterministic receipts, idempotent replay to byte-identical projections, corrections as further signed transactions. **11 units** (U-0…U-6, U-S1, U-4a…U-4d), last merge `2cd1222`, contract **v1.6.0**. **Phase verification V-1…V-8 all pass** (CI `36750485869`, both legs): byte-identical replay over two tenants / three registers; Skattestyrelsen's v1.0.9 pipeline *Signature check OK*. ⚠️ Immutability was **application-layer only** at close — **O-4 open** (D-108); DB triggers since D-211 and Postgres app-role separation since D-214; owner/superuser bypass remains. `.planning/event-core-sale-contract/SUMMARY.md`. |
| **3** | **Menu & catalogue admin** | Needs 2b. Blocks 4 (nothing to sell without it). | Owner creates categories, products, modifiers/variants, prices and a VAT class per item, unaided. |
| **4** | **Order entry & checkout — the sellable slice** | Needs 2b, 3. Exercises the payment port (C2). | A staff member builds an order, takes a cash or manually-confirmed card tender, and gets a compliant receipt. ⭐ **First point the product does its job.** ✅ **CLOSED FOR BUILD 2026-10-31 (checkpoint)** — U-K1…U-K6 on `main` (contract 1.19.0 / migration `0011` from this item; `main` is at 1.21.0): pricing, payment port (cash 50-øre round-down, manual card), order session, finalise/next/receipt, a Danish till web UI, a local 127.0.0.1 till server (9 routes, no correction route; human S-1 yes). ACs: 11 met, 2 met with notes (AC-11, AC-12), 0 unmet. **Not done in outcome terms:** all **PG17-unproven** (billing outage, D-224); U-K5b real-browser smoke **PARTIAL** (5 of 15 e2e cases unproven, D-440); **KR1.1/KR1.2 unmeasured**, UQ-1/UQ-2 sessions are the human's (S-3). Record: `.planning/checkout/SUMMARY.md`, `OUTCOME.md`. |
| **5** | **Staff PIN & authority** | Needs 2b, 4. | Per-employee PIN on a shared tablet; every sale attributed; manager PIN gates voids, refunds and discounts, each landing in the audit trail. ⚠️ **S-1 tripwire (D-107):** 2b's `recordCorrection` has no caller authorisation — exposing it through **any** route (HTTP, IPC, till UI, CLI) before this item lands is an ESCALATION S-1 stop (closed in code by U-A4a + U-A5b, row 42; stays a merge-queue tripwire until U-A4b). ✅ **CLOSED FOR BUILD 2026-11-01 (checkpoint)** — every READY unit on `main` (contract 1.30.0 from `main`; this item's bumps 1.15.0, 1.17.0, 1.18.0, 1.21.0, 1.23.0, 1.24.0, 1.26.0; migrations `0009`, `0010`): employee master data, PIN hashing, `verifyEmployeePin` with locks and a per-register throttle, operator sessions, sale attribution, the manager authority grant + core gate, `staff.manage` lifecycle, admin sign-in, and the till's PIN sign-in (13 routes, tiles + sign-in unauthenticated, rest bearer). ACs: SPEC 12 met / 2 with notes / 0 unmet; per-unit in `SUMMARY.md` §2. **Not done in outcome terms:** all **PG17-unproven** (D-224); **Playwright e2e for the till NOT RUN**; browser proof is two headless smokes (VERIFIED-WITH-NOTES; cash tender, headed Chrome, a11y, 60 s idle unproven); S-2 pepper custody and S-3 real staff data open; **no KR instrument shipped (never instrumented)**. Record: `.planning/staff-authority/SUMMARY.md`, `OUTCOME.md`. |
| **6** | **Open tabs & split bills** | Needs 4, 5 (splits and voids need authority). | A tab stays open across time and staff; splits by item or evenly; the defining café behaviour works end to end. **Discovery 2026-10-31: PIVOTED** to the counter moment 'an order not paid in one go' (split by item, even split, park/resume, pay later); table-service tabs out; `.planning/open-tabs-split-bills/DISCOVERY.md`; **SPEC + RESEARCH + PLAN on `main` (2026-10-31; SPEC amended, D-716…D-725, D-731…D-735)**; builds after item 7 and after U-A4/U-A5/U-A7 are on `main`; its foundation unit (journal-projected open orders) may start earlier if a slot is free (D-591). ✅ **CLOSED FOR BUILD AND VERIFIED 2026-12-22 (checkpoint, D-1474):** all PLAN units U-T0…U-T16 + spikes S-T1/S-T2/S-T3 on `main` (RUN.md rows 79–102; migration `0013`); 6-A/6-B = A (D-1128); full till e2e 78/78 in headless Chromium (D-1471); CI both legs green on `main` (run 51123686624 @ d86dc47). Verdict + evidence: `.planning/open-tabs-split-bills/OUTCOME.md`. **Not done in outcome terms:** KR1.1/KR1.2 on S1–S3 unmeasured (S-3, the human's), C3 across a real till restart needs item 13's stored DB (D-733), value unretired (KR3.3 proposed). |
| **7** | **Day-end reporting & Z-report** | Needs 4, 5. Reads projections from 2b. | Shift open/close, cash count with variance against the drawer, takings by tender and VAT rate, bookkeeper export. **Entry question (D-110):** a correction currently counts **+1** in the projections' `transaction_count` and CONTRACT §7.12 is silent — decide what the Z-report counts. ~~Also owed here or in 16: `journal_event.saft_event_type` `NOT NULL` (F-9).~~ (done: S-U-6, migration `0008`) **Discovery 2026-10-31: VALIDATED, narrowed** — statutory day-end core (drawer session, blind count, variance, X/Z journalled since last Z) + a signed-in manager's download (after U-A6) of the existing day/range summary (D-608); bookkeeper export at the legal minimum (KR3.2 fallback, D-600); `.planning/day-end-reporting/DISCOVERY.md`; **SPEC (35 ACs, amended) + RESEARCH + PLAN on `main`; phase: build — started 2026-10-31 (U-D0)**; **builds before item 6** (D-591). ✅ **CLOSED FOR BUILD AND VERIFIED 2026-12-22 (checkpoint, D-1473):** all PLAN units U-D0…U-D14 + spikes S-R1…S-R4 on `main` (RUN.md rows 43–78; migrations `0012`/`0013`); AC-Z.48/49 proven in a real browser (`e2e/day-end.spec.ts`, full till suite 78/78, D-1471); CI both legs green on `main` @ d86dc47 (run 51123686624, incl. real Postgres 17 since D-1436). Verdict + evidence: `.planning/day-end-reporting/OUTCOME.md`. **Not done in outcome terms:** advisor S5 questions (GA — Z stays provisional), KR2.x participant rounds (S-3, the human's). |
| **8** | **Kitchen ticket routing** | Needs 4, 6. **The cut-line (R4).** | Ordered items reach a kitchen surface. If the milestone must shorten, this is what moves out — it is the only item a café can work around with paper for a while. **DISCOVERY VALIDATED, narrowed 2026-12-05, on `main` 2026-12-22 @ 5ee8ec5 (D-1330…D-1336): option C — same-device KDS overlay in the till PWA, tickets from the journal-projected open-orders model, one journalled `kitchen.ticket_done` ack; single station, no printer, networked KDS deferred behind S-1. `.planning/kitchen-cut-line/DISCOVERY.md`. **SPEC on `main` 2026-12-22 @ f996a9f (AC-K.1…K.14, D-1453, reviewed APPROVE).** **RESEARCH + PLAN on `main` 2026-12-22 (D-1454): S-K1 ticket-shape spike RUN and PASSED (feed = pure read of the journal projection, restart-identical; `addedSeq` is per-order, never `occurred_at`), feasibility retired for option C; PLAN units U-K1…U-K6 (U-K1 = migration 0017 + contract 1.36.0 + 13999 mapping row, integrates alone; then kitchen service → bearer routes → KDS overlay → e2e/KR → AC-K.14 verify).** **U-K1 DONE 2026-12-22 (D-1460): migration `0017` + `kitchen.ticket_done` (24th event type) + contract 1.36.0 + 13999 pendingAdvisor mapping row on `main`; targeted vitest 256 passed locally, CI both legs green on the integrate head.** **U-K2 DONE 2026-12-22 (D-1461): kitchen service core `src/kitchen/` (feed read + `markDone`, attribution via `attributionFrom`, refusals before append) on `main`.** **U-K3 DONE 2026-12-22, on `main` @ d5a60fc (D-1462, D-1463): `GET /api/kitchen/tickets` + `POST /api/kitchen/tickets/done`, bearer, any signed-in operator, wired on the shared serial runner; CI both legs green on unit head 08a2b7e (run 51002900028) and integrate head (run 51013060743); no screen uses them yet.** ▶ **Three U-K4 pre-points SETTLED 2026-12-22 (D-1465…D-1467): (a) paid order's tickets leave the feed at finalisation, no retention window (AC-K.14 stands); (b) no PIN on overlay close — the poll gets a validate-only bearer that does not refresh the session; (c) the feed caches the open-orders rebuild keyed by journal event count, `markDone` rebuilds fresh.** ▶ **U-K4 DONE 2026-12-22, on `main` @ 57c19a4 (D-1468): the "Køkken" KDS overlay in the till web (poll ≤ 5 s + visibilitychange, one card per unsettled line, "Færdig" done tap, no PIN on close, display-only idle opt-out AC-K.12) plus the two settled pre-points — the poll route is validate-only and does not refresh the session (D-1466) and the feed caches the open-orders rebuild keyed by journal event count (D-1467); CI both legs green on unit head 51036017057 and integrate head 51048035426; real-browser smoke both viewports passed.** ▶ **U-K5 DONE 2026-12-22, on `main` @ fb73a2d (D-1469): e2e `kitchen.spec.ts` (AC-K.9…K.13 both viewports + idle opt-out) + KR harness 13 orders (3 kitchen-bound), full suite 76/78 with the 2 U-T4c failures pre-existing on `main`, CI both legs green runs 51073800259 + 51088121029.** ▶ **U-K6 DONE 2026-12-22 (D-1470): AC-K.14 exit-gate VERIFIED in a real browser** — `kitchen.spec.ts` 3/3 in headless Chromium both viewports on `main` @ 70b17fe (3 orders incl. modifiers → all unsettled lines on the KDS overlay; finalise → paid order's lines leave the feed; Færdig clears one), full till suite 76/78 with only the known pre-existing U-T4c flake; verdict in `.planning/kitchen-cut-line/OUTCOME.md`. **Item 8's PLAN units U-K1…U-K6 are all on `main` — item 8 build+verify complete.** |

**Milestone 1 exits** when PROJECT.md §7's five criteria pass on a real rendered artifact — not
when the last item merges. ⚠️ **And SPEC O-4 must be closed first (D-108):** 2b's journal
immutability was application-layer only; since D-211 DB triggers refuse journal DML and since D-214 the
Postgres app role (`pos_app`) is refused it by privilege — the owner/superuser can still bypass, and on a
PGlite till detection is the only control (a temporary one, D-186) — and the
infrastructure half of § 64 stk. 3 / bogføringsloven § 15 nr. 1–2 is ours to close before exit. ✅ Item 9 has answered whether we may sell it: **yes**. ⚠️ **One residue
travels to GA rather than to milestone exit — U15** (bogføringsloven § 19). It cannot delay the
build; it can invalidate go-to-market. Close it with an advisor before GA, not before item 2b.

## Milestone 2 — real money

| # | Feature | Why here |
|---|---------|----------|
| 10 | **Payment terminal integration** (provider chosen at spec time) | **R3.** Starts with a real end-to-end spike *before* anything depends on it, per the Definition of Ready. The payment port from item 4 is what makes this an implementation rather than a redesign. **Also carries momsloven § 55 d** — the duty to integrate digital payment solutions into the registration system (`RESEARCH.md` §8.2, U8). **From v2.0 of the technical description (D-90, D-112):** `paymentRefID` uniqueness. |
| 11 | **MobilePay tender** | Expected in the Danish market (C1); slots into the same port. |
| 12 | **Desktop shell + hardware** | Cash drawer, USB receipt printer, scanner — the device port's second driver (C4). Wraps the existing web client; no second codebase. **DISCOVERY VALIDATED, narrowed 2026-12-22 (D-1475): `.planning/desktop-shell/DISCOVERY.md`** — option B first: ESC/POS-over-WebUSB/WebSerial printer + drawer-kick driver and a keyboard-wedge scanner reader **in the existing PWA** (127.0.0.1 is a secure context; USB-only, single counter device; Tauri rejected, no WebUSB in WebKitGTK), optional thin kiosk shell last; J-23 (§ 64 nr. 10 printer function) traced; hardware purchase is the owner's (S-3), CI proves everything over a mock transport. **SPEC on `main` 2026-12-22 (AC-D.1…AC-D.11, D-1476): one read-only bearer lookup route (`GET /api/catalogue/lookup?code=`, barcode = SKU), a wedge-scan listener in the till web, and a client-side device port (browserPrint fallback + USB ESC/POS printer/drawer driver over WebUSB/WebSerial, mock-transport-pinned bytes) — no migration, no contract bump. **RESEARCH + PLAN on `main` 2026-12-22 (D-1477): spike S-D1 + units U-H1…U-H6, no migration/contract bump; U-H1 DONE @ c1b5f99, U-H2 DONE @ 52d79f1 (D-1482, both legs green), **U-H3 wedge-scan listener DONE @ 43c4003 (D-1483, lane CI 51203338718, full till e2e 86/86)** · **U-H4 Hardware settings + print-through-port DONE @ 4f57877 (D-1484, lane CI 51227906552 + integrate 51239226201, receipts e2e 8/8 both viewports, full till suite 92/92)** · **U-H5 drawer kick on finalised cash sale DONE @ 425daea (D-1484, lane CI 51249899406 + integrate 51260710912, tender e2e 2/2 both viewports, one `1B 70 00 19 FA` per cash sale, none on card)**; next: **U-H6 KR harness + AC-D.11 exit gate** (needs U-H1…U-H5, all on `main`).** |
| **16** | **SAF-T Cash Register export — the statutory writer (E-10)** ⚠️ **GA blocker** | **ADDED 2026-09-06 (D-64).** This item did not exist, and unit U-6 of item 2b discovered it: `docs/SAFT-SUFFICIENCY.md` routes findings *"→ E-10"* and **E-10 had no roadmap item at all**, so every one of those routes pointed at nothing. Item 7's *"bookkeeper export"* is a **different artifact** (E-08 says so explicitly) — this is the authority-facing standard file the Danish rules require on demand.<br><br>**Why here and not in Milestone 1:** 2b deliberately ships a **sufficiency proof, not the writer**, and the writer cannot be built until the data it must emit exists. U-6's findings **F-4, F-5, F-6** establish that the mandated `company → location → cash register → transaction` hierarchy **cannot be exported today**: `company` and `location` carry no address and no `taxRegistrationCountry`; there is no `basics`, `periods` or `vatCodeDetails`; and `employee` cannot produce its four mandatory children (`dateOfEntry`, `timeOfEntry`, `firstName`, `surName`).<br><br>**Done when:** a generated export validates against **XSD v1.0.4** from `tools/authority/saf-t.zip`, and every mandatory element in `docs/SAFT-SUFFICIENCY.md` is emitted from real data rather than declared a gap. **Must precede GA**, not first sale.<br/><br/>**From 2b's phase verification (D-109):** Skattestyrelsen's v1.0.9 whole pipeline already passes *Signature check* on our signatures, but its **value check** reports `NO_RELATION_TO_BASICS_FOUND` / `WRONG_PREDEFINED_BASIC_USED` on `transType` for **every** transaction until this item emits the `basicType` 11 `basics` rows (O-20). **This item gates any real SAF-T export.** A real **OCES3 VOCES** certificate path is also unproven (only a dev certificate has signed). **From v2.0 (D-90):** no date fallback; empty elements must be excluded; a single export file; training sales keep `ctLine`. |

## Milestone 3 — the differentiator

| # | Feature | Why here |
|---|---------|----------|
| 13 | **Offline-first operation** | The capability most POS systems handle badly, and the reason C3's tax was paid in item 2. Keep selling with no network; reconcile on reconnect with zero double-charges and zero lost sales. Expensive, and *only* affordable because the core was shaped for it. ⚠️ **Known threat, unchanged by item 2a:** an offline register cannot chain its signatures onto a sequence it cannot observe, and the chain is scoped per **(company, cash register)** with the number unique per **CVR** — the *number*, not the chain, is the harder one offline (`RESEARCH.md` U7). |

## Milestone 4 — beyond one café

| # | Feature | Why here |
|---|---------|----------|
| 14 | **Multi-store** | Central catalogue, per-store reporting, cross-store roles. Cheap-ish only because C5 carried the tenant key from the first migration — **independently confirmed** by the mandated SAF-T export shape, which nests `company → location → cash register → transaction`. |
| 15 | **Retail-depth inventory** | Stock counts, purchase orders, supplier management — the pivot toward the secondary user in PROJECT.md §2. |

Anything in PROJECT.md §4 (non-goals) stays off this roadmap until PROJECT.md itself changes.

---

## Where we are

```mermaid
flowchart LR
    M1_1["✅ 1 · Compliance<br/>research (R1 retired)"]:::done --> M1_2A["✅ 2a · Confirmation pass<br/>approved 2026-08-27"]:::done --> M1_9["✅ 9 · Vendor regime<br/>yes, we may sell it"]:::done --> M1_2B["✅ 2b · Event core (R2 retired)<br/>V-1…V-8 pass · 2026-09-30"]:::done --> PROTO["✅ Checkout UI prototype<br/>UQ-1/UQ-2 open"]:::done --> M1_3["✅ 3 · Menu admin<br/>build closed · KR1.3 unmeasured"]:::done --> M1_4["✅ ⭐ 4 · Checkout<br/>build closed · KRs unmeasured"]:::done --> M1_5B["✅ 5 · Staff PIN<br/>build closed · PG17-unproven"]:::done
    M1_5B --> M1_7["✅ 7 · Day-end<br/>closed for build + verified 2026-12-22 (D-1473)"]:::done --> M1_6["✅ 6 · Tabs & splits<br/>closed for build + verified 2026-12-22 (D-1474)"]:::done --> M1_8["✅ 8 · Kitchen<br/>(cut-line, U-K1…U-K6, D-1470)"]:::done --> EXIT{{"▶ M1 exit<br/>+ O-4 closed"}}:::here
    EXIT --> M2["M2 · Real payments<br/>10–12 · 16 SAF-T writer"] --> M3["M3 · Offline-first<br/>13"] --> M4["M4 · Multi-store<br/>14–15"]
    M1_9 -.->|"⚠️ U15 · bogføringsloven § 19<br/>S-5, the human's"| GA{{"GA gate<br/>advisor sign-off<br/>+ item 16"}}:::risk
    M2 -.-> GA

    classDef here fill:#2d6a4f,stroke:#95d5b2,stroke-width:3px,color:#ffffff
    classDef done fill:#1b4332,stroke:#52b788,stroke-width:2px,color:#d8f3dc
    classDef risk fill:#5c2c06,stroke:#e9a23b,stroke-width:2px,color:#ffe8c2
```

### ▶ You are here

**Milestone 1 — delivered in parallel lanes since 2026-10-01 (`.planning/LANES.md`, D-113); as of 2026-11-01 (item-5 checkpoint): proto, o4, catalogue, checkout and staff closed for build; item 7 (day-end) in build; saft on item 16 + item 13 groundwork.**
**Item 3 closed for build** — U-C1…U-C8 on `main`, 35/35 ACs met (9 with notes), `.planning/menu-catalogue/SUMMARY.md`; **KR1.3 (owner self-service) unmeasured** — a real-owner session is the human's · **Item 4 closed for build (2026-10-31)** — all PLAN units U-K1…U-K6 on `main`, ACs 11 met / 2 with notes / 0 unmet, **PG17-unproven**, real-browser smoke **PARTIAL** (5 of 15 e2e cases), **KR1.1/KR1.2 unmeasured** (`.planning/checkout/SUMMARY.md`) · **Item 5 (staff) closed for build (2026-11-01)** — every READY unit on `main`: PIN, sessions, throttle, attribution, the authority grant (U-A4a), `staff.manage` (U-A5b), admin sign-in (U-A6) and the till's PIN sign-in (U-A7a/b/c); **PG17-unproven, Playwright e2e NOT RUN, no KR instrument** (`.planning/staff-authority/SUMMARY.md`); refunds, voids and discounts stay unreachable (U-A7d NOT READY, U-A4b unplanned) · **✅ item 6 (tabs & splits) CLOSED FOR BUILD AND VERIFIED 2026-12-22 (checkpoint, D-1474)** — all build units U-T0…U-T16 on `main` (RUN.md rows 79–102, PLAN P1 item 6 fully shipped through U-T16, D-1449), full till e2e 78/78 (D-1471), CI both legs green (run 51123686624 @ d86dc47), OUTCOME.md written · **▶ next: Milestone 1 exit** — gated on **O-4** (owner/superuser journal bypass remains; PGlite detection temporary, D-108/D-211/D-214) and on the human's items: U15 (S-5), advisor S5 set, KR participant rounds + owner interviews (S-3), item 10 real-provider sandbox account, item 16 real OCES3 (S-2) · **✅ item 7 (day-end) CLOSED FOR BUILD AND VERIFIED 2026-12-22 (D-1473)** — all U-D0…U-D14 on `main`, AC-Z.48/49 in a real browser (full suite 78/78, D-1471), CI both legs green @ d86dc47 (run 51123686624); OUTCOME.md written · **Item 6 and item 7 discovery done (2026-10-31)** — item 6 **PIVOTED** to the counter "not paid in one go" (`.planning/open-tabs-split-bills/DISCOVERY.md`; SPEC + RESEARCH + PLAN on `main`, build after item 7), item 7 **VALIDATED, narrowed** (`.planning/day-end-reporting/DISCOVERY.md`; SPEC (35 ACs, amended) + RESEARCH + PLAN on `main`; build started 2026-10-31, U-D0); **item 7 builds before item 6** (D-591) · staff units **U-A2c → U-A7c all merged** (`.planning/staff-authority/PLAN-AUTH-UNITS.md`; rows 35–57; U-A7d not ready) · Checkout UI prototype built and merged — **UQ-1/UQ-2 still open** (heuristic findings only; participant sessions are the human's) ·
O-4 units 1–2 merged — Postgres app role refused journal DML by privilege, but owner/superuser can still bypass and PGlite tills rely on a temporary control; **O-4 still open** · item 16 writer + first schema unit (`0006`) merged — still named gaps only, no real SAF-T file yet; articles adapter, S-U-6 `saft_event_type` NOT NULL (`0008`), the whole-file `nr`-continuity refusal (J-15 — exports with a numbering hole are refused) and `cashTransLineDescr` also merged, the last two PG17-unproven (D-224) (remaining: employees via item 5, the S-5 advisor answers, the supplier's legal name). Item 7 groundwork: a **provisional**, non-statutory Z-report core is merged (PG17-unproven) (`src/reports`; D-314 answers D-110; advisor S5-11…S5-14). Live state:
`.planning/RUN.md`.

**Item 4's "not done" list, as trackable boxes** (detail and nits: `.planning/checkout/SUMMARY.md` §3/§6, `BACKLOG.md` → *B-4*):

- [x] **CI-restore:** re-run every item-4 unit on real Postgres 17 once GitHub Actions billing is fixed (the human's, S-3; D-224); `0011` grants and role-separation first. **DONE 2026-12-20 (N-p8s4i, D-1436):** Actions billing was fixed 2026-12-19 (D-1291) and every push since runs the real Postgres 17 leg — latest green on `main` run 50656402503 (`c73b82d`): steps "Provision roles on Postgres 17", "Migrate on Postgres 17 (as pos_migrator → pos_owner)", "Test on Postgres 17 (as pos_app)" all success; the same green runs cover every item-4/5/6 unit merged since (rows 83–97).
- [x] **Item 4 follow-up:** re-run the 5 failing `apps/till/web` e2e cases with the design and a monospace font; explain the double-tap focus case (D-440). **DONE 2026-12-22 (D-1471):** the till Playwright suite runs for real in headless Chromium — now **78/78** both viewports; the last 2 failures were the U-T4c `toBeInViewport` flake, root-caused to the locked till overflowing the viewport width and fixed in CSS (`build/till-ut4c-layout-fix` @ f383912).
- [ ] **Item 4 follow-up (human, S-3):** UQ-1/UQ-2 and the KR1.1/KR1.2 round with real baristas on a disposable dataset (`SESSION-KIT.md`, SPEC §2).
- [x] **Item 5 (staff), done at the 2026-11-01 checkpoint:** operator sign-in and attribution in the till UI (U-A7a/b/c; `TEST-FIXTURE` gone, D-867); the n1-guard / `import-boundary` tests that keep `signIn`/`verifyEmployeePin` out of `apps/` except the reviewed exceptions (D-691 retired, D-796, D-867).

**Item 5's "not done" list** (detail: `.planning/staff-authority/SUMMARY.md` §3/§6):

- [ ] **CI-restore (item 5):** re-run every item-5 unit on real Postgres 17 once billing is fixed (the human's, S-3; D-224); `0009`/`0010` grants, `role-separation` and the credential `FOR UPDATE` test first.
- [ ] **Item 5 follow-up:** run the till's Playwright e2e (needs `libatk-1.0.so.0` for Chromium on this machine), then cash tender in a browser, headed Chrome, a11y/axe, the 60 s production idle, and the U-A6 expiry in a browser.
- [ ] **Item 5 follow-up (human, S-2/S-3):** pepper/key custody; the first real staff record; the AUTH-DESIGN §9 S-5 questions; a KR1.1 round with real baristas (no KR instrument shipped).
- [ ] **U-A4b + U-A7d:** the manager-approval write path for refunds, voids and discounts — needs a PLAN section for U-A4b (D-509), a new S-1 and a refund/void SPEC. D-107 stays a tripwire until then.
- [ ] **Staff nits:** M-1 employee-creation gate (D-737, standing); L-1/L-2 (D-740); BACKLOG I-1 (admin sessions not ended on deactivation/role change); ~~remove the D-516 F-1 fallback in `src/checkout/service.ts`~~ **done at row 74 (D-1120)**; D-915 (no display name on the receipt) if an advisor or owner asks.
- [x] **Item 6:** tabs and split tenders — **DONE 2026-12-22 (D-1474):** all units on `main`, e2e 78/78; persistence across a real till restart still waits on item 13's stored DB (D-733).
- [ ] **Item 7:** cash count and variance from the journal's tender totals (cash given/change are not persisted, D-403).
- [ ] **Item 10:** the terminal `PaymentPort` follows the attempt rules in `.planning/payment-terminal/SPIKE.md` (amends D-434 (C)). The till-side rules are proven on our own simulator (2026-12-19). The real-provider spike is still open and needs a sandbox account (OPEN-ASKS).
- [ ] **Item 16:** `basics` rows for `CASH`, `CARD_MANUAL`, `CASH_ROUNDING` and `lineType` `article` (D-413).
- [x] **Driver/CI:** add `apps/till/web` vitest to CI; investigate PGlite test-memory growth (D-435). Memory half DONE 2026-12-01 (D-1118); **CI half DONE 2026-12-22 @ c5b4d8c (D-1472):** new "Till web vitest (apps/till/web)" step in `ci.yml` (`npm ci` + `npm test --prefix apps/till/web`), green in CI run 51123686624 on integrate head `088f397`, main fast-forwarded 8e185d7→088f397.
- [x] **N-pfm5i (owner note) — DONE 2026-12-20 (D-1433):** interactive Archify pages for the owner in the Agent Lobby — the system architecture (`docs/diagrams/architecture.html` + `architecture.archify.json` + `.mmd`) and the agent-team page (`agent-team.html` + `.archify.json` + `.mmd`), Mermaid sources kept next to them per the diagrams skill; OPEN-ASKS phone-decision format written into `.planning/OPEN-ASKS.md`'s header.

*The 2b-era text below is kept as the record of how we got here.*

Item 2b built the event core — the project's first application code — and phase verification
V-1…V-8 all pass (CI `36750485869`, both legs). **R2 is retired.** Read
**`.planning/event-core-sale-contract/SUMMARY.md` first** if you are picking this up cold; it has the
units, the evidence and every open item with its route. Then `docs/CONTRACT.md` (v1.6.0) and
`docs/ARCHITECTURE.md` → *As built*.

**Next, in order:**

1. **Checkout UI prototype** — pulled forward from item 4's discovery by **human direction
   (2026-09-15)**; it is not a driver decision. It answers `STRATEGY.md` §6's UQ-1 (speed and
   accuracy with modifiers) and UQ-2 (does the user know when a sale becomes permanent), and feeds
   **KR1.1 / KR1.2**. Runs before item 3.
2. **Item 3 — menu & catalogue admin**, starting at `/agent-team:discovery`. It must trace to a key
   result in `.planning/STRATEGY.md` (KR1.3) — **2b's waiver of discovery and a strategy trace
   expired with 2b** and does not extend to items 3, 4 or 6.

**What 2b leaves open, and where each item is routed** (detail: 2b `SUMMARY.md`):

| Open | Route | Blocks |
|---|---|---|
| **O-4** — **Postgres:** app role `pos_app` refused journal DML/DDL by privilege + triggers (`0003`, `0004`); owner/superuser can still bypass (credential custody). **PGlite till:** triggers + detection only — temporary control (D-186) | D-108 → D-211 → D-214 | **Milestone 1 exit.** Never call the journal "DB-protected" without that qualifier |
| No `basics` rows / no writer → v1.0.9 value check fails on `transType`; real OCES3 path unproven | D-109 → item 16 | any real SAF-T export; GA |
| A correction counts +1 in `transaction_count` | D-110 → item 7 | item 7's spec |
| No authority check on who may refund | D-107 → item 5 | **S-1 stop** if `recordCorrection` is exposed on any route first |
| Public/internal boundary is documentation-only | D-111 → BACKLOG B-3 | — |
| v2.0 re-pin — no effective date | D-112 → BACKLOG B-1 | — (S-5-shaped) |
| **U15** — bogføringsloven § 19 | item 9 `FINDINGS.md` §8 | **GA** — S-5, the human's |

> ### ⚠️ The one that travels to GA: **U15**
>
> Searching the supplier-facing surface finds no vendor regime; searching Danish law finds
> **bogføringsloven § 19** — a pre-market notification duty for suppliers of digital *bookkeeping*
> systems. Whether a POS is caught is **genuinely ambiguous**. **Priced, not resolved.** It is an
> `ESCALATION.md` **S-5** question: it stops for the human and is the top question for a Danish
> advisor — bundle it with KR2.3's revisor review. `PROJECT.md` §4's *"not a full ERP / accounting
> package"* is **compliance-load-bearing**: widening scope toward bookkeeping changes the odds on U15.
>
> Item 9's own human-review box (`FINDINGS.md` §11) was never ticked. Agent-team 2.0.0 removed
> approval gates, so it no longer blocks anything — but it means no human has signed off on U15's
> framing either, which is one more reason U15 stays the human's.

**Standing facts a newcomer needs** (the full list is `CLAUDE.md` → *Current state*): no Postgres,
Docker or `psql` on the dev machine, so CI is the only place a PGlite-vs-Postgres divergence can
surface and a unit is not proven until its push is green; Node is **24 LTS**, deliberately.

## Roadmap hygiene

- solution-lead re-checks this file against git reality at every `/checkpoint` and moves the ▶
  marker. A roadmap that disagrees with git is the failure the checkpoint exists to catch.
- Re-run `/new-project` only for a pivot or a new milestone — not to reorder items within one.
