# Security design review: U-T8a (`order.line_void` grant, service side)

**Date:** 2026-12-20 · **By:** security-architect · **Code read at:** `23d087b` · Binding on the build; the human's answer is 6-A = A (D-1128).

**Verdict: READY WITH CONDITIONS.** The design stays inside 6-A = A, so there is nothing to ask the human. This is from reading only; I ran no tests.

Removing the watermark is inside the approved rule, which is adder plus park only (`S1-ASK.md`, "The predicate, exactly"). Points 1, 3, 4 and 5 are confirmed, with the additions below.

## Binding conditions

**Predicate**
1. Foreign = `addedBy ≠ operator`, or `addedSeq` < `lastParkedSeq`. Remove the watermark from `isOwnLine` (`orders.ts:43`), `HeldOrder`, `book.operator` and `load` (`order-session.ts:290-305`). The trigger stays `lowersLineValue` on main plus option amounts.

**Request**

2. The optional argument is `approval: { orderId, approver: { employeeId, pin } }`.
   - If `orderId` is not the active order, refuse `ORDER_CHANGED` before the PIN.
   - Without it, a retried clear can hit another order: `load` may activate a different un-parked one (`order-session.ts:315-318`). The bind cannot catch that, because the server fills it from the active order.
3. `CheckoutDeps.pepper` is required. Wire it in `boot.ts`; change no route.
4. Before the PIN: run every refusal, build and assert the payload, and run `movedOn`. An unneeded approval is ignored unverified.
5. Call `authoriseAction` only, never `authoriseActionAt`. No method accepts or returns a grant.

**After the PIN**

6. Call `attributionFrom` again and require the same employee. Sign-in does not use the checkout's serial runner (`auth.ts:89`), so a switch or idle timeout can end the session during the PIN check. Refuse `NOT_SIGNED_IN`, with nothing spent.
7. One transaction, in this order:
   - `lockCompanyCounter`
   - `movedOn`
   - match and spend the grant
   - append the order event

   Counter before employee row matches finalise (`finalise.ts:1884-1888`).
8. The order event must report `inserted: true`, otherwise throw. `appendEvent` ignores that result today (`service.ts:328`).
9. If `movedOn` fires, roll back, set `rebuilt = false`, rebuild, and refuse `ORDER_CHANGED`. `onOrders` does not rebuild on a `CheckoutError` (`service.ts:224`). Use new Danish text: `orderChangedError` talks about payment.
10. Memory changes only after commit. Raw database errors stay raw, so the rebuild runs.

**Spend code (point 6)**

11. No third copy. Move `spendAuthority` and the grant matching from `finalise.ts:2251-2348` to `src/core/authority-spend.ts`.
    - Checkout calls one function that matches and then spends, so matching cannot be skipped.
    - Match against `snapshotOf`: genuine grant, action, company, register, `forEventId`, exact bind keys and values, and requester = operator.
    - Finalise keeps its no-DB ingress check, and its error codes and order.
    - Use `deps.finalise.now()` as the clock.
12. Leave `manage.ts` alone. It has different locking, and `src/staff` may import only `src/core/authority.ts` (`tests/staff/import-boundary.test.ts:28-32`). Log the duplicate in the backlog.

**Refusals (point 7)**

13. Use a `CheckoutError` subclass with typed extras and no PIN or `cause`:

| Cause | Code |
|---|---|
| `rejected` | `PIN_REJECTED` |
| `not-a-manager` | `NOT_A_MANAGER` |
| `locked` | `EMPLOYEE_LOCKED` + `lockedUntil` |
| `throttled` | `REGISTER_THROTTLED` + `retryAfterMs` |
| `PinInputError`, or `invalid-input` from the approver fields | `INVALID_APPROVAL` |
| expired, future-dated, revoked or already spent | `APPROVAL_NOT_VALID` + reason |

14. "Writes nothing" means no order event and no `authority.approved`. Failure counters still move, and a locking wrong PIN appends `staff.account_changed` (`pin-attempts.ts:284`).

**Removals query (point 8, confirmed, with two existing defects to fix here)**

15. Compute `foreign` from `orderSeq`: the adder, and the latest park before the removal. Never use `occurred_at`.
16. **Amounts are wrong for lines with options.** "Before" includes options (`service.ts:847,860`), but "after" is the main line only (`removals.ts:61,102`). Swapping to a dearer option can be listed as a lowering, and removed lines are understated. Add the option amounts; for removals, take them from the line's last snapshot.
17. **`quantityRemoved` is 0 for every quantity drop** (`removals.ts:104`). AC-24 wants the difference.
18. Link approvals on action and bind as well as `forEventId`. Bump `QUERY_VERSION`.

## Required tests
- **Grant paths:** a foreign change, cheaper swap, removal and clear each write exactly two events, with correct employees, bind and `selfApproved`.
- **No approval:** each is refused and the journal is unchanged.
- **Own lines:** free after B signs in and A returns, and after a rebuild; foreign after a park.
- **Never gated:** raises and equal-value swaps.
- **No PIN attempt used:** every pre-PIN refusal, and an unneeded approval (count pepper calls).
- **PIN refusals:** each code; the fifth wrong PIN; the throttle.
- **Spend refusals:** expired and future-dated (inject `finalise.now`); approver demoted between mint and spend; wrong action, bind, register, event or requester; reused grant.
- **Session:** ended by a switch, and by idle, during the PIN check.
- **Atomicity:** a failed second append leaves no approval. A lost commit leaves both events or neither, and the retry needs no second approval.
- **Clear:** a retry naming the old order never clears another.
- **Two instances:** a leg, park or discontinue by the other gives `ORDER_CHANGED`, with nothing spent.
- **AC-27 cross-check:** exactly one matching approval per gated change, including clears, plus a planted violation that fails.
- **Scans:** no PIN in events or errors; no `approval` passed from `apps/till/server`.
- **Existing suites:** `authority-gate` passes unchanged; update the watermark assertions in `line-edits`, `open-orders-session`, `open-orders-restart` and `orders-contract`.
- **Both CI legs green.** PGlite cannot prove the locking.

## Retry behaviour (point 9)
- A retried removal gets `UNKNOWN_ORDER_LINE` before any PIN.
- A retried update no longer lowers the value, so it needs no PIN. It does write a redundant `sale.line_changed`; return the current state instead when nothing differs.

## Residual risks to record
- A shoulder-surfed manager PIN, and self-approval (R-6).
- Own lines removed before a park: detection only (R-9).
- If B raises A's line, A can lower it again without a PIN, because the line still counts as A's.
- Clears never appear in the removals list, only in the cross-check. Yet 6-A told the human that own-line deletions show up there. **Add clears to AC-24 as a follow-up.**
- On a PGlite till, deleting both events goes undetected (O-4).
- Ungated edits and `park` still skip `movedOn`, and (order, `orderSeq`) has no unique constraint. Both must land before a second instance or a stored till DB (`B-orphan-z`).

## Belongs to U-T8c / U-T9
- **U-T8c:**
  - the routes, including naming the clear path, and my written confirmation of them
  - strict bodies and the AC-10 pin
  - HTTP statuses, including `AUTHORITY_REQUIRED`; a 401 for a wrong manager PIN must not sign the operator out
  - the throttle test through the route
  - a dialog showing the order and change being approved, and clearing the PIN after each attempt
  - the browser smoke
- **U-T9:** expected `orderId` on ungated `clear`, `finalise` and `takeLeg`.

Until U-T8c lands, the till still has no way to approve a foreign-line change.
