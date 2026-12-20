# SPEC: item 7, day-end reporting & Z-report (drawer session, journalled X/Z, owner download)

**Author:** product-manager, 2026-10-31 · **Branch:** `spec/day-end` (from `discovery/day-end` @ `3a6171b`) ·
**Decision IDs:** D-625…D-634 (full text in `.planning/DECISIONS.md`; D-600…D-609 from discovery stand unless
named below) · **Advisor questions:** S5-34…S5-38 (new at discovery), S5-11…S5-16 and S5-32 (inherited).
**Amendment pass 2026-10-31** after the security-architect's threat-model read (THREAT-MODEL §9, TM-F8…TM-F11;
S-1 asks 7-B/7-A) and item 7's RESEARCH (`research/day-end` @ `0249f70`, D-652): D-719…D-724, each dated inline
beside the AC it changes; original wording kept struck or quoted. AC-Z.54 is new.
**Pass S 2026-11-01 (wording only, from the build):** D-912…D-914 (the staff SPEC's receipt question is D-915).
No AC changes meaning.
**Pass R 2026-11-01 (wording only, from the build):** D-857…D-860. No AC changes meaning; open questions are
listed in D-860 and the PM's report.
**Third amendment pass 2026-10-31:** the security-architect's route confirmation for the manager download
(`docs/security/ROUTE-CONFIRMATIONS.md` row 15, D-806, `security/route-confirmations-fix` @ ~~`c314bf3`~~ `115c03b`, re-cited 2026-10-31): D-810…D-812.
**Second amendment pass 2026-10-31:** the item-7 PLAN's list P-1…P-12 (item-7 PLAN §2.2, `plan/day-end` @ ~~`19f7938`~~ `26c52f9`, cited per D-792), D-760…D-769, same
discipline.
**Inputs:** `DISCOVERY.md` (verdict **VALIDATED, NARROWED**, D-600) and `HANDOFF.md` in this folder;
`.planning/z-report/SPEC.md` + `PLAN.md` (AC-Z.1…19, J-48…J-62, S5-11…16); `src/reports/*.ts`;
`src/contract/types.ts` (`EVENT_TYPES`, `SAFT_PREDEFINED_BASIC_ID`); `src/export/mapping-defaults.ts`;
`src/checkout/payment.ts` (`PAYMENT_TYPE`, D-402/D-413/D-424); `src/core/correction.ts` (refund tenders);
CONTRACT v1.22.0 §4, §7.6, §7.12, §7.13, §7.15; `docs/SAFT-SUFFICIENCY.md` §6.4 row 8 (R-B); vendored
`tools/authority/saf-t.zip` → `SAF-T.xsd:359-835` (`eventReport`, re-read 2026-10-31) and
`tools/authority/README.md` §Correction 5 (U10 closed); AUTH-DESIGN §3–§5; `spec/open-tabs`'s SPEC AC-28 and
D-619; `PROJECT.md` §2, §7; STRATEGY §4–§5.
**Next:** `/entelechy:research` (tech-lead) — the four spikes in §9 (R-1…R-4).
**Status:** asserted under ESCALATION §2. No approval gate. A reviewer checks it before research relies on it.

This SPEC is **one opportunity**: *"the day closes true at one register"*. It is not the bookkeeper export, not
the SAF-T `eventReport` XML (item 16) and not offline (item 13).

**AC numbering.** This SPEC extends `.planning/z-report/SPEC.md`, so it continues that numbering from
**AC-Z.20**. AC-Z.1…19 stay in force unchanged for the per-date core and the Z-2/Z-3 string. Tags: **(T)** is
proven by an in-process test. **(V)** is proven by the verifier on the rendered till in a real browser (D-388).
**[B]** means blocked: it may not be built until the named dependency is on `main` (§7).

---

## 1. Discovery verdict and the four risks

Discovery returned **VALIDATED, NARROWED** (D-600): option B. This SPEC does not reopen it.

| Risk | Status at spec | Evidence, or the written assumption |
|---|---|---|
| **Value** | **Accepted for the legal core. Assumed for the count. Unretired for the export, which is therefore frozen.** | Z, X, per-tender totals, per-seller totals and the cash drawer are A-grade § 64 obligations (nr. 5, 6, 8, 12, 14; J-19…J-21, J-25, J-26). The skill exempts a compliance obligation from value testing, and the product-manager accepts it (D-600). The **blind count replacing the paper slip** is an untested assumption (A2 below). The bookkeeper export stays at the existing Z-2/Z-3 string, because KR3.2 is 0 of 8 owners. The cheapest test is DISCOVERY §5.1 (20 minutes at closing time in 2 cafés). It is the human's to run (S-3). |
| **Usability** | **Open** (owner: product-designer) | The risky moment is the blind count and reading a variance. The test is the two-arm paper flow (blind vs expected-first, DISCOVERY §5.2). It is not run. The Danish strings in §5 follow `apps/till/web`'s tone. A real-browser smoke is required before READY (D-388). |
| **Feasibility** | **Mostly retired** (owner: tech-lead) | Every takings figure is computed by `computeZReportCore` (merged, PG17-unproven, D-224). Every input column exists (`transaction_payment.payment_type`, `emp_id`; `transaction_line.art_group_id` since `0011`; `journal_transaction.nr`). Still open, and spiked in §9: an exact period boundary under concurrent writes, journalling and replay of the new events, and expected cash over the existing fixtures. **Blocked:** till attribution waits on U-A2c (per-register throttle, D-499 (h)) and U-A7 (till PIN pad). The in-process build is not blocked. |
| **Viability** | **Compliance open on stated defaults. Business model unretired and accepted.** | S5-11…S5-16, S5-32 and S5-34…S5-38 are unanswered, and this SPEC builds to their interim defaults (§10). The Z stays `provisional: true`. **No real café closes a real day on it before the advisor answers.** That is a GA gate, not a build gate. Milestone 1 has no revenue line (STRATEGY §2). Day-end reporting is table stakes, not a price lever, so no pricing experiment applies before Milestone 2. Cost to serve is zero: everything runs in-process on the till, from the journal. Support load is variance disputes. The mitigation is that every count names its closer and reason code, and an X can be drawn at any time. Two **S-1** questions are open (§10.2). |

**The three assumptions this SPEC is built on:**

1. **A1, compliance shape.** The advisor's eventual readings fit the defaults: a count is a journal **event**,
   not a signed `11007` Cash declaration / `11008` Cash difference transaction (code list v1.3.0 `basicType` 11,
   CONFIRMATIONS `:242-245`; S5-34). The Z covers **"since the previous Z on this register"**
   (S5-14/S5-37). Grand totals **never reset** (S5-36). *Confidence: medium-low.* Reversal is cheap before GA
   and expensive after real data, because events cannot be re-signed as transactions retroactively (D-604).
2. **A2, value of the count.** A closer who gets the variance from the till stops keeping a separate paper
   count slip, and will choose a reason code honestly, including "Ukendt årsag" (D-625). *Confidence: low.*
   This is untested, and DISCOVERY §5.1 is the test.
3. **A3, scope.** KR3.2's re-scope rule applies by default while it is unmeasured. The bookkeeper output stays
   the existing `pos-z-day-summary/1` string, which only gains a way out to a signed-in manager (D-608).
   *Confidence: medium.* If KR3.2 clears ≥ 50 % / ≥ 30 min/week, the export re-opens as its own opportunity.

---

## 2. Outcome and the KR instrument

- **Objective O2** "An owner who adopts it takes on no compliance exposure" (`STRATEGY.md:166`).
- **KR2.2 "Day closes true"** (`:175`) is the primary KR. Target on the Milestone 1 scripted day: **0 kr
  unexplained variance, 0 øre VAT difference**.
- **KR2.1** (`:174`) needs X and Z inside the scripted day's verified stream.
- **KR2.3** (`:176`) needs a Z-report and a bookkeeper export that a revisor can review. Item 7 supplies both.
  The review itself is the human's (S-3).
- **PROJECT.md §7 criterion 3** (`PROJECT.md:169-170`), a Milestone 1 exit criterion: *"The day closes with a
  Z-report whose tender and VAT-rate totals agree with a counted drawer, and exports in a form a bookkeeper
  accepts."* Item 7 is the item that satisfies it. The "accepts" half is only proven by KR2.3's review.

### 2.1 The instrument (Definition of Done: named in item 7's SUMMARY)

Every figure is read from the **journal**, never from a projection or a UI.

> **Amendment 2026-10-31 (D-763, P-4, RESEARCH finding 1).** On the shipped till the database is in-memory (D-421).
> Z numbering, grand totals, "since the previous Z" and carried-in legs hold within one process lifetime and are
> **proven by in-process tests only**. No artefact (SUMMARY, KR reading, UI, payload text) may say "since
> installation".
>
> **Amendment 2026-10-31 (D-764, P-5).** One more beside-figure, journal-derived, not in any payload and not part
> of KR2.2(a)'s must-be-0 figure: Σ cash legs taken while no drawer session was open (`kr-day-end.ts`).
> *Qualified 2026-10-31 (D-759), following the PLAN's U-D9 rule @ `26c52f9`:* for each session, its
> `carriedInCashLegs[]` minus the previous close's `heldCashLegs[]`, by `legEventId`, summed. A leg taken **and**
> finalised outside every session is already in `cashOutsideSessionsMinor` and is not added again.

| KR | Read from | The named query (`src/reports/kr-day-end.ts` or a test helper; research names it) | Target |
|---|---|---|---|
| **KR2.2(a)** unexplained variance | `drawer.closed` payloads in the period | **`unexplainedVarianceMinor`** = Σ \|`varianceMinor`\| over `drawer.closed` events where `varianceMinor ≠ 0` **and** `reasonCode = 'UNKNOWN'` (D-625). Reported beside it: Σ \|`varianceMinor`\| over all closes (explained + unexplained); the **first-count variance** Σ \|`countAttempts[0].varianceMinor`\| and the number of closes whose confirmed count differs from the first (D-671, AC-Z.28); and the Z's `cashOutsideSessionsMinor` (AC-Z.33), which must be 0 | 0 kr |
| **KR2.2(b)** VAT difference | `report.z_generated` payload | The Z payload's `vatReconciliation[]` (AC-Z.36): per currency, `diffExclMinor` and `diffInclMinor` between Σ per-rate line figures and the header totals. This is AC-Z.5's check, frozen into the record | 0 øre |
| **KR2.1** X and Z in the stream | `journal_event` | Count of `report.x_generated` and `report.z_generated` for the register over the day, plus AC-Z.40's Z-number contiguity check | ≥ 1 X, exactly 1 Z, no gap |

> **Amendment 2026-10-31 (D-719, D-720).** Two figures are also reported beside KR2.2(a), both from the close
> and open records, neither a target: the number of closes whose `xReportsInSession[]` (AC-Z.28) is non-empty, and
> Σ |`floatDeviationMinor`| over the period's drawer sessions with a configured standard float (AC-Z.20). They
> point at the two skims that leave a variance of 0 (THREAT-MODEL AC-21, AC-22).

**Why "UNKNOWN", not "no reason" (contradicts DISCOVERY §8).** Discovery defined *unexplained* as
`varianceMinor ≠ 0 AND reasonCode IS NULL`. But AC-Z.27 makes a reason mandatory whenever the variance is not 0,
so that query could never return anything, and the KR would pass by construction. The honest measure is the
variance whose closer **said** they do not know why. Stated limit: a closer can always pick a specific code to
hide a shortfall. The journal names who picked it, which is the control. A closer can also re-count after seeing
the expected figure; every attempt is journalled (D-671), so a close that "made it match" shows as a first-count
variance beside the KR, and DISCOVERY §5.1 is where we learn
whether closers pick honestly (A2).

**Disposable-dataset rule (any human session).** A session with a real person (DISCOVERY §5.1, KR2.3's revisor
review, the M1 scripted day if a human operates it) runs on a **disposable** store only: an in-memory or
throwaway PGlite database, synthetic or fixture employees, synthetic sales, and the dev-only signing key. It is
deleted after the session. No real café's journal, no real staff names, no real takings. The KR queries above
run on that store, and the figures are copied into `.planning/` by hand. Anything else is S-3.

---

## 3. The problem, from their side

*(Composite statements from DISCOVERY §1.3. No owner has said these to us.)*

- **The closer** (shift lead or owner-operator, 17:30, one register): "I count the drawer, the till says
  something else, and I don't know whether it's me, a mis-tendered card payment or a refund. I write the
  difference on a slip and put it in the bag."
- **The owner, next morning:** "What did we take yesterday, how much was cash, and was the drawer short again?"
- **The bookkeeper:** "Send me the Z's." Served only through the owner, by the existing string (A3).

**Why now.** Item 7 is a Milestone 1 exit criterion (PROJECT §7.3). KR2.1 and KR2.2 cannot be measured
without it. Item 16's `eventReport` needs a payload only this item can write (R-B). And item 6 is sequenced
after it (D-591).

---

## 4. Scope

### 4.1 In scope
1. **Drawer session per register** (D-602): open with a float, close with a blind count, then show expected
   cash and the variance. A reason code is required when the variance is not 0. Two new event types,
   `drawer.opened` and `drawer.closed` (D-604).
2. **X-report** at any time and **Z-report** at close, both covering the period **since the previous Z on this
   register** (D-603). Both are journalled as the existing `report.x_generated` / `report.z_generated` with a
   frozen, `eventReport`-sufficient payload v1 (D-607, D-633). The figures come from `src/reports`, extended and
   not forked.
3. **Z refusals:** while an order is open (variant V1 or V2, §6.6, D-631) and while a drawer session is open
   (D-627).
4. **Cash discipline:** a cash tender is refused while no drawer session is open on the register (D-627). This is a
   **contract-level change to item 4's shipped finalise path and the till API**, sequenced by D-670 (AC-Z.31).
5. **Owner download** of the existing `pos-z-day-summary/1` day/range string by a signed-in manager ~~on the admin
   surface, **after U-A6**~~ (D-608). No new content.
   **Amendment 2026-10-31 (D-721):** on the **till server**, manager role only, after U-A7b till sign-in. See AC-Z.51.
6. **SAF-T groundwork:** a `mapping-defaults` entry and its own `basics` row for each new event type, and a
   CONTRACT section that maps every XSD-mandatory `eventReport` element to a payload field or a named gap (§8).
7. **Till UI** for open drawer, X, and close day (count → variance → Z) in `apps/till/web`, in Danish. **[B]**

### 4.2 Out of scope (stated so creep is visible)
Bookkeeper integrations or **sending** anything to anyone (S-3) · ledger or account mapping (`accID`/`accDesc`)
· new export formats and Danish CSV headers (KR3.2 rule, D-600) · per-employee drawers and
`reportEmpOpeningChangeFloats` (D-602) · pay-out and pay-in (`11010` Out payment / `11011` In payment, `reportPayOuts`/`PayIns`; D-609) ·
tips (`reportTip`) · credit sales and memos · drawer hardware and real drawer-kick counting (item 12) · printing
the Z (item 12; the screen and the journal are the record in M1) · offline Z and multi-register offline (item
13; nothing here may foreclose it, so everything is computed on the till from its own journal) · the SAF-T XML
`eventReport` writer (item 16) · location or company roll-ups · a forced automatic daily Z (S5-37 default) ·
corrections, refunds and voids UI (D-107 stands until U-A4) · **journalling receipt copies** (gap G-Z4, D-634) ·
free-text variance notes (D-626) · a counted-cash "count without close" (mid-shift spot count). A handover count
is possible in-process (close + reopen) but gets no UI in M1.

---

## 5. User stories

- **US-1, closer opens the drawer.** As the shift lead at the start of the day, I sign in, tap "Åbn kasse", type
  the float (or count it by denomination), and the till is ready to take cash.
- **US-2, closer closes the day.** As the closer, I tap "Luk dagen". If an order is open, I am told to finish it
  first. I count the drawer without seeing what the till expects. Then I see *Forventet / Optalt / Difference*.
  If there is a difference, I pick why. I confirm, and the Z-report is shown and recorded.
  > **Note 2026-11-01 (D-914, P-6, lane D-880).** "If an order is open, I am told to finish it first" is the
  > **Z** refusal (AC-Z.46-V1 `open-order`, or V2's `active-order`) as the closer meets it in the day-close
  > flow. The **drawer close is never refused for an open order**: `confirmClose` has no such refusal, the frozen
  > `DrawerErrorCode` has no `open-order`, and P-6 says a drawer closes with orders still open under either Z
  > rule. Whether the till screen checks open orders **before** starting the count, so that the closer finishes
  > them first, is a UI ordering for U-D12 and the product-designer. It is listed as an open question (D-914), not
  > decided here.
- **US-3, anyone checks takings mid-day.** As a signed-in operator I tap "X-rapport" and see takings so far since
  the last Z, by tender, VAT rate and seller, without closing anything.
- **US-4, manager downloads the summary.** As a signed-in manager ~~on the admin page~~ **on the till (amended
  2026-10-31, D-721)**, I pick a date or a date range **for this till's register (amended 2026-10-31, D-811)**
  and download the bookkeeper day summary file, to send to my bookkeeper myself.
- **US-5, bookkeeper reads it** (indirect). The bookkeeper opens the file in Excel-DK and posts the day's takings
  by VAT rate and tender. *Served only by the existing Z-2/Z-3 format (AC-Z.10…19); any change is KR3.2's.*

### 5.1 Danish strings (normative for the UI ACs; product-designer may refine wording, not meaning)

| Key | Danish | Where |
|---|---|---|
| open.title | **Åbn kasse** | drawer open screen |
| open.float | **Byttepenge (startbeløb)** | float field |
| count.byDenomination | **Tæl efter mønt og seddel** | optional breakdown toggle |
| close.title | **Luk dagen** | day close entry |
| count.title | **Optælling af kassen** | blind count screen (no expected figure visible) |
| count.expected / counted / diff | **Forventet** / **Optalt** / **Difference** | variance screen |
| count.reason | **Årsag til difference** | reason picker |
| x.title / z.title | **X-rapport** / **Z-rapport** | report screens |
| z.provisional | **Foreløbig – afventer rådgivers bekræftelse** | Z and X header, while `provisional: true` |
| ~~err.openOrder~~ (retired with V1, D-1425) | **Der er en åben ordre. Afslut eller ryd den før dagsafslutning.** Under item 6 (labels exist): **Åbne ordrer: {labels}. Afslut dem før dagsafslutning.** | Z refused, V1 |
| err.activeOrder | **Afslut eller ryd den aktive ordre før dagsafslutning.** Once the real till shows "Parkér" (U-T10a with U-T9): **Parkér, afslut eller ryd den aktive ordre før dagsafslutning.** (D-1425; was *"Parkér eller afslut …"*) | Z refused, V2 (D-673) |
| z.openOrders | **Åbne ordrer ({count})** {value} / **Allerede betalt på åbne ordrer** {taken} | X and Z, when any order is open (D-1425) |
| err.drawerOpen | **Kassen er allerede åben.** | second open refused |
| err.drawerNotOpen | **Kassen er ikke åben.** | close without a session |
| err.cashNeedsDrawer | **Åbn kassen før kontant betaling.** | cash tender without a session |
| err.countFirst | **Tæl kassen før Z-rapporten.** | Z while a session is open |
| err.reasonRequired | **Vælg en årsag til differencen.** | close with variance ≠ 0 and no reason |
| err.notCash | **Beløbet skal gå op i 50 øre.** | float or count not a multiple of 50 øre |

**Amendment 2026-10-31 (D-720), one string added:**

| Key | Danish | Where |
|---|---|---|
| z.floatDeviation | **Byttepenge afviger fra standard ({standard}): {difference}** | Z and X, per drawer session whose `floatDeviationMinor` ≠ 0 |

**Amendment 2026-10-31 (D-768, P-10, PLAN D-753), six refusal strings added.** Proposed by the PLAN; the
product-manager owns the wording and product-designer may refine it, not its meaning:

| Key | Danish | Where |
|---|---|---|
| err.countStale | ~~Der er kommet kontanter i kassen siden optællingen. Tæl igen.~~ **Kassebeholdningen har ændret sig siden optællingen. Tæl igen.** (corrected 2026-10-31, D-768: a cash refund also makes a count stale, so the text must not say cash came in) | confirm refused `count-stale` (a cash sale or a cash refund since the count) |
| err.countExhausted | **Der er talt 20 gange. Bekræft den seneste optælling.** | `count-attempts-exhausted` |
| err.denominationSum | **Mønter og sedler giver ikke det indtastede beløb.** | `denomination-sum-mismatch` |
| err.invalidDenomination | **Ukendt mønt eller seddel.** | `invalid-denomination` |
| err.reasonNotApplicable | **Der er ingen difference, så der skal ikke vælges en årsag.** | `reason-not-applicable` |
| err.drawerState | **Kassens tilstand kan ikke læses. Kontakt support.** | `drawer-state-inconsistent` |

**Amendment 2026-11-01 (D-912), two strings for frozen codes that had none.** The build proposed them in
`src/drawer/messages.ts` (`lane/dayend-ud5b`). The product-manager adopts the wording, and the product-designer may
refine it, not its meaning:

| Key | Danish | Where |
|---|---|---|
| err.countRequired | **Tæl kassen, før dagen lukkes.** | confirm with no count in this service's memory (`count-required`, incl. after a restart) |
| err.invalidInput | **Ugyldig indtastning.** | `invalid-input` (an input shape the till never sends) |

Reason codes (closed list, D-626): `COUNT_ERROR` **Fejl i optælling** · `CHANGE_GIVEN` **Forkert byttepenge
givet** · `TENDER_MISKEYED` **Forkert betalingsmiddel slået ind** · `PETTY_CASH` **Kontanter taget fra kassen
(udlæg)** · `OTHER` **Anden årsag** · `UNKNOWN` **Ukendt årsag**.

---

## 6. Acceptance criteria

Common rules for every AC below:
- **Attribution.** Every new event carries `journal_event.employee_id` derived from an **`OperatorContext`**
  (U-A3, AUTH-DESIGN §3). The in-process service takes an `OperatorContext`, never an employee id string.
  Tests mint contexts through the auth module's own test path.
- **Money** is canonical base-10 **text** of minor units in payloads (CONTRACT §7.15 convention), `bigint` in
  TypeScript. DKK only for the float and the count.
- **Every new event** is written through `append` in its own transaction, with `schemaVersion: 1`, a non-NULL
  `saft_event_type` and a strict v1 payload assert (unknown key, missing key, or a number where text is required
  is refused).
- **"The register's transactions"** means `journal_transaction` rows with that `company_id` and
  `cash_register_id`, **including** training and voided rows (which are reported separately, J-49). Periods and
  sessions are bounded by **`nr`**, never by a clock (§7.6, CONTRACT §3.3; D-628).

### 6.1 Drawer session

- **AC-Z.20 (T) Open.** ~~`openDrawer(db, operator, { floatMinor, denominations? })`~~ `openDrawer(operator, { floatMinor, denominations? })` *(D-857)* on a register with no open
  session writes exactly one `drawer.opened` with payload v1 `{ sessionId (UUID v7), cashRegisterId, floatMinor,
  denominations | null, openedAfterNr, carriedInCashLegs[] }` (`carriedInCashLegs[]`: AC-Z.46-V2's snapshot,
  empty under item 4 and V1). `openedAfterNr` is the highest `nr` among the register's transactions
  at the write (or `null` if none). `employee_id` is the operator's. *Falsifier:* no event, two events, a
  missing key, or an `employee_id` that is not the operator's.
  > **Amendment 2026-11-01 (D-857), signatures follow the frozen contract.** CONTRACT §7.17 (1.25.0, U-D0) froze
  > the `DrawerService` (`src/drawer/types.ts`) with **no `db` argument**: the database, `companyId` and
  > `cashRegisterId` are on the service's deps (the till's own register, D-749). The SPEC's `openDrawer`,
  > `submitCount` and `confirmClose` calls in AC-Z.20, AC-Z.24 and AC-Z.27 are re-written to that shape, with the
  > old shape struck. The frozen contract wins. `submitCount` also returns `attempt`, which is the contract's
  > addition and adds no field the SPEC forbids. `generateX(operator)` / `generateZ(operator)` (`src/reports/day-end.ts`)
  > already match the SPEC's prose. The DB-level reads keep their `db` argument by design (`listOpenOrders(db, …)`,
  > AC-Z.46; `verifyZSequence(db, …)`, AC-Z.40). Nothing about behaviour changes.
  >
  > **Amendment 2026-10-31 (D-720, THREAT-MODEL TM-F9 / AC-22).** Nothing caught an opener who declares less float
  > than they put in and takes the surplus before the blind count (variance 0). Payload v1 gains two keys:
  > **`standardFloatMinor | null`**, the register's configured standard float **as read at the open** (frozen,
  > so a later configuration change cannot rewrite history), and **`floatDeviationMinor | null`** =
  > `floatMinor − standardFloatMinor` (signed; `null` when no standard is configured). **Where the standard lives:**
  > machine configuration of the till, beside `requireDrawerSession` (D-651): a field on the checkout service's
  > deps set by `apps/till/server/boot.ts`, per register by construction, default `null`, a multiple of 50 øre,
  > **no migration** and no table. No route reads or writes it (AC-Z.54). A deviation never refuses the open; it is
  > detection, flagged on the X and Z (AC-Z.37). *Added falsifiers:* standard 1 000,00, float 800,00 → the open
  > journals `floatDeviationMinor = −20000`; no standard configured → both keys `null` and no flag.
  >
  > **Amendment 2026-10-31 (D-766, P-7; refines D-720).** "A field on the checkout service's deps set by
  > `apps/till/server/boot.ts`" above is replaced by: **a field on the drawer service's deps, set by
  > `apps/till/server/boot.ts` beside `requireDrawerSession`**. The drawer service is bound to the till's own
  > register, so the float is per register by construction. Still no migration, no table, no route (AC-Z.54).
  >
  > **Amendment 2026-10-31 (D-761, P-2, PLAN D-659): clock-free session placement.** `drawer.opened` gains
  > **`sessionSeq`** (1-based per register) and **`periodZNumber`** (the register's last `zNumber` + 1), both
  > assigned under the lock.
  >
  > **Amendment 2026-10-31 (D-760, P-1).** Each `carriedInCashLegs[]` entry is **`{ legEventId, saleEventId,
  > amountMinor }`**. The sale id is what decides C\*'s "finalised in this session's `nr` range" (AC-Z.46-V2).
- **AC-Z.21 (T) One session at a time.** A second `openDrawer` while a session is open is refused
  `drawer-already-open` (Danish `err.drawerOpen`), and nothing is written. Two **concurrent** `openDrawer` calls
  on one register produce exactly one `drawer.opened` (spike R-1). *Falsifier:* two open sessions.
- **AC-Z.22 (T) Session state is derived.** "Open" means the register's latest `drawer.*` event is a
  `drawer.opened`. It is derived from the journal, with **no new table** (so no `PRIVILEGE_MATRIX` row). If
  research adds a cache projection for speed, it carries a grants block and a `PRIVILEGE_MATRIX` entry, and it
  is dropped and rebuilt in AC-Z.42's test. *Falsifier:* state survives deletion of a cache but not a replay,
  or the other way round.
- **AC-Z.23 (T) Cash amounts (S5-35 default).** `floatMinor` and `countedMinor` are integers ≥ 0 and multiples of
  **50** (the smallest Danish coin). Otherwise they are refused `not-a-cash-amount` (`err.notCash`).
  `denominations` is optional on both open and close. When present it is a list of `{ denominationMinor, count }`
  whose `denominationMinor` is one of `50, 100, 200, 500, 1000, 2000` (coins 50 øre to 20 kr) or `5000, 10000,
  20000, 50000, 100000` (notes 50 kr to 1 000 kr), each at most once, with `count` an integer ≥ 0. Σ
  (`denominationMinor` × `count`) must equal the stated total exactly, or the call is refused
  `denomination-sum-mismatch`. A total-only entry stores `denominations: null`. *Falsifier:* a 1 000,25 kr float
  accepted, a 25-øre denomination accepted, or a breakdown that does not sum is stored.

### 6.2 Blind count, expected cash and variance

- **AC-Z.24 (T) Blind.** The close is two steps. ~~`submitCount(db, operator, { countedMinor, denominations? })`~~ `submitCount(operator, { countedMinor, denominations? })` *(D-857)*
  returns `{ expectedMinor, varianceMinor }` **only after** the count is given. No in-process function or (later)
  route returns the expected figure for an open session before a count is submitted (D-605). Re-counting before
  confirming is allowed (DISCOVERY §5.2): the **last** count is the confirmed one, and **every** attempt is kept in
  submission order and journalled in `drawer.closed`'s `countAttempts[]` (AC-Z.28, D-671). ~~At most 20 attempts;
  the 21st `submitCount` is refused `count-attempts-exhausted` and the closer confirms the last one.~~ *(replaced,
  D-760, below)*
  *Falsifiers:* an API that exposes expected cash for an open session without a count; **count 104500, re-count
  106500 and confirm: the journal still shows the 104500 attempt with its variance −2000** beside the confirmed
  106500/0.
  > **Amendment 2026-10-31 (D-719, THREAT-MODEL TM-F8 / AC-21).** The promise above holds for the expected figure
  > itself, but it does **not** make the count blind in practice. AC-Z.39 lets any operator run an X at any time,
  > and the X carries the period's cash tender total and the session's float. Together those give expected cash.
  > The team does not hide cash on the X: the X's content under § 64 is an S-5 question (D-667). Instead the close
  > record lists every X run on the register while the session was open (`drawer.closed.xReportsInSession[]`,
  > AC-Z.28). **Residual, stated:** a throwaway first count (for example 0) also reveals the expected figure. That
  > attempt is in `countAttempts[]` (D-671). Both bypasses are therefore **recorded, not prevented**, under every
  > answer to 7-B.
  > **Amendment 2026-10-31 (D-760, P-1, PLAN D-748 superseding D-657): a stale count and its exit.** Replaces the
  > struck "At most 20 attempts…" sentence. `confirmClose` recomputes the expected figure under the lock, leg terms
  > included. If it differs from the last attempt's `expectedMinor` (cash moved during the count), the close is
  > refused `count-stale` (`err.countStale`) and the closer counts again. A sale that leaves expected cash unchanged
  > (card, training, void) does not make a count stale. `closedThroughNr` and `heldCashLegs[]` are taken at the
  > confirm. A `submitCount` is refused `count-attempts-exhausted` (`err.countExhausted`) only when **at least**
  > 20 attempts exist **and** the last one is not stale. While the last attempt is stale, one more attempt is
  > always accepted, so a drawer can always close, and `countAttempts[]` may therefore hold **more than 20**
  > entries. Every accepted attempt is journalled. **Residual, stated** (P-1 verbatim, `26c52f9`; replaces a
  > paraphrase, D-792): *"each attempt past 20 needs a real change in expected cash, so a register that keeps
  > taking or refunding cash during the count can keep the close open. The closer's way out is to take no cash for
  > one count and then confirm."* An item-6 cash leg also changes expected cash without a sale, and a sale and
  > refund that cancel out do not make a count stale. ~~a register that keeps taking cash while the closer counts
  > can keep making counts stale, so the close only completes once cash stops moving. Each extra attempt beyond 20
  > needs a real cash movement (sale or refund) between counts, so the list cannot grow without one.~~ The type and
  > the strict check put no upper bound on `countAttempts[]` (D-748). *(Corrected 2026-10-31, PLAN re-check: "only
  > when 20 attempts" → "at least 20"; the >20 sentence added.)* *Added falsifiers (P-1):* 20 attempts, then a
  > cash sale, then a 21st count and a confirm → the close succeeds with 21 attempts; a card sale between count
  > and confirm → the confirm succeeds; a 21st count with no change since the 20th → refused. *Added by the
  > product-manager (D-760, not in P-1):* a cash refund between the 21st count and the confirm → `count-stale`, a
  > 22nd count is accepted and a confirm succeeds; the journal shows 22 attempts.
  >
  > **Amendment 2026-10-31 (D-760, P-11, PLAN D-750): where attempts live.** Attempts are held by the till's drawer
  > service (one per till process) and journalled in `drawer.closed` at the confirm. An unconfirmed attempt is lost
  > if the service restarts. On the shipped till that needs a process restart, which also discards the whole
  > journal (D-421), so no partial record can result. A stored till database (item 13) must write each attempt as
  > it happens. That change is a new event type and is decided with item 13.
  >
  > **Note 2026-11-01 (D-912, lane D-876), wording only.** Spelled out for the build. `submitCount` **writes
  > nothing**: the frozen event types are `drawer.opened` and `drawer.closed` only (CONTRACT §7.17), so no event
  > can carry a single attempt. Attempts live in memory in the drawer service, per session, until `confirmClose`
  > writes the whole list into `drawer.closed.countAttempts[]`. After a service restart the unconfirmed attempts
  > are gone, and the next `confirmClose` is refused `count-required` (`err.countRequired`, §5.1): the closer
  > counts again. Nothing about the AC's rules changes.
- **AC-Z.25 (T) Expected cash (D-609, D-628).**
  > **Note 2026-11-01 (D-912, lane D-879), wording only.** Expected cash **can be negative**: when cash refunds in
  > the window exceed float plus cash sales, the formula below gives a figure below 0. It is a true statement
  > derived from the journal, and it is carried **signed**, never clamped and never refused. `expectedMinor` on
  > `drawer.closed`, on each `countAttempts[]` element and on X/Z `drawerSessions[]` is signed text. The CONTRACT
  > §7.17 amendment lands with U-D5b. Because `countedMinor` ≥ 0, a negative expected figure always gives a
  > variance above 0 and so needs a reason (AC-Z.27). The arithmetic below is unchanged.
  `expectedMinor = floatMinor + Σ signed amount_minor` over `transaction_payment` rows where
  - `payment_type = PAYMENT_TYPE.cash.paymentType` (the `'CASH'` pointer, D-413) — **`CASH_ROUNDING` is
    excluded** (D-402: the forgiven øre never entered the drawer), and a `CASH_ROUNDING`-only sale (D-424)
    contributes 0;
  - the transaction belongs to the register, with `openedAfterNr < nr ≤ closedThroughNr` (`closedThroughNr` is
    the register's highest `nr` at the close);
  - the transaction is **included**: `training_id = false AND void_transaction = false` (the core's `INCLUDED`);
  - the sign is the **transaction's** `amnt_tp`: `C` adds and `D` subtracts, so a cash refund through
    `recordCorrection` lowers expected cash. A card sale refunded in cash (free refund tenders, §7 R-11) lowers
    it too. A `CARD_MANUAL` leg never counts.

  Fixture day (HANDOFF §3 seed): float 1 000,00. Cash sales of 45,00 and 32,49 (the latter paid 32,00 cash +
  0,49 `CASH_ROUNDING`). A card sale of 60,00. A cash partial refund of 12,00 on the first sale. A training cash
  sale of 20,00. A voided cash sale of 15,00. Then `expectedMinor = 100000 + 4500 + 3200 − 1200 = 106500`.
  *Falsifier:* any other value, in particular 106549 (rounding counted), 110000 (training and void counted) or
  107700 (refund ignored).
- **AC-Z.26 (T) Variance.** `varianceMinor = countedMinor − expectedMinor`, signed (negative = short). On the
  fixture day with `countedMinor = 104500`, `varianceMinor = −2000` (the scripted −20,00 kr). *Falsifier:* the
  sign is flipped, or the variance is computed in floating point.
- **AC-Z.27 (T) Reason required.** ~~`confirmClose(db, operator, { reasonCode? })`~~ `confirmClose(operator, { reasonCode? })` *(D-857)* with `varianceMinor ≠ 0` and
  no `reasonCode` is refused `reason-required` (`err.reasonRequired`), and nothing is written. With
  `varianceMinor = 0` a reason is refused `reason-not-applicable`. `reasonCode` is one of the six closed values
  in §5.1. **No free-text field exists in payload v1** (D-626). *Falsifier:* a non-zero close journals without a
  reason, or any payload key holds operator-typed text.
- **AC-Z.28 (T) Close journal record.** `confirmClose` writes exactly one `drawer.closed` with payload v1
  `{ sessionId, cashRegisterId, countedMinor, denominations | null, expectedMinor, varianceMinor,
  reasonCode | null, closedThroughNr, floatMinor, countAttempts[], heldCashLegs[] }`. `countAttempts[]` is
  every `submitCount` in order, each `{ countedMinor, denominations | null, varianceMinor }`; its last element
  equals the confirmed figures (D-671). `heldCashLegs[]` is AC-Z.46-V2's held-leg snapshot (empty under item 4
  and V1). `sessionId` and `floatMinor` equal the open's. The values
  equal AC-Z.24…27's. `employee_id` is the closer, who may differ from the opener. *Falsifier:* any field
  differs from what the closer saw.
  > **Amendment 2026-10-31 (D-719, TM-F8).** Payload v1 gains **`xReportsInSession[]`**: the event ids of every
  > `report.x_generated` on the register after this session's `drawer.opened` and before this `drawer.closed`, in
  > journal order (empty if none). It is reserved now because payload v1 is permanent (§7 risk 5). Each id resolves
  > to an X whose `employee_id` names who ran it. *Added falsifier:* an X run between open and confirm, by any
  > operator, is missing from the list, or an X run before the open or after the close is in it.
  >
  > **Amendment 2026-10-31 (D-760, P-1 and P-11).** Each `countAttempts[]` element is ~~`{ countedMinor,
  > denominations | null, varianceMinor }`~~ **`{ countedMinor, denominations | null, expectedMinor, varianceMinor,
  > throughNr, submittedBy }`**. `submittedBy` is the `employee_id` of the operator who submitted that attempt, so a
  > throwaway count by one operator confirmed by another names both. Each `heldCashLegs[]` entry is
  > **`{ legEventId, saleEventId, amountMinor }`**.
  >
  > **Amendment 2026-10-31 (D-761, P-2).** `xReportsInSession[]` ("after this session's open and before its close,
  > in journal order") is **computed** as the Xs whose `drawerSessionId` is this session (AC-Z.37), **ordered by
  > `xNumber`**. It is the same set and order, because no session straddles a Z (AC-Z.32) and `xNumber` is
  > assigned under the lock. No clock or journal-order reading is needed.
- **AC-Z.29 (T) Refusals.** `submitCount` or `confirmClose` with no open session is refused `drawer-not-open`
  (`err.drawerNotOpen`). *Falsifier:* a `drawer.closed` without a matching open.
- **AC-Z.30 (T) KR2.2(a) query.** On the AC-Z.25/26 fixture day closed with `reasonCode = 'CHANGE_GIVEN'`,
  `unexplainedVarianceMinor = 0` and the all-closes variance is 2000. The same day closed with `'UNKNOWN'` gives
  `unexplainedVarianceMinor = 2000`. *Falsifier:* either result differs.

### 6.3 Cash discipline

- **AC-Z.31 (T) No cash without a drawer (D-627, D-670).** With the register's **`requireDrawerSession`** setting on,
  the checkout service refuses a **cash** tender on a register with no open drawer session, with a new
  `CheckoutError` code `DRAWER_NOT_OPEN` (`err.cashNeedsDrawer`), before `finaliseSale` is called and before a
  number is drawn. A `card-manual` tender is unaffected. Item 6's cash `sale.tender_taken` leg falls under the same
  rule (carried to item 6 by the driver). With the setting off, nothing changes and the hole shows as
  `cashOutsideSessionsMinor` (AC-Z.33). ~~Item 4's AC-1…AC-13 still pass in both settings, with their fixtures
  opening a session when it is on.~~ *(replaced, D-762, below)* *Falsifier:* with the setting on, a cash sale is journalled with no session
  open, or a card sale is refused; with it off, any finalise behaves differently from today.
  - **This is a contract-level behaviour change**: a new precondition on item 4's shipped finalise path
    (`POST /api/order/finalise`, `apps/till/server/routes.ts:97`) and a new `ApiErrorDto.code`
    (`apps/till/shared/api.ts:93`). CONTRACT and till-API version bumps **unnumbered, pending the driver**; the
    migration number, if the setting needs one, per R-2.
  - **Sequencing (D-670):** `requireDrawerSession` **defaults to off**. It may default to on only in the same
    integration as, or after, a till way to open the drawer (AC-Z.48's open step). Research picks the storage
    (till-server configuration per register, no migration, is the preference; a `cash_register` column needs a
    grants block and a `PRIVILEGE_MATRIX` entry).
  - **Amendment 2026-10-31 (D-722, THREAT-MODEL TM-F11 / AC-24).** Research chose the storage: a field on the
    checkout service's deps, set at till boot, default `false`, no migration (D-651). **Binding:** it is machine
    configuration only. No route, IPC, UI or CLI may read or change `requireDrawerSession` (or the standard float,
    AC-Z.20 amendment). Turning it off would let cash be taken outside sessions, so a way to write it is a new
    permission and a new S-1. Tested as AC-Z.54.
  - **Amendment 2026-10-31 (D-762, P-3, PLAN D-696 as corrected by D-751): test scope.** Replaces the struck
    sentence. Item 4's existing suite passes unchanged with the setting off (the default). A new test file proves
    the setting on. Item 4's AC-1 (cash finalise) and AC-5 (cash rounding, including the D-424 rounding-only sale)
    succeed with a session open and are refused `DRAWER_NOT_OPEN` without one. AC-6 (card-manual) succeeds without
    one. AC-7 (idempotent replay): a retry of a sale already recorded returns the first result even if the drawer
    has closed since. **The gate runs only for a sale not yet recorded, so it never refuses a replay.**
- **AC-Z.32 (T) Z needs a closed drawer (D-627).** `generateZ` while a drawer session is open on the register is
  refused `drawer-open` (`err.countFirst`). *Falsifier:* a Z is written over an uncounted drawer.
- **AC-Z.33 (T) Cash outside sessions is visible.** The Z (and X) payload carries `cashOutsideSessionsMinor`: the
  signed AC-Z.25 cash sum over the period's included transactions whose `nr` falls in **no** session's
  `(openedAfterNr, closedThroughNr]`. It is 0 whenever AC-Z.31 held throughout. It is non-zero for journals
  written before item 7, or by an in-process `recordCorrection` outside a session (D-107 leaves that unexposed).
  *Falsifier:* a legacy fixture day with cash sales and no sessions reports 0.
  > **Open point for the PLAN, added 2026-10-31 (D-735, inherited from D-672, still present under D-731).** With
  > `requireDrawerSession` off, a cash leg held at close 1 (so already in session 1's expected cash) whose order
  > is then **finalised between sessions** puts a payment row with an `nr` in no session. AC-Z.33 as written
  > counts that row in `cashOutsideSessionsMinor`, so the leg's cash is reported twice: once in session 1's
  > expected cash, once as outside-session cash. The item-7 PLAN must either pin it with a falsifier (stating the
  > double report as intended) or exclude from AC-Z.33 the part of such a payment row already banked as a held
  > leg. It settles D-708 (legs in `cashOutsideSessionsMinor`) against D-731 (legs in expected cash) one way and
  > logs which.
  >
  > **Amendment 2026-10-31 (D-764, P-5, PLAN D-746/D-747): the open point above is settled, and D-735 is closed.**
  > D-731 wins: the PLAN's former A-8 and D-708 are withdrawn, so there is no "carried-in outside-session leg" term
  > (under D-731 such a leg is already in expected cash). AC-Z.33 gains: **minus** Σ `amountMinor` over the
  > distinct cash legs (by `legEventId`) in any of the register's `drawer.closed.heldCashLegs[]` whose sale's
  > `journal_transaction` lies in this period with an `nr` in no session's range. That part of the payment row was
  > already counted in the expected cash of the session that held it, so it is not cash outside sessions.
  > *(Note 2026-11-01, D-860, wording only:)* "distinct … by `legEventId`" means that a leg appearing in the
  > `heldCashLegs[]` of **two or more** closes is subtracted **once**. In the build it is the deduplicated
  > `heldLegsFinalisedOutside` input to AC-Z.33's pure function (U-D7a1 selects it; lane D-833). The expected-cash
  > terms of D-731 (AC-Z.46-V2) are the build's separate inputs `carriedIn`, `prevHeld`, `held` and the
  > finalised-in-session lookup (lane D-832), so those names do not belong to AC-Z.33.
  > *Added falsifier (setting off):* a 50,00 cash leg is taken in session 1 and held at its close, and the order is
  > then finalised with no session open for 30,00 more cash. Session 1's expected cash is float + 50,00 (variance
  > 0 on a correct count), and `cashOutsideSessionsMinor` = **3000, not 8000**. A cash leg taken with no drawer
  > open is reported ~~only~~ as §2.1's beside-figure *(corrected 2026-10-31, D-759)*. It is **also** counted in
  > expected cash once it is carried into a session (D-731), or, if it is taken and finalised outside every session,
  > its payment row is in `cashOutsideSessionsMinor`.

### 6.4 X and Z — the period, numbering and content

- **AC-Z.34 (T) Period (D-603).** A report's period is the register's transactions with
  `lastZNr < nr ≤ throughNr`, where `lastZNr` is the previous `report.z_generated` payload's `throughNr` for that
  register (or −∞ for the first Z), and `throughNr` is the register's highest `nr` at the report's snapshot. The
  payload records `fromNrExclusive`, `throughNr`, `firstNr`, `lastNr`, and `transDates[]` (the distinct
  `trans_date`s in the period, ascending). Three cases must hold:
  - two consecutive Zs **partition** the register's transactions exactly — no row in both, none in neither,
    including training and voided rows;
  - a period trading past midnight lists both `trans_date`s;
  - the first Z covers every transaction since the register's first one.

  *Falsifier:* any row in two periods or in none.
  > **Amendment 2026-10-31 (D-767, P-9, PLAN D-706): an empty period.** A Z over a period with no transactions is
  > issued (given a closed drawer and no blocking order). `throughNr` equals the previous Z's `throughNr` (or
  > `null` if the register has never traded), `fromNrExclusive = throughNr`, the figure arrays are empty and
  > `zNumber` increments. `verifyZSequence` accepts it. Whether an empty mandatory `eventReport` container is lawful
  > stays **G-Z7** (§8): the Z is a statutory record and must be issuable, and the XML question is item 16's and
  > the advisor's. *Added falsifier:* two Zs with no sale between them → the second is written, with
  > `zNumber` + 1 and empty arrays.
- **AC-Z.35 (T) Exact boundary under concurrency.** A `generateZ` racing a finalisation on the same register
  either includes that sale in this Z or leaves it for the next one, **never** neither and never both, and the
  payload's figures match its `throughNr` (spike R-1). *Falsifier:* a sale with `nr ≤ throughNr` missing from the
  Z's figures.
- **AC-Z.36 (T) Figures = the core, frozen.** The payload's `totals`, `tenders`, `vatRates`, `training`,
  `voided` (and `returns.byKind`) equal what the extended core computes for the period, with the same shapes,
  sorting and cross-checks as AC-Z.2…Z.8. The period variant **extends** `src/reports` and reuses its queries; the
  per-date `computeZReportCore` and the Z-2/Z-3 string are unchanged (AC-Z.1…19 still pass). The payload adds
  `vatReconciliation[]` per currency: `{ currency, diffExclMinor, diffInclMinor }`, the AC-Z.5 differences. A
  non-zero difference does **not** stop the Z (the Z must be issuable). It is recorded, and it is what KR2.2(b)
  reads. *Falsifier:* any figure differs from a recomputation, or a planted line/header mismatch gives
  `diffExclMinor = 0`.
  > **Amendment 2026-10-31 (D-767, P-8, RESEARCH D-654, PLAN D-752).** "The same … cross-checks as AC-Z.2…Z.8"
  > is narrowed. For an `nr`-range period, **AC-Z.6's projection cross-check does not apply**, because the
  > projections are keyed by business date, not by `nr`. Its role (a J-51 tamper tripwire) is taken by
  > `grandTotalCheck` (AC-Z.38), `verifyZSequence` (AC-Z.40) and AC-Z.53's whole-day equality test. The per-date
  > core keeps the cross-check unchanged.
- **AC-Z.37 (T) Content for `eventReport` (D-607, D-633).** In addition to AC-Z.36, the payload carries:
  - **`zNumber`** (Z only): the register's prior Z count + 1. On an X: **`xNumber`** (1-based within the open
    period) and **`periodZNumber`** (the Z that will close it);
  - **`sellers[]`** (J-25, § 64 nr. 12): per transaction `emp_id` × currency — `count`, net incl, as
    `proj_seller_totals` keys it (§7.12);
  - **`empPayments[]`**: per payment `emp_id` × `payment_type` × currency — `count`, signed net amount (the
    `reportEmpPayments` shape);
  - **`artGroups[]`**: per `transaction_line.art_group_id` × currency — line count and net incl. Lines with **no**
    art group (option lines, correction lines, v1 lines) are one bucket with `artGroupId: null` (gap G-Z5);
  - **`openingFloatMinor`**: the float of the ~~**first** drawer session opened in the period~~ **session with the
    lowest `sessionSeq` among those whose `drawer.opened.periodZNumber` equals this report's `periodZNumber`
    (amended 2026-10-31, D-791)** (`null` if none), and
    **`drawerSessions[]`**: each session ~~that opened or closed in the period~~ **whose
    `drawer.opened.periodZNumber` equals this report's `periodZNumber` (amended 2026-10-31, D-761, P-2)**, with its
    open and close event ids and the AC-Z.28 figures;
  - **Amendment 2026-10-31 (D-761, P-2).** An X also carries **`drawerSessionId`**: the session open at the X, or
    `null`. That is what AC-Z.28's `xReportsInSession[]` is computed from.
  - **`openCashBoxCount`**: the number of ~~`drawer.opened` events in the period~~ **sessions whose
    `drawer.opened.periodZNumber` equals this report's `periodZNumber` (amended 2026-10-31, D-791)** (S5-38
    default; not physical drawer openings, gap G-Z6);
  - **Amendment 2026-10-31 (D-791, extends D-761 / P-2).** `drawer.opened` is a journal event with no `nr`, so
    "in the period" (an `nr` range, AC-Z.34) could place it only by clock or journal order, which CONTRACT §3.3
    forbids. `openingFloatMinor`, `openCashBoxCount` and `drawerSessions[]` are therefore all defined over the
    sessions with this report's `periodZNumber`. The numbers are the same, because no session straddles a Z
    (AC-Z.32). The PLAN's U-D7a1 already builds it this way.
  - **`grandTotals`** per currency: `salesInclMinor`, `returnsInclMinor`, `netInclMinor` (AC-Z.38);
  - **`zeroByAbsence`**: `{ receiptProformaCount: 0, discountCount: 0, receiptDeliveryCount: 0 }` with zero
    amounts. These are stated as 0 **because the feature does not exist**. Receipt copies are **not** in this list
    (G-Z4);
  - **`openOrders`**: `{ count, openValueMinor, takenLegsMinor }` from the DB-level open-orders read (AC-Z.46). Always zero
    under V1. Present so that V2 needs no payload v2;
  - **`cashOutsideSessionsMinor`** (AC-Z.33), **`provisional: true`**, **`contentVersion: 1`**.
  - **Amendment 2026-10-31 (D-719, D-720).** Each `drawerSessions[]` entry also carries the open's
    `standardFloatMinor` and `floatDeviationMinor` and the close's `xReportsInSession[]` (empty for a session
    still open at the report). The Z and X screens show `z.floatDeviation` (§5.1) for every session whose
    `floatDeviationMinor` is non-zero. This is a flag, never a refusal.

  *Falsifier:* a key is missing, or any figure differs from a direct SQL recomputation in the test.
- **AC-Z.38 (T) Grand totals (S5-36 default, D-629).** `grandTotals` = the previous Z's `grandTotals` + this
  period's included sales, returns and net, carried forward. The first Z computes them from the register's first
  transaction. A cross-check recomputes them from the whole journal at every Z. A mismatch does **not** refuse the
  Z (the Z must be issuable, as in AC-Z.36): the payload records `grandTotalCheck: { ok, journal: {…}, carried:
  {…} }` per currency, the carried values stay the reported ones, and `verifyZSequence` (AC-Z.40) reports
  `grand-total-mismatch` for that Z (a J-51-style tamper tripwire, detection only; D-629). Sales and returns totals
  are monotone non-decreasing across Zs. An X shows the running grand totals and changes nothing. *Falsifier:*
  a grand total decreases, a planted mismatch blocks the Z or gives `ok: true`, or a deleted earlier Z goes
  unnoticed (see AC-Z.40).
- **AC-Z.39 (T) X never closes.** `generateX` is allowed at any time a valid operator exists, with or without an
  open session or open order. It writes one `report.x_generated` with the same payload shape (minus `zNumber`).
  The next Z's period is unaffected by any number of Xs. *Falsifier:* an X moves `lastZNr`.
  > **Amendment 2026-10-31 (D-719).** Unchanged in what it allows. An X run while a drawer session is open is
  > listed in that session's `drawer.closed.xReportsInSession[]` (AC-Z.28), because it reveals expected cash
  > (AC-Z.24 amendment).
- **AC-Z.40 (T) Z numbering and deletion detection.** Per register, `zNumber` runs 1, 2, 3… with no gap, and each
  Z's `fromNrExclusive` equals the previous Z's `throughNr`. A journal-verification check
  (`verifyZSequence(db, companyId, cashRegisterId)`) reports `z-number-gap` or `z-period-gap` when a Z event is
  missing, and `grand-total-mismatch` for any Z whose `grandTotalCheck.ok` is false. On a PGlite till this is **detection only** (journal events are unsigned; O-4 qualifiers apply,
  AUTH-DESIGN §5 "Integrity, stated"). *Falsifier:* deleting Z #2 of three is not reported.

### 6.5 Journalling, ordering and replay

- **AC-Z.41 (T) J-19 ordering.** `report.z_generated` is appended **before** the next period can start. Since
  nothing is reset (grand totals carry, AC-Z.38), "closing" the period **is** the Z's `throughNr`: the first sale
  committed after the Z has `nr > throughNr` and lands in the next period. *Falsifier:* a sale with
  `nr ≤ throughNr` appears after the Z event and outside its figures.
- **AC-Z.42 (T) Replay-rebuildable (C3).** Replaying the company's stream into a fresh store (§7.13): the four
  event types are appended in the STREAM pass and materialise nothing. Then
  - drawer state (AC-Z.22), Z numbering (AC-Z.40) and `verifyZSequence` are identical before and after;
  - **recomputing** each Z's figures from the replayed journal deep-equals that Z's frozen payload figures.

  *Falsifier:* any difference, or replay refuses a `drawer.*` event.
- **AC-Z.43 (T) Event-type completeness.** `drawer.opened` and `drawer.closed` are in `EVENT_TYPES` and the
  `journal_event` CHECK (**one** migration: the next free number at READY, R-2; 14 → 16 types). Neither is in
  `TRANSACTION_BEARING_EVENT_TYPES`. CONTRACT gains a section (next §7.x) with the four payload v1 schemas and a
  contract bump. `report.x_generated` / `report.z_generated` keep their existing `13008`/`13009` mapping. *Falsifier:*
  a third new type, a second migration, or a payload written without its assert.
- **AC-Z.44 (T) SAF-T mapping (merge dependency, AUTH-DESIGN §5 precedent).** `src/export/mapping-defaults.ts`
  has an entry for each of `drawer.opened` and `drawer.closed`, each `pendingAdvisor`, each pointing at its
  **own** `basics` row (`basicID` unique across types). The `predefinedBasicID` on those rows is **assigned by lane
  saft** (default `13999`, D-630). No 1xxxx code is hard-coded in item 7's code. The export's read path includes
  every new event, and its `eventType` pointer resolves. *Falsifier:* a new event with no mapping, two types
  sharing a `basics` row, or a 13xxx literal in `src/reports/**` or the drawer module.
- **AC-Z.45 (T) The `eventReport` source map.** CONTRACT's new section has a table with **one row per
  XSD-mandatory `eventReport` element** (`SAF-T.xsd:359-835`): the payload field it is built from, or a named gap
  code from §8. A test parses the vendored XSD and fails if any mandatory element has no row. *Falsifier:* an
  element added to the table by hand that the XSD does not have, or a mandatory one missing.
  > **Note 2026-11-01 (D-859, from U-D10's D-847): AC-Z.45 is partial.** The CONTRACT (§7.17) has a **prose
  > paragraph**, "Source of each SAF-T `eventReport` element", not the table this AC names, and it names 25 of the
  > 35 mandatory elements. The ten missing are `reportType`, `companyIdent`, `companyName`, `reportDate`,
  > `reportTime`, `reportReceiptCopyNum/Amnt`, `reportCorrLines`, `reportPriceInquiries` and `reportOtherCorrs`.
  > U-D10's test carries each missing row as an `it.todo`, never green. The integrator's next docs batch
  > (docs-10) adds the table to §7.17 and flips the ten todos in the same reviewed change. **Until then this AC
  > is partial, not met.** The AC's text is unchanged. The container children added to §8 by D-858 are a
  > separate open question (D-860), not part of this AC as written.

### 6.6 Open orders at Z — two variants, choice pending item 6 (D-631)

Both variants carry **S5-32** (what a Z says about open orders, and which day a straddling order belongs to)
as the advisor question. Item 6's default (D-619): a straddling order belongs to its **finalisation** day and
is never auto-closed.

- *(Read amended 2026-12-19, D-1290: see the note at the end of this file.)*
- **AC-Z.46-V1 (T) Refuse (D-606 as written). The build default** while item 6 has not decided, because item 7
  builds first (D-591). `generateZ` asks the open-orders read (below) for open orders on the register and refuses
  `open-order` (`err.openOrder`) if there are any, before computing anything. Under item 4 that means the one
  in-memory order (D-411) if it has at least one line. Under item 6 the refusal names the open orders' labels
  (item 6 AC-28 "Refused"). *Falsifier:* a Z is written while the register's order has a line.
  - **V1 is acceptable only while item 6 is not built.** Under item 6 a partly-paid order whose payer walked out
    (item 6 AC-19) cannot be cleared, so V1 would block that register's Z indefinitely. Item 6's SPEC puts the
    exit in its S-1 ask (D-637). **Hand-off:** item 6 may not ship long-lived open orders on a register while item
    7 runs V1, unless either V2 is adopted or AC-19's gated exit is on `main`. The driver carries this to item
    6's PLAN.
- **The open-orders read is DB-level, over the journal (both variants).** `generateZ` calls a function
  `(db, companyId, cashRegisterId)` that derives open orders from journal events, **not** a method on the checkout
  service instance. Item 6's S-T1 spike provides `listOpenOrders` in that shape (`research/open-tabs` @ `83e4d47`).
  Before item 6, item 7 ships the same signature over item 4's events (`sale.started` with `sale.line_added` and no
  `sale.finalised`/`sale.discontinued`). **Named risk, spike R-4:** item 4 keeps its order in memory (D-411) and a
  restart drops it without `sale.discontinued`, so a journal read would see a **ghost** open order forever and V1
  would block the Z. R-4 settles the item-4 interim (candidates: a startup sweep that discontinues orphaned orders,
  or excluding orders the running service does not hold). Item 6's journal-projected orders (its AC-6) remove the
  ghost case.
  > **Amendment 2026-10-31 (D-723, research R-4 / D-652).** The read is `listOpenOrders(db, { companyId,
  > cashRegisterId })`, item 6's **object** signature (not the positional form above), so item 6 replaces only the
  > body. Under item 4 it counts **only the register's latest started unfinished order**: the most recent
  > `sale.started` (by UUID v7 `saleEventId`) that has a `sale.line_added`, no `sale.discontinued` and no
  > `journal_transaction` with that id. Older unsettled orders are abandoned by construction. **There is no
  > startup sweep and no exclusion by the running service**, and the read writes nothing (a sweep would write
  > `sale.discontinued` with no operator and pollute item 6's re-ring denominator). This replaces *"R-4 settles the
  > item-4 interim (candidates: a startup sweep … or excluding orders the running service does not hold)"* and the
  > R-4 goal *"no ghost order may block a Z"*, which does not fully hold. **Two residuals, stated and tested:**
  > (1) an orphan order blocks after a service-instance restart over the same database **until the next order's
  > first line**. This is reachable only in tests, because the shipped till's database dies with the process
  > (D-421, RESEARCH F31). (2) An order whose lines were all removed still counts (D-406) and **blocks the Z until
  > the closer clears it** ("Ryd ordre", which writes `sale.discontinued` with the operator). This one is
  > reachable in production, and `err.openOrder` tells the closer what to do.
- **AC-Z.46-V2 (T) List and roll forward (item 6's proposal, D-637).**
  - **One rule for the active order (D-673):** `generateZ` refuses `active-order` (`err.activeOrder`) while the
    register's **active, un-parked** order has at least one open line. The Z **never parks it itself**: a
    statutory report does not write `sale.parked` for the closer, and parking is one tap (item 6 AC-5). An active
    order with no lines does not block. **Item 6's AC-28 "Listed" variant mirrors this rule at its PLAN** (carried
    by the driver).
  - **Parked or pay-later orders do not block.** They are **listed** in `openOrders` from
    `listOpenOrders(companyId, cashRegisterId)` (item 6 AC-28): count, **Σ open value** and Σ taken legs. They roll
    into the next period and are counted there when finalised (finalisation day, D-619).
  - **Interim default (S5-32), verbatim from item 6:** taken legs are shown separately on a listing Z
    (`openOrders.takenLegsMinor`) and counted in the drawer expectation, not as takings (`tenders`/`totals`);
    advisor question S5-32.
  - **Expected cash under V2 (D-672).** Taken legs have no `nr`, so they are placed by **snapshot**, not by
    time: `drawer.opened.carriedInCashLegs[]` lists the cash legs (leg event id, amount) on orders still open at
    the open; `drawer.closed.heldCashLegs[]` lists those on orders still open at the close. Then
    `expectedMinor` = AC-Z.25's figure
    **+** Σ `heldCashLegs` not in `carriedInCashLegs` (taken in this session, still unfinalised: in the drawer,
    in no transaction)
    **−** Σ cash legs in `carriedInCashLegs` whose sale was finalised in this session's `nr` range (their
    payment row is counted by AC-Z.25, but the money left with the previous session's drawer).
    A carried-in leg still open at the close contributes 0. The snapshots are taken under the same
    per-register serialisation as R-1. Item 6 must expose each leg's event id and, after finalisation, the
    payment row it became (mirrored in item 6's §9 by the driver).
  - **Amendment 2026-10-31 (D-731, review M-1; supersedes D-672's carried-in term).** As written, a cash leg taken
    while **no** drawer session was open (`requireDrawerSession` off) was never added by any close, yet it lands in
    the next open's `carriedInCashLegs[]` and was subtracted at finalisation. It then appeared in **no** figure, and
    a pocketed leg left variance 0, which made V2 weaker than V1 (D-653). Both terms now use the **banked** subset
    **C\*** = the legs in this open's `carriedInCashLegs[]` that are **also** (matched by `legEventId`, D-860) in the register's **previous**
    `drawer.closed.heldCashLegs[]` (empty if there is no previous close):
    `expectedMinor` = AC-Z.25's figure **+** Σ `heldCashLegs` not in C\* **−** Σ legs in C\* whose sale was
    finalised in this session's `nr` range.
    Was: *"+ Σ `heldCashLegs` not in `carriedInCashLegs` … − Σ cash legs in `carriedInCashLegs` whose sale was
    finalised in this session's `nr` range"*. Each cash leg is therefore counted **exactly once**, in the first
    session that either finalises it or holds it at a close. A leg taken outside every session is counted in the
    first session it is carried into: where it is finalised if that session finalises it (as under V1), otherwise
    as held at that session's close (falsifier 5). It is never in `cashOutsideSessionsMinor` and never lost.
    *(Wording corrected 2026-10-31, re-review M-a; was "counted where it is finalised, as under V1".)* No payload field changes: C\* is
    derived from the previous `drawer.closed` in the journal and survives replay. (Correcting only the subtraction
    term, as the review proposed, still loses a leg that is carried in and held at the close; falsifier (5) pins
    that case.)
  - **Amendment 2026-10-31 (D-765, P-6, PLAN D-709): V1 and V2 alike.** These terms apply whenever the open-orders
    read returns legs, **under V1 and V2 alike**: a drawer closes with orders still open under either Z rule. Under
    item 4 the read returns no legs, so both terms are 0.
  - *Falsifiers:* (1) a parked order with a taken cash leg blocks the Z; (2) an active order with a line does
    not; (3) **two sessions:** a 50,00 cash leg is taken in session 1, the drawer is closed and banked to the
    float, a Z lists the order, and the order is finalised (remaining 30,00 cash) in session 2. On correct counts,
    **both** variances are 0 (session 1 expected = float + 50,00; session 2 expected = float + 80,00 − 50,00).
    *Added 2026-10-31 (D-731):* (4) setting off: a 50,00 cash leg is taken with **no** drawer open, then a drawer
    is opened and the order is finalised in it (remaining 30,00 cash). Expected = float + 80,00, so the 50,00 is
    **included**. (5) Setting off: a 50,00 cash leg is taken with no drawer open, a drawer is opened and closed
    with the order still open (expected = float + 50,00), and a new drawer is opened and the order finalised in it
    (remaining 30,00 cash): expected = float + 80,00 − 50,00. The 50,00 is counted once across the two sessions.
- **Choice.** Item 6's SPEC fix landed (`spec/open-tabs` @ `1b81d24`). V2 stands as item 6's proposal. The V1 →
  V2 choice is logged at item 6's PLAN/build. Until then item 7 builds **V1** (D-591, D-631). `openOrders`,
  `carriedInCashLegs[]` and `heldCashLegs[]` exist in payload v1 under both variants, so switching to V2 needs no
  payload version.

### 6.7 Manager authority — two variants, pending security-architect (S-1, D-605, D-632)

- **AC-Z.47-GA (T) No grant (the recommendation).** Drawer open, close (any variance) and Z need only a valid
  `OperatorContext`, of any role. The journal names the closer and the reason. *Falsifier:* a staff-role operator
  is refused.
- **AC-Z.47-GB (T) Manager grant.** A non-zero-variance `confirmClose` needs an `AuthorityGrant` for a new
  `AuthorityAction` **`cash.variance_accept`**, and `generateZ` needs one for **`report.z_generate`**. Both use
  AUTH-DESIGN §4.2a shape 1 (combined request, the grant lives on the stack), bound to the session id / register,
  `forEventId` = the close or Z event id, and each produces an `authority.approved` event. Drawer open, a
  zero-variance close and X never need a grant. Self-approval follows §4.4. *Falsifier:* a staff operator's Z is
  written without a grant, or a grant for one register's Z is spent on another.
- **Build rule.** The **in-process** service is built to **GA**, with an optional `grant` parameter on
  `confirmClose`/`generateZ` reserved, so GB is an addition (an enum extension AUTH-DESIGN §4.1 anticipates) and
  not a rewrite. **No route or UI** (§6.8) merges before security-architect's answer, and if the answer is GB,
  before U-A4 is on `main`.
  > **Amendment 2026-10-31 (D-724, ask id added D-732), status only.** Asked as message **7-B** (Telegram ask id **24**) on 2026-10-31 ~18:52Z (19:52 CET): options A (= GA,
  > recommended, D-667), B (= GB) and C (a manager PIN only above a per-café limit, which would be a GB-shaped
  > variant with a threshold). **Unanswered.** Both variants stay as written. The two detection records the
  > message describes (`xReportsInSession[]`, the standard-float deviation) are built **under every answer**
  > (AC-Z.20, AC-Z.28 amendments).

### 6.8 Routes and UI — **[B] blocked** on U-A2c + U-A7, and on the S-1 route answer (§10.2 Q-S1-A)

> **Amendment 2026-10-31 (D-724, ask id added D-732), status.** Q-S1-A was asked as message **7-A** (Telegram ask id **25**) on 2026-10-31 ~18:52Z (19:52 CET) (recommended A: all
> drawer, X and Z routes plus the manager download, D-668). Unanswered. If the answer is A or B, 7-A's seven
> binding conditions (`.planning/day-end-reporting/S1-ASKS.md`, "Binding conditions for PLAN") become the
> reviewer's checklist beside AC-Z.50 and AC-Z.54.

- **AC-Z.48 (V) [B] Day flow on the rendered till.** In a real browser (D-388): sign in → "Åbn kasse" with 1 000,00
  → sell 45,00 cash, 32,49 cash (paid 32,00 + 0,49 rounding) and 60,00 card → "X-rapport" shows takings → "Luk dagen" → blind count
  screen shows **no** expected figure → enter 1 057,00 (expected 1 077,00 for this UI fixture, which has no refund,
  training or void rows, minus 20,00) → *Forventet / Optalt / Difference* appear → Z refused until a
  reason is picked → pick → the Z screen shows Z-number, period dates, tender, VAT-rate and seller totals, and the
  provisional banner. The verifier then reads the journal and finds `drawer.opened`, `report.x_generated`,
  `drawer.closed`, `report.z_generated` in that order, each with the signed-in employee. *Falsifier:* any step
  differs, or an event lacks the employee.
- **AC-Z.49 (V) [B] Refusals render in Danish.** Each §5.1 `err.*` string appears on its trigger in the rendered
  till, and nothing is journalled. *Falsifier:* an English or raw error code is shown.
- **AC-Z.50 (T) [B] Route envelope.** The till's drawer/X/Z routes exist only on the local server under whatever
  conditions the S-1 answer sets (at least D-421/S-1-A: 127.0.0.1, origin guard, CSP). The till sends **no**
  employee id, expected figure or period bound; the server derives all of them. *Falsifier:* a request body that
  sets `employeeId`, `expectedMinor` or `throughNr` is honoured.
  > **Amendment 2026-10-31 (D-769, P-12, PLAN D-755).** Applies only if 7-A (ask id 25) is answered A or B; it
  > decides nothing about the answer. Reading of 7-A's condition 3: expected or variance figures are returned
  > before a confirm only by the count route's response, after that count. Figures of a **confirmed** close (the
  > close route's response, a stored X/Z's `drawerSessions[]`) may be returned. **Security-architect confirms this
  > reading at U-D11's design review**; until then it is the PLAN's reading, not a settled rule.

### 6.9 Owner download of the bookkeeper string — ~~**[B]** on U-A6 (D-608)~~ **[B]** on U-A7b and 7-A; U-A6 sign-in semantics (D-608, amended 2026-10-31, D-721/D-734)

- **AC-Z.51 (V) [B] Download.** ~~On the admin surface, behind U-A6's manager sign-in,~~ **On the till server,
  behind till sign-in with role `manager` (amended, below),** a manager picks a date
  (or a range ≤ 184 days, AC-Z.18) ~~and a register~~ *(struck 2026-10-31, D-810: the register is the till's own)*, and gets a file whose bytes **equal**
  `formatZDaySummary` / `formatZRangeSummary` for that input (AC-Z.10…19 unchanged). It is served as
  `text/csv; charset=utf-8` with `Content-Disposition: attachment`. An unauthenticated or staff-role request
  gets 401/403 and no figures. *Falsifier:* the bytes differ from the in-process string, or it is reachable
  without manager sign-in.
  > **Amendment 2026-10-31 (D-721, THREAT-MODEL TM-F10, D-668).** Was: *"On the admin surface, behind U-A6's
  > manager sign-in"*. The catalogue admin boots its **own** in-memory PGlite with no sales in it
  > (`apps/catalogue-admin/boot.ts:4,42`), so a download there would always be empty, and pointing the admin at the
  > till's journal is a shared or stored database, a new S-1 (D-168). Now: a **manager-only read route on the till's
  > local server** (D-421 envelope). The server checks `role === 'manager'` on the resolved `OperatorContext`
  > before any figure is computed; a staff-role request gets 403 and an unauthenticated one 401, with no figures.
  > It serves `text/csv; charset=utf-8`, `Content-Disposition: attachment` and `Cache-Control: no-store`; no
  > CORS. It merges only **after U-A6's manager sign-in semantics are proven** (role from the operator context,
  > not from the request) **and U-A7b till sign-in is on `main`**. **Status: asked 2026-10-31 as message 7-A,
  > option A (with the download) vs B (without it). Unanswered.** Under B this AC waits for a later ask. The
  > bytes rule and the falsifier above are unchanged.
  >
  > **Amendment 2026-10-31 (D-810, security-architect route confirmation row 15, D-806).** Was: *"a manager picks a
  > date (or a range ≤ 184 days, AC-Z.18) and a register"*. Ask 7-A, as the human saw it, says "the server takes
  > the employee, register, expected amount and period from its own state, never from the request". So the
  > register is **the till's own `cashRegisterId`**, taken from server state. A request that names a register (any
  > field, query parameter or path segment) is refused **400** with no figures. *(Row 15 cited @ `115c03b`.)* A download covering several
  > registers is a new ask, not part of this AC. The date or range (ISO dates, ≤ 184 days per AC-Z.18, not in the
  > future) is the only request input. It **only selects what is summarised**: it never sets a Z period bound
  > (`throughNr`), never starts a Z, and writes nothing to the journal. The role check (`manager`, from the
  > resolved `OperatorContext`) runs **before any query**. The bytes rule above holds with the register taken from
  > the till. *Added falsifiers:* a request carrying `cashRegisterId` (even this till's own) → 400 and no query
  > runs; a future date → ~~refused~~ **400** before any query, where "future" means later than the till's
  > current business date in Europe/Copenhagen *(sharpened 2026-10-31, review Q-2)*; the journal's event count is
  > unchanged after a download; a download leaves the next Z's `fromNrExclusive` and `zNumber` unchanged; *(added
  > 2026-10-31, review Q-3)* a staff-role request → 403 and no query runs. **Status unchanged:** this AC stays
  > conditional on ask 25 (7-A). Under A it is inside the answer as narrowed here. Under B it is not covered and
  > waits for its own ask. The route's path is named when U-D13 is assigned, and re-checked then (row 15).
  >
  > **Amendment 2026-10-31 (D-812), what "selects" means.** Row 15 says the date "selects which stored Zs are
  > summarised". The file the bytes rule names is computed **per business date from the journal's transactions**
  > (`formatZDaySummary`/`formatZRangeSummary` over `computeZReportCore`, `src/reports/z-range.ts:71`), not from
  > stored `report.z_generated` payloads. This AC keeps the existing file (7-A: "the existing file, no new
  > content"), so here the date selects **which business dates the existing summary covers**. Both readings keep
  > every property row 15 binds: read-only, no Z, no period bound, register from the till. ~~The wording difference
  > goes back to the security-architect to confirm at U-D13's assignment.~~
  > *Note 2026-10-31:* the security-architect adopted this reading at `115c03b` (row 15, D-806 corrected). Only the
  > normal row-15 re-check remains, when U-D13 is assigned.
- **AC-Z.52 (T) No sending.** No code path mails, posts, uploads or schedules the string to anyone (S-3). The
  AC-Z.16 import check is extended to the download handler's module: `fetch`, `XMLHttpRequest`, `WebSocket`,
  SMTP and HTTP-client imports are refused. *Falsifier:* such an import passes.

### 6.10 Counting rule (D-110 / D-314 / D-601)

- **AC-Z.53 (T)** The X/Z payload counts as D-314: `salesCount` (included `C`), `returnCount` (included `D`, every
  correction, split by `correctionKind`) and `journalTransactionCount` = their sum. Over a period that equals
  the sum of the per-date `proj_register_day_totals.transaction_count` for the dates it covers, when the period
  is whole days. The projection is untouched. Which figure feeds `reportReceiptNum` stays **S5-11**. Default for
  the source map: `salesCount`. *Falsifier:* a correction is counted as a sale, or the projection's count
  changes.

### 6.11 Machine-only configuration (added by amendment 2026-10-31, D-722)

- **AC-Z.54 (T) No route for the drawer settings (THREAT-MODEL TM-F11).** `requireDrawerSession` and the
  standard float (`standardFloatMinor`, AC-Z.20 amendment) are set only by the till's boot configuration. The
  route-table test asserts that no till route reads or writes either, and no request or response DTO in
  `apps/till/shared/api.ts` has a field for either. The drawer-state read returns open/closed only. *Falsifier:*
  any route, IPC handler or UI control that changes or returns either setting.
  > **Amendment 2026-10-31 (D-769, P-12).** The till's drawer-state route (`GET /api/drawer`) returns **`{ open }`
  > only**: no float, opener or sequence. *Added falsifier:* its response carries any other key.

~~**34 numbered ACs (AC-Z.20…AC-Z.53), two of them in two variants (AC-Z.46, AC-Z.47).**~~
**35 numbered ACs (AC-Z.20…AC-Z.54), two of them in two variants (AC-Z.46, AC-Z.47)** (amended 2026-10-31, D-722).

---

## 7. Dependencies and integration risks

| Dependency | What it gates | State |
|---|---|---|
| U-A3 `OperatorContext` | every in-process AC | merged |
| U-A2c per-register throttle (D-499 (h)) | any till sign-in, so AC-Z.48…50 | in build |
| U-A7 till PIN pad | AC-Z.48…50 | planned |
| S-1 route answer (Q-S1-A) | AC-Z.48…51 (51 added by amendment, D-721) | ~~not yet asked~~ asked 2026-10-31 as **7-A** (ask id 25), recommended A; unanswered |
| S-1 grant answer (Q-S1-B), and U-A4 if GB | AC-Z.47 choice; routes | ~~not yet asked~~ asked 2026-10-31 as **7-B** (ask id 24), recommended A; unanswered |
| U-A6 admin sign-in | ~~AC-Z.51~~ AC-Z.51's manager sign-in semantics only (amended, D-721) | planned |
| U-A7b till sign-in (bearer) | AC-Z.51 (amended, D-721) and every route | planned |
| Item 6 SPEC fix (H-3) | AC-Z.46 V1 → V2 | landed (`spec/open-tabs` @ `1b81d24`); V2 proposal stands; the choice is logged at item 6's PLAN/build |
| A till way to open the drawer (AC-Z.48 open step) | `requireDrawerSession` default on (AC-Z.31, D-670) | blocked with AC-Z.48 |
| Lane saft: `basics` rows + `mapping-defaults` | AC-Z.44, merge dependency | coordinate via driver |
| CI billing (D-224) | everything stays PG17-unproven | open (human, S-3) |

**Integration risks, named:**
1. **Checkout seam** (AC-Z.31, AC-Z.46). Item 7 changes `src/checkout`'s finalise path, a lane `checkout` module,
   and the till API's error-code set: a **contract-level change** (D-670). It needs one new `CheckoutError` code,
   a drawer-state read and the `requireDrawerSession` setting, **off** until the till can open a drawer.
   Merging it on would refuse every cash sale on the shipped till. Tech-lead writes the integration note at PLAN.
2. **Event-type migration collision.** Item 6 also replaces the event-type CHECK. Whichever lands second rebases
   onto the other's list (R-2). They are never merged in one migration across lanes.
3. **Period boundary.** `nr` is per CVR across registers (§7.6), and allocation happens inside the finaliser's
   READ COMMITTED transaction. A Z's REPEATABLE READ snapshot could miss an allocated but uncommitted `nr` on the
   same register. Spike R-1 settles it before PLAN.
4. **Replay ordering** of unsigned events relative to transactions is by `occurred_at` (STREAM pass). The period
   is bounded by `nr` in the payload, never by event order, so this is safe by construction. R-2 proves it.
5. **Item 16 coupling.** The payload is the only source of `eventReport` (R-B). A payload v1 field missing at
   GA costs a v2. AC-Z.45 is the guard.

---

## 8. SAF-T `eventReport` — how each mandatory element is produced, or the named gap

Mandatory children of `eventReport` per `SAF-T.xsd:359-835` (vendored v1.0.4, re-read 2026-10-31). The item-16
writer turns the payload into XML. Item 7 only guarantees the data. Gap codes are this SPEC's labels; lane saft
assigns the export's own gap codes.

| XSD element (mandatory) | Source in payload v1 | Gap |
|---|---|---|
| `reportID` | Z: `zNumber`; X: `periodZNumber`-`xNumber` (format is item 16's) | — |
| `reportType` | event type → `Z report` / `X report` (the XSD enumeration) | — |
| `companyIdent`, `companyName` | master data (`0006`), not the payload | — |
| `reportDate`, `reportTime` | event `occurred_at` in Europe/Copenhagen (R-C) | — |
| `registerID` | `cashRegisterId` → register master data | — |
| `reportTotalCashSales/totalCashSaleAmnt` | `totals.sales.inclMinor` (gross or net: S5-12) | — |
| `reportArtGroups` (≥ 1 `reportArtGroup`) | `artGroups[]` | **G-Z5** lines with no `artGroupID`; **G-Z7** an empty period |
| `reportPayments` (≥ 1) | `tenders[]` | G-Z7 |
| `reportEmpPayments` (≥ 1) | `empPayments[]` | G-Z7 |
| `reportCashSalesVat` (≥ 1) | `vatRates[]` (`vatCode` pointer, never a code; *corrected 2026-11-01, D-858: `vatCode` is optional, see below*) | G-Z7 |
| `reportOpeningChangeFloat` | `openingFloatMinor` | **G-Z8** a period with no session (`null`) |
| `reportReceiptNum` | `totals.sales.count` (S5-11) | — |
| `reportOpenCashBoxNum` | `openCashBoxCount` | **G-Z6** session opens, not physical openings (S5-38) |
| `reportReceiptCopyNum/Amnt` | — | **G-Z4** reprints exist (`CheckoutService.receipt`, till route) but are **not journalled**, so 0 cannot be asserted (D-634) |
| `reportReceiptProformaNum/Amnt` | `zeroByAbsence` (no pro-forma feature) | — |
| `reportReturnNum/Amnt` | `totals.returns` | — |
| `reportDiscountNum/Amnt` | `zeroByAbsence` (no discount concept, AUTH-DESIGN §4.1 reserved) | — |
| `reportVoidTransNum/Amnt` | `voided[]` (S5-13) | — |
| `reportCorrLines` (≥ 1) | — | **G-Z1** line changes and removals before finalisation are not journalled (D-406); item 6 adds them |
| `reportPriceInquiries` (≥ 1) | — | **G-Z2** price look-ups (13022) are not journalled; no feature |
| `reportOtherCorrs` (≥ 1) | — | **G-Z3** no such concept |
| `reportReceiptDeliveryNum/Amnt` | `zeroByAbsence` | — |
| `reportTrainingNum/Amnt` | `training[]` | — |
| `reportGrandTotalSales/Return/SalesNet` | `grandTotals` (S5-36) | — |

**Amendment 2026-11-01 (D-858): the mandatory children of each container, and `vatCode`.** The table above names
containers. Their mandatory children, re-read in the vendored XSD v1.0.4 (`SAF-T.xsd:359-835`), are listed here
with the payload v1 field each one would come from. **Where the choice of figure (gross or net, incl. or excl. VAT,
line count or quantity) is a reading, it is marked item 16's**: the item-16 writer picks it, with the advisor list
(S5-12), and item 7 decides nothing here. `accID`/`accDesc` are optional everywhere and out of scope (§4.2).

| XSD element (mandatory child) | Container | Candidate source in payload v1 | Whose choice |
|---|---|---|---|
| `totalCashSaleAmnt` | `reportTotalCashSales` | `totals[].sales.inclMinor` (already in the row above) | item 16's (gross or net, S5-12) |
| `artGroupID` | `reportArtGroup` | `artGroups[].artGroupId` (`null` bucket = **G-Z5**) | pointer, as the column stores it |
| `artGroupNum` (`Amount6decimals`) | `reportArtGroup` | ~~`artGroups[].lineCount` holds a **line count**; the XSD type suggests a quantity~~ *(updated 2026-11-01, D-913)* payload v1 stores `lineCount`, `quantity` and `saleCount` (D-873); default `saleCount` (v1.5.3 §5.5 p. 62: "Number of cash sales in article group.") | item 16's; on the advisor list (§10.1) |
| `artGroupAmnt` | `reportArtGroup` | `artGroups[].netInclMinor` | item 16's (incl. or excl.) |
| `paymentType` | `reportPayment` | `tenders[].paymentType` (a `basics` pointer, never a 12xxx code) | — |
| `paymentNum` | `reportPayment` | `tenders[].net.count` (or `sales.count`) | item 16's |
| `paymentAmnt` | `reportPayment` | `tenders[].net.amountMinor` (or `sales.amountMinor`) | item 16's |
| `empID` | `reportEmpPayment` | `empPayments[].empId` | — |
| `paymentType` | `reportEmpPayment` | `empPayments[].paymentType` | — |
| `paymentNum` | `reportEmpPayment` | `empPayments[].count` | — |
| `paymentAmnt` | `reportEmpPayment` | `empPayments[].netAmountMinor` | item 16's (net is what is stored) |
| `vatPerc` (`Decimal8`) | `reportCashSaleVat` | `vatRates[].rateBasisPoints` ÷ 100 (formatting is item 16's) | — |
| `cashSaleAmnt` | `reportCashSaleVat` | `vatRates[].net.exclMinor` (or incl., from the sales/returns figures) | item 16's |
| `vatAmnt` | `reportCashSaleVat` | `vatRates[].net.vatMinor` | item 16's (net or sales) |

`reportPayment` has **no** `empID`; only `reportEmpPayment` does. **`vatCode` is not mandatory**: in the XSD it is
`minOccurs="0"`, type `String20`. Writing it as a pointer is **our choice of source field**: `vatRates[].vatCode`
copies the line rule's pointer to a `vatCodeDetail` row (`src/reports/z-report.ts:95`). Item 16 may omit it or
emit that pointer, but never a `standardVatCode`.

Also named:
- **G-Z7.** Several mandatory containers require ≥ 1 child. An empty period, or a period without a seller,
  tender or art group, has nothing to put in them. Item 16 decides whether a zero row is lawful. It goes with
  the advisor list.
- **G-Z9.** The XSD has **no** element for counted cash or the variance. They live in `drawer.closed`'s payload
  (and its `eventText`, item 16's choice). Whether that is enough is S5-34.
- **G-Z10.** The drawer events' `predefinedBasicID`. **U10 is closed** (`tools/authority/README.md` §Correction 5:
  `13005` Open cash drawer, `13006` Close cash drawer). Whether a **session** open/close is the authority's
  "open/close cash drawer" event (a drawer kick) is a mapping reading. Default `13999` on two distinct rows, lane
  saft assigns (D-630).
- **F-7** (event `empID`) is **closed** for every new event by the common attribution rule.

---

## 9. Definition of Ready — the spikes research must run first

- **R-1 Period since the last Z, over the journal and projections, under concurrency.** Prove AC-Z.34/35/41 on
  PGlite and (once CI is back) PG17. Two Zs partition the register's rows. A finalisation racing `generateZ` and a
  racing double `openDrawer` (AC-Z.21) behave as specified. Settle how the Z serialises against the same
  register's finalisations (candidates: take the company's counter row lock `FOR UPDATE` inside the Z's write
  transaction, which gives READ COMMITTED like §7.6; or an in-process per-register mutex in the till service,
  which is enough for single-register offline but not for a server). Also settle whether the period's figures
  come from a new transaction-set variant of the core's queries (`nr` range) and how the J-51 projection
  cross-check applies, since the projections are per date, not per period.
- **R-2 Replay of the report and drawer events.** Write all four types in a fixture day, replay into a fresh
  store, and prove AC-Z.42 (state, numbering and recomputed figures identical). Confirm replay needs no change
  beyond knowing the two new types materialise nothing.
- **R-3 Expected cash against the existing fixture data.** Run AC-Z.25's formula over the checkout fixtures
  (U-K2…U-K6 tests), including D-424's rounding-only sale, a correction refunded in cash, and a card sale refunded
  in cash. Confirm `CASH` is the only drawer-cash pointer in use, and whether any cash refund can be a non-multiple
  of 50 øre. If one can, the closer can never reach variance 0 on it. Report it, and PLAN decides (round the
  refund, or accept a structural variance with a stated reason).

- **R-4 Open orders from the journal under item 4.** Implement the AC-Z.46 read `(db, companyId,
  cashRegisterId)` over item 4's events, and prove what happens after a till restart drops the in-memory order
  (D-411): no ghost order may block a Z. Pick the interim (startup sweep vs. exclusion) and keep the signature
  identical to item 6's `listOpenOrders` (S-T1, `research/open-tabs` @ `83e4d47`), so item 6 replaces only the
  body.
  > **Amendment 2026-10-31 (D-723).** R-4 reported (`research/day-end` @ `0249f70`, D-652). The interim is
  > neither candidate: the read counts only the register's latest started unfinished order, with no sweep. "No
  > ghost order may block a Z" is replaced by the two stated residuals in AC-Z.46's amendment (an orphan after a
  > service-instance restart until the next order's first line, tests only; an all-lines-removed order until the
  > closer clears it, production).

### 9.1 Definition of Ready, asserted item by item (product-manager; tech-lead verifies at assignment)

| Item | Asserted | Evidence |
|---|---|---|
| Traces to an objective and a named KR, with an instrument | **yes** | O2 / KR2.2 (primary), KR2.1, KR2.3; PROJECT §7.3. Instrument §2.1 |
| Discovery verdict validated | **yes** | VALIDATED, NARROWED (D-600), reviewed PASS |
| Value retired or accepted in writing | **accepted** | Legal core accepted (D-600). Count assumed (A2, low). Export frozen (A3) |
| Usability retired or accepted | **accepted, open** | DISCOVERY §5.2 test not run (S-3). D-388 smoke in AC-Z.48 |
| Feasibility retired or accepted | **partly retired** | Core merged; R-1…R-4 before PLAN |
| Viability retired or accepted | **accepted on defaults** | S5-* defaults (§10.1), Z provisional, GA gate. Business model unretired, accepted (M1 has no revenue line) |
| ACs testable | **yes** | ~~34~~ 35 ACs (AC-Z.54 added 2026-10-31, D-722), each with a falsifier; [B] marks what cannot be built yet |
| Out of scope stated | **yes** | §4.2 |
| Integration risks named | **yes** | §7 |
| S-1 questions routed | **routed, not answered** | §10.2, owner security-architect. Routes and UI wait; the in-process build does not. **Amended 2026-10-31 (D-724):** prepared and sent as 7-B and 7-A, unanswered |

**Ready for `/entelechy:research`: yes.** Ready for `/entelechy:plan` once R-1…R-4 report and security-architect
has prepared Q-S1-A and Q-S1-B. The in-process units (AC-Z.20…47, 52, 53, and 54, added 2026-10-31, D-734) do not wait for the answers. AC-Z.31 merges with
`requireDrawerSession` off until AC-Z.48's open step is on `main` (D-670).

---

## 10. Open questions

### 10.1 Advisor (S-5) — built to the default, the Z stays `provisional`

| # | Question | Default built to | ACs |
|---|---|---|---|
| S5-34 | Must a cash count and its difference be `11007`/`11008` cash **transactions**, signed and numbered? | Journal **events** `drawer.opened`/`drawer.closed` (D-604) | AC-Z.20, 28, 43 |
| S5-35 | § 64 nr. 14 b "vekselkasse": must float and count be **recorded by denomination**? | Breakdown **offered**, stored when entered, total-only accepted | AC-Z.23 |
| S5-36 | What must a Z reset? Are grand totals since installation or fiscal year? | Nothing resets; grand totals since the register's first transaction | AC-Z.38 |
| S5-37 | Is a Z mandatory every trading day? May one Z cover several dates? May the count happen next morning? | No forced Z; the next Z covers everything since the last and lists its dates; a count may close the session any time before the next float | AC-Z.34 |
| S5-38 | `reportOpenCashBoxNum` with no drawer hardware? | Count of `drawer.opened` (session opens) | AC-Z.37, G-Z6 |
| S5-32 | What does a Z say about open orders? Which day does a straddling order belong to? Are tender legs taken against a still-open order takings of that period? | V1 refuse (item 4 model); V2 refuse only an active order with lines, list parked ones and roll forward; finalisation day (D-619); taken legs shown separately on a listing Z and counted in the drawer expectation, not as takings | AC-Z.46 |
| S5-11…14 | What the Z counts and over which period (inherited) | D-314 shape; since last Z (D-603) | AC-Z.34, 53 |
| S5-15/16 | Bookkeeper export and voucher (inherited) | unchanged | AC-Z.51 |
| *(added 2026-11-01, D-913)* `artGroupNum` | Confirm that SAF-T `artGroupNum` is the **number of cash sales** in the article group, not a quantity, despite its `Amount6decimals` type (pinned technical description v1.5.3 §5.5 p. 62; XSD v1.0.4) | `saleCount` (D-873); `lineCount` and `quantity` also stored, so a different answer needs no payload change | AC-Z.37, §8 |

New for the advisor list, from this SPEC: **G-Z4** (must a reprint be journalled and marked as a copy, and
counted on the Z?) and **G-Z7** (may a mandatory `eventReport` container carry a zero row?). They are listed with
S5-38 rather than given new numbers. The advisor-question owner numbers them.

### 10.2 Security (S-1) — owner: **security-architect**, each one separate yes/no in ESCALATION §4 format

- **Q-S1-A, routes.** Do the till's drawer open/close, X and Z routes fall inside D-421's S-1-A grant ("the
  checkout service's sale actions" on 127.0.0.1)? They are new journal-writing routes, so treat this as **likely a
  new S-1** and prepare the yes/no before PLAN, unless the text of D-421 covers them.
- **Q-S1-B, permission model.** Does a non-zero-variance close or a Z need a manager `AuthorityGrant` (GA vs GB,
  AC-Z.47)? Recommendation: **GA, no grant** (D-605). Against it: PROJECT §2 gives "close the day, count the
  drawer" to the shift lead/manager.
- **Check C (not necessarily a human question).** Confirm that AC-Z.51's download sits inside U-A6's envelope
  (D-608). If it does not, it becomes a third separate S-1.

> **Amendment 2026-10-31 (D-724).** Both questions were prepared by the security-architect
> (`.planning/day-end-reporting/S1-ASKS.md` on `security/s1-asks-items-6-7`) and sent to the human on 2026-10-31
> ~18:52Z (19:52 CET), 7-B first (previously given here as about 20:05Z, corrected by D-732; the record is `.planning/RUN.md` lines 34–37 ("Waiting on the human" table; merged by docs-5, merge-queue row 37)). Check C was answered without a third message: the download does **not** sit inside U-A6's
> envelope, and it moved into 7-A (D-668, D-721).
>
> | Ask | Ask id (Telegram) | SPEC name | Sent | Recommended | Status | ACs that wait |
> |---|---|---|---|---|---|---|
> | **7-B** | 24 | Q-S1-B, grant | 2026-10-31 ~18:52Z (19:52 CET) | **A**: no grant, plus the two detection records (D-667) | asked, unanswered | AC-Z.47 (GA/GB stay variants) |
> | **7-A** | 25 | Q-S1-A, routes + download | 2026-10-31 ~18:52Z (19:52 CET) | **A**: drawer, X and Z routes and the manager download on the till server (D-668) | asked, unanswered | AC-Z.48…51, AC-Z.54's route half |
> | Check C | — | — | answered by the team | download on the till server, inside 7-A | closed (D-668) | — |
>
> Item 6's 6-A (id 26) and 6-B (id 27) went in the same batch, after these. The S-5 questions in §10.1 (S5-34…S5-38, S5-32,
> S5-11…S5-16) are unchanged and still open.
>
> **Re-check at PLAN (added 2026-10-31, D-735).** The amendment pass changed what these say, so the AC map must be
> re-checked against them before the item-7 PLAN freezes: §2.1's two reported figures (D-719, D-720), AC-Z.20
> (D-720), AC-Z.24 (D-719), AC-Z.28 (D-719), AC-Z.31 (D-722), AC-Z.37 (D-719, D-720), AC-Z.39 (D-719), AC-Z.46 read
> (D-723), AC-Z.46-V2 formula (D-731) and its new falsifiers (4) and (5), AC-Z.51 (D-721), and AC-Z.54 (new,
> D-722). AC-Z.33's open point (D-735) is settled at the same time.
>
> **Re-check at PLAN, updated 2026-10-31 (D-769).** The PLAN's §2.1 (~~`19f7938`~~ `26c52f9`, D-792) records the first list as done, and
> AC-Z.33's point is settled by D-764. The second pass (P-1…P-12) changed these, which the PLAN's AC map must match
> when its scoped re-check lands: §2.1 (D-763, D-764), §5.1 (D-768), AC-Z.20 (D-760, D-761, D-766), AC-Z.24 (D-760),
> AC-Z.28 (D-760, D-761), AC-Z.31 (D-762), AC-Z.33 (D-764), AC-Z.34 (D-767), AC-Z.36 (D-767), AC-Z.37 (D-761),
> AC-Z.46-V2 (D-765), AC-Z.50 (D-769) and AC-Z.54 (D-769). *Review fixes (D-759, D-791, D-792):* §2.1's leg
> beside-figure, AC-Z.24's residual and falsifiers, AC-Z.33's last sentence, and AC-Z.37's `openingFloatMinor` /
> `openCashBoxCount` / `drawerSessions[]`.
> *Third pass (D-810…D-812):* AC-Z.51 (register from the till, 400 on a request register, read-only date selector,
> new falsifiers) and US-4.
> *Pass R (D-857…D-860, wording only):* AC-Z.20, AC-Z.24 and AC-Z.27 (signatures), AC-Z.45 (partial), §8 (container
> children, `vatCode` optional), and AC-Z.33 / AC-Z.46-V2 (`legEventId` matching).
> *Pass S (D-912…D-914, wording only):* AC-Z.24 (attempts not journalled until the confirm, `count-required`
> after a restart), AC-Z.25 (expected cash can be negative, signed), §5.1 (two strings), §8 and §10.1
> (`artGroupNum`), US-2 (open orders block the Z, never the drawer close).

### 10.3 The human (S-3)
- DISCOVERY §5.1's closing-time test in 2 cafés, bundled with KR3.1/KR3.2. Run on a **disposable** dataset (§2.1).
- KR2.3's revisor review of a scripted day's receipts, Z and bookkeeper string.
- Real staff data and any real café journal stay S-3 (D-196/D-462).

---

## 11. Decisions logged by this SPEC (D-625…D-634)

D-625 unexplained variance = reason `UNKNOWN` · D-626 closed reason list, no free text · D-627 no cash without a
drawer; no Z over an open drawer; cash outside sessions reported · D-628 sessions and periods bounded by `nr`;
expected-cash formula · D-629 grand totals carried forward plus cross-check; Z numbers contiguous · D-630 drawer
events map to `13999` by default, U10 closed, saft assigns · D-631 Z vs open orders: V1 default, V2 specified ·
D-632 grant: GA in-process with a GB seam; routes wait · D-633 payload v1 content additions (sellers, empPayments,
artGroups, drawer sessions, opening float, VAT reconciliation, open orders) · D-634 receipt copies are a named
gap, not built here. Review fix pass: D-670 AC-Z.31 is a contract-level change behind `requireDrawerSession`,
off until the till can open a drawer · D-671 every count attempt journalled · D-672 V2 expected cash across
sessions by leg snapshots · D-673 V2 refuses only an active order with lines; the Z never parks.

**Amendment pass, 2026-10-31:** D-719 `drawer.closed.xReportsInSession[]` and the blind-count residual (TM-F8) ·
D-720 standard float in till boot configuration, `standardFloatMinor` / `floatDeviationMinor`, flagged on X and Z
(TM-F9) · D-721 AC-Z.51 moved to the till server, manager role, pending 7-A (TM-F10) · D-722 AC-Z.54, drawer
settings are machine-only (TM-F11) · D-723 R-4 / AC-Z.46 rewritten to research's D-652 rule and its two residuals ·
D-724 S-1 status tables for both items.
**Review fixes, 2026-10-31:** D-731 V2 expected cash counts each cash leg once, through the banked subset C\*
(supersedes D-672's carried-in term) · D-732 ask ids 24–27 and the ~18:52Z (19:52 CET) send time, recorded in RUN.md · D-734
nits (the §6.9 heading, AC-Z.54 in the in-process list).
**Re-review fixes, 2026-10-31:** send time corrected to ~18:52Z (19:52 CET) · D-731's wording on outside-session
legs · D-735 the AC-Z.33 double-report open point and the "Re-check at PLAN" list.
**Second amendment pass, 2026-10-31 (item-7 PLAN P-1…P-12):** D-760 count attempts carry `expectedMinor`,
`throughNr`, `submittedBy`; `count-stale` and its exit; leg entries carry `saleEventId`; attempts held by the drawer
service (P-1, P-11) · D-761 `sessionSeq`/`periodZNumber`, X `drawerSessionId`, `xReportsInSession` by `xNumber`
(P-2) · D-762 AC-Z.31 test scope, the gate after the replay path (P-3) · D-763 "in-process tests only, never since
installation" (P-4) · D-764 held-leg exclusion from `cashOutsideSessionsMinor`, closes D-735 (P-5) · D-765 D-731's
terms under V1 and V2 (P-6) · D-766 standard float on the drawer service's deps (P-7) · D-767 no projection
cross-check for `nr` periods; empty-period Z (P-8, P-9) · D-768 six refusal strings (P-10) · D-769 `GET
/api/drawer` returns `{ open }`; confirmed-close figures readable, pending SA (P-12); re-check list.
**Pass S, 2026-11-01 (wording only):** D-912 negative expected cash carried signed; attempts held in memory, a
restart means `count-required`; two §5.1 strings · D-913 `artGroupNum` on the advisor list, default `saleCount`;
closes D-860's three open questions · D-914 open orders block the Z, never the drawer close (US-2 note; UI ordering
open).
**Pass R, 2026-11-01 (wording only):** D-857 `DrawerService` signatures follow CONTRACT §7.17 (no `db`) · D-858 §8
lists each container's mandatory children with a candidate source, item 16's choices marked; `vatCode` is
optional · D-859 AC-Z.45 is partial until docs-10 adds the CONTRACT table · D-860 R-4 cross-references checked (no
slip in the SPEC), R-5 C\* and AC-Z.33 matched by `legEventId`, open questions listed.
**Third amendment pass, 2026-10-31 (route confirmation row 15):** D-810 AC-Z.51's register comes from the till,
400 if a request names one; the date or range is a read-only selector · D-811 US-4 wording and the re-check list ·
D-812 "selects stored Zs" against the existing per-date file (adopted by the security-architect at `115c03b`).

> **Amended 2026-12-19 (D-1290), AC-Z.46 read.** Since item 6's U-T2/U-T3a the read is the full open-orders projection.
> D-723's residual (1) is replaced: an order orphaned by a restart stays open beside later orders, not just until the next
> order's first line. Residual (2) stands: an order whose lines were all removed still counts, and still refuses the Z,
> until it is cleared; its value is now 0, because values are as edited. Under V1 an
> orphan refuses every later Z on that register, which today's in-memory till DB cannot reach; BACKLOG `B-orphan-z` must land before a stored till DB.

> **Amended 2026-12-20 (D-1425), AC-Z.46.** V2 is built (item 6, U-T12) and V1 is retired with its code `open-order`. A Z refuses only an
> un-parked order with lines. D-723's residual (2), as kept by D-1290, is gone: an order whose lines were all removed no longer refuses the Z.
