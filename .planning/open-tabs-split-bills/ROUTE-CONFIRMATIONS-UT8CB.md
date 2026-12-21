# Route confirmations for U-T8c — security-architect's written confirmation (D-743 / D-745)

**Date:** 2026-12-20 · **By:** security-architect · **Branch:** `lane/item6-ut8cb` · Read-only review; no code changed.
**Answers relied on:** 6-A = **A** and 6-B = **A** per **D-1128** (Telegram msgs 40–41, 2026-12-01), recorded in `.planning/DECISIONS.md` §D-1128.

## The exact 6-A wording being confirmed against

From SPEC.md §4.5, amendment 2026-10-31 (D-717), which quotes message 6-A (S1-ASK.md, ask id 26):

> "**Any** answer A–D also approves the till routes for this (park, resume, split, payments, and under A–C **the line change/clear route that carries a manager tile + PIN in the same request** (shape 1)) on the D-421 local server (127.0.0.1, origin guard, CSP, never deployed or tunnelled, in-memory database, dev signing key)…"

and S1-ASK.md message 6-A itself:

> "Any answer A–D also approves the till routes for this (park, resume, split, payments, and under A–C **the change-with-manager-PIN route**) on the same 127.0.0.1 server you approved, after till sign-in is on main. The manager PIN goes through the same lockout and per-register throttle as sign-in."

6-A was answered **A** (D-1128), so the "under A–C" branch is active.

## Route 1 — `POST /api/order/lines/:id/change-with-approval` (the `order.line_void` change route)

**(a) Within 6-A's wording?** YES. This is verbatim 6-A's "change-with-manager-PIN route" / "the line change … route that carries a manager tile + PIN in the same request (shape 1)", under an answer of A. It is the `order.line_void` instance of U-A7d's combined-request shape (PLAN §U-T8c): the value-lowering change to the line plus the approving manager's tile + PIN in one request, grant minted on the service stack and spent in core (`authoriseAction` only, bind `{ orderId, orderLineId }`, one transaction with the change event — SECURITY-REVIEW-U-T8A points 5, 7, 11). The action is in the closed set `AUTHORITY_ACTIONS` (`src/core/authority.ts`), so no new authority action is introduced.

**(b) Transport/auth conditions inherited, not widened vs D-421:** the route sits on the same server as every reviewed route — literal `LISTEN_HOST = '127.0.0.1'` (`server.ts:51`, refuses to boot bound elsewhere), `guard()` first on every request (loopback Host, same-origin Origin on every write), `SECURITY_HEADERS` (strict CSP, nosniff, no CORS ever), in-memory DB, dev signing key, never deployed or tunnelled. Bearer resolve runs **before** content type, Idempotency-Key and body (SA-5 (1), frozen order in `server.ts`); the body is parsed strictly (exact documented keys, UUID/PIN-shape checks → 400 before any scrypt, count or throttle slot, SA-2, the U-A4b `correction.ts` pattern); bodies and PINs are never logged or stringified; the manager PIN goes through `verifyEmployeePin`'s lockout **and** the U-A2c per-register throttle, with a test driving the throttle to `throttled` through this route. No condition of D-421 is widened; the PIN-over-HTTP exposure rides on the transport the human already approved (D-421/D-168, recorded at D-640-era decision on PIN over HTTP).

**(c) Amended AC-10 pin:** allowing exactly this `order.line_void` route (and its clear variant) in the route-table test matches 6-A, because 6-A names only the change-with-manager-PIN route under A–C; correction, refund, void and `recordCorrection` routes stay forbidden (D-107 as narrowed). The separate `POST /api/corrections` exemption is U-A4b = YES (D-1128), not part of this confirmation.

**(d) Residual risks and mitigations:** shoulder-surfed manager PIN and self-approval — mitigated by the per-register throttle, lockout, `selfApproved` flag on the grant, the removals list / AC-27 cross-check, and the PIN never appearing in events, errors or logs. Grant replay — single-use spend via `forEventId`, 60 s TTL, snapshot-checked in core. Wrong-order retry — `ORDER_CHANGED` before the PIN (U-T8a review points 2, 9). Residual: a manager sharing their PIN is a human problem the throttle only slows; recorded as R-6.

**Verdict: CONFIRMED.**

## Route 2 — the clear variant of the same route (clearing an order holding a foreign line, manager tile + PIN in the same request)

**(a)** YES — the SPEC's D-717 wording is "the **line change/clear** route that carries a manager tile + PIN in the same request", and 6-A's message gates "Ryd ordre" with the same PIN when the order holds a foreign line. The clear is the `{ orderId }` bind of the same `order.line_void` action. Under 6-A = A the clear follows the same foreign-line predicate; it cannot bypass the line gate.

**(b)** Identical inherited conditions as Route 1: loopback literal, guard first, bearer resolve first, strict body (`{ orderId, approver: { employeeId, pin } }` shape), no PIN/body logging, `verifyEmployeePin` lockout + U-A2c throttle, in-memory DB. Nothing widened vs D-421.

**(c)** The amended AC-10 pin allows exactly this clear variant alongside the change route — still inside 6-A's "change/clear route" wording; all correction/refund/`recordCorrection` pins remain.

**(d)** Residual: a retried clear naming a stale order — mitigated by the `orderId` the screen shows plus the service-side `ORDER_CHANGED` refusal before any PIN (U-T8a review point 2; D-1420 binding).

**Verdict: CONFIRMED.**

## Route 3 — `POST /api/orders/:orderId/close-unpaid` (6-B = A, action `order.close_unpaid`)

**(a)** This route is **not** a 6-A route — it is the 6-B answer's route, and 6-B was also answered **A** in the same D-1128 message: "a manager-gated close with the rest recorded unpaid, no money out (fallback C, never reversal B)", working action `order.close_unpaid`, bind `{ orderId }`. The route is the `order.close_unpaid` instance of the same combined-request shape (manager tile + PIN in the same request), which is exactly what 6-B = A approves; the action is in the closed `AUTHORITY_ACTIONS` set. No receipt and no tender back exist because the order is unpaid — 6-B's message explicitly excluded the paid-order exit from 6-A and this route moves no money.

**(b)** Identical inherited envelope as Routes 1–2: 127.0.0.1 literal, guard first, bearer first, strict body, no PIN/body logging, `verifyEmployeePin` + U-A2c throttle, in-memory DB, never deployed. Not widened vs D-421; the "no exit for a part-paid order" clause of 6-A is honoured — this route is the gated close of the unpaid remainder, not a reversal.

**(c)** The AC-10 amendment does **not** need to allow this route as a correction; it is pinned as its own named `order.close_unpaid` route (an exact allow-list entry), while correction/refund/void/`recordCorrection` stay forbidden.

**(d)** Residual: a manager closing an order to hide a walk-out is visible in the journal (`authority.approved` + the unpaid-remainder events, one transaction) and the day-end records; no money moves, so the worst case is a falsified unpaid record, detectable in the Z/day-end cross-checks.

**Verdict: CONFIRMED** (under 6-B = A per D-1128; 6-A's wording does not cover it, and none is needed).

## Overall

All three planned routes, and the amended AC-10 route-absence pin that allows exactly the `order.line_void` route(s) while still forbidding correction/refund/recordCorrection routes, sit inside the human's answered wording (6-A = A, 6-B = A, D-1128) on the unchanged D-421 transport envelope. No separate D-421 ask is triggered (D-743). Team-internal confirmation only; nothing here is a new question for the human.
