# DISCOVERY: item 6, open tabs & split bills

**Level 2 artifact (opportunity).** Owner: product-manager. Usability and feasibility sections are the
product-manager's reading of the code and prior findings. `product-designer` and `tech-lead` confirm or
overturn them at spec. **Written:** 2026-10-31 · **Branch:** `discovery/open-tabs` · **Decisions:** D-585…D-594
· **Status:** asserted under ESCALATION §2 (no approval gate). A reviewer should check it before the spec relies on it.

**Inputs read:** `PROJECT.md` §2–§7 · `ROADMAP.md` (item 6 row, M1 exit) · `.planning/STRATEGY.md` (whole) ·
`.planning/checkout/SPEC.md`; `src/checkout/service.ts`, `types.ts`, `payment.ts`; `apps/till/server/routes.ts` ·
`.planning/checkout/OUTCOME.md` (branch `docs/checkout-checkpoint`) · `.planning/checkout-prototype/FINDINGS.md`
and `DISCOVERY.md` · `.planning/menu-catalogue/SUMMARY.md` · `.planning/staff-authority/AUTH-DESIGN.md` §3, §4, §7–§9;
`src/staff/index.ts`, `session.ts`; `src/staff/authority.ts` on `lane/staff-ua5b` · `docs/CONTRACT.md` §4, §7.7, §7.8
(Attribution), §7.14, §7.15 · `docs/SAFT-SUFFICIENCY.md` §2–§3 · `tools/authority/README.md` (code list 13) ·
`.planning/danish-compliance-research/FIELD-CONTRACT.md` §A–§C · `BACKLOG.md` (nothing on tabs or splits) ·
`DECISIONS.md` D-88, D-406, D-411, D-412, D-499; D-560 (exists only on `docs/checkout-checkpoint`, being integrated now). Web: three vendor pages tried; one opened (§2.2).

---

## 0. The honest starting position

- **No evidence about this opportunity from any user.** No participant has used any till of ours (item 4
  OUTCOME: KR1.1/KR1.2 "not measured yet"). The checkout prototype explicitly **excluded** tabs and splits
  (prototype DISCOVERY line 61). The KR3 owner conversations that STRATEGY §8 said should gate this item
  ("*what share of their orders are tabs?*") **have not happened**. No owner has been contacted.
- **STRATEGY already doubts this item.** In STRATEGY §8, tabs are *"a table-service behaviour whose value
  for the counter-service persona is unknown and plausibly low"*. It recommends item 7 before item 6.
  D-88 deferred that call "to the item-5 boundary, once there is evidence". We are at that boundary, and
  **the evidence never arrived**.
- **But the item is a signed exit criterion.** `PROJECT.md` §7, criterion 1: *"A server takes an order, opens a tab,
  adds to it later from a different staff PIN, splits the bill and closes it."* Removing it is a Level-1
  change (`/new-project`), not something discovery can do.
- **No STRATEGY key result names this item.** This document therefore borrows KR1.1/KR1.2 by extending
  their script (§1.2). It proposes a learning KR rather than inventing a target. **That is weak evidence,
  and it is stated as such.**

---

## 1. Framing

### 1.1 Opportunity assessment

| | |
|---|---|
| **Objective** | **O1**: counter staff serve a real queue without the till being the bottleneck. **Secondary: O2.** The workaround leaves a trail of discontinued sales, a pattern an owner or auditor reads as skimming (§2.3). |
| **Key result** | **None in STRATEGY moves directly.** Traced to **KR1.1 / KR1.2** by adding three scripted orders to the SESSION-KIT script (§1.2), and to the **binary M1 exit gate**, PROJECT §7, criterion 1. Proposed for STRATEGY's next revision: **learning KR3.3**, the share of counter orders that are paid in parts, parked, or paid later (D-586). |
| **Customer problem, in their words** | *"We'll pay separately."* *"Hang on, my friend has the card. Can you take the next one?"* *"Put it on our table, we'll order more."* Today our till holds **one order per register, in memory** (D-411). Every one of these moments means clearing the order (`sale.discontinued`) and ringing it again. |
| **Persona** | **Mette's counter** (STRATEGY §4): the counter barista in an owner-run, single-location café. **Not** the table-service server, who STRATEGY §2 serves "not broken, not optimised". Small retail (D-89) shares the park and pay-in-parts moments. |

### 1.2 The prediction, written down now

| Number | Baseline | Prediction | Instrument |
|---|---|---|---|
| **KR1.2 applied to three new scripted orders**: S1, three guests pay separately by item; S2, two guests split evenly, one cash and one card; S3, park an order, serve the next customer, resume. Measured as the % of these orders finalised with any discrepancy in items, amounts or tender per part. | Their own till (same protocol as KR1.1/KR1.2). Today, on ours, every S1–S3 order needs a clear and re-ring. | **≤ 5 %**, and **zero** parts paid with a wrong amount or tender. | Journal lines and tenders per part, compared with the script key. This is the D-409 instrument, unchanged. |
| **KR1.1 applied to S1–S3**: time ratio, ours ÷ own till | Unknown | **≤ 1.0** in round 1 | `sale.started` → last part's `finalised_at` |
| **Re-ring signature**: the share of `sale.discontinued` events followed within 120 s, on the same register, by finalised sales whose lines are a subset of the discontinued order's lines | Not measured. On today's till it **is** the split workflow. | **→ 0** on split orders once item 6 ships | A journal query. **It must be named in item 6's SUMMARY** as the instrument (DoD) |
| **PROJECT §7, criterion 1** | Fails today | Passes on the rendered artifact | Verifier, real browser (D-388) |

**What this prediction does not claim:** that tabs move adoption (KR3.1) or revenue (there is no revenue KR,
STRATEGY §2). If the S1–S3 orders are rare at a real counter (§4.1 test), item 6 moves nothing that matters
except the exit gate. In that case it should be built at its minimum (§3, D-593).

### 1.3 Risks ranked by what is most likely to kill it

1. **Value**: whether counter cafés hit these moments often enough to matter. Zero evidence.
2. **Viability (compliance)**: splits and open orders touch J-05, J-16, J-25, § 66 receipts and the Z-report.
   There are six new S-5 questions (§6). Free-text tab names would put customer PII into an immutable journal.
3. **Feasibility**: the order model is in memory, one order per register, and does not journal edits. C3 says
   *"tabs … are projections derived from that event stream"*, so the order model changes shape (§5).
4. **Usability**: whether staff can split a five-line order between three payers at queue pace. Untested, but
   the pattern is familiar from every incumbent.

---

## 2. The user problem, with the evidence we actually have

### 2.1 Graded

| # | Claim | Grade | Source |
|---|---|---|---|
| E1 | The founder's JTBD for the barista includes *"keep a table's tab open, split the bill at the end"* | founder assertion, not evidence | PROJECT §2 |
| E2 | For a counter-service café the value of tabs is *"unknown and plausibly low"* | **C** (our own inference) | STRATEGY §8 |
| E3 | Groups at a Danish café counter commonly ask to pay separately (*"hver for sig"*), and a guest often waits for a friend with the card | **C**: domain knowledge, unmeasured | none |
| E4 | Incumbent hospitality tills sell bill splitting as a payment-method feature | **B** (one page opened) | PayPal/Zettle UK restaurants page, opened 2026-10-31: *"the POS handles multiple payment methods, including splitting bills"*. Flatpay's Danish hospitality page returned 404. Search found no Danish vendor page that describes splits. Competitor parity is not a goal (STRATEGY §2). This only says the pattern is familiar. |
| E5 | On **our** till, splitting or parking is impossible without `clear` → `sale.discontinued` → re-ring | **A** (code) | `src/checkout/service.ts` header, D-411 (*one open order per register, in memory*), D-412 |
| E6 | The parking workaround also loses the order on a server restart, because the order is in memory | **A** (code) | service.ts `fresh()`, D-411 |
| E7 | Retail (D-89) parks a sale ("let me fetch the other size") and splits tender (gift card + card) | **C** | none |

**What we do not have:** any observation of a counter, any count of how often S1–S3 happen, any owner saying
tabs or splits matter. Item 4's heuristic FINDINGS say nothing about tabs. **There are no participant sessions.**

### 2.2 Sources tried

Opened: <https://www.paypal.com/uk/business/pos-system/restaurants> (redirect from zettle.com). Failed: Flatpay's
Danish hospitality page (404). Failed: Square's open-tickets help article (it returned the help-centre home).
Nothing else is cited.

### 2.3 The insight that is ours in particular (grade C, from A-grade mechanics)

On our till the split workaround is *ring → show total → clear → re-ring as two sales*. Each one writes a
**`sale.discontinued`** event with its total (CONTRACT §7.15). A café that splits ten bills a day produces ten
abandoned sales a day in a signed journal. "Ring it up, show the total, cancel, pocket the cash" is the textbook
till-skimming pattern, and the owner's Z-report and the auditor see the same shape. **Even a counter café that
splits rarely is better served by a till that does not make honest staff look dishonest.** This is why O2 is
the secondary trace, and why the re-ring signature (§1.2) is the instrument.

---

## 3. Solution space

| | Option | What it is | Verdict |
|---|---|---|---|
| **A** | **Do not build tabs in Milestone 1** | Defer item 6 past M1; item 8 (kitchen) loses its dependency or moves too. Splits stay a clear-and-re-ring. | **Rejected as the plan, kept as the fallback.** It breaks signed PROJECT §7, criterion 1 (a `/new-project` change), leaves the §2.3 journal-pollution problem, and gives retail no park. It **would** be right if §4.1's test shows these moments are near-absent **and** the founder re-opens §7, criterion 1. Cost avoided: roughly 5–7 build units. |
| **B** | **Counter minimum: park + pay in parts** | Several open orders per register, durable and projected from the journal, with fixed labels. Resume by any signed-in operator. **Split tender on one sale**: N payments, by amount or evenly N ways, one receipt. No split by item. | **Floor.** The core already accepts N payments (CONTRACT §7.8: Σ tenders = header; per-payment `empId`, §4.3). It satisfies §7, criterion 1 only if "splits the bill" is read as tender-splitting, which is a stretch of "splits by item or evenly" in ROADMAP. |
| **C** | **B + split by item** | Partition an open order's lines into parts; each part is its own sale with its own `nr` and receipt. The even split stays one sale with N tenders (D-589). | **Recommended.** It meets ROADMAP item 6's "splits by item or evenly" and §7, criterion 1 literally. Split by item is the **cut-line** if §4.1 shows splits are rare (D-593). |
| **D** | **Full table-service tabs** | C + move/merge lines between tabs, transfer between registers, table numbers (`refID`), a pro forma bill (13015), seat-level splits, tips | **Rejected for M1.** Table-service is a different persona (STRATEGY §4). Cross-register tabs cross per-register signature chains, which runs straight into the item 13 offline questions (D-235, single-register first). A pro forma and tips are S-5 and unscheduled SAF-T gaps. |
| **E** | **"Pay first, always", and a credit account for regulars** | Enforce the counter model. A regular's running tab becomes an invoice | **Rejected.** `invoiceID` / credit sales are unscheduled (SAFT-SUFFICIENCY §2 row 14), and it solves none of S1–S3. |
| **F** | **Even split as N sales with fractional quantities** | 1/3 of each line per guest | **Rejected.** `qnt` 0.333333, VAT rounded once per line (§7.11) on thirds, and receipts that read as nonsense. One sale with N tenders is exact. |

Rejected options are recorded so that build does not reopen them.

---

## 4. The four risks

### 4.1 Value: **ACCEPTED, NOT RETIRED** (owner: product-manager)

- **Why accepted rather than killed:** a signed exit criterion, E3/E5/E6, and the §2.3 audit-trail argument. These
  make the minimum (B) a precondition of a credible café day, the same reasoning that let item 4 proceed (D-400).
  **Nothing here shows changed behaviour.** No usage, no payment, no abandoned workaround observed.
- **Cheapest test (no new recruiting):** One of KR1.1's two baseline methods already has the human stopwatch-observe 20
  orders at a participant's counter. Add **three tally columns**: *paid in parts* · *parked / waited* · *paid
  later (tab)*. Also add one fixed KR3.2 question: *"How often does a group ask to pay separately, and what do
  you do today?"* Cost: zero extra sessions.
- **Shrink rule (D-593, low confidence):** across ≥ 40 observed counter orders, if fewer than 2 (< 5 %) are S1–S3
  moments **and** ≤ 1 of 8 owners names splits or tabs unprompted, then build **B only**, drop split by item, and
  tell the founder that §7, criterion 1's wording deserves a `/new-project` look. If the observation round has not run when
  item 6 reaches build, build C and record value as *still unretired*.

### 4.2 Usability: **OPEN, cheapest test named** (owner: product-designer)

Riskiest questions, in order:
1. **Split by item at queue pace:** can a barista divide a 5–6 line order between three payers without a wrong
   line or amount (KR1.2 on S1)?
2. **Partial permanence (UQ-2 again):** after part 1 is paid, part 1 is a signed sale and the rest is still open.
   Do they know which is which? A paid part cannot be "un-split" without a manager-gated correction.
3. **Finding the right open order** among 3–6 parked ones, under fixed labels (no names, D-588).
4. **Resuming someone else's order** after their 60 s session idled (AUTH-DESIGN §3).

**Cheapest test (for the human to run):** a **15-minute task block appended to the existing SESSION-KIT round**,
with the same participants and the same visit. It runs on a throwaway click-through added to `apps/checkout-proto`
(or paper cards if that is not ready). Four tasks, watched, not asked: S1, S2, S3, and "a colleague resumes
order 3". Measure completion without help, wrong lines or amounts, and time against how they do it on their own
till. Then ask: *"Part one is paid. The guest wants to swap a drink. What happens now?"* Five participants is a
round, not a verdict. Recruiting is S-3 and the human's.

Known now, without people: the D-a10/D-a11/D-a12 rules from item 4 carry over (no confirm modal, no preselected
tender, a locked state per paid part). FINDINGS must-fixes 1–2 apply to any new screen.

### 4.3 Feasibility: **PARTLY RETIRED** (owner: tech-lead; detail in §5)

- **Retired:** N tenders on one sale (core), separate sales per part (core: each `finaliseSale` is independent),
  per-payment `empId`, and attribution from an operator session (`attributionFrom`, U-A3 on `main`).
- **Open, needing design rather than a spike:** open orders as a **journal projection** (C3), which needs line
  edits and removals journalled, a new event type, a migration and a contract bump. D-406 left them unjournalled
  pending S-5 Q4. Also: several orders per register; per-part sale ids (D-412 mints **one** `saleEventId` per order).
- **Open, blocked on item 5:** "a different staff PIN" needs U-A7 (till PIN pad), the §2.2 per-register throttle
  (D-499 h forbids exposing `signIn` until it exists), and checkout taking an `OperatorContext` instead of
  `TillContext.empId` from process config (D-405). Manager-gated tab actions need U-A4's `AuthorityGrant`. It is on
  `lane/staff-ua5b`, **unreviewed, not on `main`**.
- **Spike worth doing at research:** rebuild 3 open orders from the journal alone after a simulated restart,
  including a removed line and a qty change, and compare them byte-for-byte with the in-memory state. This is the C3 proof.

### 4.4 Business viability: **OPEN on compliance; business model UNRETIRED** (owner: product-manager)

- **Business model:** none exists (STRATEGY §2 cut revenue). Item 6 has **no revenue or cost line that can be
  written down**. It is hygiene for the café segment and a park feature for retail. **This is an unretired risk,
  stated, not hidden.**
- **Cost to serve / support:** no new infrastructure. Support load risk: tabs left open at closing. Item 7 must
  say what Z does with open orders (S5-32).
- **PCI:** unchanged. Split tenders use the same `PaymentPort`. Manual card carries no card data and no reference
  (D-404). N manual-card legs are N staff confirmations.
- **PII:** free-text tab names ("Mette, blue jacket") would be personal data. If stored, J-16 puts them in the
  journal, which is immutable and retained for 5 years. **Decided: fixed labels only in M1 (D-588).** That avoids
  the S-3/GDPR question rather than answering it.
- **Compliance:** six S-5 questions (§6). Each has an interim default, so build is not blocked. Wrong defaults
  cost a migration or a receipt change, not a rewrite.
- **Fraud surface (authority):** removing a line from a tab that someone else rang, an hour ago, after it was
  served, is the classic till theft. Which tab actions need a manager grant is a **permission-model** question,
  so it is **S-1** and prepared by `security-architect` before item 6's PLAN freezes (D-592). Recommendation on
  record: splitting and paying need no grant, because they preserve value and are journalled. Removing or reducing
  a line **not added in the current operator session** needs a new gated action (working name `order.line_void`).
  AUTH-DESIGN §4.1 anticipates "items 6 and 7 add actions by extending the enum".

---

## 5. The dependency on items 4 and 5, made concrete

| A tab needs | Exists today (on `main` unless stated) | Missing |
|---|---|---|
| An order that survives time | `createCheckoutService` holds **one** `Order` in memory per register (D-411). `sale.started` / `sale.line_added` / `sale.discontinued` carry `orderId` and the full line snapshot (CONTRACT §7.15) | **Several open orders per register**, keyed by `orderId`. **Durability across restart**, which today loses the order (E6). **Journalled line updates and removals.** `updateLine`/`removeLine` "write nothing" (D-406). Without them the journal cannot project the tab C3 requires, and a side table would hold more than the journal (J-16) |
| A label | — | A fixed-label field on the open order (D-588). SAF-T `refID` (table/system reference) is a GAP "deferred → item 6" (SAFT-SUFFICIENCY §2 row 15) and optional |
| Park / resume | — (`next()` only leaves a finalised order; `clear()` discontinues) | Park and resume operations. Whether they are SAF-T 13010/13011 actions is **S5-31**. No code may be inferred (map to 13999 until answered) |
| Across staff | `signIn` / `resolveOperator` / `attributionFrom` (U-A3, `src/staff/session.ts`). `finaliseSale` requires `employeeId` and checks `emp-id-mismatch` (§7.8 Attribution, S-U2). `transaction_payment.emp_id` per payment | Checkout still takes `empId` from process config (`TillContext`, D-405). **U-A7** till PIN pad. **§2.2 throttle** (D-499 h). Pre-finalisation events have `journal_event.employee_id` **NULL** (F-7, §7.15), so "each line event carries its own operator" (AUTH-DESIGN §3) is not true yet. `ctLine/empID` is a GAP |
| Split tender (even / by amount) | `finaliseSale` accepts N payments with Σ = header. `toFinalisePayments(legs, empId)` takes legs. `cashPort` / `manualCardPort` | The checkout service allows **one customer tender + optional rounding** (item 4 SPEC §3 Out). A multi-leg tender flow is needed, along with cash rounding when only some legs are cash (D-402, S-5 Q2 inherited) |
| Split by item | `finaliseSale` per part. Line snapshots are already frozen at add (C7) | **Per-part sale ids.** D-412 mints one `saleEventId`/`transId` per order and reuses it for idempotency. Parts need their own ids, minted and kept idempotent per part. A part's `started_at` is **S5-28** |
| Manager gate on tab edits | `AuthorityGrant` / `authoriseAction`: **only on `lane/staff-ua5b`**, unreviewed. Enum: `correction.*`, `sale.void`, `sale.discount` (reserved), `staff.manage` | Integration of U-A4/U-A5 into `main`. A new action for tab line removal (**S-1**, D-592) |
| Fix a paid part | `recordCorrection` (full / partial) exists | **D-107 still binds:** no route until U-A4 merges *and* the route's exposure is approved |

**Sequencing consequence:** item 6's foundation (durable, journal-projected open orders) depends only on item 4.
"Different staff PIN" and the manager gate depend on U-A4/U-A5 reaching `main` and on U-A7. The spec can be written
now. Build should follow item 7 and the item-5 completion (D-591).

---

## 6. Compliance questions for splits and open orders (listed, not resolved)

Every row is an **S-5** question for the Danish advisor (ESCALATION §1). Each interim default applies a reading
already recorded or journals more rather than less. None reads the statute. Numbers continue the advisor register
after S5-27 (taken by lane saft's U-O2 plan); the driver renumbers them if they collide.

| # | Question | Rows it touches | Interim default (built to, revisable) |
|---|---|---|---|
| **S5-28** | When one order is split by item into N sales, what is each part's purchase **start**? The original order's first line, or the moment of the split? Must the journal link the parts as one purchase? | J-05 (§ 64 nr. 2 litra c), J-01 | Every part carries the original order's `sale.started` instant. Parts are linked by `orderId` in the journal |
| **S5-29** | Is an **even split as one sale with N payment rows and one receipt** acceptable, or must each payer get a receipt showing their share? If a second receipt is printed for a payer, is it a copy receipt (13014, `receiptCopyNum`)? | § 66 (R-01…R-05), J-18, J-21, SAF-T `payment` 0..U, `receiptCopyNum` GAP → item 12 | One sale, N `payment` rows, one receipt listing each payment. No per-payer receipt in M1 (printing is item 12 anyway) |
| **S5-30** | Is showing or printing an interim bill ("regningen, tak") before payment a **pro forma receipt** that must be journalled (13015) and counted (`receiptProformaNum`, a GAP routed to item 6), and must it be labelled as not a receipt? | J-01, SAF-T `receiptProformaNum` | **No pro forma in M1.** The open order is shown on screen only. Nothing is printed or emitted as a bill |
| **S5-31** | Are **park and resume** of an open order "actions" that § 64 nr. 1 requires journalled, and if so are they 13010 / 13011 (suspend / resume transaction)? This extends item 4's Q4 (line edits) | J-01, code list 13 | Journal them regardless, as our own event types, `predefinedBasicID` unmapped (13999) until answered |
| **S5-32** | What must the **Z-report** say about orders still open at Z time? A tab started before a Z and paid after it: which day's turnover? | J-19 (§ 64 nr. 5), J-05 | The sale belongs to the day it is finalised (its `transDate`/`nr`). Z lists open orders' count and value as information only. **Item 7 decides the presentation** |
| **S5-33** | When several employees add to one tab and another takes payment, **whose sale is it** for per-seller totals? The finaliser (`cashtransaction/empID`), per line (`ctLine/empID`, a GAP), or per payment (`payment/empID`)? | J-25 (§ 64 nr. 12), J-07 | Per AUTH-DESIGN §3: the finaliser is the transaction's signed `empId`, each payment carries the operator who took it, each line event carries the operator who added it (`journal_event.employee_id`) |
| *(inherited)* | Cash rounding when only some legs of a split are cash | S-5 Q2 (item 4) | D-402: round the cash due down to 50 øre, one rounding tender per sale |

---

## 7. Verdict: **PIVOTED**, and the re-framed opportunity proceeds to spec

**The real problem:** *an order at the counter that is not paid in one go*, whether split between payers, parked
while the queue moves, or added to over time. **The wrong solution:** table-service tabs as ROADMAP's wording
implies them (D). The re-framing in §1 is the re-entered step 1. **Option C** goes to `/entelechy:spec`, with
split by item as its cut-line.

| Risk | Status |
|---|---|
| Value | **Accepted, not retired.** Owner: product-manager (D-585). Cheapest test in §4.1. Shrink rule D-593 |
| Usability | **Open.** Owner: product-designer. Cheapest test in §4.2 (the human's, S-3) |
| Feasibility | **Partly retired.** Owner: tech-lead. Open: journal-projected open orders (spike at research), per-part ids. Blocked: U-A4/U-A5 on `main`, U-A7, the §2.2 throttle |
| Viability | **Compliance open** (S5-28…S5-33, defaults set). **Business model unretired** (no revenue line). PII avoided by D-588. Authority **S-1** prepared before PLAN (D-592) |

**The three load-bearing assumptions:**
1. **Counter cafés (and small shops) hit S1–S3 often enough that a clear-and-re-ring costs them speed, accuracy
   and a clean journal.** Grade C, unmeasured. This is the one most likely to be false. If it is, the shrink rule cuts to B.
2. **PROJECT §7, criterion 1 stays the exit criterion as signed.** If the founder re-opens it, option A becomes live.
3. **Open orders can become a journal projection without a statute reading that blocks it.** This means journalling
   line edits, removals, park and resume as our own events, with S-5 questions answered later in the "journal more"
   direction. If the advisor says one of these must *not* be journalled, or must be shaped differently, it costs a migration.

**Weak evidence, said plainly:** the number this item moves is borrowed. It is KR1.1/KR1.2 on three new scripted
orders plus a binary exit gate, with a proposed learning KR. Nothing measures whether anyone wants tabs.

---

## 8. Decisions logged

D-585 verdict · D-586 KR trace and proposed KR3.3 · D-587 open orders must be recoverable from the journal (C3) ·
D-588 fixed labels, no free text · D-589 even split = one sale with N tenders; split by item = N sales ·
D-590 out of scope · D-591 sequencing: item 7 build before item 6 build · D-592 tab-edit authority routed to S-1 ·
D-593 value shrink rule · D-594 S5-28…S5-33 raised with interim defaults. Full text: `.planning/DECISIONS.md`.
