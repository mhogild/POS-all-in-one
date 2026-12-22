# SPEC: item 8, kitchen ticket routing — same-device KDS overlay in the till PWA (option C)

**Author:** product-manager, 2026-12-22 · **Branch:** `spec/item8-kitchen` (from `main` @ `badc466`) ·
**Decision IDs:** D-1453 (this SPEC), building on D-1330…D-1336 (discovery) · **Advisor questions:** S5-34, S5-35 (inherited from DISCOVERY §6; interim defaults below).
**Inputs:** `.planning/kitchen-cut-line/DISCOVERY.md` (verdict **VALIDATED, NARROWED**, D-1331, on `main` @ `5ee8ec5`);
`ROADMAP.md` item 8 row + M1 diagram; `PROJECT.md` §2 (barista JTBD), §6 (R4 cut-line), §7 criterion 5;
`.planning/STRATEGY.md` (O1, KR1.1/KR1.2, proposed KR3.4); `src/checkout/open-orders.ts` + `orders.ts` (`OpenLine`/`OpenOrder`, E5/E6);
`src/checkout/events.ts` (`OPEN_ORDER_EVENT_TYPE` pattern); `apps/till/server/routes.ts` (route table, auth model, §4.2 pins);
`apps/till/server/routes/day-end.ts` (route-module pattern); `apps/till/web/src/ui/Till.tsx` (DayEnd overlay pattern) + `ui/App.tsx` (`useIdle`);
`docs/ARCHITECTURE.md` (KDS node, BROW print driver); `docs/SAFT-SUFFICIENCY.md` §2 (E11); `docs/CONTRACT.md` v1.35.0.
**Next:** `/research` (tech-lead) — the ticket-shape spike in §9 (S-K1). **Status:** asserted under ESCALATION §2; no approval gate. A reviewer checks it before research relies on it.

This SPEC is **one opportunity**: *"ordered items visibly reach the kitchen surface, and the kitchen can clear them"*. It is not a networked KDS, not a printer driver, not per-category routing, not multi-station (§4).

**AC numbering:** new series **AC-K.1…AC-K.2x** (no earlier item-8 ACs exist). Tags: **(T)** proven by an in-process test · **(V)** proven by the verifier on the rendered till in a real browser (D-388) · **[B]** blocked on a named dependency (§7).

---

## 1. Trace: objective, key result, instrument, discovery verdict

| | |
|---|---|
| **Objective** | **O1** — counter staff serve a real queue without the till being the bottleneck; the kitchen handoff is part of that bottleneck (PROJECT §2). Secondary: the **binary M1 exit gate**, PROJECT §7 criterion 5 (*"kitchen tickets reached the kitchen surface for every ordered item that routes there"*). |
| **Key result** | No STRATEGY KR names item 8 directly. Traced to **KR1.1/KR1.2** by adding 3 kitchen-bound scripted orders to the e2e timing harness (`apps/till/web/e2e/kr-instrument.spec.ts`, D-1438), plus the proposed learning KR **KR3.4** (D-1334: share of counter orders needing kitchen prep + median order→kitchen-receipt minutes, tallied in the human's KR1.1 baseline round — S-3, not ours). |
| **Instrument** | (a) Journal timing: `sale.line_added` event → first display on the KDS screen / `kitchen.ticket_done`, measurable from the journal alone; (b) the e2e harness's first-tap → ticket-visible leg for the 3 added scripted orders; (c) the verifier's real-browser check of criterion 5 (D-388). |
| **Discovery verdict** | **VALIDATED, NARROWED** (D-1331…D-1336): option C — same-device overlay, tickets from the journal-projected open-orders model, one journalled `kitchen.ticket_done` ack, single station, no routing config, no printer in M1. This SPEC does not reopen it. |

## 2. Problem and why now

*"Køkkenet hørte ikke bonen"* — today the till has no kitchen surface at all (E4: zero kitchen code under `src/`/`apps/`); the workaround (receipt in hand, shouted order, paper) is invisible on the journal. Item 8 is simultaneously the roadmap's cut-line (R4) and a signed M1 exit criterion (E3, grade A), so the build is the smallest thing that satisfies criterion 5 — which is exactly what option C is, because everything a ticket contains is already journalled and projected (E5/E6). Why now: item 6's settled open-orders model (parts/legs) is on `main` (U-T9…U-T16), so the ticket feed can read the settled projection, not the interim one (R-7).

## 3. Acceptance criteria

**Feed (server).** Tickets = the unsettled lines of open and just-finalised orders of this register, read from the open-orders projection (D-1332: read-only, no new stateful model).

- **AC-K.1 (T)** `GET /api/kitchen/tickets` (`auth: 'bearer'`, route-table pinned) returns, for this register only, one ticket per unsettled `OpenLine` of open and just-finalised orders: `{ orderId, orderLineId, label, artId, description, quantity, options, addedByName, addedSeq, addedAt, registerId }` *(amended D-1462: `addedByName` replaces `addedBy`, `addedAt` added; "just-finalised" is not built and is open with product-manager, PLAN U-K3 (a))* (`quantity` is `OpenLine`'s number field; `qnt` exists only in the journal payload string form). Newest first by `addedSeq` (never `occurred_at`, D-641). No tender/payment fields, no free-text customer data (fixed numeric labels only, PII rule DISCOVERY §4.4).
- **AC-K.2 (T)** A line journalled on an open order (`sale.line_added` v2), changed (`sale.line_changed`) or removed (`sale.line_removed`) appears/changes/disappears in the feed on the next read, with no restart; the feed is rebuild-identical after a simulated restart (projection rule, E5 — the S-K1 spike proves the ticket *shape*, PLAN §9).
- **AC-K.3 (T)** Done-ness is a permanent per-line visibility filter (D-1332: the projection hides done tickets): once `kitchen.ticket_done` is journalled for a line, that line never appears in the feed again, whether the order is still open or later settles. A ticket disappears from the feed when its order finalises **and** its line is settled (F16 rule: settled iff `journal_transaction.id = saleEventId`), and a `kitchen.ticket_done` for an already-settled line is refused (409). Done-ness is per line, not per order.
- **AC-K.4 (T)** `POST /api/kitchen/tickets/done` `{ orderId, orderLineId }` (strict body — exactly these two keys, 400 otherwise, day-end §pattern) appends one `kitchen.ticket_done` v1 event carrying `orderId`, `orderLineId`, `orderSeq`, operator `employeeId`, register; idempotent on the server's existing idempotency fingerprint; a second done for the same line is a 409, never a second event. Auth: bearer, any signed-in operator (no manager PIN in M1 — a done tap is not a correction).
- **AC-K.5 (T)** The event type is added to `EVENT_TYPES` via migration **0017** (next free; 0016 was U-T14's variant SKU — renumber at integration per R-2 if another lane lands one first) with the CHECK replacement pattern of `0014`, a payload check in `src/checkout/events.ts` (or the kitchen module) refusing malformed payloads before append, and the export mapping row (`predefinedBasicID` 13999, `pendingAdvisor: true`, S5-34 interim default — D-1333) so `tests/export/contract.test.ts` stays green.
- **AC-K.6 (T)** Contract bump to **1.36.0** (header + `src/contract/types.ts` + the matching test) in the same integration as AC-K.5.
- **AC-K.7 (T)** Route-table and surface pins: both routes appear in `apps/till/server/routes.ts`'s pinned table with `auth: 'bearer'`; a test pins the exact `EVENT_TYPES` name set (24 entries with `kitchen.ticket_done` — today 23) and refuses an `auth: 'none'` kitchen route.
- **AC-K.8 (T)** Refusals journal nothing: unknown order, settled line, foreign register (another register's order id), malformed body → 4xx with a Danish support string, zero journal rows (day-end pattern, D-938).

**Screen (till web).**

- **AC-K.9 (V)** A "Køkken" overlay opens from the till's existing header (same in-app overlay pattern as DayEnd, `Till.tsx:636`), reachable with ≤ 2 taps from the till screen, listing the tickets of AC-K.1 as cards: big type, one ticket per card, newest first, showing description, quantity, modifiers, order label, added-by name and minutes-since-added (from the journal event, not the clock alone).
- **AC-K.10 (V)** Each card has one "Færdig" button calling AC-K.4; on success the card leaves the list; on refusal the card stays and a Danish error line shows. No confirm modal (item-4 must-fix: no confirm modals), no layout shift.
- **AC-K.11 (V)** The overlay polls `GET /api/kitchen/tickets` on a fixed interval (≤ 5 s) and on returning to the foreground; a newly added line appears without a reload.
- **AC-K.12 (V)** **Idle opt-out:** with the KDS overlay open, the till's auto-sign-out (`useIdle`, wired in `apps/till/web/src/ui/App.tsx:45`) does not fire; leaving the overlay restores it. The screen stays bearer-authenticated (D-1335) — the opt-out is display-only, never auth.
- **AC-K.13 (V)** Danish strings throughout, L-7 header labels, both viewports (desktop + phone) in headless Chromium; the till e2e suite gains `kitchen.spec.ts` covering open overlay → line appears → Færdig → gone, plus the idle opt-out, both viewports.

**Exit gate.**

- **AC-K.14 (V)** PROJECT §7 criterion 5 on the rendered artifact: for every ordered item that routes there (in M1 every item routes — no routing config, D-1336), a ticket reached the kitchen surface. Verified in a real browser: ring 3 scripted orders incl. modifiers on the till, open the KDS overlay, all unsettled lines visible; finalise one order, its lines leave the feed; Færdig clears one. (Verifier, D-388.)

## 4. Out of scope (M1)

Networked second-tablet KDS (server binds 127.0.0.1 only, D-437; widening is S-1, TM-F1/F2 open — post-M1 behind security-architect review, D-1335) · printers incl. browser print (option D deferred; USB = item 12) · per-category routing config (option E; every item routes to the one station) · multi-station, bump/expedite, timers, colour ageing (option F) · manager-PIN on the done tap · tender/payment data on tickets · any change to PROJECT §7 criterion 5 (a Level-1 change; the shrink rule D-1334 is the evidence path, and it needs the human's KR3.4 round, S-3).

## 5. Compliance and security posture

- SAF-T has no kitchen element (E11); the only export touch is the AC-K.5 mapping row at interim default 13999 pending **S5-34** (advisor, S-5 — not ours to read). **S5-35** (pro-forma duty from pre-finalisation display): interim default = no duty, screen prints nothing, S5-30 stays excluded in M1. Both listed in DISCOVERY §6; this SPEC builds to the interim defaults and revises on the advisor's answer (reversal cost: one mapping row, not a redesign).
- No new attack surface: both routes are bearer inside the existing tenancy boundary (same as U-T16's read-only lines route, security PROCEED e0b10bd); no bind change; no new secret. D-107 untouched — no correction route is added.
- PII: fixed numeric order labels only; no tender data on tickets (DISCOVERY §4.4).

## 6. Open questions (load-bearing ones resolved; the rest stated)

1. **Ticket visibility window (resolved, most defensible reading):** tickets = unsettled lines of open *and just-finalised* orders (D-1332) minus lines with a journalled `kitchen.ticket_done` (done-ness is a permanent per-line filter, AC-K.3). The just-finalised window is kept because criterion 5 needs the ticket to reach the kitchen *before* payment in a split-bill flow; hiding it at finalisation would break that. Logged as D-1453; reversable cheaply (one predicate).
2. **Done-ness granularity (resolved):** per line, not per order (AC-K.3/AC-K.4) — a split order's lines can be prepared at different times.
3. **S5-34 / S5-35:** open, advisor's (S-5). Interim defaults in §5. Not blockers for build; blockers for GA only.
4. **KR3.4 tally / shrink rule:** the human's (S-3), D-1334. If it fires, option A goes to the founder as a `/new-project` question — not this SPEC's to pre-empt.

## 7. Dependencies and integration risks

| Dependency / risk | State on `main` | Handling |
|---|---|---|
| Settled open-orders projection (`src/checkout/open-orders.ts`, U-T9) | ✅ on `main` | The feed reads it; **[B]** the feed unit builds only after the item-6 units it reads are all merged (they are: U-T9…U-T16 @ `ba7647e`) |
| Event-type machinery + migration slot | ✅ pattern proven (`0014`, `EVENT_TYPES`) | AC-K.5/AC-K.6, renumber per R-2 at integration |
| Route-table pins + bearer model | ✅ `routes.ts` §4.2 | AC-K.7 |
| Till web overlay + `useIdle` | ✅ DayEnd pattern, `useIdle` | AC-K.9…AC-K.13 |
| Export mapping pin (`contract.test.ts:97`) | ✅ | Kitchen event must have its mapping row in the same integration as the EVENT_TYPES change (merge requirement, like U-D1+U-D1s) |
| Collision with item 7 lanes (`lane/dayend2-*`, U-D11+ routes) | ⚠️ day-end routes land in `routes/day-end.ts`; kitchen lands in a new `routes/kitchen.ts` — disjoint files | Integrator sequences the merges; contract bump conflicts resolved at merge (shared-file rule) |
| S-K1 spike: ticket shape from journal alone after simulated restart | Not run | RESEARCH item, §9 — cheap because E5 already proves the projection |

## 8. Definition of Ready (asserted, tech-lead verifies at assignment)

- ✅ Traces to O1 + KR1.1/KR1.2 (extended instrument) + KR3.4 proposed + the signed M1 criterion 5, with named instruments (§1).
- ✅ Discovery verdict VALIDATED, on `main` @ `5ee8ec5`.
- ✅ Four risks each retired with evidence or accepted in writing (DISCOVERY §4/§7; value accepted-not-retired with the D-1334 shrink rule, usability open with the SESSION-KIT test named (S-3), feasibility mostly retired, viability on stated interim defaults).
- ✅ Acceptance criteria testable and observable (§3, T/V tags).
- ✅ Out of scope stated (§4). Dependencies and integration risks named (§7).
- ✅ No S-1/S-2 content: no auth/authz change, no secret, no network-surface change, no money, no PII (§5).

## 9. Research handoff (for `/research`, tech-lead)

- **S-K1** — ticket-shape spike: rebuild the AC-K.1 ticket list from `journal_event` alone after a simulated restart and diff against the in-memory projection over the item-6 fixtures (S-T1 pattern); acceptance = byte-identical ticket sets. (Proves the feed is a pure read; E5 already proves the underlying projection.)
- Confirm the just-finalised window: the SQL that selects "open + just-finalised, unsettled" stays fast with no table statistics on PGlite (U-T7b's one-statement rule carries over).
- Confirm the poll interval ≤ 5 s keeps the e2e KR timing harness green (the 3 added kitchen-bound orders must not push median first-tap → tender-confirmed over threshold; D-1438 baseline 645/656 ms).
