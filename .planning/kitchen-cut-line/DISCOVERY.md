# DISCOVERY: item 8, kitchen ticket routing (the cut-line)

**Level 2 artifact (opportunity).** Owner: product-manager. **Written:** 2026-12-05 · **Branch:**
`lane/kitchen8` · **Decisions:** D-1330…D-1336 (range D-1330…D-1379 allocated per the D-958 rule —
max D- on any branch was D-1286 and saft2's reserve D-1280…D-1329 is closed with the lane; driver
tasked this discovery in D-1202) · **Status:** asserted under ESCALATION §2 (no approval gate). A
reviewer should check it before the spec relies on it.

**Inputs read:** `ROADMAP.md` (item 8 row, M1 diagram, M1 exit) · `PROJECT.md` §2 (barista JTBD),
§6 (kitchen routing scope line), §7 criterion 5 · `.planning/STRATEGY.md` (whole; O1–O3, KR1.x–KR3.x,
§8 signals) · `.planning/open-tabs-split-bills/DISCOVERY.md` (format + item-6 outcome, PIVOTED
2026-10-31) · `.planning/day-end-reporting/DISCOVERY.md` · `src/checkout/{service,orders,open-orders,events,tendering,types}.ts`
· `apps/till/server/{routes.ts,server.ts,static.ts}`, `apps/till/server/routes/{day-end,correction,z-download}.ts`
· `apps/till/web/src/{main.tsx,ui/App.tsx,ui/Till.tsx,ui/useIdle.ts,day-end/DayEnd.tsx}` ·
`src/catalogue/{categories,types}.ts` · `src/receipt/render.ts` · `docs/ARCHITECTURE.md` (KDS node,
browser-print M1 driver) · `docs/SAFT-SUFFICIENCY.md` §2 · `.planning/RUN.md` (rows 82–87, D-1202
log line) · `BACKLOG.md` (no kitchen entry) · `docs/CONTRACT.md` §7.15. Web: **the search connector
failed in this session** (import error), so no external market page is cited; every claim about what
café staff do is graded C or lower below, as STRATEGY §0 demands.

---

## 0. The honest starting position

- **No evidence about kitchen workflows from any user.** No participant has used any screen of ours;
  KR1.1/KR1.2 are unmeasured; the KR3 owner conversations have not happened. The barista JTBD
  *"get the kitchen the ticket"* is a **founder assertion** (PROJECT §2), grade C.
- **Item 8 carries a built-in tension that discovery must name, not hide:** it is simultaneously the
  **designated cut-line** (ROADMAP item 8 row + PROJECT R4: *"the only item a café can work around
  with paper for a while"*) and a **signed M1 exit criterion** (PROJECT §7 criterion 5: *"Kitchen
  tickets reached the kitchen surface for every ordered item that routes there"*). Discovery cannot
  remove criterion 5 — that is a Level-1 (`/new-project`) change — so what this document can honestly
  decide is **how small the thing that satisfies criterion 5 can be**, and what evidence would justify
  taking the cut.
- **No STRATEGY key result names this item.** Like item 6, it borrows KR1.1/KR1.2 by extending their
  script and proposes a learning KR (§1.2). That is weak evidence and is stated as such.
- **The dependency situation has changed since the roadmap was written.** Item 8 "needs 4, 6"; item 4 is
  closed for build and item 6's foundation is on `main` (rows 76–82: U-A4b, U-T8a, U-T0…U-T3a —
  journal-projected open orders, `src/checkout/open-orders.ts`). U-T3b and later item-6 units are still
  building on wF, but the projection a kitchen feed would read already exists and is tested.

---

## 1. Framing

### 1.1 Opportunity assessment

| | |
|---|---|
| **Objective** | **O1** — counter staff serve a real queue without the till being the bottleneck; the kitchen handoff is part of that bottleneck when the café has one (PROJECT §2: success = *"never waits on the screen"*). Secondary: **O2** only insofar as a kitchen surface touches the journal (see §6). |
| **Key result** | **None in STRATEGY moves directly.** Traced to **KR1.1/KR1.2** by adding scripted orders that need kitchen prep (§1.2), and to the **binary M1 exit gate**, PROJECT §7 criterion 5. Proposed learning KR for STRATEGY's next revision: **KR3.4** — the share of counter orders that need kitchen preparation, and the median minutes from order to kitchen receipt today (D-1334). |
| **Customer problem, in their words** | *"Køkkenet hørte ikke bonen"* / *"the kitchen never saw the ticket"*. Today our till has **no kitchen surface at all** — the workaround is the receipt in the barista's hand, a shouted order, or paper. On our journal every workaround is invisible: nothing records that an item reached a kitchen. |
| **Persona** | **Mette's counter** (STRATEGY §4): counter barista, one shared tablet, peak queue. The kitchen itself is a second "user" of the same device in M1 (see §3, option C's constraint). |

### 1.2 The prediction, written down now

| Number | Baseline | Prediction | Instrument |
|---|---|---|---|
| **KR1.1 applied to scripted orders that need kitchen prep** (add 3 to the SESSION-KIT script): time ratio ours ÷ own till, first tap → kitchen ticket visible | Unknown; today there is no ticket to time | **≤ 1.0** in round 1 | Journal: `sale.line_added` event time → `kitchen.ticket_done` (or first display) time |
| **KR3.4 (learning)**: share of observed counter orders needing kitchen prep; minutes from order to kitchen today | Not measured | Measured from ≥ 40 observed orders in the KR1.1 baseline round (one extra tally column, zero extra sessions) | Human stopwatch observation + one fixed KR3.2 question |
| **PROJECT §7 criterion 5** | Fails today (no kitchen surface exists — grep of `src/`, `apps/`: zero kitchen code) | Passes on the rendered artifact | Verifier, real browser (D-388) |

**What this prediction does not claim:** that kitchen routing moves adoption or revenue. There is no
revenue KR (STRATEGY §2) and item 8 has no revenue line; it is queue hygiene for cafés and nothing for
retail. If KR3.4 shows kitchen-bound orders are rare, item 8 satisfies criterion 5 at its minimum
and moves nothing else — which is exactly what the cut-line designation already assumes.

### 1.3 Risks ranked by what is most likely to kill it

1. **Value** — whether kitchen-bound orders are frequent enough that a missing surface costs speed.
   Zero evidence; the roadmap already bets "no" (cut-line). §4.1.
2. **Feasibility** — mostly retired by items 4+6 (projection, events, routes); the real open point is
   network surface: the till server is **loopback-only** and widening it is S-1 (§4.3).
3. **Usability** — a second screen competing for one tablet, and the idle sign-out fighting a
   display that must stay on (§4.2).
4. **Viability** — whether a "ticket done" tap must be journalled (S-5); no revenue line; no PII if
   labels stay fixed (§4.4).

---

## 2. The problem, with the evidence we actually have

### 2.1 Graded

| # | Claim | Grade | Source |
|---|---|---|---|
| E1 | The barista's job includes *"get the kitchen the ticket"* | **C** (founder assertion) | PROJECT §2 |
| E2 | A café can work around the missing kitchen surface with paper "for a while" — item 8 is the designated cut-line | **C** (our own roadmap judgement, R4) | ROADMAP item 8 row, PROJECT §6 R4 |
| E3 | Kitchen tickets are required for M1 exit | **A** (signed criterion) | PROJECT §7 criterion 5 |
| E4 | Our till has **no kitchen surface, no ticket concept, no routing config**: zero matches for kitchen/KDS/ticket under `src/` and `apps/`; `CategoryRow` has no station/routing field | **A** (code) | grep; `src/catalogue/categories.ts:24-31` |
| E5 | The data a ticket needs already exists as a projection: `OpenLine` carries `artId`, description, qnt, `addedBy` (employee), `addedSeq`; `OpenOrder` carries label/parked/lines; rebuilt from `journal_event` alone | **A** (code) | `src/checkout/orders.ts:25-105`, `open-orders.ts` header |
| E6 | Pre-finalisation events carry the operator (`addLine` journals `sale.line_added` v2 with `employeeId`) | **A** (code) | `src/checkout/service.ts:114,415` |
| E7 | The till is **one PWA, one page**: `index.html` → `main.tsx` → `App` (tiles → PIN → till); the day-end UI is an **in-app overlay** inside `Till`, not a second page | **A** (code) | `apps/till/web/index.html`, `src/ui/App.tsx`, `Till.tsx:6,42` |
| E8 | The server binds **127.0.0.1 only**; no production entry may reuse the dev path; widening the bind is an S-1 surface change (TM-F1/F2 open) | **A** (code + threat model) | `apps/till/server/server.ts:312` (D-437), `docs/security/THREAT-MODEL.md` |
| E9 | Every API route is `auth: 'bearer'` except tiles and sign-in (public by design, G-5); the till auto-signs-out on idle (`useIdle`) | **A** (code) | `apps/till/server/routes.ts:158-202`, `ui/App.tsx` useIdle |
| E10 | The target architecture already names a KDS client surface and a **browser-print** M1 driver (USB printer = item 12's desktop shell) | **A** (our own target doc) | `docs/ARCHITECTURE.md:436,468` (BROW driver) |
| E11 | SAF-T has **no kitchen element**; the adjacent gaps (`refID`, pro forma) are already routed elsewhere; a kitchen ticket is not a receipt and creates no receipt duty by itself | **A** (our sufficiency doc) | `docs/SAFT-SUFFICIENCY.md` §2 rows 14-15, §8; S5-30 already excludes pro forma in M1 |
| E12 | The receipt renderer is pure/deterministic with a stored `renderer_version` — ticket text could reuse line rendering, but a ticket is **not** a receipt and must not be digest-chained as one | **A** (code) | `src/receipt/render.ts` header |
| E13 | Incumbent café POS products ship KDS screens; Danish counter cafés commonly run one | **—** (web search connector failed this session; no page opened) | none — stated, not cited |

**What we do not have:** any observation of a kitchen, any count of kitchen-bound orders, any owner or
barista saying the handoff matters or costs them. E13 is deliberately left uncited.

### 2.2 The insight that is ours in particular (grade C, from A-grade mechanics)

Everything a kitchen ticket is — item, quantity, modifiers, who added it, which register, when — is
**already journalled and projected** (E5, E6). The only thing missing is a surface that reads it. That
makes item 8 the cheapest item on the roadmap per unit of exit-gate coverage: no new data model, no new
signed fields, one read route and one screen. The cost side is the opposite of cheap in one respect:
the ticket stream lives on the till server, which is loopback-only today (E8), so a *separate* kitchen
tablet is not a product decision but an S-1 network-surface decision.

---

## 3. Solution space

| | Option | What it is | Verdict |
|---|---|---|---|
| **A** | **Paper workaround; move item 8 out of M1** | Do nothing; the barista hands/shouts. This *is* the cut-line. | **Rejected as the plan, kept as the fallback.** It leaves signed PROJECT §7 criterion 5 failing (a `/new-project` change to remove), and §4.1's shrink rule decides it on evidence, not on the roadmap's prior. |
| **B** | **Read-only kitchen screen in the existing PWA** | An in-app overlay (exactly the day-end pattern, `Till.tsx:42`) showing the ticket list from the open-orders projection, polling `GET /api/kitchen/tickets` (bearer). No ack. | **Floor.** Satisfies criterion 5 literally ("tickets reached the kitchen surface"). A ticket that can never be cleared off the screen is noise after 20 orders — see C. |
| **C** | **B + acknowledge ("done") per ticket, journalled** | Each ticket gets a done tap → `kitchen.ticket_done` event appended to the journal (our own event type, `predefinedBasicID` 13999 pending S5-34); the projection hides done tickets. Ticket list = unsettled lines of open and just-finalised orders, driven by `sale.line_added`/`line_changed`/`line_removed` | **Recommended.** Small: one event type, one route, one screen, one migration (`0015` next-free — item 6's U-T1 took `0014`; renumber at integration per R-2) + contract bump. |
| **D** | **C + printing** | Browser print (`window.print`, the M1 BROW driver) for a paper ticket; USB printer waits for item 12's desktop shell | **Optional, not required for criterion 5.** Ship only if the SESSION-KIT round shows screens lose to paper; otherwise defer with D. |
| **E** | **Routing configuration** (category → station, "routes there") | `catalogue_category` gains a station/routing flag; tickets filter by it | **Rejected for M1.** Criterion 5 says "every ordered item **that routes there**" — with no config, every item routes to the one kitchen, which satisfies it. Per-category routing is the cut-line *within* item 8 if the milestone must shrink further. Needs a migration; revisit at spec if the owner persona asks for it. |
| **F** | **Full KDS**: bump/expedite, timers, colour ageing, multiple stations, a dedicated always-on second tablet | — | **Rejected for M1.** The second tablet hits E8 (loopback-only server; widening the bind is S-1 and TM-F1/F2 are open). Multi-station hits E (migration). Timers need clock discipline the journal rules already handle (never `occurred_at` ordering, D-641) but add nothing criterion 5 needs. |

Rejected options are recorded so spec/build does not reopen them.

---

## 4. The four risks

### 4.1 Value: **ACCEPTED, NOT RETIRED** — and the cut stays armed (owner: product-manager)

- Item 8 is the roadmap's own cut-line (E2), so the *plan* already prices its value as lowest in M1;
  criterion 5 (E3) is what keeps it in. **Nothing here shows changed behaviour** — no observation, no
  owner quote.
- **Cheapest test (no new recruiting):** the KR1.1 baseline round already has the human observe ≥ 20
  orders at a participant's counter. Add **one tally column** — *needed kitchen prep?* — and one fixed
  KR3.2 question: *"How do orders reach your kitchen today — printed ticket, screen, or shouted?"*
  That is KR3.4's baseline, at zero extra sessions (D-1334).
- **Shrink rule (D-1334, low confidence):** if fewer than 1 in 5 observed counter orders need kitchen
  prep **and** ≤ 1 of 8 owners names the kitchen handoff unprompted, take option A and bring PROJECT
  §7 criterion 5 to the founder as a `/new-project` question. Until the round runs, build C.

### 4.2 Usability: **OPEN, cheapest test named** (owner: product-designer)

Riskiest questions, in order:
1. **One tablet, two jobs:** the kitchen screen must not steal taps from the till during a queue. The
   day-end overlay pattern exists, but the till auto-signs-out on idle (`useIdle`, E9) — a kitchen
   display that signs itself out is useless. The KDS screen needs an **idle opt-out** (its own screen
   mode, still bearer-authenticated).
2. **Ticket overload:** without ack (option B) the list grows all day; with ack, a missed tap hides a
   real order. C's ack is the load-bearing piece.
3. **Glanceability:** big type, one ticket per card, newest first — testable only on a real screen.

**Cheapest test (human's, S-3):** append a 10-minute block to the existing SESSION-KIT round: with the
KDS overlay open on the same tablet, run 5 scripted orders including 2 kitchen-bound ones; watch (don't
ask) whether the barista clears tickets without breaking till pace; measure KR1.1 ratio with and without
the overlay. Five participants is a round, not a verdict.

Known now, without people: item 4's FINDINGS must-fixes (no confirm modals, no layout shifts) apply to
the KDS screen; the D-a10/D-a11/D-a12 rules carry over.

### 4.3 Feasibility: **MOSTLY RETIRED by items 4 and 6; one S-1 and one migration open** (owner: tech-lead)

| A ticket needs | Exists today (on `main`) | Missing |
|---|---|---|
| Ticket content (items, qnt, modifiers, who, when) | The open-orders projection: `OpenLine` with `artId`/description/`addedBy`/`addedSeq`, rebuilt from `journal_event` alone (E5, E6) | A read route shaped as tickets (unsettled lines of open + just-finalised orders), e.g. `GET /api/kitchen/tickets` in a `routes/kitchen.ts` like `routes/day-end.ts` |
| A done action | `append` of our own event type; the event-type machinery and `OPEN_ORDER_EVENT_TYPE` pattern (`events.ts`) | New event `kitchen.ticket_done` + payload checks + mapping row (13999 pending advisor, AC-16.7 fence) + **migration `0015`** (next free; `0014` was item 6's) + contract bump — renumber at integration (R-2) |
| A screen | One-PWA overlay pattern (day-end), styles, `useIdle` | KDS screen component + **idle opt-out**; route table entry (bearer) |
| A second device (real KDS tablet) | — | **S-1:** the server binds 127.0.0.1 only (E8, D-437); binding LAN is an attack-surface widening with TM-F1/F2 open. **M1 ships same-device only** (D-1335); a networked KDS is a post-M1 item behind a security-architect review |
| Printing | BROW browser-print driver in the target arch (E10) | optional (option D); USB = item 12 |
| Routing config | — | deliberately none in M1 (option E); every item routes |

**Spike worth doing at research:** rebuild the ticket list from the journal alone after a simulated
restart (the S-T1 pattern) and diff against the in-memory projection — cheap because the projection
already proves it (E5); the spike is for the *ticket* shape, not the rebuild.

### 4.4 Business viability: **COMPLIANCE OPEN (one S-5), BUSINESS MODEL UNRETIRED, PII AVOIDED** (owner: product-manager)

- **Business model:** none exists (STRATEGY §2 cut revenue). Item 8 has no revenue or cost line; it is
  queue hygiene. **Stated, not hidden** — same position item 6 took.
- **Compliance:** SAF-T has no kitchen element (E11), so no export duty. The one S-5 question is
  whether a *ticket-done action* must be journalled under § 64 nr. 1 and with which predefined code
  (§6, S5-34). Interim default: **journal it anyway**, as our own event, 13999 until the advisor
  answers — the "journal more" direction, which cost item 6 nothing. No new S-5 reading of the statute
  is made here.
- **PII:** tickets show item text and the order's fixed numeric label (`OPEN_ORDER_LABELS_DEFAULT`,
  D-588-style — no free text), so no personal data enters the screen or the new event. Tender/payment
  data must **not** appear on a ticket (PCI-adjacent hygiene; keep the ticket to lines + label +
  register + time).
- **Support:** tickets left undone at close — item 7's Z must say what happens to open kitchen tickets
  (same family as S5-32's open-order question; note for item 7's spec, not a new question).

---

## 5. The dependency on items 4 and 6, made concrete

Item 4 (closed for build) gave the order model, the journal, per-line snapshots and the receipt. Item 6's
foundation on `main` (rows 76–82) gave the projection item 8 reads: `open-orders.ts` rebuilds orders from
`journal_event` only, with per-line `addedBy` (E6) — so a ticket list is a read-only projection query,
not a new stateful thing (C3 honoured by construction). What item 8 adds is exactly: one event type
(`kitchen.ticket_done`), one read route, one screen with idle opt-out, one migration + contract bump.
Sequencing: item 8's **spec can be written now**; build after item 6's remaining units land on `main`
(wF is on U-T3b/U-T4/U-T9/U-T8c-b per D-1202), because the ticket feed should read the *settled*
open-orders model (parts/legs), not the interim one — R-7, cross-lane via `main`.

---

## 6. Compliance questions (listed, not resolved)

Each is **S-5** for the Danish advisor; interim defaults journal more, never less. Numbering continues
the advisor register after S5-33; the driver renumbers on collision.

| # | Question | Rows it touches | Interim default (built to, revisable) |
|---|---|---|---|
| **S5-34** | Is marking a kitchen ticket "done" an **action** § 64 nr. 1 requires to be journalled, and if so with which `predefinedBasicID` (13999 Øvrige, or a 13xxx action code)? Does the journal need the ticket's order linkage? | J-01, code list 13 | Journal `kitchen.ticket_done` with `orderId` + `orderLineId` + operator, predefined 13999 until answered |
| **S5-35** | Does showing order lines on a kitchen screen before finalisation create any **receipt/pro-forma** obligation? | J-01, § 66, S5-30 (already excluded in M1) | No: the kitchen screen is not a receipt, prints nothing, and pro forma stays excluded (S5-30) |

---

## 7. Verdict: **VALIDATED, narrowed** — build option C, same-device, single station, no routing config

**The opportunity:** ordered items visibly reaching a kitchen surface, with a done action, on the till's
own tablet — the smallest thing that satisfies PROJECT §7 criterion 5 and the barista JTBD, at the
lowest cost of anything on the roadmap because the data already exists (E5).

**The narrowing (D-1331…D-1336):** same-PWA overlay (not a networked KDS — that is S-1, E8) · tickets
driven by the order projection (line events), not a new model · one ack event, journalled, 13999 pending
S5-34 · single station, every item routes (no migration on the catalogue) · no printer in M1 · bearer
auth with an idle opt-out for the KDS screen.

| Risk | Status |
|---|---|
| Value | **Accepted, not retired** (it is the cut-line *and* a signed exit criterion). Cheapest test: KR3.4 tally in the KR1.1 round. Shrink rule D-1334 |
| Usability | **Open.** Cheapest test: KDS-overlay block in the SESSION-KIT round (human's, S-3). Idle opt-out is the load-bearing fix |
| Feasibility | **Mostly retired** (items 4+6). Open: one event + migration `0015` + contract bump, one route, one screen; second-device KDS deferred behind S-1 (loopback bind) |
| Viability | **Compliance open** (S5-34/35, interim defaults set). Business model unretired (no revenue line, stated). PII avoided by fixed labels; no tender data on tickets |

**The three load-bearing assumptions:**
1. **Kitchen-bound orders are common enough that a missing surface costs queue speed** (grade C,
   unmeasured — KR3.4's tally decides; shrink rule D-1334). Most likely to be false; if false, option A
   plus a `/new-project` look at criterion 5.
2. **PROJECT §7 criterion 5 stays as signed.** If the founder re-opens it, the cut-line fires and item
   8 leaves M1 entirely.
3. **A ticket list is safely derivable as a read-only projection of the journal** (E5 proves the
   projection; the ticket *shape* spike at research confirms). If the advisor's S5-34 answer forbids
   journalling the done action in the shape proposed, cost is one migration — not a redesign.

**Weak evidence, said plainly:** no user has ever been asked about kitchen handoffs; the KR trace is
borrowed (KR1.1/KR1.2 + a proposed learning KR + a binary exit gate); the web connector failed this
session, so no incumbent-KDS claim is cited (E13 is uncited on purpose). The verdict rests on code facts
(E4–E12) plus a signed exit criterion — not on market evidence.

---

## 8. Decisions logged

D-1330 range allocation · D-1331 verdict + narrowing (option C, same-device, single station) ·
D-1332 ticket source = order projection, line-event-driven · D-1333 ack journalled as
`kitchen.ticket_done`, 13999 pending S5-34; migration `0015` next-free claimed loudly for the driver ·
D-1334 value shrink rule + KR3.4 instrument · D-1335 KDS auth = bearer + idle opt-out; second-device KDS
deferred behind S-1 (loopback bind, TM-F1/F2) · D-1336 no printer in M1, no catalogue routing config.
Full text: `.planning/DECISIONS.md` on `lane/kitchen8`.
