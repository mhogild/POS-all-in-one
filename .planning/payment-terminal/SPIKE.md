# SPIKE S-PT1 — card terminal attempts: result and rules for item 10

**Date:** 2026-12-19 · **Code:** `tests/payments/**` (test-only) · **Plan:** `PLAN.md` · **Providers:** `RESEARCH.md`

## Result

**The attempt rules below hold in every case tested, against a simulator we wrote.** PT-1…PT-14 pass on PGlite and on a
local Postgres 17. **No real provider has been called.** Item 10's "real end-to-end spike" (ROADMAP) is therefore still
open: it needs a provider sandbox account, which is the owner's to open.

PT-13 and PT-14 were added after the first build. PT-13 found a fault in the prototype: an order edited while its attempt
was unresolved would have been recorded at the new amount against the old charge.

## Rules item 10's port must follow

1. **Write the attempt before calling the terminal**, in its own committed transaction. Without it, a crash after the
   charge leaves money taken that nothing in our records shows (PT-9 control).
2. **One reference per attempt, not per sale.** This amends D-434 (C), which proposed `saleEventId` itself as the key: a
   declined card needs a fresh attempt. The reference is `saleEventId` plus an attempt number, and the number only goes up after
   the previous attempt is known declined or cancelled (PT-4).
3. **A timeout is `unknown`, never `declined`.** While unknown: no new attempt, no other tender, no edits (PT-6, PT-13).
4. **"Not found" is not the end of an attempt.** The request may still be on its way. Send the same reference again or
   cancel it; a till that just switches to cash can leave a stray card charge (PT-11 control).
5. **Cancel is a request.** Approval can win, and then the sale is recorded (PT-5).
6. **Compare amounts twice:** approved against requested, and requested against the order as it is now (PT-10, PT-13).
7. **Check the journal for the sale before calling the terminal.** `finaliseSale`'s own replay comes too late, after the
   terminal has been called, and it does not compare the payments it is handed with the stored ones (PT-8).
8. **The resolution and the sale commit together** (PT-7).

## What item 10 has to add to the product

- `TenderRequest` needs a terminal member, and `TenderResult` needs `unknown` and `pending`; today it has only
  approved and declined. `TenderLeg.digitalPaymentRef` already exists and is stored.
- A `payment.attempt_started` / `payment.attempt_resolved` pair in `EVENT_TYPES` with a migration. Their SAF-T mapping is an
  advisor question like the other non-sale events.
- **Restart recovery needs the order as well as the attempt.** PT-9 finds the attempt from the journal alone, but the test
  supplies the sale's lines. In the product those come from rebuilding the open order, and a till database that survives a
  power cut is still not approved (D-640). Until then a restart can lose both.
- A way out for an attempt that can never be resolved (PT-10, or a provider that has lost it): a manager-approved outcome. Not designed here.

## Not tested

- Any real provider, SDK or terminal; refunds, tips, partial approval, offline approval.
- Waiting on `pending` (no polling loop), and slow lookups or slow cancels.
- Two tills on one sale. PT-14 covers two requests through one till's database only.
- The simulator assumes that a repeated reference never charges twice and that cancelling an unknown reference blocks a late
  request. **Each must be checked against the chosen provider before any code relies on it.** On Stripe, for example, idempotency
  keys may be removed after 24 hours and recovery needs Stripe's own payment ID saved before the reader is started
  (`RESEARCH.md`), so rule 1 becomes two saves.
