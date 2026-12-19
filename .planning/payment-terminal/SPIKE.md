# SPIKE S-PT1 — card terminal attempts: result and rules for item 10

**Date:** 2026-12-19 · **Code:** `tests/payments/**` (test-only) · **Plan:** `PLAN.md` · **Providers:** `RESEARCH.md`

## Result

**The attempt rules below hold in every case tested, against a simulator we wrote.** PT-1…PT-19 pass on PGlite and on a
local Postgres 17. **No real provider has been called.** Item 10's "real end-to-end spike" (ROADMAP) is therefore still
open: it needs a provider sandbox account, which is the owner's to open.

PT-13 and PT-14 were added after the first build. PT-13 found a fault in the prototype: an order edited while its attempt
was unresolved would have been recorded at the new amount against the old charge.

The first independent review hung before it reported, but its probes pointed at four more faults. All were confirmed by a red test and
fixed: restart recovery could start a charge with no customer present (PT-15); an edited order could be charged its old
amount (PT-16); a card approved after the sale was recorded as cash was marked resolved, hiding a double payment (PT-17);
and the ledger check compared references but not amounts.

The second review found two more by running them: a second pay request overtaken by the first could charge again (PT-18), and
restart recovery could start a new attempt if the cashier cancelled at that moment (PT-19). It also showed that the ledger
check missed a recorded card payment the provider had never heard of. All fixed the same way. Two reviews each found real
faults in about 200 lines, so item 10 should treat these rules as a minimum and review its own version as hard.

## Rules item 10's port must follow

1. **Write the attempt before calling the terminal**, in its own committed transaction. Without it, a crash after the
   charge leaves money taken that nothing in our records shows (PT-9 control).
2. **One reference per attempt, not per sale.** This amends the first option in D-434 (C), `saleEventId` itself as the key: a
   declined card needs a fresh attempt. The reference is `saleEventId` plus an attempt number, and the number only goes up after
   the previous attempt is known declined or cancelled (PT-4).
3. **A timeout is `unknown`, never `declined`.** While unknown: no new attempt, no other tender, no edits (PT-6, PT-13).
4. **"Not found" is not the end of an attempt.** The request may still be on its way. While the
   customer is there and the order is unchanged, send the same reference again (PT-3). After a restart or an edit, cancel it, so
   that no charge starts without them or for an old amount (PT-15, PT-16). A till that just switches to cash can leave a stray card charge (PT-11 control).
5. **Cancel is a request.** Approval can win, and then the sale is recorded (PT-5).
6. **Compare amounts twice:** approved against requested, and requested against the order as it is now (PT-10, PT-13).
7. **Check the journal for the sale before calling the terminal** (the second option in D-434 (C), kept). `finaliseSale`'s own replay comes too late, after the
   terminal has been called, and it does not compare the payments it is handed with the stored ones (PT-8).
8. **The resolution and the sale commit together** (PT-7), and only if the recorded sale holds this charge. If the sale
   was already recorded some other way, the attempt stays open and is reported as paid twice (PT-17): it needs a refund.
9. **Read the attempts first, then the sale, and start attempt n+1 only after a recorded decline or cancel** (PT-18). Read the
   other way round, a request overtaken between the two reads charges again.
10. **Recovery never starts an attempt**; only a cashier with a customer does (PT-19).

## What item 10 has to add to the product

- `TenderRequest` needs a terminal member, and `TenderResult` needs `unknown` and `pending`; today it has only
  approved and declined. `TenderLeg.digitalPaymentRef` already exists and is stored.
- A `payment.attempt_started` / `payment.attempt_resolved` pair in `EVENT_TYPES` with a migration. Their SAF-T mapping is an
  advisor question like the other non-sale events.
- **Restart recovery needs the order as well as the attempt.** PT-9 finds the attempt from the journal alone, but the test
  supplies the sale's lines. In the product those come from rebuilding the open order, and a till database that survives a
  power cut is still not approved (D-640). Until then a restart can lose both.
- A way out for an attempt that cannot resolve itself (PT-10, PT-17, or a provider that has lost it): a manager-approved outcome. Not designed here.

## Not tested

- Any real provider, SDK or terminal; refunds, tips, partial approval, offline approval.
- Waiting on `pending` (no polling loop), and slow lookups or slow cancels.
- Two requests at once for one sale with **different** contents; the checkout service queues its calls, the prototype does not.
- An edit that leaves the total unchanged: the money is right, but the sale records the edited lines. Rule 3's "no edits" covers it.
- Two tills on one sale. PT-14 covers two requests through one till's database only.
- The simulator assumes that a repeated reference never charges twice and that cancelling an unknown reference blocks a late
  request. **Each must be checked against the chosen provider before any code relies on it.** On Stripe, for example, idempotency
  keys may be removed after 24 hours and recovery needs Stripe's own payment ID saved before the reader is started
  (`RESEARCH.md`), so rule 1 becomes two saves.
- **`declined` is taken as final.** Stripe documents that `terminal_reader_timeout` can be wrong and that `connection_error` can hide a
  successful authorisation, so an adapter must map both to `unknown`. Stripe also refuses a cancel while a card is being
  authorised (`terminal_reader_busy`), which rules 4 and 5 must then treat as still open.
- **A prompt still showing on the terminal after a restart.** Recovery leaves a `pending` attempt open, so a card could be tapped
  later. Item 10 must decide whether recovery cancels it.
