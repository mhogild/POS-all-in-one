# ROUTE-CONFIRMATIONS — planned till routes vs the S-1 asks as sent (items 6 and 7)

**Date:** 2026-10-31 · **Author:** security-architect · **Decision:** D-774 · **Base:** `main` @ `3bbfe6d`
**Read:** `plan/open-tabs` @ `462c846` (U-T9, U-T8c; D-743, D-745) · `plan/day-end` @ `5bf1808` (U-D11, U-D13; a fix pass
is running, and the coordinator states the route list is stable) · the messages as sent: **6-A = Telegram id 26**,
**7-A = Telegram id 25** (`.planning/open-tabs-split-bills/S1-ASK.md`, `.planning/day-end-reporting/S1-ASKS.md`).

> **Everything below is CONDITIONAL on the human's answers to ids 26 and 25, which are unanswered.** This file
> confirms only that the planned routes fall **inside the wording** of what was asked. It is not an approval, and it
> does not stand in for one. If id 26 or id 25 comes back with a letter other than the one each row names, the row's
> verdict follows the table "by answer" below. If a route changes (path, method, body, response, or a new route),
> this confirmation lapses for that route and must be redone.

> **Review (2026-10-31):** independent post-merge review of `7c47a82` (on `main` @ `d293637`): PASS-WITH-FIXES. H-1,
> H-2, M-1…M-8 and L-1…L-3 are applied on `security/route-confirmations-fix` (D-805…D-807).

## 1. The wording being matched

- **6-A (id 26):** *"Any answer A–D also approves the till routes for this (park, resume, split, payments, and under
  A–C the change-with-manager-PIN route) on the same 127.0.0.1 server you approved, after till sign-in is on main. The
  manager PIN goes through the same lockout and per-register throttle as sign-in."* Our reading (D-774 (1)): "this" means the actions listed
  above it in the message: add, park, resume, **switch orders**, split, take a payment, **finish the sale**, plus,
  under A–C, the gated change and the gated "Ryd ordre".
- **7-A (id 25):** *write:* open the drawer (float), submit a count, confirm the close (reason), run an X, run a Z.
  *read:* drawer open or closed (never the expected amount), a stored X or Z. *read, managers only:* download the day
  or date-range bookkeeper summary, "the existing file, no new content" (option **A** only). It keeps the D-421 conditions, needs a signed-in operator, and takes
  employee, register, expected amount and period from server state. "No route shows expected cash before a count. No
  route turns off the 'no cash without an open drawer' setting." Under 7-B = B/C, the close and Z routes also carry the
  manager PIN, through the same lockout and throttle.

## 2. Conditions common to every row (abbreviated in the table)

- **E: D-421 envelope.** `127.0.0.1` literal, `guard()` (loopback Host, exact Origin on writes), strict headers and
  CSP, `Cache-Control: no-store`, no CORS, in-memory DB, throwaway dev signing key, never deployed or tunnelled.
- **S: after sign-in.** Merges only once U-A7b is on `main`. Bearer resolve before content type, body and the
  idempotency cache (PLAN-AUTH-UNITS SA-5 point 1). The idempotency fingerprint includes SHA-256(token).
- **O: server-owned.** No request supplies an employee id, register, clock, period bound (`throughNr`), expected
  figure or `grant` (§5 rule 8; AC-Z.50). Strict bodies: an unknown key → 400.
- **P: PIN path** (only where a row carries a PIN). Merges only once U-A4a **and** U-A4b (combined-request path,
  D-509) are on `main` (ask 6-A "built once U-A4 is on main"; ask 7-B "wait for U-A4"). Manager tile + PIN in the
  **same** request (AUTH-DESIGN §4.2a shape 1). Goes through `verifyEmployeePin` (§2 lockout) **and** the U-A2c per-register throttle. PIN shape
  `^[0-9]{4,6}$` → 400 before the core (SA-2). No approval token is issued. A test drives the route to `throttled`.
- **D107: still absent.** No correction, refund, `sale.void`, discount or `recordCorrection` route, and no standalone
  `verifyEmployeePin` route (D-107, D-499 h, D-581).
- **Z24: blind count** (item 7 rows). For a drawer session that is still **open**, no response carries an expected or
  variance figure, except `/api/drawer/count`'s own response, after that count (AC-Z.24; ask 7-A "No route shows expected
  cash before a count"). Figures of a **confirmed** close may be returned: the close route's response, and a stored or
  new X/Z's `drawerSessions[]` entries for closed sessions. This confirms D-755 / PLAN P-12's reading. A
  `drawerSessions[]` entry for a session still open at the report carries no `expectedMinor` or `varianceMinor`, and a
  test asserts it on an X run mid-session. The TM-F8 residual (an X's cash total + float give the expected figure) is
  disclosed in ask 7-B and stays detection-only (AC-Z.39 amendment).
- **Z54: settings** (item 7 rows). No route, IPC, UI or CLI reads or writes `requireDrawerSession`, `standardFloatMinor`
  or (if 7-B = C) the variance limit. The route-table test asserts it (AC-Z.54, 7-A condition 4; INVENTORY §7.3, which
  gains the limit row under 7-B = C).
- **RB: real-browser smoke** before READY (D-388).
- **SR: security review.** Each route unit gets a dedicated `code-reviewer` pass with the security rubric before READY (ask 7-A "each with a security review"; D-421).

## 3. Verdict table

| # | Unit | Method + path (as the PLAN names it) | Covering sentence | Conditions | Verdict |
|---|---|---|---|---|---|
| 1 | U-T9 | `GET /api/orders` | 6-A "the till routes for this … resume": the list of parked orders is the read that resume and switch need (SPEC AC-3 "Åbne ordrer") | E, S, SR, O, D107, RB; returns only **this register's** orders; `parkedByName` = the tile display name only (no `empId`) | **inside 6-A** (any answer A–D) |
| 2 | U-T9 | `POST /api/orders/new` | 6-A "switch orders" (listed as no-PIN) + "park": "Ny ordre" parks the active order and starts a new one (AC-5) | E, S, SR, O, D107, RB; behaviourally park (row 3) then the D-421 `next()` effect: writes `sale.parked` for the active order and nothing a new order would not write under `/api/order/next`; never writes `sale.discontinued` (AC-5, AC-21); a test asserts the journal delta | **inside 6-A** (A–D) |
| 3 | U-T9 | `POST /api/orders/park` (body `{label?}`) | 6-A "park" | E, S, SR, O, D107, RB; label from the preset numeric set only, no free text (D-614, D-588) | **inside 6-A** (A–D) |
| 4 | U-T9 | `POST /api/orders/:orderId/resume` | 6-A "resume" | E, S, SR, O, D107, RB; `orderId` of another register → `ORDER_NOT_ON_REGISTER` (AC-1), with the same refusal for an unknown id | **inside 6-A** (A–D) |
| 5 | U-T9 | `POST /api/order/legs` (`TakeLegDto`, strict; carries the part target for split by item; the closing leg finalises) | 6-A "split, payments" and "finish the sale" | E, S, SR, O, D107, RB; no card-data field (a `pan` or any unknown key → `INVALID_TENDER`, AC-20, D-404); `legId`/`partKey` are client-minted, but `saleEventId`/`transId` are server-minted (D-676); `approved-not-recorded` is its own status, never a decline or replay (D-744); a replay with the same `legId` returns the current state without calling the payment port (D-643), and the idempotency fingerprint includes the token digest (S); no request field overrides a line price or the order total (INVENTORY §7.2); a real card terminal remains item 10's, with its port idempotent (D-434 C) — this row covers `CASH` and `CARD_MANUAL` only | **inside 6-A** (A–D) |
| 6 | U-T8c | `POST /api/order/lines/:id/change-with-approval` | 6-A "under A–C the change-with-manager-PIN route" | E, S, SR, O, **P**, D107, RB; grant action exactly `order.line_void`, bound `{ orderId, orderLineId }`, `forEventId` = the change event, approval + change in one transaction; the trigger is any `lineAmntIn` decrease (D-716); a missing, wrong, locked-out, throttled or expired approval → refused and the journal is byte-identical before and after (ask 6-A "A change without a valid approval is refused and nothing is written") | **inside 6-A if A, B or C.** Under D: **not built** (moot, no ask needed) |
| 7 | U-T8c | the "clear variant" (path not yet named in the PLAN; "Ryd ordre" with a manager PIN) | 6-A "The same PIN to clear an order ("Ryd ordre") that holds such a line." + "the change-with-manager-PIN route" | as row 6 (E, S, SR, O, P, D107, RB, and refused with nothing written without a valid approval); bound `{ orderId }`; `forEventId` = the `sale.discontinued` event. **The path must be named at assignment**, and this row is re-checked then. Under C, the clear is gated by C's predicate (D-774) | **inside 6-A if A, B or C** (path to be named). Under D: not built |
| 8 | U-D11 | `POST /api/drawer/open` | 7-A "write: open the drawer (float)" | E, S, SR, O, D107, Z54, RB; float a multiple of 50 øre (AC-Z.23) | **inside 7-A** (A or B) |
| 9 | U-D11 | `POST /api/drawer/count` | 7-A "submit a count" | E, S, SR, O, D107, **Z24** (the only route that returns expected/variance, and only in the response to the count), Z54, RB; attempt cap 20 (AC-Z.24) | **inside 7-A** (A or B) |
| 10 | U-D11 | `POST /api/drawer/close` | 7-A "confirm the close (reason)" | E, S, SR, O, D107, Z24, Z54, RB; closed reason list, no free text (D-626); **P** only if 7-B = B/C | **inside 7-A** (A or B) |
| 11 | U-D11 | `POST /api/reports/x` | 7-A "run an X" | E, S, SR, O, D107, Z54, RB; the TM-F8 residual stands (an X shows cash takings and the float); X ids recorded in `drawer.closed` (D-719) | **inside 7-A** (A or B) |
| 12 | U-D11 | `POST /api/reports/z` | 7-A "run a Z" | E, S, SR, O, D107, Z54, RB; refused over an open drawer (AC-Z.32) and an active order (V1/V2); **P** only if 7-B = B/C | **inside 7-A** (A or B) |
| 13 | U-D11 | `GET /api/drawer` | 7-A "read: drawer open or closed (never the expected amount)" | E, S, SR, O, Z24, Z54. **Response `{ open }` only.** The PLAN on `main` @ `d293637` states `{ open }` only (P-12, D-755); the confirmation is given for that shape | **inside 7-A** (A or B), **for `{ open }`** |
| 14 | U-D11 | `GET /api/reports/:eventId` | 7-A "read: … a stored X or Z" | E, S, SR, O, Z24, Z54. Returns **only** `report.x_generated` / `report.z_generated` events of **this** company and register. Any other event id (`drawer.closed`, which holds expected and variance, or any journal event) or another register's report → one 404, with no type oracle | **inside 7-A** (A or B), with the type/register restriction |
| 15 | U-D13 | one `GET` handler (path not yet named in the PLAN) | 7-A "read, managers only: download the day or date-range bookkeeper summary (the existing file, no new content)." | E, S, D107, SR, RB; **O as narrowed here:** the register is the till's own `cashRegisterId`, and a request field naming a register → 400. This **overrides SPEC AC-Z.51's "and a register"**, which the PM amends; a multi-register download is a new ask. The date or range (≤ 184 days, AC-Z.18; ISO dates; not in the future) only **selects which business dates the existing per-date file covers**: `formatZDaySummary`/`formatZRangeSummary` compute each date from the journal's sales via `computeZReportCore` (`src/reports/z-range.ts:71`) and never read stored Z records. The handler reads sales rows and writes nothing. It never sets a Z period bound (`throughNr`) and never triggers a Z (D-774 (8), corrected 2026-10-31 per D-812). Role `manager` from the resolved `OperatorContext` checked **before any query** (403; no token 401); `text/csv; charset=utf-8`, `Content-Disposition: attachment`, `no-store`; "the existing file, no new content": bytes equal `formatZDaySummary`/`formatZRangeSummary`; "We send the summary to nobody": the AC-Z.52 import scan on the handler module. **The path must be named at assignment** and re-checked then | **inside 7-A if A.** Under B: **NOT covered — needs its own ask** (as the message says: "AC-Z.51 waits") |

**No planned route is outside the wording.** Every row is inside its ask for the answers named. Rows 6–7 lapse under
6-A = D. Row 15 needs a new ask under 7-A = B. Under 7-A = C, rows 8–15 are not approved and nothing is built.

### By answer (summary)

| Answer | U-T9 (rows 1–5) | U-T8c (rows 6–7) | U-D11 (rows 8–14) | U-D13 (row 15) |
|---|---|---|---|---|
| 6-A = A, B or C | inside | inside | — | — |
| 6-A = D | inside | not built (moot) | — | — |
| 7-A = A | — | — | inside | inside |
| 7-A = B | — | — | inside | NOT covered: its own ask |
| 7-A = C | — | — | not approved | not approved |

## 4. U-T8c's amendment of U-A7b's AC-10 route-absence test — acceptable, with conditions

U-A7b's AC-10 (PLAN-AUTH-UNITS §4.2, reinforced at §4.4) pins that the till's route table holds no correction, void,
refund or discount route. U-T8c amends it to allow **exactly** the `order.line_void` route(s), while still pinning
that no correction, refund, void or `recordCorrection` route, and no correction dialog, exists (D-745).

**Acceptable to me**, provided that:
1. **Exact allow-list, not a looser pattern.** The test lists the allowed entries by exact method + path: row 6, and
   row 7 once its path is named. It must not relax a regex or substring check (for example, by dropping "void" from a
   denylist). Every other route is still matched against the full denylist.
2. **Action-level pin.** Each till route entry declares the `AuthorityAction` it may request (none for most). A test
   asserts that the union across the table is exactly `{ order.line_void }`, and a source scan of `apps/till/server/**`
   finds no other `AUTHORITY_ACTIONS` literal (`correction.*`, `sale.void`, `sale.discount`, `staff.manage`). No till
   route **issues** or **accepts** an approval token (shape 2): the allowed route's strict body has no token or
   `grant` field. The allow-list entry is added only in U-T8c's diff; under 6-A = D, AC-10 stays unamended.
3. **Source scan still holds.** No module under `apps/till/**` or `src/checkout/**` imports `recordCorrection`
   (SPEC AC-30). `ManagerApproval.tsx` is imported only by the line-change/clear flow, and a scan asserts that no
   correction/refund/void UI imports it (D-745's "no correction dialog").
4. **Same diff, security rubric.** The AC-10 change lands in U-T8c's own diff, reviewed with the security rubric, and
   lane staff's owner of that test is told at integration. The driver adds the PLAN-AUTH-UNITS §4.4 pointer to
   D-713/D-745, as the PLAN already says.
5. **Throttle proven through the route** (condition P): the test drives `change-with-approval` to `throttled` and
   asserts zero pepper calls on the throttled attempt.

U-A7d's own correction/refund route remains **NOT READY** and still needs its separate S-1 (§4.4 precondition 3). This
confirmation does not touch it.

## 5. What would void a row

The existing D-421 routes (`/api/order/*`) may only narrow (refuse more, journal more). Accepting a manager tile, PIN,
grant or token on any of them is a new route for this file's purposes. A new route or method; a changed path, unless only renamed with identical behaviour (re-check anyway); a response
field that carries expected cash or variance for a drawer session that is still open, outside what Z24 allows, or another register's data; a request field naming an employee, register, Z period bound (`throughNr`), expected figure or grant (row 15's business-date/range selector is the one narrowed exception, D-806 as corrected 2026-10-31); any change to the envelope (E); a PIN path without the throttle; or any
`recordCorrection` reachability. Each of these is a new S-1 (D-421), not a re-reading of this file.

## 6. Re-check of rows 1–5 against the built code (U-T9, 2026-12-20)

**By:** security-architect · **Code read at:** `lane/item6-ut9-v2` @ `165676d` (first read at `5fd50e1`; redone for the review
fixes, see 6.3 item 7), base `main` @ `1725505` · **Owner's answer:**
6-A = A (D-1128), so the "conditional" note at the top of this file is met for rows 1–7.
**Method:** reading only. I ran no test, build or browser. "Test" below means a test that asserts it exists; I did not see it run.

**Verdict: rows 1–5 are inside 6-A = A. Nothing needs a new ask.** This is the written route confirmation in U-T9's Definition
of Ready. On its own it did not make the unit READY; the code review (SR) and the real-browser run (RB) are in 6.2.

### 6.1 Per row

| # | Route | Verdict | Row-specific conditions |
|---|---|---|---|
| 1 | `GET /api/orders` | inside | **Code:** company and register come from the till context in every read (`open-orders.ts` `loadOpenOrders`). The response has the parker's name and no employee id (`toOpenOrdersDto`). **Test:** no employee id in the response; the GET writes nothing |
| 2 | `POST /api/orders/new` | inside, **with the row's text amended (6.3)** | **Code:** parks an order with lines. **Test:** exactly one `sale.parked` and no `sale.discontinued` for an order with a line; one `sale.discontinued` and no `sale.parked` when all its lines were removed; an empty till writes nothing |
| 3 | `POST /api/orders/park` | inside | **Code:** strict `{label?}`; the service refuses a label outside the preset '1'…'20', so no free text is stored. **Test:** free text gives 400 `UNKNOWN_LABEL` and nothing is written |
| 4 | `POST /api/orders/:orderId/resume` | inside | **Code:** `UNKNOWN_ORDER` and `ORDER_NOT_ON_REGISTER` become one 404 in `toErrorReply`. **Test:** same status and bytes for both. A malformed id gets a different 404 (`NOT_FOUND`), which reveals nothing about any order |
| 5 | `POST /api/order/legs` | inside | **Code:** exact keys at every level; `CASH` and `CARD_MANUAL` only; an amount can only be at most what is owed; `saleEventId` is not accepted; a recorded `legId` is answered before any port call, and one that names another order or is another payment is refused `LEG_ID_REUSED`. **Test:** a `pan` at any level is 400 `INVALID_TENDER`, not echoed, not logged, and reaches no service call; a retry takes nothing more. A part target is refused `INVALID_PARTITION` until U-T5; re-check this row when U-T5 lands |

### 6.2 Common conditions

| Condition | State | Basis |
|---|---|---|
| **E** envelope | met | **Code:** `LISTEN_HOST`, `guard()`, the headers, the in-memory boot and the body cap are unchanged; every reply, 202 included, goes through `write()`, which adds the security headers. **Test:** the Host/Origin matrix covers all four new POSTs. No test checks the headers on a 202 itself |
| **S** after sign-in | met | **Code:** all five are `auth: 'bearer'`; the bearer is resolved before content type, key, body and cache; the fingerprint includes SHA-256(token). **Test:** each gives 401 without a bearer, and no service method runs |
| **O** server-owned | met | **Code:** no body takes an employee, register, clock, expected figure or grant; the operator comes from the session. **Test:** an added `employeeId`, `cashRegisterId` or `saleEventId` is 400. The new `orderId` is discussed in 6.3 |
| **D107** | met | **Code:** no new correction, void, refund or PIN route; no route passes an `approval` to the checkout service. **Test:** two exact route lists, the name denylist, the import boundary scans, and since `165676d` a scan that no `apps/till/server` file passes an `approval` (`tests/checkout/boundary.test.ts`) |
| **SR** security review | met | independent code review with the security rubric: changes requested at `5fd50e1`, APPROVE-WITH-NITS at `165676d` (entered by the driver) |
| **RB** real browser | met | 2026-12-20, headless Chromium, run locally: the full suite 37/37 at `21bcf3d`, with `open-orders.spec.ts` (own Origin, cross-origin refusal), and an independent verifier run of the money notice at both screen sizes (entered by the driver) |

### 6.3 Changes since the rows were written (§5 re-check)

1. **`orderId` in `legs`, `finalise` and `clear` (D-1420): allowed.** §5 lets the existing `/api/order/*` routes only narrow. The id
   never selects an order to act on; it can only cause a refusal before any port call or write (`ORDER_CHANGED`, or
   `LEG_ID_REUSED` for a leg id already used). It also decides what the refusal tells staff (item 7). It closes a
   real risk: a late retry charging or clearing another customer's order. Both old body shapes are now refused 400.
   **Code and test.**
2. **202 for `approved-not-recorded`: meets row 5.** It is separate from 200 and from every refusal. The status mapping is
   tested with a stubbed service result, not a real race. After a 202, a new request with the same `legId` is a **new payment
   attempt**, because nothing was recorded. **Condition on U-T10b:** show the outcome and never re-send after a 202.
3. **403 `authority-required`: allowed.** It is a refusal. No route accepts a manager tile, PIN or grant; that stays row 6/7 (U-T8c).
4. **One 404 for unknown and other-register ids: this is what row 4 asked for.**
5. **`parkedByName` for a deactivated employee: allowed.** Same format as the tile (first name and initial), to a signed-in operator,
   for orders open on this register only. The id is read from the journal, never from the request. Removing the name would hide who parked the
   order. It is personal data once staff are real, so the S-3 check must cover it.
6. **Row 2's text is amended.** It said "never writes `sale.discontinued`". Leaving an order whose lines were **all removed** writes
   `sale.discontinued` with 0 lines, through `new` and `resume` (D-1420; SPEC AC-5 amended 2026-12-20). This stays inside 6-A: the
   PIN rule covers an order that *holds* a colleague's line, and removing such a line already needed a manager. **Row 2 now reads:**
   "never writes `sale.discontinued` for an order with lines". The service test covers both leave paths; a route test covers `new`.
7. **Refusal texts with amounts and an order label (`165676d`): allowed.** `ORDER_CHANGED` can name the label of the order the
   payment was for and list its recorded payments of the same type; `LEG_EXCEEDS_DUE` lists those on the open order.
   - **Row 5:** they are refusals, sent before any port call or write. No card data: type and amount only.
   - **Condition O:** it limits what a request may supply, and no request field was added. The named order is looked up by the
     till's own company and register. The label is a preset number, never free text.
   - A signed-in operator can already see the same order's label and money taken in `GET /api/orders`. A list of single
     payments is not an expected-cash figure.
   - **One exception, low, already present at `5fd50e1` and missed in my first read:** `LEG_ID_REUSED` prints the type and amount of
     the recorded payment, and `recordedLeg` looks the leg id up in the whole **company**, not the register. With two registers in one
     database, a caller who knew a leg id from the other one would see that payment's amount, which §5 does not allow. **It cannot happen today:**
     the till boots its own in-memory database with one register. See 6.4.

### 6.4 Open, none of them outside 6-A

- **SR and RB** (above) passed at `21bcf3d`, whose code is `165676d`'s.
- **Closed at `165676d`:** the scan that no `approval` is passed from `apps/till/server` exists, with planted cases. U-T8c narrows it
  to its own route and must not remove it.
- **Low, must be fixed before two registers share a database:** a `legId` recorded on another register must be refused without its
  amount or type (6.3 item 7). Keep the company-wide lookup: it is what stops an id being used twice (D-1421).
- **Low, residual:** `lines`, `park` and `new` carry no order id, so a request that first arrives after a switch acts on the order then
  open. It can add or park, never charge or clear, and it is journalled under the operator's name.
- **Known limit:** until U-T8c the till cannot approve a foreign-line change. Such an order can be paid or parked, not cleared.

**This confirmation lapses** for a route if its path, body or response changes after `165676d`, including fixes from the review.
