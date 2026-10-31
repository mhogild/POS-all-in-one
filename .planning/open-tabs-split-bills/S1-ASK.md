# Item 6 (open orders, park/resume, split bills) — the D-592 S-1, prepared for the human

**Prepared:** 2026-10-31 by security-architect · **Source SPEC:** `spec/open-tabs` @ `1b81d24` (§4.5, AC-19, AC-22,
AC-25…AC-27, §6 S-1 items 1–4) · **Research:** `research/open-tabs` @ `83e4d47` (§4 A3–A5) · **Decisions:** D-665,
D-666, D-669 · **Ask ids:** 26 = 6-A, 27 = 6-B (sent by the driver over Telegram 2026-10-31 ~19:52 CET (18:52Z); filled in at docs-5) · **Not sent by me.**

**How the four SPEC items became two messages (D-665).** SPEC §6 lists four contents for the ask: (1) the predicate,
(2) whether "Ryd ordre" is gated, (3) the exit for an order with a taken leg, (4) whether resume/finalise of another
operator's order is gated. Items 1, 2 and 4 answer **one** question: *which value-changing actions on an open order
need a manager grant*. That is one grant table, approved or not as a whole, the same way AUTH-DESIGN §0 was. And item 2
is not really independent: an ungated "Ryd ordre" would bypass any line gate. Item 3 is a **different** decision. It
creates a new action that ends an order with money already taken, and one of its options moves money out of the
drawer. So: **6-A** = items 1, 2, 4 (plus the route exposure those gates imply); **6-B** = item 3.
**Send after item 7's two messages** (item 7 builds first, D-591). 6-A before 6-B.

**The route exposure is stated inside 6-A, on purpose.** The open-order routes (park, resume, split, legs) are
checkout sale actions, so they arguably sit inside D-421's "sale actions". But the line-change route carries a
manager PIN, which no till route does today, and D-592 says no open-order route ships before the answer. To leave no
un-asked widening, 6-A's "yes" names the routes explicitly (D-665).

---

## Message 6-A — which open-order changes need a manager PIN (SPEC §6 items 1, 2, 4; AC-4, AC-22, AC-25, AC-26)

```text
[POS-all-in-one/open-tabs] APPROVAL NEEDED - on an open order, which changes need a manager's PIN?
Trigger: S-1 (permission model: adds to the manager-approval list, AUTH-DESIGN §4.1. D-592 routed it here).

What we want to do. Item 6 lets an order stay open, be parked on a number and be picked up by a colleague. The rule:
- No manager PIN to add items, park, resume, switch orders, split the bill, take a payment or finish the sale, whoever started the order. Each step is recorded under the person who did it.
- A manager PIN, typed on the till for that one change, to lower the value of a line that a colleague rang, or that was rung before the order was last parked. "Lower" means fewer items, a cheaper option or variant, or removing the line.
- The same PIN to clear an order ("Ryd ordre") that holds such a line.
- Your own lines, rung since you last picked the order up, you fix without a PIN.
Any answer A–D also approves the till routes for this (park, resume, split, payments, and under A–C the change-with-manager-PIN route) on the same 127.0.0.1 server you approved, after till sign-in is on main. The manager PIN goes through the same lockout and per-register throttle as sign-in.

Why. The classic till theft on a tab is removing a colleague's served item and keeping the cash. Gating by "who rang it, and was it parked" stops that, and a barista can still fix their own mistap without a manager. We dropped the first draft rule ("rung in your current sign-in"). Sign-ins end after 60 s idle by default (each cafe can set 15–300 s), so a barista waiting for a guest to find their card would need a manager to fix their own line, and that pushes managers to share their PIN. We also close a gap in the draft: swapping a colleague's latte for a cheaper option was not gated.

What we are NOT doing. No refunds, voids or corrections of a paid sale (D-107 stands). No discounts. No exit for an order where one guest paid and the other walked out (separate message). No network or stored database.

If this is wrong. A barista can still ring a guest's order, take the cash, delete their own lines before parking and keep the money. The till allows the same skim today with "Ryd ordre", and no gate stops a barista who never rings the sale at all. It shows up afterwards in the removals list (who, when, what, rung by whom, approved by whom) and the re-ring check, not at the counter.

The alternatives.
A. The rule above (recommended).
B. Manager PIN for every lowering, removal or clear with items, even your own lines. Stops the own-line skim at the counter. Costs a manager at every mistap, and a lone barista cannot fix anything.
C. The first draft: manager PIN for any line not rung in your current sign-in. Same protection as A against taking a colleague's line, but more PINs after idle.
D. No manager PIN for anything. The removals list is the only control.

Our recommendation: A, medium-high confidence. Tightening A to B later is a rule change, not a redesign; undoing a habit of shared manager PINs is not.
On A, B or C: the gate is one new approval action (order.line_void), built once U-A4 is on main. A change without a valid approval is refused and nothing is written. On D: no new action, the list ships.
Meanwhile: the open-order logic, records, restart rebuild and the till screen on a fake server keep being built. No open-order route ships before your answer.
Reply: A / B / C / D
```

### Analysis behind 6-A

**The predicate, exactly (for PLAN).** A change needs an `order.line_void` grant iff it **lowers the line's
inclusive amount** (`lineAmntIn` after < before: quantity down, an option or variant swap to a cheaper one, or
removal) **and** the line is *foreign*. A line is foreign iff its `sale.line_added.employee_id` ≠ the operator,
**or** its `orderSeq` is before the order's latest `sale.parked`. Both are decidable from the journal (RESEARCH A3).
"Ryd ordre" needs the grant iff the order holds at least one open foreign line. A value-preserving or value-raising
change never needs one. Resume, finalise and taking a leg never need one. The grant is bound
`{ orderId, orderLineId }` (or `{ orderId }` for a clear), with `forEventId` = the removal/change/discontinue event id,
shape 1 (combined request). Approval and change are in one transaction (RESEARCH A5).

**Why value-based, not "reducing or removing".** SPEC AC-26 says "reducing or removing", and AC-24 lists only
*quantity*-reducing `sale.line_changed`. An option or variant swap on a colleague's line (latte → espresso option,
large → small) lowers the value with the quantity unchanged. Under the SPEC's wording it would be ungated **and**
missing from the removals list: a full bypass of the gate. **Product-manager amends AC-24 and AC-26** to "any change
that lowers `lineAmntIn`" (D-669).

**Threats.**

| # | Actor | Move | Gain | Control under A | Residual |
|---|---|---|---|---|---|
| T6-1 | A1 | Removes or lowers a **colleague's** served line on a shared tab, takes the guest's full cash | The difference | Grant required (foreign by employee). Refused `authority-required`, nothing written | A shoulder-surfed manager PIN (AUTH-DESIGN §0) |
| T6-2 | A1 | Rings an order, **parks** it, takes cash later, removes the lines | The cash | Grant required (foreign by park) | — |
| T6-3 | A1 | Rings, takes cash, removes **own** lines **before** parking (or "Ryd ordre" on an all-own order) | The cash | **None at the counter.** AC-24 removals list ("added in this session: y"), re-ring signature R1/R2 | **R-9 (proposed):** same as item 4's ungated "Ryd ordre" today. B closes it, at the cost above |
| T6-4 | A1 | Never rings the sale at all | The cash | None in any option (out of the product's reach) | Inherent |
| T6-5 | A1 | **Parked-forever order**: ring, park, pocket the cash, never finish | The cash, with the sale looking like a tab | Clearing it needs a grant (foreign by park). The order is listed on every Z with its age (V2), or blocks the Z (V1) | Owner must read the open-orders block |
| T6-6 | A1 | Swaps a colleague's line to a cheaper option | The difference | Value-based predicate (above) | — |
| T6-7 | A1 | Resumes a colleague's order and finishes it, taking the payment | Nothing hidden: sale and payment carry the resumer (AC-4, AC-18) | Attribution | — |
| T6-8 | A2 lone manager | Self-approves removal of a colleague's line | The cash | `selfApproved: true` (AUTH-DESIGN §4.4) | R-6 (accepted, D-474) |
| T6-9 | A2/A3 | Deletes `sale.line_removed` + `authority.approved` on a PGlite till | Rewrites history of an open order | AC-27 cross-check detects a removal without an approval, not the deletion of both | R-1 / D-186 (detection only); pre-finalisation events are unsigned (THREAT-MODEL AC-20, proposed) |
| T6-10 | A5 | Drives the new routes from a local process | Disruption in the operator's name | D-421 envelope + bearer (U-A7b); the manager PIN on the change route goes through `verifyEmployeePin` and the U-A2c throttle (D-499 h) | R-5 |

**Why not the session predicate (C).** It protects T6-1/T6-2 the same way: a parked order is usually resumed in a
new session, and a colleague's line is never in your session. But AUTH-DESIGN §3 ends a session after 60 s idle and
on any colleague's sign-in (one session per register), so in a counter café a barista's own line routinely becomes
"foreign" mid-order. Every such fix needs a manager, and frequent manager PINs at the counter are how a manager PIN
gets shared. Shared manager PINs defeat T6-1 **and** every future refund approval. A's park boundary is a deliberate,
visible act; the idle timer is not.

**Why not B.** B removes T6-3 at the counter. It does not remove T6-4, which needs no removal at all, and it charges a
manager visit for every mistap, which is impossible for a lone barista (common at opening and closing). D-592 and
D-615 both recommended gating only foreign lines.

**Residual the human accepts with A.** R-9 (own-line removal before park is detection-only), plus the existing R-6
(self-approval) and R-1 (PGlite detection only).

**Review:** coordinator review 2026-10-31 (`review-s1-asks.md`): **FIX** (F-3 routes approved under every answer A–D, PIN route throttled; nit: idle is a 15–300 s company setting); applied 2026-10-31.

**What changes in THREAT-MODEL.md:** proposed AC-16…AC-18 and AC-20, proposed R-9, TB-1 crossings (proposed).
**INVENTORY.md:** planned `AuthorityAction` `order.line_void` and the open-order route rows.

---

## Message 6-B — the exit for an order with a payment taken whose other payer has gone (SPEC §6 item 3; AC-19)

```text
[POS-all-in-one/open-tabs] APPROVAL NEEDED - what happens to an order where one guest paid their part and the other walked out?
Trigger: S-1 (a new manager-approved action that ends an order with money already taken. One option moves money out of the drawer with no refund record).

What we want to do. When part of an order is paid and the rest will never be, a manager can close it "with the rest unpaid". The manager types their PIN for that order. The sale is finished with the payments already taken, and the unpaid amount is recorded on the sale as unpaid, with the manager's name. It shows on every Z as its own "unpaid" total (an addition to the day-end report). No money leaves the drawer, and the served items stay on the record.

Why. Once a payment is taken, the plan freezes the order: nobody can remove items or clear it. That is right. But a walked-out guest then leaves the order open forever, and if the day-end refuses a Z while orders are open, that register cannot close its day. So an exit must exist; the question is its shape.
The risky shape is "reverse the payment" (give the money back). In this exact case the guest is gone, so a cash reversal leaves the cash in the drawer while the till says it was handed back. The closer can take it, and the count still matches.

What we are NOT doing. No refund of a finished sale (D-107). No exit for staff alone. How the unpaid amount is booked in the accounts (an unpaid line or a special payment type) goes to the Danish advisor. This message decides only who may do it, and that no money moves.

If this is wrong. A barista takes the second guest's cash without recording it, then asks for "rest unpaid". The manager's PIN is the only thing between that and a hidden sale, and a lone manager approves themselves (allowed, and flagged). The unpaid totals per seller and per approver on the Z are how the owner spots a pattern.

The alternatives.
A. Manager closes it with the rest recorded as unpaid. No money moves (recommended).
B. Manager reverses the taken payment(s) (cash out of the drawer, or a card refund on the terminal), then the order can be cleared. That is money out like a refund, recorded only in unsigned events, with the risk above.
C. No exit. The order stays open, is listed on every Z, and its paid cash is carried in the drawer count until someone pays. Works only if the day-end lists open orders instead of refusing.

Our recommendation: A. High confidence that no money should move, medium on the exact recording, which the advisor may reshape. If the advisor rules out recording an unpaid amount, we fall back to C, not B, without asking again.
On A: one new approval action, built after U-A4 is on main and after the advisor's booking answer. Until then C applies. On B: a money-out action, built after U-A4 with its own security review. On C: nothing is built, and the day-end must list open orders.
Meanwhile: the rest of item 6 continues. No exit exists for a stuck order until your answer.
Reply: A / B / C
```

### Analysis behind 6-B

**The stuck state.** AC-19: a taken leg freezes the order's lines and refuses "Ryd ordre" (`TENDER_TAKEN`). The
order can still be parked, resumed and finished by paying the rest. When the remaining payer has gone, nothing ends
it. Under item 7's V1 (refuse a Z while an order is open, D-606) that register's Z is blocked indefinitely. Under V2
(list and roll forward, D-637/D-673) it is listed on every Z, and its cash legs are carried in the drawer expectation
across sessions (D-672).

**Threats.**

| # | Actor | Move | Gain | A (close, rest unpaid) | B (reverse legs) | C (no exit) |
|---|---|---|---|---|---|---|
| T6-11 | A1 | **Phantom walk-out**: takes the second payer's cash unrecorded, asks to write off the rest | That cash | Manager must approve at the time. Unpaid total per seller and approver on the Z | Same gate. Same gain | Not possible (no exit), but the order sits open; the cash legs already taken stay expected |
| T6-12 | A1 | **Reversal of a cash leg** whose payer is gone: the till records cash handed back, the cash stays in the drawer | The leg amount, with **variance 0** | Not possible (no money-out path) | **Open.** Gated by a manager, but the gain is invisible at close: expected drops by exactly what the thief removes | Not possible |
| T6-13 | A1 | Reverses a **card** leg without refunding on the terminal | Nothing for the thief; the café keeps money it should have refunded, or the guest is double-charged | n/a | Mismatch with the terminal statement (manual card, D-404). Item 10 port later | n/a |
| T6-14 | A2 lone manager | Self-approves the write-off or reversal | As T6-11 / T6-12 | `selfApproved: true` | `selfApproved: true` | n/a |
| T6-15 | A2/A3 | Deletes the unsigned `sale.tender_taken` of an unfinished order on a PGlite till | The leg's cash, with no trace | Under A the order **finishes**, so the legs become signed `transaction_payment` rows. Detection only before that | The reversal itself is an unsigned event, deletable | Legs stay unsigned indefinitely, so this exposure is the longest of the three |

**Why A.** It is the only option that adds no money-out path. The paid legs become a **signed** sale (C keeps them
unsigned forever; B removes them). And the loss is visible where the owner looks (the Z), attributed to an approver.
B's risk (T6-12) is the classic "void after payment" skim, and the close cannot see it. It is also refund-shaped money
out recorded only in unsigned pre-finalisation events, which is exactly what D-107 keeps behind an approved route.

**What A does not decide (stated to the human as "not doing").** The accounting representation of the unpaid
remainder: a non-money "unpaid" payment type that keeps Σ tenders = header (§7.8), or a manager-voided line set. That
is research's mechanism plus an **S-5** advisor question (how a walk-out loss is booked and shown in SAF-T). The S-1
answer fixes the security properties any mechanism must keep:
1. No money leaves the drawer through this exit.
2. A manager grant (new action, working name `order.close_unpaid`, shape 1, bound `{ orderId }`,
   `forEventId` = the finalising sale's event id).
3. The served lines stay on the record.
4. The unpaid amount is shown on the Z per seller and per approver.
5. The unpaid amount is never counted in expected cash.
If no mechanism keeps all five, the fallback is **C, not B** (stated in the message, so it is not a re-ask).

**Dependency on item 7.** C (and A until it is built) needs item 7 to adopt V2. Under V1, item 6 may not ship
long-lived open orders (item 7 SPEC §6.6 hand-off). This is the driver's to carry. It is not the human's question.

**Residual the human accepts with A.** R-11 (proposed): a manager, including a lone self-approving manager, can turn
an unrecorded payment into an approved "unpaid" remainder (T6-11). It is detection only, through the Z's unpaid
totals.

**Review:** coordinator review 2026-10-31 (`review-s1-asks.md`): **SEND**; nit ("unpaid" Z total marked as an addition to the day-end report) applied 2026-10-31.

**What changes in THREAT-MODEL.md:** proposed AC-19, proposed R-11. **INVENTORY.md:** planned `AuthorityAction`
`order.close_unpaid`.

---

## Measured length (characters inside each message block)

Measured with `awk` at commit time; recorded in D-669. Both are under 4 000.

| Message | Characters |
|---|---|
| 6-A | 3 414 (after review fixes; 3 267 at first commit, as in D-669) |
| 6-B | 3 008 (after review nit; 2 972 at first commit) |
