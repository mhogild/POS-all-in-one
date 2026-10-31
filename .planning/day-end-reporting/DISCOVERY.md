# DISCOVERY — item 7, Day-end reporting & Z-report

**Written** 2026-10-31 by product-manager (with the usability and feasibility questions framed for
product-designer and tech-lead), from `main` @ `12094fa`, branch `discovery/day-end`. Doc-only: no
test was run, and no person was asked anything. Decisions are **D-600…D-609** in `.planning/DECISIONS.md`.
New advisor questions are **S5-34…S5-38**. The open-tabs branch renumbered its own questions to S5-28…S5-33
at `ec9f961`, so this file starts at S5-34, and its "open orders at Z" question is now **S5-32**, not S5-31.

**Verdict: VALIDATED, NARROWED** (D-600). Build the legal minimum plus the KR2.2 instrument: a register
drawer session (float in, blind count out, variance), journalled X- and Z-reports over the provisional core,
and a way for the owner to get the bookkeeper day summary that already exists. **Expanding the bookkeeper
export is out of Milestone 1** until KR3.2 is measured. That means no ledger mapping, no integrations and no
new formats. Details are in §8.

---

## 1. Framing — the opportunity assessment

### 1.1 Objective and key result
- **O2 — "An owner who adopts it takes on no compliance exposure"** (`.planning/STRATEGY.md:166`).
  - **KR2.2 "Day closes true"** (`:175`) is the primary KR. It has two halves. (a) **Unexplained variance (kr)**
    between the Z-report's cash total and the counted drawer. (b) The **øre difference** between the Z's VAT-rate
    totals and the same totals re-derived from lines. Half (b) is already built and tested as AC-Z.5 in
    `src/reports/z-report.ts`: it reconciles the per-rate line figures (`transaction_line`) against the header
    totals (`journal_transaction`) to the øre. VAT itself is never re-derived there (`z-report.ts:266`,
    VAT = incl − excl). Half (a) has nothing behind it: no float, no count, no variance.
  - **KR2.1** (`:174`) needs "X and Z" inside its scripted day's verified stream. Today no X or Z is ever
    journalled.
  - **KR2.3** (`:176`) has a revisor review a scripted day's "receipts, Z-report and bookkeeper export". The
    export content exists (Z-2/Z-3, D-317). Nothing hands it to anyone.
- **PROJECT.md §7 criterion 3** (`PROJECT.md:169-170`): "The day closes with a Z-report whose tender and
  VAT-rate totals agree with a counted drawer, and exports in a form a bookkeeper accepts." This is a
  Milestone 1 exit criterion.
- **O3 / KR3.2** (`STRATEGY.md:192`) is a **gate on this item, and it has not been met.** It says the
  founding pain must be "measured from ≥ 8 owners **before item 7 is specced**". The decision rule: if fewer
  than 50 % re-type figures by hand, or they spend under 30 min/week doing it, the bookkeeper export is
  "re-scoped to the legal minimum". Zero owners have been asked (I8, grade "—", `:93`). §8 applies the rule
  by default.

### 1.2 The prediction, written down now
On the Milestone 1 scripted day (`PROJECT.md` §7.3, with deliberate voids, a correction and a cash
difference):
- **0 kr unexplained variance.** The deliberate cash difference carries a recorded reason, so it is
  *explained*.
- **0 øre VAT difference.**
- **One** Z and **at least one** X in the journal, and both verify in KR2.1's run.

For a real closer, the prediction is that **the close takes no longer than on their current till** (baseline
unknown) and that **they stop keeping a separate paper count sheet**. That second number is the value signal
in §5.1. It is a guess until the test in §5.1 runs.

### 1.3 The problem, from their side
*(Composite statements. No owner has said these to us. They are what §5.1's test has to confirm or break.)*
- **The closer** (shift lead, or the owner-operator at 17:30): "I count the drawer, the till says something
  else, and I don't know whether it's me, a mis-tendered card payment or a refund someone did. I write the
  difference on a slip and put it in the bag."
- **The owner, next morning:** "What did we take yesterday, how much was cash, and was the drawer short
  again?"
- **The bookkeeper, at month or VAT-period end:** "Send me the Z's. I type takings by VAT rate and tender
  into the books." (This is I8, the founding claim, and it is unverified.)

### 1.4 The one target persona
The **closer**: the shift lead or owner-operator who ends the day at the one register in Mette's café
(`STRATEGY.md:143`, "Shift lead — legal minimum: X/Z report and cash count that reconcile"). The bookkeeper
is served only indirectly, as the owner's trust signal (`:145`). Designing for the bookkeeper would break
the narrowing rule in §8.

### 1.5 Risk ranking — what is most likely to kill it
1. **Viability, meaning compliance.** The Z is a statutory artifact (§ 64 nr. 5). Its content and period are
   Danish-law readings, and five new ones are added here. Getting one wrong is a compliance failure for the
   owner, which is the exact exposure O2 promises to remove.
2. **Value**, for the bookkeeper-export half only. The Z/X, per-tender totals and the float/drawer are
   **legal obligations** (§3), and the skill exempts a compliance obligation from value testing. The
   bookkeeper export is the founding claim, and no one has tested it.
3. **Usability** of the count. A count that the closer works around on paper moves no KR.
4. **Feasibility.** Low risk. The figures are computed already. The new parts are events, payloads, a
   migration and a screen.

---

## 2. Evidence — what we have, and what we lack

### 2.1 What we have
| Evidence | What it says | Grade |
|---|---|---|
| § 64 nr. 5 (FIELD-CONTRACT **J-19**, `FIELD-CONTRACT.md:78`; CONFIRMATIONS `:97`) | The system must produce a **Z-report** of "dagens omsætning", journalled **before** counters reset | A |
| § 64 nr. 6 (**J-20**, `:79`) | **X-report**: turnover so far, no reset | A |
| § 64 nr. 8 (**J-21**, `:80`) | **Separate totals per tender** (cash / card / mobile) | A |
| § 64 nr. 12 (**J-25**, `:84`) | Multi-seller systems keep transactions **and totals per seller** | A |
| § 64 nr. 14 (**J-26**, `:85`; CONFIRMATIONS `:106`) | When cash is accepted: a **cash drawer** and the "mulighed for **vekselkasse** (opgørelse over mønt- og seddeltyper)". FIELD-CONTRACT marks this **"Partly"** | A |
| SAF-T XSD `eventReport` (`tools/authority/saf-t.zip` → `SAF-T.xsd:359-835`; SAFT-SUFFICIENCY §6.4 row 8 `:438`, residue **R-B** `:363`) | Mandatory whenever an event is an X/Z (13008/13009). Its **mandatory** children include `reportOpeningChangeFloat`, `reportOpenCashBoxNum`, `reportPayments`, `reportEmpPayments`, `reportArtGroups`, `reportCashSalesVat`, `reportReturnNum/Amnt`, `reportVoidTransNum/Amnt`, `reportTrainingNum/Amnt`, `reportReceiptCopyNum/Amnt`, `reportDiscountNum/Amnt`, and the three `reportGrandTotal*`. `reportPayIns/PayOuts`, `reportEmpOpeningChangeFloats` and `reportTip` are optional. **The XSD has no "counted cash" or "cash difference" element** | B (XSD read 2026-10-31) |
| Code list v1.3.0, `basicType` 11 (CONFIRMATIONS `:242-245`) | Transaction codes `11007` **Cash declaration**, `11008` **Cash difference**, `11010` Out payment, `11011` In payment | B |
| Code list, `basicType` 13 (CONFIRMATIONS `:253-257`) | Events exist for employee log in/out, **open/close cash drawer**, X report (13008) and Z report (13009). **Mid-range numeric IDs are unreliable from the PDF (U10)**, so none may be hard-coded without the XSD/code-list re-read | B |
| FIELD-CONTRACT **E-08** (`:148`) | The **statutory SAF-T export** and the **commercial bookkeeper export** are two distinct artifacts, and shipping the second discharges nothing | — (structural) |
| The provisional core, `src/reports` (Z-1 D-314, Z-2/Z-3 D-317, `.planning/z-report/SPEC.md`) | §6.1 lists exactly what it already satisfies | merged, **PG17-unproven** (D-224) |
| Item 4 hand-off (`git show f169819:.planning/checkout/SUMMARY.md` §6) | No shift or cash count. Cash given and change are **not persisted** (D-403), so drawer figures must come from journal tender totals. Cash is rounded down to 50 øre, and the difference goes in a separate `CASH_ROUNDING` tender (D-402). The core is not wired to the till | merged |
| Item 5 (AUTH-DESIGN §3, `:228-251`; U-A3 merged, `4655d1f`) | Operator sessions end after **60 s idle**, so they are too short-lived to carry a shift. Every event can carry its operator (closes F-7 for new events). §4.1 anticipates item 7 extending `AuthorityAction`. **At the till there is no signed-in operator yet:** no route, IPC, UI or CLI may expose `signIn` before the per-register throttle (D-499 (h), U-A2c in build), and the till PIN pad is U-A7 (planned) | core merged (U-A3); **till sign-in blocked** on U-A2c + U-A7; U-A4a **not** on `main` |
| Item 6 discovery (`discovery/open-tabs` @ `ec9f961`, D-591, **S5-32**) | Sequences item 7 **before** item 6 and asks what a Z says about open orders | branch, not merged |

### 2.2 What we lack — said plainly
- **No owner, closer or bookkeeper has been asked anything** (STRATEGY I8; KR3.1 and KR3.2 are both 0).
  Every statement in §1.3 is a composite.
- **No Danish advisor answer.** S5-11…S5-16 (`z-report/PLAN.md:23-26`, D-317) and S5-32 are open, and
  S5-34…S5-38 are added here.
- **No real close has been observed**, so we do not know how long the current close takes, what goes on the
  paper slip, or whether denomination counting is done.
- **Nothing has run on Postgres 17** since 2026-10-09 (D-224).

---

## 3. Statutory versus bookkeeper — two artifacts, kept apart (E-08)

| | **Statutory: X/Z (this item)** | **Statutory: SAF-T file (item 16, not this item)** | **Commercial: bookkeeper day summary (this item, frozen)** |
|---|---|---|---|
| Rule | § 64 nr. 5, 6, 8, 12, 14 (J-19…J-21, J-25, J-26) | § 64 nr. 3–4 (E-01…E-07, E-10 naming) | none: our format (E-08, D-317) |
| Reader | the closer, the owner, an inspector at the counter | Skattestyrelsen, on request | the owner's bookkeeper |
| What item 7 owes | journal `report.x_generated` / `report.z_generated` with a payload sufficient for `eventReport` (R-B), plus the float and count data that `eventReport` and § 64 nr. 14 need | **nothing.** Item 16's writer turns item 7's Z payload into `<event><eventReport>`. Item 7 must only make sure the data exists | a handover path for the existing `pos-z-day-summary/1` string. **No new content** (§8) |
| Discharges | J-19/J-20/J-21 (Z content provisional until S5-11…14) | E-01…E-10 | nothing statutory |

**Rule for spec and build:** no Z field is labelled or shaped for the bookkeeper, and no bookkeeper column
is called "Z". Z-2's `provisional=true` META row stays until the advisor answers.

---

## 4. Solution space — candidates considered

| # | Option | What it is | Verdict |
|---|---|---|---|
| **A** | **Wire the existing provisional core and stop** | An X/Z screen on the till showing `computeZReportCore` for today, journal `report.z_generated`, and offer the Z-2 string to the owner. No float, no count | **Rejected as the end state; kept as the first slice.** It meets J-19/J-20/J-21 and KR2.2(b), but leaves KR2.2(a) unmeasurable, leaves § 64 nr. 14 b ("vekselkasse") "Partly", and leaves `eventReport`'s mandatory `reportOpeningChangeFloat` with nothing to carry it. Item 16 would then hit a gap that only this item can close |
| **A′** | "What if we just…" print expected cash on the Z and let the closer count on paper | A, plus an "expected cash in drawer" line | **Rejected.** Cheap, but variance never enters the record, so KR2.2(a) stays unmeasured. It is today's workaround with our logo on it. Useful only as a **baseline arm** in §5.1's test |
| **B** | **Register drawer session ("shift") with float, blind count and variance, closed by a Z** | Open: declare float (denominations optional). Close: blind count → expected shown → variance plus reason → Z journalled over the period since the last Z | **Chosen** (D-602…D-607) |
| **C** | Per-employee shifts and drawers | Each operator opens their own float and is accountable for their own count (`reportEmpOpeningChangeFloats`, optional in the XSD) | **Rejected.** The persona shares one drawer and one tablet (`STRATEGY.md:121-126`). Item 5 sessions last 60 s. Per-seller **totals** (J-25) still come from `proj_seller_totals` without per-seller drawers |
| **D** | Count with the expected figure shown first | B, but the closer sees "expected 2 340,50" before counting | **Rejected for B's default** (D-605). Showing the expected figure first invites "making it match". The blind count is the standard anti-skimming control. Its usability is a test item (§5.2) |
| **E** | Push to the bookkeeper's system (e-conomic / Dinero / Billy API) | Automated posting | **Killed for Milestone 1.** KR3.2 is unmeasured (§8). "Not an ERP" (`PROJECT.md` §4). Sending data to a third party is **S-3**. It could return only with KR3.2 evidence |
| **F** | Cash count as a signed SAF-T transaction (`11007` declaration / `11008` difference) | A count becomes a numbered, signed `journal_transaction` | **Not chosen as the default; routed to S5-34** (D-604). It would consume the per-CVR receipt `nr` series, and `ctLine` is mandatory in `cashtransaction` while a count has no lines. If the advisor says a count must be a transaction, it becomes a new `TransactionKind` (a migration plus a contract change, cost in §6.3) |

---

## 5. The four risks

### 5.1 Value (product-manager): accepted for the legal core, open for the export
- **Z, X, tender totals, float and drawer: accepted, not tested.** These are A-grade obligations (§2.1). The
  skill exempts a compliance obligation, and no owner can opt out of it. *Owner of the acceptance:*
  product-manager (D-600).
- **Cash count and variance: assumed.** The assumption is that a closer who gets the variance from the till
  stops keeping a separate count slip. *Evidence:* none.
- **Bookkeeper export: unretired.** This is I8, and KR3.2 is 0 of 8. Hence the narrowing (§8).
- **The cheapest test (the human's, S-3: a real person).** Run it in the same visit as the KR3.1/KR3.2
  conversation. **20 minutes at closing time in 2 cafés:**
  1. **Watch** the closer do today's close on their own till. Time it, note what they write by hand and
     where it goes, and ask whether they count by denomination. Do not interrupt.
  2. Hand them a **paper prototype of option B**: four cards (float, blind count, expected/variance plus
     reason, Z summary). They re-enter **their own** count from minute 1.
  3. Ask KR3.2's fixed questions (a)–(c) about the bookkeeper.
  - **Signal:** the closer says they would throw the paper slip away, **and** KR3.2(a)/(b) clear the rule.
  - **Kill or reshape signal for B:** the closer counts only a total and never by denomination (→ drop
    denomination entry to optional-hidden), or the owner does the count next morning, not the closer
    (→ the session closes without a count and the count attaches later; see S5-37).

### 5.2 Usability (product-designer): open, with the test named
- The risky moment is the **blind count**: entering a denomination breakdown on a tablet at the end of a
  shift, then reading a variance without panic.
- *Cheapest artifact:* the four-card paper flow above, with **two arms**: B (blind) versus D (expected shown).
  Watch for: time to finish the count, whether the closer recounts after a variance, whether they understand
  "Forventet / Optalt / Difference".
- Danish copy follows the till's existing tone (`apps/till/web`).
- A real-browser smoke is required before READY (D-388).

### 5.3 Feasibility (tech-lead): high, with the gaps concrete in §6
Every takings figure is computed already, and every input column exists. The new parts are a migration
(event types), payload v1 schemas, a period-by-Z variant of the core, writers, routes and UI. No spike is
needed. **One unknown should be settled in RESEARCH, not built around:** the exact numeric
`predefinedBasicID` for the open/close cash drawer events (U10). Until then they map to `13999`, as
`sale.started` does.

### 5.4 Viability (product-manager, with growth-lead): compliance open, business model unretired
- **Compliance:** S5-11…S5-16 and S5-32 are inherited, and S5-34…S5-38 are new (§7). The build stands on
  stated defaults, the Z stays `provisional`, and **no real café closes a real day on it before the advisor
  answers.** That is a GA gate, not a build gate.
- **Security:**
  - New till routes (drawer open/close, X, Z) sit on the S-1-A local server. Whether they fall inside D-421's
    "sale actions" scope is for **security-architect at spec** (HANDOFF §4). If not, it is one prepared
    S-1 yes/no.
  - Whether closing the drawer, accepting a non-zero variance or generating a Z needs a manager
    `AuthorityGrant` is a **permission-model question (S-1)**, routed to security-architect before PLAN
    freezes, like item 6's D-592. The recommendation on record is **no grant** (D-605): a lone closer at night,
    and the journal names the closer and the reason. Note that PROJECT §2 gives "close the day, count the
    cash drawer" to the shift lead/manager.
  - No PII is added beyond operator attribution, which is already approved.
- **Owner download of the bookkeeper string:** decided in D-608. It is not a §1 case under ESCALATION 3.0.0
  (the company's own figures, initiated by a signed-in manager of the owner's company (U-A6), no third party,
  no PII, reversible), and any
  **send** to a bookkeeper stays S-3.
- **Cost to serve:** nothing new. The work is in-process, and the Z is computed on the till, so offline (C3)
  is not foreclosed.
- **Support load:** variance disputes ("the till says I'm short"). The mitigation is that every count names
  its closer and reason, and an X can be drawn at any time.
- **Business model: unretired, accepted.** Milestone 1 deliberately has no revenue line (`STRATEGY.md:67`).
  Day-end reporting is table stakes, not a price lever. No pricing experiment applies until Milestone 2.

---

## 6. Dependency gaps, made concrete

### 6.1 What `src/reports` exposes today, and what it already satisfies
`computeZReportCore(db, { companyId, cashRegisterId, businessDate })` · `computeZReportRange` (≤ 184 days) ·
`formatZDaySummary` · `formatZRangeSummary`. All four are in-process, read-only and `provisional: true`.

| Requirement | Satisfied today? |
|---|---|
| Takings by tender, sales / returns / net (J-21, § 64 nr. 8) | ✅ `tenders[]` |
| Takings by VAT rate (KR2.2 b, `reportCashSalesVat` shape) | ✅ `vatRates[]`, plus AC-Z.5's lines-versus-header reconciliation to the øre |
| D-110: what the Z counts | ✅ **answered by D-314**: `salesCount`, `returnCount` by `correctionKind`, `journalTransactionCount` (= projection). D-601 confirms it for the statutory Z |
| Training and void kept separate (`reportTrainingNum/Amnt`, `reportVoidTransNum/Amnt`) | ✅ `training[]`, `voided[]` |
| Projection tamper cross-check | ✅ `projection-disagrees-with-journal` |
| Bookkeeper day/range content (KR2.3) | ✅ `pos-z-day-summary/1` string |
| `journal_event.saft_event_type NOT NULL` (F-9) | ✅ **already done**: S-U-6, migration `0008`. **Nothing owed here or in item 16** |

### 6.2 What B needs that does not exist
| Gap | Concretely | Kind |
|---|---|---|
| Z/X **period = since the previous Z on this register** (D-603) | The core keys on one `trans_date`. It needs a variant keyed on a transaction set: register's rows with `nr` after the previous Z's last included `nr`, up to the Z's snapshot. The per-date core stays for the bookkeeper string | code, `src/reports` |
| **Journalling X and Z** (J-19/J-20) | `report.x_generated` / `report.z_generated` are in `EVENT_TYPES` (`src/contract/types.ts:146-147`) and mapped to 13008/13009 (`:180-181`), but there is **no writer and no payload schema** (R-B). Z payload v1 = a frozen figure snapshot (D-607), written **before** the period closes (J-19, the order at `types.ts:131`) | code + CONTRACT section |
| Fields `eventReport` makes mandatory that the core lacks | `reportID` / Z number (count of the register's prior Zs + 1, derived), the three **grand totals** since the register's first transaction (S5-36), **per-seller payments** (`proj_seller_totals` exists; J-25), **art groups** (`artGroupID` on lines since `0011`), **opening float**, **open-cash-box count** (S5-38), and receipt-copy/pro-forma/discount counts (always 0 today: no such feature, stated as 0 rather than invented) | code, in the Z payload |
| **Drawer session events** (D-602, D-604) | Two new event types, `drawer.opened` { floatMinor, denominations? } and `drawer.closed` { countedMinor, denominations?, expectedMinor, varianceMinor, reasonCode?, reasonText? }, each with the operator as `employee_id`. **Migration:** replace the event-type CHECK (14 → 16), `EVENT_TYPES`, replay materialises nothing, `mapping-defaults.ts` entries plus **two distinct `basics` rows** (`basicID` is unique across types, both `13999` until U10 is re-read). Lane saft must coordinate, because a mapping is a merge dependency (AUTH-DESIGN §5 precedent) | **one migration** (next free number, R-2) + contract bump |
| **Expected cash** (D-609) | float + Σ net amount of tenders whose payment type is cash (`CASH`), **excluding `CASH_ROUNDING`** (D-402: the forgiven øre were never in the drawer) over the session's period. Pay-ins and pay-outs do not exist and are out of scope | code |
| Session state | "Is a drawer session open on this register?" is derived from the latest drawer event. **No new table** (so no `PRIVILEGE_MATRIX` row). If spec wants a projection for speed, it needs a grants block and a matrix entry | none, or one projection |
| Z refused while an order is open (D-606) | The checkout service holds one in-memory open order per register (D-411). Z asks it first | code, checkout seam |
| Routes and UI | Till: open drawer, X, close (count) → Z, in `apps/till/web`, Danish. Admin: download the day/range string after U-A6 (D-608) | code; S-1-A scope check (HANDOFF §4) |
| Operator attribution | Every drawer and report event needs an operator (`event/empID` mandatory, F-7). **Core:** U-A3 merged. **Till: blocked** on the per-register throttle (D-499 (h), U-A2c) and U-A7 (till PIN pad). Until both are on `main`, drawer and report events can only be written in-process and in tests (checkout still takes `empId` from process config, D-405). U-A4a is not needed if no grant is required (D-605, pending security-architect). D-591's "item 7 before item 6" ordering is unaffected: both items wait on the same two units | **blocked** (till) |

### 6.3 What changes if the advisor answers differently
- **S5-34 says a count must be `11007`/`11008` transactions.** Then a new `TransactionKind` without lines is
  needed, `nr` is consumed, and the export's `ctLine` question goes back to the advisor. That is one
  migration, a contract bump and core work. The reversal is **expensive after real data, cheap before GA.**
- **S5-14 / S5-36 say a calendar day.** Z then gets an automatic day boundary. That is a code change in the
  period variant only, and the payload already records the `trans_date` span.

---

## 7. Advisor questions (S-5) — new, with interim defaults
| # | Question | Rows | Interim default (built to) |
|---|---|---|---|
| **S5-34** | Must a **cash count** (kasseoptælling) and its **difference** be journalled as cash *transactions* (SAF-T `11007` Cash declaration / `11008` Cash difference, signed and numbered in the per-CVR series)? Or may they be journal *events*? | J-26, J-01, E-09 | **Events** (`drawer.opened` / `drawer.closed`), unsigned like every event, mapped to `13999` (D-604) |
| **S5-35** | § 64 nr. 14 b, "mulighed for vekselkasse (opgørelse over mønt- og seddeltyper)": must the float and count be **recorded by denomination**, or is offering a breakdown enough? | J-26 | Breakdown **offered** on open and close and stored when entered. A total-only entry is accepted |
| **S5-36** | "Nulstiller salgstællerne m.v.": what must a Z **reset**? Are `reportGrandTotalSales/Return/SalesNet` cumulative since the register was installed, or since the fiscal year? | J-19, `eventReport` | The Z closes the "since last Z" period. Grand totals run since the register's first transaction and **never reset** |
| **S5-37** | Is a **Z mandatory every trading day**? If the closer forgets, may the next Z cover several business dates? May the count happen the next morning, before opening? | J-19, extends S5-14 | No forced Z. The next Z covers everything since the previous one and lists the `trans_date`s it spans. The X screen warns when the open period spans more than one date. A count may close the session at any time before the next float |
| **S5-38** | `reportOpenCashBoxNum` is mandatory. With **no drawer hardware connected** (a browser cannot reach it, `PROJECT.md` §5), what is reported? | J-26, `eventReport` | The count of `drawer.opened` events in the period, i.e. session opens. **Not** an inferred count of physical openings. The gap is stated until item 12 (hardware) |

Inherited and still open: S5-11…S5-14 (what the Z counts and over which period), S5-15/16 (bookkeeper
export and voucher), **S5-32** (open orders at Z; item 7's presentation default is D-606).

---

## 8. Verdict — VALIDATED, NARROWED (D-600)

**Proceed to `/entelechy:spec` with option B, scoped to:** drawer session (float, blind count, variance plus
reason), journalled X and Z over the period since the last Z with an `eventReport`-sufficient payload, Z
refused while an order is open, and the existing bookkeeper string downloadable by a signed-in manager.
**Killed for Milestone 1:** bookkeeper integrations (E), ledger mapping, new export formats, Danish headers
for the CSV, per-employee drawers (C). These can return only with KR3.2 evidence.

**The three load-bearing assumptions** (each in DECISIONS with confidence):
1. **The advisor's eventual readings fit the defaults** (S5-34: count as events; S5-14/37: Z since the last
   Z). Reversal is cheap before GA, expensive after real data. *Medium-low.*
2. **A closer will use a blind count instead of their paper slip.** This is untested and is the §5.1 test.
   *Low.*
3. **KR3.2's re-scope rule applies by default while it is unmeasured.** "Not measured" is treated as "not
   earned", so the bookkeeper export stays at the Z-2/Z-3 string the revisor (KR2.3) will judge. *Medium.*
   If KR3.2 clears its thresholds, the export re-opens as its own opportunity.

**KR instrument (Definition of Done):**
- **KR2.2(a)** is read from `drawer.closed`'s payload (`expectedMinor`, `countedMinor`, `varianceMinor`,
  `reasonCode`). "Unexplained" means `varianceMinor ≠ 0 AND reasonCode IS NULL`. One named query over the
  scripted day.
- **KR2.2(b)** is AC-Z.5, run on the Z payload.
- **KR2.1** counts `report.*_generated` events in the verified stream.

The SUMMARY must name these three.

**Not done in outcome terms until:** an advisor answers S5-34/36/37, a real closer runs §5.1, and the
Milestone 1 scripted day shows 0 kr / 0 øre on the rendered till.
