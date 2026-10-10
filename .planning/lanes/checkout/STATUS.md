# Lane `checkout` — STATUS

**Item 4 — order entry & checkout.** Branch `lane/checkout` off `main` `ae2360f`. Decision IDs D-400…D-449.

## Now
- 2026-10-10 — lane opened. `npm ci` in own worktree (real `node_modules`, no junction — R-10).
- SPEC: reviewed PASS (after fixes, 223cbc2). PLAN: reviewed PASS-with-fixes; fixes in 6236697, diff check running.
- **U-K1** (pricing + line snapshot, pure) coding on `lane/checkout-k1` (reviewer cleared it to start before the PLAN fixes).

## Done
- —

## READY TO MERGE
- —

## For the driver
- —

## BLOCKED — needs human

### S-1 · Q1 — APPROVAL NEEDED — Let the till's browser screen record real sales through a local-only connection

**Trigger:** S-1, network exposure of an unauthenticated write path. The till screen runs in a browser and
needs to send "add this item" and "finish this sale (cash/card)" to the part of the program that numbers,
signs and permanently records sales. Even on the same computer, that is a network connection, and nobody
logs in until item 5 exists.

**What we want to do.** Run the till exactly like the catalogue admin you approved on 2026-10-01 (S-1-A):
a small local server that only listens on this computer's own address (127.0.0.1, hard-coded, not
configurable), serves the till screen, and accepts sale actions only from that same screen (other web
pages are refused by an origin check, strict browser security headers, no cross-site access). The sales
it records live in an in-memory database that is wiped when the program stops, and they are signed with a
throwaway development key generated in memory at start-up, never written to disk and never a real
certificate.

**Why we want to do it.** Item 4's goal is that a staff member rings up an order, takes cash or a
manually-confirmed card payment, and gets a compliant receipt, and the proof (a real-browser test) needs
the screen to reach the sale recorder. The same pattern is already approved and working for the admin;
reusing its exact checks means no new security design.

**What we are NOT doing.** No deployment, tunnel, LAN or tablet access, and no public URL. No login, PIN or
employee choice (item 5 will add those, and that design comes to you separately). No refunds, voids,
corrections or discounts reachable from the screen or the server; the server's list of addresses is
fixed and tested to exclude them. No card numbers or card data are ever entered: "card" means staff tick
"the separate terminal approved it". No real money, customers, terminal or payment provider. Nothing
persists after the program stops.

**If this is wrong.** A program running on this same computer, or a web page that slipped past the
origin check, could add items to the open order, clear it, finish a sale, or read the receipts of this
run. In this development till, the worst outcome is a numbered, signed fake sale in a journal that lives
only in memory and is gone when the program stops. It is signed with a throwaway key, not a real
certificate. No other machine, no real money, no real customer and no lasting record can be reached. The
lasting cost of a wrong yes is the pattern itself: the same unauthenticated design must not carry over
into a till that keeps its data. It is replaced when item 5 adds login, and widening it (another
address, LAN access or a stored database) would come back to you as a new question.

**The alternative.** Wait for item 5 (PIN/authority) or item 12 (desktop app shell) before wiring the
screen at all. Item 4 would then end with the checkout proven only in automated tests and a screen that
runs on fake data, and the first real-browser test of a sale moves to after item 5.

**Our recommendation:** Yes, with the same conditions as S-1-A (127.0.0.1 only, origin guard, security
headers, no correction routes, no deploy/tunnel), until item 5 adds authentication. Moderately strong:
the residual risk is local-only and lands in data that is wiped on restart.

**What happens next if you say yes, and if you say no.** Yes: unit U-K5b is reviewed (including a
dedicated security review), smoke-tested in a real browser, and merged. Item 4 can then meet its last
acceptance criterion and close. No: U-K5b stays unmerged, and everything else is merged on its own (the
checkout service, payment, the screen against its fake, and the signing adapter). Item 4 does **not**
close: the real-browser sale test (AC-11) is recorded as not met, and that test waits for item 5's login,
to be re-asked then.

**Meanwhile:** the checkout service, the payment step (cash and manual card), the full till screen
against a built-in fake, and the signing adapter are all being built and reviewed. The server code is
also being written and tested now, but only on temporary listeners that the automated tests open on
127.0.0.1 with a random port and close again at once. Nothing stays running, and no browser is pointed
at it until you answer. Only connecting the screen to the real sale recorder waits for this.

### S-5 · Q2 — cash rounding: is rounding down only enough, and what VAT does a round-up carry?
- **What we do now:** a cash total is rounded **down** to the nearest 50 øre; the forgiven øre are recorded as a
  separate "rounding" tender (CONTRACT §7.8). Card is never rounded. This needs no VAT reading and always favours
  the customer (D-402).
- **The question:** does Danish practice require *symmetric* rounding (also up), and if so, what VAT treatment does
  a round-up line carry? CONTRACT §7.8 left this to item 4 "with a source" — we have no recorded source.
- **If our interim is wrong:** the café gives away up to 49 øre on some cash sales; no customer is overcharged.
- **Recommendation:** keep round-down until a Danish advisor answers; it is additive to change later.
- **Meanwhile:** nothing waits on it.

### S-5 · Q3 — must a cash receipt (kassebon) show the seller's address?
- **What we do now:** the receipt prints seller name + CVR, under the FIELD-CONTRACT relaxation that a kassebon
  may show "either the name or the CVR" (D-420). The address exists in the master data (`0006`) but only as a
  current row outside the signed sale, so printing it reproducibly needs a snapshot into the sale.
- **The question:** does that relaxation also relieve the address, or must every kassebon carry it?
- **If our interim is wrong:** receipts lack a mandatory field; fix = snapshot the address onto the sale (a payload
  change) from that point on — earlier receipts cannot gain it.
- **Recommendation:** ask the advisor alongside U15. **Meanwhile:** nothing waits on it.

### S-5 · Q4 — does bogføringsloven § 64 nr. 1 ("every action") reach line edits before a sale is finalised?
- **What we do now:** we journal sale started, line added and sale discontinued (J-01's recorded reading,
  D-406). Changing a quantity or removing a line before payment is not journalled as its own event.
- **If our interim is wrong:** pre-payment edit history from before the answer cannot be recovered; fix = a new
  event type (a migration).
- **Recommendation:** ask the advisor alongside U15. **Meanwhile:** nothing waits on it.

### S-3 · Q5 — KR1.1/KR1.2 need real-barista sessions (yours)
- Built-till rounds with real baristas, plus the unrun prototype round (UQ-1/UQ-2). Must run on a disposable,
  non-production dataset only (sales are recorded with `trainingId = false`). Nothing in the lane waits on it;
  the KRs stay "built, unmeasured" until then.
