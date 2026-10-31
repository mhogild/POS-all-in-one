# SPEC: item 6, an order that is not paid in one go (open orders, park/resume, split bills)

**Lane:** none yet (build waits, D-591) · **Author:** product-manager, 2026-10-31 · **Branch:** `spec/open-tabs`
(from `discovery/open-tabs` @ `ec9f961`) · **Decision IDs:** D-610…D-619 (§8, full text in `.planning/DECISIONS.md`)
**Inputs:** `DISCOVERY.md` (verdict **PIVOTED**) and `HANDOFF.md` in this folder; `.planning/checkout/SPEC.md`;
checkout SUMMARY §6 (`docs/checkout-checkpoint`); CONTRACT v1.21.0 §4, §7.8, §7.12, §7.15; AUTH-DESIGN §3–§5;
SAFT-SUFFICIENCY §2 rows 14, 15, 28, 29 (and `ctLine` row 15, `empID`); PROJECT §5 C3/C7, §7 criterion 1;
STRATEGY §4–§5, §8; DECISIONS D-402…D-412, D-422, D-499, D-585…D-594.
**Next:** `/entelechy:research` (tech-lead): event shapes, the C3 rebuild spike, per-part ids, multi-leg rounding.
**Status:** asserted under ESCALATION §2. No approval gate; a reviewer checks it before research relies on it.

This SPEC is **one opportunity**: the counter moment *"an order that isn't paid in one go"*. It is **not**
table-service tabs. ROADMAP's row 6 wording ("open tabs") is kept as the item's name only.

---

## 1. Discovery verdict and the four risks

Discovery returned **PIVOTED** (D-585): option C, with split by item as the cut-line (D-593). This SPEC does
not reopen that.

| Risk | Status at spec | Evidence, or the written assumption |
|---|---|---|
| **Value** | **Accepted, not retired** (D-585, D-610) | No user evidence either way. No participant has used our till, the prototype excluded tabs, and no owner has been asked. Accepted because PROJECT §7 criterion 1 is signed, and because today's only way to split or park is clear-and-re-ring. That leaves `sale.discontinued` trails that look like skimming (DISCOVERY §2.3, grade C from A-grade mechanics). Cheapest test: three tally columns on KR1.1's stopwatch observation (DISCOVERY §4.1). It is the human's (S-3). |
| **Usability** | **Open** (owner: product-designer) | Untested. The four riskiest questions are in DISCOVERY §4.2. The cheapest test is a 15-minute task block appended to the SESSION-KIT round (S-3, the human's). Item 4's rules carry over unchanged: D-a10 (no confirm modal), D-a11 (no preselected tender), D-a12 (locked state) and FINDINGS must-fixes 1–2. |
| **Feasibility** | **Partly retired** (owner: tech-lead) | Retired: N payments on one sale (§7.8), one independent `finaliseSale` per part, per-payment `empId`, `attributionFrom` (U-A3). Open: open orders as a journal projection (C3, spike at research), per-part ids under D-412, multi-leg tender durability (§3, D-611). Blocked: U-A4/U-A5 not on `main`, U-A7 PIN pad, §2.2 per-register throttle (D-499). |
| **Viability** | **Compliance open on stated defaults. Business model unretired.** | S5-28…S5-33 have interim defaults (§6), and this SPEC builds to them. No revenue or cost line exists, because STRATEGY §2 cut revenue. It is hygiene for cafés and a park feature for retail, and it is stated as an **unretired risk**. PII is avoided by fixed labels (D-588). Authority is S-1 and pending (D-592). This SPEC is written to the recommendation and marks the alternative (AC-26). PCI is unchanged: same `PaymentPort`, no card data. |

**The three assumptions this SPEC is built on** (from DISCOVERY §7, unchanged):

1. **A1, value:** counter cafés and small shops hit S1–S3 often enough that clear-and-re-ring costs them speed,
   accuracy and a clean journal. Grade C, unmeasured, and the most likely to be false. If it fails, the shrink
   rule cuts split by item (§4, tag **[C]**).
2. **A2, scope:** PROJECT §7 criterion 1 stays the exit criterion as signed. If the founder re-opens it, option A
   (defer) becomes live.
3. **A3, compliance shape:** open orders can become a journal projection without a statute reading that blocks it.
   That means journalling line changes, removals, park, resume and tender legs as our own event types, with
   S-5 answers arriving later in the "journal more" direction. If wrong, it costs a migration.

## 2. Outcome and the KR instrument

- **Moves (borrowed, weak evidence, said plainly, D-586):** **KR1.2** (≤ 5 % of scripted orders with a
  discrepancy; **zero** parts with a wrong amount or tender) and **KR1.1** (time ratio ours ÷ own till, ≤ 1.0
  in round 1) on three new SESSION-KIT orders. **S1:** three guests pay separately by item. **S2:** two guests
  split evenly, one cash and one card. **S3:** park, serve the next customer, resume. Traces to **O1**,
  secondary **O2**.
- **Binary:** PROJECT §7 criterion 1 passes on the rendered till in a real browser (AC-34, D-388).
- **Proposed, not adopted:** learning **KR3.3**, the share of counter orders paid in parts, parked or paid
  later. After item 6 ships, KR3.3 becomes **readable from the journal** (an `orderId` with more than one
  sale, with any `sale.parked`, or with more than one tender leg). It is readable only where a journal may
  lawfully be read for that purpose (a pilot café's data is S-3).

**The instrument (DoD: named in item 6's SUMMARY, D-616).** The KR instrument is the journal itself (D-409),
plus one named query, the **re-ring signature**:

> For each register and business day, count the `sale.discontinued` events **E**. Count how many E are followed,
> within **120 s** of E's `occurred_at` on the **same `cash_register_id`**, by at least one `sale.finalised`
> transaction whose line multiset over (`artId`, `qnt`) is **contained in** E's order lines. E's order lines
> are reconstructed from `sale.line_added` for E's `orderId`, after any `sale.line_changed` / `sale.line_removed`.
> Report both counts and their ratio. **Predicted: → 0 on split and park orders once item 6 ships.**

- KR1.1 per order: `sale.started.occurred_at` to the **last** part's `finalised_at`, for the same `orderId`.
  The known offset of up to one tap stands (D-409).
- KR1.2 per part: journal lines and tenders per sale, grouped by `orderId`, diffed against the script key.
- **Disposable-dataset rule (D-405, D-409):** session rounds run only on a disposable, non-production database,
  never on a live café journal. Session sales are recorded with `trainingId = false`, so a session on a live
  journal would put fake sales into a statutory record. The dataset is discarded after the round. Only the
  computed numbers are kept, in `.planning/`.
- **Measured when:** a built-till round run by the human (S-3). Until then the status is **"built, unmeasured"**,
  never "met".

## 3. Scope

**In:**
1. **Several open orders per register**, keyed by `orderId`, held server-side (extends D-411). Each order is a
   **projection of journal events** (C3, D-587). Any cache is derived-only and rebuildable.
2. **Journalled line edits:** a quantity or option change, and a line removal, on an open order (partly
   reverses D-406 for open orders; the item-4 single-order path gets the same events).
3. **Park, resume, switch** with a **fixed label** from a per-register preset numeric set, default `1`–`20`.
   Unique among the register's open orders, and the set size caps the number of open orders (D-614). No free text.
4. **Attribution from `OperatorContext`** (AUTH-DESIGN §3). Every new event carries `journal_event.employee_id`
   of the operator who acted. Each payment carries the operator who took it. The finaliser signs (S5-33 default).
5. **Split by item [C]:** partition the open lines into 2–6 parts. A line of quantity *q* may be divided into
   whole-unit quantities, and its option lines follow it. Each part is a **separate signed sale** with its own
   `eventId`/`transId`, `nr`, signature and receipt (D-589, D-613).
6. **Split tender on one sale:** **evenly** 2–6 ways, or **by amount**. One sale, N `payment` rows, one receipt
   listing each payment. **This is the S5-29 interim default, stated as an assumption:** per-payer receipts are
   not required. If the advisor says they are, the even-split flow changes and the core does not (D-589). Every
   approved leg is journalled before the next leg is taken (D-611).
7. **Rounding per D-402**, applied per sale (so per part) and to the closing cash leg only (D-612).
8. **Journal hygiene:** none of park, resume, switch or split writes `sale.discontinued`. The re-ring signature
   query and a removals query make the old pattern detectable (§2, AC-23, AC-24).
9. **Manager grant for removing a line someone else added**, per D-592's recommendation (AC-26), pending S-1.
10. **A read for item 7:** open orders' count and value per register (AC-28). Nothing more toward Z.
11. **Danish UI** on `apps/till`, with the strings in §4.6. Final copy is product-designer's.

**Out (D-590, kept):** floor plan or table plan · **cross-register** orders (an order lives and dies on its
register; per-register chains, D-235) · **merging**, moving or transferring lines between orders · **pro forma**
or printed interim bill (S5-30) · **free-text tab or customer names, so no customer PII** (D-588) · seat-level
splits · tips (`raise`) · discounts · credit or invoice tabs (`invoiceID`, row 14, unscheduled) · per-payer printed
receipts and copy receipts (`receiptCopyNum`, row 28 → item 12) · printing (item 12) · offline (item 13) · the
Z-report's presentation of open orders (item 7) · **reversing a taken tender leg** before finalisation (D-611) ·
**correcting a paid part**, which means `recordCorrection` (D-107: no route until U-A4 merges and the route is
approved) · auto-closing or auto-discontinuing old open orders.

**SAF-T routing:** row 15 `refID` is **not used** for the label (D-614). It stays a GAP and is re-routed to
*unscheduled* at the item-6 checkpoint. Row 29 `receiptProformaNum` stays a GAP and is re-routed at the
checkpoint because there is no pro forma (S5-30). `ctLine/empID` (row 15 of `ctLine`) stays item 5's GAP. Line
attribution lives on the journal events, not on the sale lines.

## 4. User stories and acceptance criteria

**Stories.**
- **Barista, group at the counter:** *"Three of them want to pay separately. I tap their items into three parts and
  take three payments. Nobody waits for me to re-ring anything, and the owner sees three clean sales."*
- **Barista, queue moving:** *"She's waiting for her friend with the card. I park the order on number 4 and serve the
  next customer. When the friend arrives I open 4 and take the payment."*
- **Second staff member resuming:** *"Mette parked number 7 and went on break. I sign in with my PIN, open 7, add the
  two cakes they just asked for, and they pay. The cakes are on me, the payment is on me, and Mette's lines stay hers."*
- **Owner (O2):** *"Splits don't show up as cancelled sales any more. If someone removes a line a colleague rang,
  a manager approved it, and I can see who."*

Each AC is proven by a test (T) or by a real-browser smoke (B, D-388). **[C]** marks the ACs cut under the shrink
rule (§4.7). "Operator" means the employee resolved from the request's `OperatorContext`, never process config.

### 4.1 Open orders, park and resume

- **AC-1 (T) Several per register.** One register holds up to `OPEN_ORDERS_MAX` open orders at once. That is the
  label-set size, default 20. Adding to or changing one order never alters another. One more is refused
  `OPEN_ORDERS_FULL`, and nothing is written. Register B of the same company cannot list, resume or pay register A's
  orders (`ORDER_NOT_ON_REGISTER`).
- **AC-2 (T) Line edits journalled.** `updateLine` writes `sale.line_changed` with the line's full new snapshot.
  `removeLine` writes `sale.line_removed` with the removed line's id and amounts. Each event is its own transaction,
  and memory or projection changes only after the event is in (item 4's rule). Both carry `employee_id` = the
  operator, never NULL. The pre-existing item-4 single-order path writes the same events.
- **AC-3 (T) Park.** "Parkér" on an order with ≥ 1 open line writes `sale.parked { orderId, label }` with
  `employee_id` = the operator. The label defaults to the lowest free one, and one already in use is refused
  `LABEL_IN_USE`. The order appears in "Åbne ordrer" with label, line count, open total, minutes since
  `sale.started`, and the name of the operator who parked it. Parking an order with no lines writes nothing.
- **AC-4 (T) Resume across staff.** Any operator signed in on the same register can resume a parked order. This
  writes `sale.resumed { orderId }` with `employee_id` = the resumer. Lines added afterwards carry the resumer's
  `employee_id`, and earlier lines keep theirs. Two concurrent resumes of one order: one wins, the other is refused
  `ORDER_NOT_PARKED`.
- **AC-5 (T) Switch parks, never discontinues.** "Ny ordre", or picking another open order, while the active order
  has open lines parks the active order with the lowest free label (`sale.parked`). It never writes
  `sale.discontinued`. With no free label, the switch is refused `OPEN_ORDERS_FULL` and the active order stays active.
- **AC-6 (T) Survives a till-server restart: the C3 proof.** Fixture: ≥ 3 open orders on one register, including
  one with a changed quantity, one with a removed line, one parked, one with a paid part [C], and one with a taken
  tender leg. Stop the server process, start a fresh one on the same database, and rebuild the open orders **from
  journal events alone**. The result deep-equals the pre-restart state: lines, snapshots, amounts, labels, part
  status, taken legs, and who added each line. Any cache table is dropped before the rebuild in the test. Operator
  sessions do **not** survive (AUTH-DESIGN §3), and orders do.
- **AC-7 (T) Snapshot across time (C7).** Rename the variant, change its price and change its tax class between a
  line's add and the order's resume and finalisation. The sale carries the add-time snapshot, and the receipt
  re-derives byte-identically (R-10).
- **AC-8 (T) Whole order, as item 4.** Finalising an open order whole, after any number of park and resume cycles,
  yields one sale. Its `started_at` is the order's `sale.started` instant. Its `transDate` and `nr` are the
  finalisation's (S5-32 default). AC-1…AC-13 of item 4 still pass.

### 4.2 Split by item

- **AC-9 (T) [C] Partition.** Every open line is assigned wholly to one of 2–6 parts. A line of quantity *q* may be
  divided into whole-unit quantities summing to *q*, never fractional (option F rejected, D-589). Its option lines
  follow it with the same quantity (D-160). A part with no lines cannot be paid. The partition of **unpaid** parts is
  screen state and is not journalled (D-613).
- **AC-10 (T) [C] Each part is its own sale.** Paying a part finalises one sale with its own `eventId`/`transId`,
  its own `nr`, its own signature in the register's chain, and its own receipt. Σ over all parts of
  `lineAmntIn` = the order's inclusive total, exactly. Each part's ex-VAT and VAT follow §7.11 per line. A divided
  line's parts may differ from the undivided line's ex-VAT by ≤ 1 øre per resulting line. That is stated and tested
  on a 3 × 9,99 kr line split 1 + 1 + 1.
- **AC-11 (T) [C] After a part is paid.** Its lines leave the open order and show under "Betalt" with the sale's
  `nr`, read-only. Any mutator on them is refused `PART_LOCKED`. There is **no** void or correction control (D-107).
  The remaining open lines can be re-partitioned, edited (subject to AC-26), parked, resumed by another operator, or
  paid whole. The order closes when no open line and no taken leg remains, and then leaves "Åbne ordrer".
- **AC-12 (T) [C] Crash-atomic.** Kill the process at each step of a part's payment: before finalise, after
  `finaliseSale` commits, and before the UI is answered. After the rebuild, **every line is on exactly one
  finalised sale or open on the order, never both and never neither.** Retrying the same part replays
  (`replayed: true`, same `nr`), never a second sale. A declined part draws no number and leaves its lines open.
- **AC-13 (T) [C] Purchase start and link (S5-28 default).** Every part's `started_at` is the order's
  `sale.started` instant. Every part is linked to its `orderId` in the journal. Each part's `transDate` is its own
  finalisation day.
- **AC-14 (T) [C] Rounding per part (D-402).** Each part is a sale under D-402: cash payable = roundDown50(part due),
  at most one rounding tender per part sale, and a card part is never rounded. Fixture: 47,25 / 33,10 / 19,95 paid
  cash / card / cash → cash 47,00 + rounding 0,25; card 33,10; cash 19,50 + rounding 0,45.

### 4.3 Even split and split by amount (one sale, several payments)

- **AC-15 (T) Even shares.** "Del ligeligt" into N (2–6) on the open order, or on one part [C]. Shares are computed
  in 50-øre units, distributed as evenly as possible with the larger shares first. The sub-50-øre remainder goes
  on the **closing** (last) leg. Σ shares = due, exactly. Fixtures: 100,00 / 3 → 33,50 · 33,50 · 33,00.
  47,25 / 2 → 23,50 · 23,75. 10,00 / 6 → 2,00 · 2,00 · 1,50 · 1,50 · 1,50 · 1,50.
- **AC-16 (T) By amount.** Staff enter a leg amount ≤ the remaining due. A **non-closing** cash leg must be a
  multiple of 50 øre (`CASH_LEG_NOT_50`), because no smaller coin exists. "Tilbage at betale" shows the remainder
  after each leg.
- **AC-17 (T) Rounding with legs (D-612).** Only the closing leg may be rounded, and only if it is cash: payable =
  roundDown50(remaining), and the forgiven øre become **one** rounding tender on the sale. Card legs and earlier
  legs are never rounded. Σ tenders = header exactly (§7.8). Fixture: 47,25 even ÷ 2 paid card then cash → card
  23,50 + cash 23,50 + rounding 0,25. Paid cash then card → cash 23,50 + card 23,75, no rounding.
- **AC-18 (T) Each approved leg is durable before the next.** An approved leg writes `sale.tender_taken
  { orderId, saleEventId, legId, paymentType, amountMinor }` with `employee_id` = the operator who took it. A
  declined leg writes nothing and draws no number. The closing leg's approval finalises the sale in the same call:
  N `payment` rows, each payment's `empId` = the operator who took that leg, and the transaction's signed `empId` =
  the finaliser (S5-33 default). **One receipt** lists every payment (S5-29 default).
- **AC-19 (T) A taken leg freezes the money side.** While an order or part has a taken leg: its lines cannot be
  changed, removed or re-partitioned (`ORDER_TENDERING`), "Ryd ordre" is refused (`TENDER_TAKEN`), and it **can**
  be parked, resumed by another operator, and survive a restart (AC-6). No control reverses a taken leg in item 6
  (D-611).
- **AC-20 (T) No card data (D-404).** The leg event's payload type has no field able to hold card data, asserted on
  the shape. A manual-card leg needs an explicit "approved" confirmation. No reference field and no text input
  exist on any leg.

### 4.4 Journal hygiene: the skimming pattern made unnecessary and detectable

- **AC-21 (T) No discontinued for a split or a park.** Running S1, S2 and S3 end to end through the service writes
  **zero** `sale.discontinued`. The same holds for park, resume, switch, split by item [C], even split and split by
  amount, each tested alone.
- **AC-22 (T) Discontinued means "not sold".** `sale.discontinued` is written only by "Ryd ordre" on an order with
  open lines and no taken leg. If parts are already paid [C], its payload (v1, unchanged) counts and totals only the
  **remaining open** lines. Clearing under AC-26's condition needs the grant first.
- **AC-23 (T) Re-ring signature query (the DoD instrument).** The query defined in §2 exists as one named,
  versioned artefact (research names the file) and returns per register and day: discontinued count, signature
  count, ratio. Fixture A: S1–S3 rung through item 6 → **0** signatures. Fixture B: the same three orders done the
  item-4 way (ring, clear, re-ring as smaller sales within 120 s) → **3 of 3**. Fixture C: a clear followed by an
  unrelated sale → 0.
- **AC-24 (T) Removals are visible.** A companion query lists, per employee and day, every `sale.line_removed` and
  every quantity-reducing `sale.line_changed`. For each it shows whether the line was added by a different employee
  or in an earlier session, and the linked `authority.approved`, if any. An owner can read "who removed what a
  colleague rang" without SQL knowledge of the payloads (the output columns are named in Danish or plain English;
  research decides).

### 4.5 Authority (S-1 pending, D-592; written to the recommendation)

- **AC-25 (T) No grant for value-preserving actions.** Add, increase, park, resume, switch, split by item [C], even
  split, split by amount, taking a leg and finalising need **no** `AuthorityGrant`.
- **AC-26 (T) Removing what someone else rang.** Reducing or removing a line **not added in the current operator
  session**, and "Ryd ordre" on an order holding such a line, require an `AuthorityGrant` for a new action,
  working name **`order.line_void`** (an extension of AUTH-DESIGN §4.1's enum). It uses the combined request
  (§4.2a shape 1): the manager's tile and PIN arrive in the same request, and the grant never leaves the stack. The
  journal gets `authority.approved` (`employee_id` = manager, `forEventId` = the removal event's id) and the removal
  event (`employee_id` = operator). Without a grant the action is refused `authority-required` and writes nothing.
  Self-approval is allowed and recorded (`selfApproved: true`, §4.4). Lines the operator added in the current
  session need no grant.
  - **Marked alternative:** if the human answers *"gate every reduction"*, AC-26's condition becomes "any line".
    If the human answers *"gate nothing"*, AC-26 is deleted and AC-24 is the only control. **Only AC-26, its UI
    prompt and the enum value change**, and no other AC depends on the answer.
  - **Refinement handed to `security-architect` with the S-1 question (D-615):** sessions end after 60 s idle
    (AUTH-DESIGN §3). Read literally, a barista who idles while a guest digs for money would need a manager to
    remove their own line. The SPEC recommends the predicate *"added by a different employee, or before the order
    was last parked"*. The human answers the S-1 question, and the SPEC builds to whichever predicate they approve.
- **AC-27 (T) Cross-check.** The journal verification tests assert that every removal meeting AC-26's condition has
  an `authority.approved` whose `forEventId` is that removal's event id (the same pattern as U-A4's correction
  check). On a PGlite till this is detection only (O-4 qualifiers apply).

### 4.6 Day boundary, contract and boundary scans

- **AC-28 (T) Day boundary (S5-32 default; item 7 decides presentation).** An order started before a Z or midnight
  and finalised after it carries the finalisation's `transDate` and `nr`. `started_at` stays the original
  `sale.started`. `listOpenOrders(companyId, cashRegisterId)` returns count, Σ open value and Σ taken legs, and
  item 7 consumes it. No open order is ever auto-closed or auto-discontinued. Item 6 builds no Z output.
- **AC-29 (T) Every new event type is complete.** Each type in §5 appears in `EVENT_TYPES` and in the
  `journal_event` CHECK (**one** migration). Each has a strict v1 payload assert (unknown key, missing key or wrong
  type refused) and a non-NULL `saft_event_type`. Each has a `mapping-defaults` entry that **points at its own
  `basics` row** (distinct `basicID`). Its `predefinedBasicID` is **assigned by lane saft, never inferred**: no
  13010/13011 until S5-31 is answered. Replay appends them and materialises nothing from them. `employee_id` is
  required, so these events never add to gap F-7. Any new relation gets a grants block and a `PRIVILEGE_MATRIX`
  entry. CONTRACT takes a minor bump.
- **AC-30 (T) Boundary.** No module under `src/checkout/` or `apps/till/` imports `recordCorrection` or a void path.
  No route exposes `verifyEmployeePin` or sign-in before the §2.2 throttle exists (D-499). The D-107 scan and the
  route-table test cover every new route.

### 4.7 Rendered till (real browser, 1180 × 820 and 1024 × 768)

- **AC-31 (B) Open orders.** "Åbne ordrer" lists parked orders by label. "Parkér" and "Genoptag" work by touch,
  with no confirm modal (D-a10). Targets are ≥ 44 px. The active order's label shows in the header.
- **AC-32 (B) [C] S1.** A 5-line order including a qty-3 line, split by item into three parts, gives three receipts.
  Each paid part shows "Betalt · nr …" and is locked: a tap on its lines changes nothing and shows the locked message.
- **AC-33 (B) S2.** "Del ligeligt" into 2, paid card then cash. No tender is preselected on any leg (D-a11). One
  receipt shows two payments and the rounding tender.
- **AC-34 (B) PROJECT §7 criterion 1, as worded.** Operator A signs in by PIN, takes an order and parks it ("opens a
  tab"). Operator B signs in by PIN on the same register, resumes it and adds a line ("adds to it later from a
  different staff PIN"). B splits the bill **by item** [C] and closes it, all by touch, with no keyboard-and-mouse
  workflow. Under the shrink rule the split is **even**. That reading of "splits the bill" is a stretch, and the
  checkpoint must say so to the founder (D-593). **Blocked on** U-A7, the §2.2 throttle and the S-1 answer
  (D-592). Verified on the rendered artefact, never on a re-read of tests.

**UI strings (Danish; product-designer owns final copy):** "Åbne ordrer" · "Parkér" · "Genoptag" · "Ordre 4" ·
"Del regning" · "Del pr. vare" · "Del ligeligt" · "Del beløb" · "Del 1 af 3" · "Betalt" · "Tilbage at betale" ·
"Ryd ordre" (exists) · "Ny ordre" (exists) · "Kræver leders godkendelse" · "Leder-PIN" · "Der er taget betaling på
ordren, den kan ikke ryddes" · "Alle ordrenumre er i brug".

**Shrink rule (D-593), applied:** if the §4.1 tally triggers it, **AC-9…AC-14 and AC-32 are cut**. The **[C]**
clauses of AC-6, AC-11, AC-15, AC-21, AC-22, AC-25 and AC-34 drop out, and AC-34 runs with the even split. Every
other AC stands. If the tally has not run when build starts, build everything and report value as still unretired.

## 5. New event types (proposed; shapes and count are research's)

All are pre-finalisation events in the §7.15 style: `orderId`-keyed, amounts as minor-unit text, schema v1, one
transaction each, `employee_id` = the acting operator. **SAF-T: each points at a `basics` row. The code is to be
assigned by saft.** No `1xxxx` value is proposed here.

| Working name | Written when | Minimal payload | SAF-T mapping |
|---|---|---|---|
| `sale.line_changed` | quantity or option change on an open line | `orderId`, `orderLineId`, full new line snapshot | points at a `basics` row; code to be assigned by saft |
| `sale.line_removed` | a line is removed | `orderId`, `orderLineId`, removed `lineAmntInMinor`/`lineAmntExMinor` | points at a `basics` row; code to be assigned by saft |
| `sale.parked` | park or switch-away | `orderId`, `label` | points at a `basics` row; code to be assigned by saft (S5-31: not inferred as suspend) |
| `sale.resumed` | resume | `orderId` | points at a `basics` row; code to be assigned by saft (S5-31: not inferred as resume) |
| `sale.part_declared` **[C]** | immediately before a part's `finaliseSale` | `orderId`, the part's `saleEventId`, `orderLineId`s and quantities | points at a `basics` row; code to be assigned by saft |
| `sale.tender_taken` | an approved leg that does not close the sale | `orderId`, `saleEventId`, `legId`, `paymentType` pointer, `amountMinor` | points at a `basics` row; code to be assigned by saft |

Reused, not new: `authority.approved`, with new action `order.line_void` (AUTH-DESIGN §5). That makes 14 → 20 types
if none are merged. Research may merge them (for example, one `sale.order_changed` with a discriminator) if the C3
spike and the SAF-T `eventType` mapping stay unambiguous. The rebuild rule for `sale.part_declared` is the AC-12
invariant: a declared part's lines are settled **iff** a `journal_transaction` with that `saleEventId` exists.
Research may choose another mechanism that meets AC-12.

## 6. Open questions

**For the human (stop items; independent work continues):**
- **S-1 (D-592):** which open-order actions need a manager grant. `security-architect` prepares one yes/no
  **before PLAN freezes**, including the D-615 predicate refinement. No route that removes or clears another
  employee's line ships before the answer (AC-26).
- **S-3:** the value tally (three columns plus one KR3.2 question) and the 15-minute usability block (S1, S2, S3,
  "a colleague resumes order 3") are the **human's** rounds (DISCOVERY §4.1–§4.2). They run on a disposable dataset
  (§2). Recruiting is S-3.
- **S-5, for the Danish advisor, each with the default this SPEC builds to:**

| # | Question | Interim default (built to) | ACs that move if it is wrong |
|---|---|---|---|
| S5-28 | A split part's purchase start; must parts be linked? | The order's `sale.started` instant; linked by `orderId` | AC-13 |
| S5-29 | Even split as one sale with one receipt, or a receipt per payer? | One sale, N payments, one receipt | AC-15, AC-18, AC-33 |
| S5-30 | Is an on-screen or printed interim bill a pro forma? | No pro forma; on-screen open total only, nothing printed | none (out of scope) |
| S5-31 | Are park and resume § 64 nr. 1 actions; which codes? | Journalled as our own types; code not inferred | AC-29 mapping only |
| S5-32 | Open orders at Z; the day of a straddling order | Belongs to the finalisation day; Z presentation is item 7's | AC-28 |
| S5-33 | Seller of a multi-operator order | Finaliser signs; payment = taker; line = adder | AC-4, AC-18 |
| inherited Q2 | Cash rounding (symmetric?) | D-402 down-only, closing cash leg only (D-612) | AC-14, AC-17 |
| inherited Q4 | Do line edits count as actions? | Journalled (this SPEC goes the "more" direction) | none |

**Decided by the team (§8):** D-610…D-619.

## 7. Definition of Ready, for the research phase (asserted item by item; tech-lead verifies)

1. **Objective and KR, with a named instrument:** O1 (secondary O2) → KR1.1/KR1.2 on S1–S3, the §7 criterion 1
   gate, and the re-ring signature query (§2, AC-23). The trace is borrowed and weak, and it is said so. ✔
2. **Discovery verdict:** PIVOTED, the re-framed opportunity proceeds (D-585). **Value is accepted, not retired.** ✔
3. **Four risks:** value accepted (D-585, D-610). Usability open, with the test named and owned by product-designer
   and the human. Feasibility partly retired, with the remaining work named as research questions. Viability: S-5
   defaults stated (§6), business model **unretired and said so**, PII avoided (D-588), authority S-1 pending with
   the SPEC built to the recommendation (AC-26). ✔ as *accepted in writing*.
4. **Testable ACs:** AC-1…AC-34, each marked T or B, with **[C]** marking the shrink cut. ✔
5. **Out of scope:** §3 Out. ✔
6. **Dependencies and integration risks:** item 4 on `main` (ready). U-A4/U-A5 (`lane/staff-ua5b`, unreviewed),
   U-A7 and the §2.2 throttle are **not** on `main`, which blocks AC-4's cross-PIN path in the UI, AC-26, AC-27 and
   AC-34. Item 7's build goes first (D-591). Lane saft owns the `basics` rows and `mapping-defaults` (AC-29), and
   that is a merge dependency, not a follow-up. Integration risks: the D-412 change to per-part ids, a contract
   bump plus migration `0012`-or-later in the shared journal CHECK (collides with any concurrent event-type
   migration, so coordinate through the driver), and PG17-unproven while CI billing is down (D-224). ✔
7. **For research to answer first:** (1) event shapes and whether to merge types (§5). (2) The C3 spike: rebuild
   AC-6's fixture from the journal and deep-compare. (3) Per-part ids and idempotency under D-412 without burnt
   numbers (AC-12). (4) Multi-leg tender durability and D-612's rounding inside `finaliseSale`'s Σ rule. (5) The
   re-ring query's cost on a year-sized journal.

**Asserted ready for `/entelechy:research`** by product-manager, 2026-10-31. Build waits per D-591.

## 8. Decisions logged (full text in `.planning/DECISIONS.md`)

D-610 SPEC asserted: option C, value accepted, and the shrink cut list · D-611 every approved tender leg is journalled
before the next, and there is no clear and no leg reversal while a leg is taken · D-612 even-split shares and
closing-leg rounding · D-613 split-by-item invariant, per-part ids, unpaid partition not journalled · D-614 preset
numeric labels as the cap, and `refID` not used · D-615 S-1 written to the recommendation, the predicate
refinement, and "Ryd ordre" under the same gate · D-616 the re-ring signature definition and the disposable-dataset
rule · D-617 park, resume and switch semantics · D-618 six proposed event types, SAF-T pointers to saft-assigned
`basics` rows · D-619 open orders at the day boundary: no auto-close, a read for item 7.
