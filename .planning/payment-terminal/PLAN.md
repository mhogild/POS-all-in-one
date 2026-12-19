# PLAN — payment terminal spike (market-critic P1 #4; ROADMAP item 10, spike first)

**Written:** 2026-12-19, driver. **Lane:** `lane/payterm`. **Decision IDs:** D-1400…D-1419.
**Question:** can the till take a card payment through an external terminal without ever charging twice, recording a
sale that was not paid, or losing sight of a charge, when any step can crash or time out?
**Closes:** the port-behaviour half of item 10's risk (D-434 (C)). **Does not close:** the real-provider half. That needs
a provider account (the owner's, S-2/S-3), so no result here may be described as "works with provider X".

## Units

| Unit | What | Files |
|---|---|---|
| U-PT0 | Provider comparison from official documentation, first choice and runner-up | `.planning/payment-terminal/RESEARCH.md` |
| S-PT1 | Test-only spike: provider simulator over loopback HTTP, prototype attempt logic, real `finaliseSale` | `tests/payments/**` only |
| U-PT2 | Result and the rules item 10's port must follow | `.planning/payment-terminal/SPIKE.md` |

No file under `src/`, `apps/` or `db/` changes. `recordCorrection` is not touched or named (D-107); refunds are out of scope.
No new route, no provider SDK, no key, no outbound network call.

## S-PT1 — the mechanism under test

- **Attempt reference.** `attemptRef` is a pure function of the sale's `saleEventId` and an attempt number n ≥ 1, at most
  64 characters of `[A-Za-z0-9-]`. The same attempt always sends the same reference. Attempt n+1 may start only after n is
  **known** declined or cancelled.
- **Outcomes.** `approved`, `declined`, `cancelled`, or `unknown`. `unknown` is never treated as a decline.
- **Write first.** Before the terminal is called, the attempt (reference, sale, amount, register) is written to the journal
  in its own transaction. The spike uses a candidate event name with the test database's CHECK widened, as S-T2 does.
- **Recovery** is: look the reference up; if approved, record the sale; if pending, keep waiting or cancel and look again;
  if not found, send the **same** reference again or cancel it, never move on.
- **Finalise** goes through the real `finaliseSale`, with the provider's reference in `digitalPaymentRef`.

## Acceptance criteria

Added during the build: PT-13 (order edited while an attempt is unresolved) and PT-14 (two pay requests at once). Added after
review: PT-15 to PT-17, described in `SPIKE.md`; they refine "if not found" above, which now cancels after a restart or an edit.

Invariant, asserted after every case: what the simulator's own ledger says was charged for a sale equals the card payments
the journal holds for that sale, **or** the journal shows an unresolved attempt for it. Never two charges for one sale.

| AC | Case | Expected |
|---|---|---|
| PT-1 | Approved | one charge, one sale, the provider's reference stored in `transaction_payment.digital_payment_ref` |
| PT-2 | Charged, answer lost | lookup finds it; one charge, one sale |
| PT-3 | The request never arrived | lookup says not found; the same reference is sent again; one charge |
| PT-4 | Declined, then tried again | a new attempt number; one charge |
| PT-5 | Cancel sent while the customer's card is approved | the approval wins and the sale is recorded |
| PT-6 | Answer lost and lookup down | `unknown`: no sale, no new attempt, no other tender accepted; resolves when lookup returns |
| PT-7 | Approved, `finaliseSale` fails before commit | retry records the sale with no second charge and no gap in `nr` |
| PT-8 | `finaliseSale` commits, answer lost (D-434 (C)) | retry reports the recorded sale; the terminal is not called |
| PT-9 | Process restarts between charge and sale | the unresolved attempt is found from the journal alone and resolved; a control without the attempt record shows the charge is invisible |
| PT-10 | Approved amount differs from the requested amount | no sale; refused and left unresolved |
| PT-11 | Lookup says not found, then the delayed first request arrives | no second charge; a till that moved to cash without cancelling first is shown to leave a stray charge |
| PT-12 | Same reference, different amount | the provider refuses; nothing charged |

Tests run on both CI legs (do not self-skip on Postgres).

## Gates

Independent code review, verifier run on the pushed head, CI. `main` is red today on tests this spike does not touch
(fix in flight on `integrate/ci-green-pg17`), so merge waits for that fix, then for CI on the merged head.
