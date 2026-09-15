# STRATEGY.md — Milestone 1: "a real café can run a real day"

**Level 1.5 artifact.** Owner: product-manager. **Written:** 2026-09-15 · **Status:** asserted by
product-manager under agent-team 2.0.0 (`ESCALATION.md` §2), for reviewer verification, not waiting
on a signature. **Revisable** at any checkpoint that produces evidence against it.

**Inputs read:** `PROJECT.md`, `ROADMAP.md`, the three closed `SUMMARY.md` files (items 1, 2a, 9),
`vendor-registration-regime/FINDINGS.md` (penalty rows), `compliance-confirmation-pass/CONFIRMATIONS.md`
(§4 code lists, §5), `docs/SAFT-SUFFICIENCY.md` (line table), `.planning/RUN.md`, and the
`DECISIONS.md` heading index (D-1…D-87 — all engineering; **no product decision has ever been
logged**). Plus four web sources, listed at the end with what was opened and what was only seen.

---

## 0. The honest starting position

Read this before any number below.

- **Zero customer contact.** No interview, no observation, no usability session, no pilot, no
  letter of intent has happened in this project. Every statement about what baristas or owners do,
  want, or would pay is **a hypothesis**. The four items closed or in flight (1, 2a, 9, 2b) retired
  **feasibility and compliance** risk to a high standard. **Value and usability risk are untouched.**
- **No business model exists.** `PROJECT.md` has no price, no channel, no cost-to-serve. So no
  revenue key result can be written truthfully for this milestone (see §2, cut list).
- **No instrument exists.** There is no product analytics, no prototype, no test protocol. Every
  key result in §5 therefore names the instrument that has to be built or run to measure it.
- **Contacting real people is a human-owned action.** Recruiting baristas, owners or a revisor is
  `ESCALATION.md` §1 **S-3** (messaging real people). The team prepares screener, script and consent
  text; the human makes the contact. This is not a stop for *this* phase — it is the dependency on
  which every value/usability key result below rests, named up front.

The four-line version, per the skill's own warning against OKR ceremony:

| | |
|---|---|
| **Problem** | A small Danish café's till is slow to learn, legally risky to get wrong, and disconnected from the books. *(Hypothesis — the first two halves have indirect evidence, the third has none.)* |
| **Who has it** | The counter staff of a single-location, owner-run, counter-service café under the digital sales-registration obligation. |
| **Result that would prove it solved** | Their staff serve a queue on it as fast and as accurately as on their current till, and the owner's legal record is provably intact — and real owners commit time to try it. |
| **Not doing** | Card terminals, offline, multi-store, bookkeeping integration, table-service restaurants, revenue targets. |

---

## 1. Focus — what this milestone is for

**Milestone 1 is for converting the product from *correct* to *usable and wanted*, without giving
up *correct*.** Three objectives, in priority order:

1. **O1 — Counter staff serve a real queue on it without the till being the bottleneck.** *(usability, with value)*
2. **O2 — An owner who adopts it takes on no compliance exposure.** *(business viability — the customer's)*
3. **O3 — Real café owners, not our reasoning, tell us the problem is worth switching for.** *(value — the risk most likely to kill this product)*

**Why this focus.** Items 1, 2a, 9 and 2b spent the milestone's first half on the part of the risk
register a solo builder can retire alone, and did so well. The remaining items (3, 4, 5, 6, 7, 8)
are all user-facing, and none has met a user. The expensive failure now is not a wrong schema — it
is building six screens to a flawless journal that no barista wants to tap. O2 is kept (rather than
declared "done by 2b") because 2b proves fixtures, not a trading day, and because it is the one
thing the buyer cannot check for themselves.

---

## 2. What we are explicitly NOT pursuing this milestone

This list is the strategy as much as §1 is.

| Not pursuing | Why |
|---|---|
| **Revenue, pricing, sign-ups, conversion KRs** | **Cut, deliberately.** No pricing model, no channel, no product a café can actually adopt yet (C2: no card terminal). A revenue KR now would be a fabricated baseline and a fabricated target. Revisit at Milestone 2 once a real card payment is possible. |
| **Card-terminal / MobilePay integration** | Milestone 2 (items 10, 11). Consequence stated in §6: M1 exit is a *staged* day, not a live one. |
| **Offline-first** | Milestone 3 (item 13). Protected by C3; not measured here. |
| **Multi-store, retail** | Milestone 4. |
| **Bookkeeping integration or anything ledger-shaped** | Beyond the export in item 7. Item 9: `PROJECT.md` §4's "not an ERP" line is now the main argument that bogføringsloven § 19 does not reach us (**U15**). Widening toward bookkeeping is a compliance decision, not a product one. |
| **Table-service restaurants as the design target** | Served "not broken", not optimised. See persona (§4) and the item 6 signal (§8). |
| **Competitor parity** | Incumbents are an input to the baseline in KR1.1 (their tills are what we time against), never a goal. No objective reads "because X has it". |
| **The SAF-T statutory writer** | Item 16, Milestone 2, GA blocker. Not an M1 outcome. |

---

## 3. Insights — what we actually know, graded

An insight here is a claim about reality that could be false. Grades: **A** read from a primary
source in this project · **B** read from a secondary source opened today · **C** our own inference ·
**—** no evidence.

| # | Insight | Grade | Source | So what |
|---|---|---|---|---|
| **I1** | **The compliance wave has already broken.** The obligation for cafés, bars and restaurants has applied since **1 January 2024** (branch codes updated 1 January 2025: 56.11.10, 56.11.90, 56.12.00, 56.30.10, 56.30.20, plus kiosks/grocery 47.11.10/20). An in-scope café in September 2026 has, if compliant, **already bought a system**. We are selling a **replacement**, not a first purchase. | **A** (dates, codes) | skat.dk supplier page, opened 2026-09-15; 2a `CONFIRMATIONS.md`; item 9 `FINDINGS.md` U2 | `PROJECT.md` §1's "why now" is **partly expired**. Switching cost (contract, retraining, data) is now the barrier, and "compliant" is a condition of entry, not a reason to switch. **This is the weakest point in the strategy** — see §8. |
| **I2** | **Incumbents market compliance directly to this segment.** Flatpay published a Danish-language page on 2026-08-21 walking owners through SAF-T export and X/Z reports while selling its own till. Search also surfaced EasyPOS, Bizsys and ViralConvert pages on the same rule. | **B** (Flatpay, opened) · **C** (the other three: titles only, not opened) | flatpay.com, opened 2026-09-15 | Reinforces I1: compliance is table stakes. Our differentiator has to be something a barista or owner can *feel*. |
| **I3** | **The penalty lands on the buyer, not on us.** Non-conformance exposes the operator to daily fines of at least 1.000 kr/day (momsloven § 77) and criminal fines; the supplier faces no statutory penalty. | **A** | item 9 `FINDINGS.md` §6, momsloven §§ 77, 81 | An owner's real question is *"would buying this harm me?"*. O2 exists because of this. It also means a trust signal (e.g. a revisor's review, or the opt-in ISAE 3000 erklæring) may be purchase-relevant — **untested**. |
| **I4** | **Our architecture makes checkout mistakes permanent and visible.** A finalised sale is numbered, signed and chained at finalisation; the SAF-T journal carries a mandatory `voidTransaction` flag and a "Void receipt" event code, and correction is by reversing entry, never by deletion. | **A** (rules) · **C** (UX consequence) | 2a `CONFIRMATIONS.md` §4–§5; 2b `CONTRACT.md` | The **moment of finalisation** is the most consequential interaction in the product. A mis-tap before it is free; after it, it is a journalled void an auditor can see and (from item 5) a manager-PIN action. This is the source of usability question **UQ-2**. Most tablet tills can treat this casually; we cannot. |
| **I5** | **VAT is simple for this persona.** The SAF-T standard VAT code list read by 2a has exactly two codes: `1` = 25 %, `0` = 0 %. | **A** (code list) · **C** (that a café's menu is effectively all 25 %) | 2a `CONFIRMATIONS.md` §4 | Item 3 should carry "VAT class per item" as data (C1) with a 25 % default, and **not** build a VAT-configuration experience. |
| **I6** | **The market is not tiny, but we don't know our slice.** Danmarks Statistik counted **13.187 firms** in *restaurationsvirksomhed* in **2019** (published 2021-05-04), with 50.237 full-time equivalents. | **B**, and **stale** | dst.dk/nyt/33293, opened 2026-09-15 | Order of magnitude only. It spans all of NACE 56 incl. catering and pizzerias, predates COVID recovery, and says nothing about single-location, counter-service, under-10m-turnover cafés. **Not a TAM, not used in any KR.** Getting a current count is cheap (Statistikbanken) and deferred until a pricing question needs it. |
| **I7** | **Baristas abandon tills that make them wait, and modifiers are where they wait.** | **—** | none | `PROJECT.md` §2 asserts "never waits on the screen". Plausible, **unevidenced**. UQ-1 exists to turn it into evidence. |
| **I8** | **Owners re-type till numbers into their bookkeeping and it costs them meaningfully.** | **—** | none | `PROJECT.md` §1's founding claim. **Nobody has asked an owner.** KR3.2 measures it before item 7 is specced. |

**Plainly:** I1–I5 are about the rules and our own system; I7–I8, the claims about people, have
**no evidence at all**. We are guessing about users. That is the honest state, and it is what O3 and
the prototype exist to change.

---

> **Amended by the driver 2026-09-15 (D-89), on the founder's stated intent.** Small local retail,
> such as independent clothing shops, is a first-class target, not a "later" one. The persona below
> stays the milestone-1 lead, but: **(1)** KR3.1's owner conversations include **≥ 3 small-shop
> owners** alongside the café owners, and the two are reported separately, so evidence can say which
> segment pulls harder; **(2)** item 3's catalogue model must represent a retail variant grid
> (size × colour, SKU per variant) as well as café modifiers; **(3)** the checkout prototype adds
> **one** retail flow (scan or pick a sized item, then an exchange) as a secondary task for any shop
> participant, while UQ-1 and UQ-2 stay primary. **Watch:** a clothing shop's branch code (47.71) is
> not among the codes I1 records as covered by the sales-registration obligation. That is to be
> confirmed against the skat.dk list, not assumed. If it holds, then for retail, "compliant" is not a reason to buy at
> all. Value there has to come from something else, and discovery must name what.

## 4. Target persona — one

### Mette's counter — the counter barista in an owner-run café

*(A composite for disagreement, not a person. Every attribute is an assumption to be confirmed or
broken by the first prototype round.)*

- **Where:** a single-location, owner-run, **counter-service** café in a Danish city. Coffee-led,
  with cakes, sandwiches and a short lunch menu. Order at the counter, pay at the counter, collect or
  have it brought over. In a branch code under the sales-registration obligation (I1). 2–10 staff.
- **Job:** take the next order in the queue correctly, with the right size, milk and extras, take
  payment, and turn to the machine — dozens of times an hour at peak.
- **Their day:** a morning rush where the queue is the enemy, a lull, a lunch spike. Shares one
  tablet with whoever is on shift. Often a student or part-timer; turnover of staff means **first-use
  learnability matters as much as expert speed**.
- **What they use instead:** whatever till the owner bought for the 2024 deadline (I1) — a tablet
  app bundled with a card terminal, or a vendor terminal. They did not choose it.
- **What makes them abandon (or resent) a tool — hypotheses:** a modifier buried two screens deep;
  a spinner between tap and response; a mistake that needs a manager to undo; a layout that moves.

**Why this one, and not the owner.** The owner buys, but the barista decides whether the owner
*keeps* it — a till the staff hate is a support call every shift. The checkout prototype (next in
the run) is aimed squarely at this person. Many owner-operators also work the counter (assumption,
**C**), so recruit some for both roles.

**Knowingly not served well yet:**

| User | Served at | Why |
|---|---|---|
| **Owner (as admin)** | A **threshold**, not an optimum: can change a price and add an item with modifiers unaided (KR1.3, `PROJECT.md` §7.4). | Item 3 must not block them; it need not delight them this milestone. |
| **Shift lead** | Legal minimum: X/Z report and cash count that reconcile (KR2.2). | Item 7. |
| **Table-service restaurant server** | Named tabs and splits work (item 6), but no floor plan, courses, or seat-level flows. | Different persona; optimising for both is how a till becomes nobody's. |
| **Bookkeeper / revisor** | Indirect: a clean day's record they accept (KR2.3). | Only as the owner's trust signal. |

---

## 5. Business objectives and key results

Every KR states **the number it moves · baseline · target · instrument · measurable today?**
Targets are judgement calls, logged in §10, and revisable by evidence.

### O1 — Counter staff serve a real queue on it without the till being the bottleneck

**Business alignment:** *retention* — a till the staff find slower than the one it replaces is
returned; nothing else in the product survives that.
**Feeds:** checkout prototype (next), item 4, item 3 (KR1.3).

| KR | Number it moves | Baseline | Target | Instrument | Today? |
|---|---|---|---|---|---|
| **KR1.1** Order speed | **Ratio** of a participant's median time (first tap → tender confirmed) over a scripted set of 10 typical counter orders, **on ours ÷ on their own current till**. | **Unknown.** Obtained by timing the same 10-order script on the participant's own till at their workplace, or by stopwatch-observing 20 orders at their counter (with the owner's permission). | Prototype round: ratio **≤ 1.0 for ≥ 4 of 5** participants within their first 30 min of use. M1 exit (built item 4): same, **≤ 0.9** median. | Prototype event timestamps + session video; own-till timing by stopwatch. | **No** — prototype and protocol to be built by the discovery that follows 2b. |
| **KR1.2** Order accuracy | **% of scripted orders finalised with any discrepancy** from the order card (item, size/variant, modifier, quantity, tender type). | **Unknown** — measured alongside KR1.1 on their own till. | **≤ 5 %** (1 in 20) across the round, and **zero** wrong-tender finalisations. | Prototype log diffed against the script key. | **No** — as above. |
| **KR1.3** Owner self-service *(guardrail)* | **Share of owner-operators** who add one product with one modifier group and change one price, **unaided**, and see it at the till; and median minutes to do so. | **Unknown** — ask how they change a price today (self-service, vendor ticket, or never), time it if self-service. | **≥ 4 of 5**, median **≤ 5 min**. | Item 3 usability session. | **No** — item 3 discovery. |

### O2 — An owner who adopts it takes on no compliance exposure

**Business alignment:** *risk and go-to-market* — the penalty lands on the buyer (I3), so an
unprovable record is an unsellable product. Also *compliance* for GA.
**Feeds:** 2b closure, items 4, 5, 7.

| KR | Number it moves | Baseline | Target | Instrument | Today? |
|---|---|---|---|---|---|
| **KR2.1** Journal integrity over a trading day | **% of finalised transactions** in one realistic synthetic trading day — sales, voids, corrections, X and Z — that verify against **Skattestyrelsen's validation script v1.0.9** with an **unbroken chain**. | **Fixtures only:** 2b's U-2 verified signature/chain on test data (V-2, V-3). **No full-day stream has been verified.** | **100 %, 0 chain breaks**, on a day of at least 500 transactions *(test size, not a market claim — assumed upper bound for this persona, unverified)*. | Authority script over the journal of a scripted day, run in CI. | **Partly** — the script is vendored (`tools/authority/`); the day's stream needs items 4 + 7. |
| **KR2.2** Day closes true | **Unexplained variance (kr)** between Z-report cash total and counted drawer; **øre difference** between Z-report VAT-rate totals and totals re-derived from lines. | **None** — item 7 not built. | **0 kr, 0 øre**, on a scripted day with deliberate voids, a correction and a cash-difference event. | M1-exit scripted day on the rendered artifact (`PROJECT.md` §7.3). | **No** — item 7. |
| **KR2.3** External acceptance | **Blocking findings** raised by one independent Danish revisor/bogholder reviewing one scripted day's receipts, Z-report and bookkeeper export. | **0 reviews** ever done. | **0 blocking findings** before M1 exit. **Bundle the same contact with the U15 advisor question** (bogføringsloven § 19). | Written review, filed in `.planning/`. | **No** — needs the human (**S-3**, and possibly money). |

### O3 — Real café owners tell us the problem is worth switching for

**Business alignment:** *revenue, eventually* — every later milestone assumes somebody switches.
This objective is the cheapest way to find out whether that assumption is false before Milestones 2–4
are paid for.
**Feeds:** every remaining item, and whether `PROJECT.md` §1 survives.

> These are **learning key results**, stated as such. With zero customers there is no customer
> number to move; the business result this milestone can honestly produce is *evidence*. The
> alternative — inventing an adoption target — is exactly the fabrication §0 rules out.

| KR | Number it moves | Baseline | Target | Instrument | Today? |
|---|---|---|---|---|---|
| **KR3.1** Commitment, not compliments | **Count of in-scope owner-operators** who, after seeing the prototype, commit to a next step **that costs them something**: a scheduled shadow/pilot day at M1 exit, or a second session that brings their bookkeeper. | **0** — no owner has ever been contacted. | **≥ 3 commitments from ≥ 8 conversations** by the time item 4 is specced. **Kill signal:** ≤ 1 of 8 → re-open `PROJECT.md` §1 before building items 5–8. | Conversation log in `.planning/` (count, reason given, reason declined). | **No** — needs the human (**S-3**). |
| **KR3.2** Size of the founding pain | (a) **% of owners** who move till figures into bookkeeping by hand; (b) their **median minutes per week** doing so; (c) the **reason they would switch**, coded (speed, price, contract, books, compliance, other). | **Unknown** — this KR *is* the baseline. | Measured from **≥ 8 owners before item 7 is specced**. **Decision rule:** if (a) < 50 % or (b) < 30 min/week, the "till and books are separate" wedge is not ours, and item 7's bookkeeper export is re-scoped to the legal minimum. | The same conversations as KR3.1, a fixed question set. | **No** — needs the human. |

---

## 6. What this strategy must feed: the checkout UI prototype

The human pulled a checkout prototype forward from item 4, to run right after 2b's checkpoint and
before item 3 (`RUN.md`). **That order is correct**, and §8 says why. The discovery phase that
builds it must build to these two questions and no others.

### UQ-1 — Can an experienced barista, on first use, enter typical counter orders *with modifiers* as fast and as accurately as on their current till?

- **Measures:** KR1.1, KR1.2.
- **What it forces the prototype to have:** a realistic café menu of roughly 30–60 items with size,
  milk and extras (assumed size — confirm cheaply by collecting 5–10 real Danish café menus from
  their public websites, which needs no contact); a real tablet, standing at a counter; realistic
  tap latency; Danish UI.
- **What decides it:** the modifier-entry pattern. Test at most **two** variants (e.g. modifier
  sheet on tap vs inline variant buttons), not five.

### UQ-2 — Do they know when a sale becomes permanent, and do they catch their mistakes before it does?

- **Why it is ours in particular:** I4. After finalisation, a fix is a journalled void or correction,
  visible to an auditor and (from item 5) gated by a manager PIN.
- **Measures:** errors caught *before* finalisation vs *after*, per participant; and a post-task
  question — *"You've just noticed that was wrong. What happens now?"*
- **Target:** **≥ 4 of 5** describe the consequence correctly; **≤ 1** post-finalisation error per
  participant across the script, including **two injected** "customer changes their mind" orders.

### Who to test with

- **5 counter staff** currently working at Danish single-location, counter-service cafés, **≥ 6
  months** on any POS, mixing incumbent tools (tablet-app and vendor-terminal users both).
- **Plus 2 owner-operators who also work the counter** — they run UQ-1/UQ-2 *and* give the KR3
  conversation, which halves recruiting cost.
- **Protocol:** 10 scripted orders read aloud at queue pace + 2 error-injection orders; timed; same
  script on their own till for the baseline. 5 participants is a round, not a verdict — iterate.
- **Recruiting is S-3 — the human contacts people.** The team writes the screener, script, consent
  note and menu. **If no real baristas are available when the prototype is ready**, run it with
  proxies for gross usability only, and **report KR1.1 as unproven** — a proxy's speed says nothing
  about a barista's.

### Deliberately out of the prototype

Card terminal flow, tabs and splits, staff PIN, receipt layout (2b U-5 already renders it), kitchen
routing, admin.

---

## 7. What this strategy must feed: item 3 (menu & catalogue admin)

1. **Wait for UQ-1's answer on modifiers before freezing the catalogue shape.** How a barista enters
   a modifier dictates what the catalogue must express. The prototype costs days; a catalogue
   migration later costs more.
2. **A priced modifier has no home of its own in the signed journal.** SAF-T's transaction line
   (`docs/SAFT-SUFFICIENCY.md`, `ctLine`) has no modifier element: a modifier with a price is either
   its own line with an `artID`, or folded into the parent line's amount and description. That
   choice changes what the receipt and the export show. **Research question for item 3** (tech-lead),
   decided before the spec freezes.
3. **Price changes may have a journal consequence.** The SAF-T event code list includes a *price
   change* event (2a §4). Whether item 3 **must** journal it is **not established**. If answering it
   means reading the statute to decide what the product must do, it is an **S-5** stop, not a team
   call.
4. **VAT class is data with a 25 % default** (I5, C1) — no VAT-configuration UI.
5. **Editing the catalogue must never change an issued receipt** (C7). Already guaranteed by
   line-level recording in 2b; item 3 must not add a path that re-reads the current price for
   history.
6. **Two SAF-T gaps are routed to item 3** by 2b: `artGroupID` (category) and `ppu` (price per unit).
7. **Persona and bar:** the owner at a threshold — KR1.3. **Out of item 3 unless discovery says
   otherwise:** images, scheduled or happy-hour pricing, multiple menus, stock/86ing, bulk import,
   multi-store catalogue (keyed by C5, not exposed).

---

## 8. Signals for the roadmap (for the driver; this file edits nothing)

- **Keep: prototype before item 3.** Justified by §7.1 — the checkout's modifier model is an input
  to the catalogue, not a consequence of it. Same logic that put item 9 before 2b.
- **Consider: item 7 before item 6.** Z- and X-reports are statutory (§ 64 nr. 5–6) and required for
  *any* café to run a legal day; tabs and splits (item 6) are a table-service behaviour whose value
  for the counter-service persona is **unknown and plausibly low** (C). Both depend only on 4 and 5,
  so the swap is free. **Do not kill item 6** — gate its discovery on evidence from UQ-1 and the KR3
  conversations: *what share of their orders are tabs?* It is the most likely candidate to shrink
  (e.g. named open order + even split only). Note that `PROJECT.md` §7.1 names tabs and splits as an
  exit criterion; changing that is a Level-1 change (`/new-project`), not a roadmap edit.
- **Say plainly: Milestone 1's exit is a staged day, not a real one.** Under C2, card tenders are
  manually confirmed on a separate terminal. A live café would double-key every card sale. The first
  truly *real* day needs item 10. KR3.1's "pilot day" must therefore be a **shadow day** alongside the
  café's existing till — and whether a shadow register may use SAF-T's `trainingID` flag, or must
  not journal at all, is an interpretation question to route through S-5 before anyone runs one.
- **The weakest assumption (I1):** that an in-scope café, which already bought a compliant till in
  2024, will switch. Nothing in this project has tested it. If KR3.1's kill signal fires, the right
  move is to re-open `PROJECT.md` §1 — before items 5–8 — not to push on to Milestone 2.
- **U15 stays the top GA risk.** Pair the advisor contact with KR2.3's revisor review: one human
  outreach, two retired risks.

---

## 9. Exit-gate assertion (product-manager)

| Gate item | Asserted | Where |
|---|---|---|
| Focus named, ≤ 3 objectives | ✅ | §1 |
| Non-goals named | ✅ | §2 (incl. the cut revenue objective and why) |
| Target persona defined, one, with the not-served list | ✅ | §4 |
| Each objective qualitative, stating an accomplishment not a task | ✅ | §5 O1–O3 |
| Each KR quantitative, business-level, with baseline (or how we get it), target and instrument | ✅ | §5 — with **KR3.x declared as learning KRs**, and **every KR marked "not measurable today"** except KR2.1 in part |
| Business alignment per objective | ✅ | §5 |
| No competitor-as-goal | ✅ | §2, I2 |
| No fabricated figure | ✅ | Every cited figure is from a source opened in this project or today (§11); the one stale figure (I6) is labelled and used in no KR |

**Items 1, 2a, 9 and 2b trace retroactively to O2** (compliance viability). That is a truthful trace
for their *risk retirement*, not a claim that they moved any KR — none was measured.

---

## 10. Decisions for the log

One line each, with confidence. For the driver to append to `.planning/DECISIONS.md`.

1. Persona is the **counter barista in an owner-run, single-location, counter-service café**, not the owner and not a table-service server — **medium** (no user evidence; chosen because the next artifact is a checkout prototype and staff rejection is the likeliest churn cause).
2. **Revenue/pricing objective cut** from Milestone 1 because no pricing model or adoptable product exists — **high**.
3. O3's KRs are **learning KRs** (evidence counts), not adoption KRs, because there are zero customers — **high**.
4. KR1.1 baseline is **the participant's own current till**, not an absolute seconds figure — **high** (removes the need for any market speed statistic).
5. Targets KR1.1 ≤ 1.0 (prototype) / ≤ 0.9 (M1 exit), KR1.2 ≤ 5 %, KR1.3 ≥ 4/5 in ≤ 5 min — **low** (judgement thresholds; revise after round 1).
6. KR3.1 kill signal ≤ 1 commitment in 8 conversations; KR3.2 re-scope rule < 50 % or < 30 min/week — **low** (judgement thresholds).
7. KR2.1 test day ≥ 500 transactions is a **test size, not a market claim** — **medium**.
8. The prototype answers **only UQ-1 (speed/accuracy with modifiers) and UQ-2 (point of no return)** — **medium-high**.
9. Prototype-before-item-3 is **endorsed** on the modifier-shape argument — **high**.
10. **Recommend** item 7 before item 6, and gate item 6 on tab-share evidence; not killed — **medium**.
11. Retroactive trace of items 1, 2a, 9, 2b to **O2** (risk retirement, no KR moved) — **high**.
12. Recruiting participants, revisor and advisor is **S-3 and human-owned**; the team prepares materials only — **high**.
13. Whether a shadow-day register may use `trainingID` or journal at all is flagged as a **likely S-5** question, not decided — **high** that it must not be decided by inference.
14. `PROJECT.md` §1's "why now" is recorded as **partly expired** (obligation live since 2024-01-01) — **high** on the date, **medium** on the implication.

---

## 11. Sources

**Opened today (2026-09-15):**
- Skattestyrelsen, *For leverandører — system til digital salgsregistrering*: <https://skat.dk/erhverv/nye-krav-til-digital-salgsregistrering-for-visse-brancher-i-2024/for-leverandoerer-system-til-digital-salgsregistrering> — effective dates, branch codes. (It does **not** state the turnover ceiling; that remains U2's open half.)
- Danmarks Statistik, *NYT: Rekord antal firmaer i restaurationsbranchen i 2019* (2021-05-04): <https://www.dst.dk/nyt/33293> — I6.
- Flatpay, *Kasseapparat godkendt af SKAT?* (2026-08-21): <https://www.flatpay.com/da/blog/kasseapparat-godkendt-af-skat-det-skal-du-vide-om-reglerne> — I2.

**Seen as search-result titles only, not opened, not relied on for any figure:**
EasyPOS (<https://easypos.dk/er-mit-kasseapparat-godkendt-af-skat/>), Bizsys
(<https://bizsys.dk/kassesystem-2/ny-lov-kassesystem-2024/>), ViralConvert, HORESTA, FSR, PwC,
Beierholm. A search summary quoted per-inspection fine amounts; **not opened, not used** — the
penalty figure in I3 comes from item 9's primary reading of momsloven § 77.

**From this project's own primary-source reading:** items 1, 2a, 9 (`RESEARCH.md`,
`CONFIRMATIONS.md`, `FINDINGS.md`) and 2b (`docs/CONTRACT.md`, `docs/SAFT-SUFFICIENCY.md`).
