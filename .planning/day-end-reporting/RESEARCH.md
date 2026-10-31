# RESEARCH: item 7, day-end reporting (drawer session, journalled X/Z)

**Author:** tech-lead, 2026-10-31 · **Branch:** `research/day-end` (from `spec/day-end` @ `5ff1590`, `main` @ `99a40a1`
merged) · **Input:** `SPEC.md` (AC-Z.20…53), `DISCOVERY.md`, `HANDOFF.md`, the spec reviewer's two notes, and
`research/open-tabs` @ `83e4d47` (item 6 RESEARCH). · **Decisions:** D-650…D-654. · **Status:** asserted under
ESCALATION §2. Read-only: no code changed and no test run. A reviewer checks it before PLAN relies on it.
**Not answered here:** Q-S1-A/Q-S1-B (security-architect), S5-11…16, S5-32, S5-34…38 (advisor).

**`main` moved during this phase.** U-A2c (per-register throttle) integrated at `b396214`, contract **1.23.0**
(D-660), with **no migration**. *(Updated 2026-10-31, review fix pass:)* `b396214` is now merged into this branch
too, so it carries U-A2c (`src/staff/register-throttle.ts`).

Paths are relative to the repo root. "The journal" means `journal_transaction` + `journal_event`. There is no
table called `transaction`.

---

## 1. Facts

### 1.1 The provisional Z core and reports, as built

| # | Fact | Where |
|---|---|---|
| F1 | `src/reports` exports `computeZReportCore` (`z-report.ts:199`), `formatZDaySummary` (`z-summary.ts:66`), `computeZReportRange` / `formatZRangeSummary` (`z-range.ts:62,80`). `Z_RANGE_MAX_DAYS = 184` (`z-range.ts:18`) is enforced before any query (`:46,53-54`). | `src/reports/*` |
| F2 | The core selects **by business date** (`t.trans_date = $3::date`, `z-report.ts:134`), never by `nr`. It reads `journal_transaction`, `transaction_payment`, `transaction_line` and, as a cross-check only, `proj_register_day_totals` / `proj_tender_totals` (`:137-169`). It does **not** read `journal_event`, `art_group_id`, `emp_id` or `proj_seller_totals`. | `z-report.ts:134-169` |
| F3 | **It refuses a caller's transaction.** It insists on a root `DbDriver` and opens its own `REPEATABLE READ, READ ONLY` snapshot (`:200-206,212-221`, "ZA-5"). A Z that must compute *inside its own write transaction* (R-1) cannot call it as is. The query layer must be extracted to take a `Db` and a predicate (D-654). | `z-report.ts:199-221` |
| F4 | Projection disagreement throws `projection-disagrees-with-journal` (`:286-311,411-423`). The projections are keyed per **business date** (`0001:449-480`), so a period bounded by `nr` has no projection row to compare with. | `z-report.ts`, `0001_event_core.sql:449-480` |
| F5 | The range variant runs one snapshot **per day** in sequence (`z-range.ts:68-71`). It is not one consistent read. | `z-range.ts:68-71` |
| F6 | **No X/Z is persisted anywhere.** 13008/13009 appear only as constants and mappings (`src/contract/types.ts:180-181`, `src/export/mapping-defaults.ts:53-54,88`) and in the `0001` CHECK. The export marks report events with gap `ITEM-7` (`src/export/assemble.ts:116,857-859`). | as cited |
| F7 | Three projections exist: `proj_register_day_totals`, `proj_seller_totals`, `proj_tender_totals`. Each excludes training and voided rows (`src/core/projections/project.ts:152-239`). Replay rebuilds them (`project.ts:258-282`). | `src/core/projections/` |

### 1.2 `nr` allocation and what serialises a Z against a finalisation (R-1)

| # | Fact | Where |
|---|---|---|
| F8 | There is **one counter row per company**: `consecutive_number_counter(company_id PK, next_value)` (`0001:124-127`). It is allocated by `SELECT … FOR UPDATE`, a lazy `INSERT … ON CONFLICT DO NOTHING` and `UPDATE … RETURNING`, inside the caller's transaction (`src/numbering/counter-allocator.ts:46-54,106-140`). **No advisory locks, by rule** (`:19-22`, PGlite/PG portability). | as cited |
| F9 | Finalisation is one transaction at the driver default, **READ COMMITTED** (`src/db/postgres.ts:67` bare `BEGIN`; `src/core/finalise.ts:38,224,1788`). `allocate` is step 1 (`finalise.ts:1806`), and the lock is held to COMMIT. Corrections go through the same `recordTransaction` and allocator (`src/core/correction.ts:856`), and their cap read runs "after `allocate`" under that lock (`:444-446`). | as cited |
| F10 | Consequence: finalisations under one CVR commit in `nr` order. A committed snapshot sees a gap-free prefix. **A transaction that takes the same counter row `FOR UPDATE` and then reads under READ COMMITTED sees every committed sale of the company, and no sale can commit until it releases the lock.** That is the R-1 mechanism (D-650). | derived from F8–F9 |
| F11 | **`nr` is `text`** (`0001:212`), and `^[1-9][0-9]*$` is CHECKed (`0002` §9). The one numeric ordering is `char_length(nr), nr COLLATE "C"` (`src/journal/repository.ts:457-472`, `ORDER_BY_NR`). **`nr::bigint` is forbidden**: a legal 20–36-digit `nr` overflows (`:467`). Every period predicate (`lastZNr < nr ≤ throughNr`) and every "highest `nr` on the register" must use that rule, not a cast and not a text comparison. | as cited |
| F12 | **PGlite is single-connection**, so "concurrent" there is a queue. The precedent `tests/core/correction-concurrency.test.ts:1-30` runs its race only on the Postgres leg (`it.runIf`) and asserts the measured overlap. With CI blocked (D-224), **a real race proof for AC-Z.21/35 is PG17-unproven** until billing is fixed. | as cited |
| F13 | `journal_event` has **no sequence column**. Its key is a client-minted UUID v7, and reads order by `occurred_at, event_id` (`repository.ts:200-209`). A clock that steps back would reorder events (item 6 F10). So "the register's latest `drawer.*` event" must **not** be decided by `occurred_at` (D-650). `journal_event.cash_register_id` is **nullable** (`0001:144`), with an index on `(company_id, cash_register_id)` (`0001:191`). | as cited |

### 1.3 Event-type plumbing

| # | Fact | Where |
|---|---|---|
| F14 | `EVENT_TYPES` is a 14-name `const` tuple (`src/contract/types.ts:139-156`). `SAFT_PREDEFINED_BASIC_ID` maps only `report.x_generated` → 13008, `report.z_generated` → 13009 and training (`:179-188`). | `types.ts` |
| F15 | The DB constraint is a **CHECK, not an enum**: `journal_event_event_type_chk`, dropped and re-added in full by `0010` (`:100-121`, which drops both its own name and `0001`'s generated name). A new type is one migration, CHECK only. **`0012` is free** on `main` and on every lane checked (`lane/staff-ua2c`, `staff-ua5b`, `staff-next`, `saft-next`). | `0010_…sql:89-122`; `git ls-tree` |
| F16 | **Every site that enumerates types:** the CHECK; `EVENT_TYPES`; `PENDING_ADVISOR_MAPPING.eventType` (`src/export/mapping-defaults.ts:43-64`, keys pinned equal to `EVENT_TYPES` by `tests/export/contract.test.ts:97`); `REPORT_EVENT_TYPES` (`assemble.ts:116`); `TRANSACTION_BEARING_EVENT_TYPES` (`src/core/replay.ts:214-217`, drawer types are **not** added); docs `CONTRACT.md:759-768`, `ERD.md:110`, `COMPLIANCE-MAP.md:37`, `SAFT-SUFFICIENCY.md:456`. **Pins:** `tests/db/employee-credential.test.ts:289-291` (`toHaveLength(14)`), `tests/db/migrate.test.ts:285` (`toBe(11n)`) and `:404-412`, `tests/compliance/field-contract.test.ts:512-536`. The renumber checklist is in `0010:9-17`. | as cited |
| F17 | `0008` makes `saft_event_type` NOT NULL, with a refusing pre-check and no backfill (`0008:44-51`). Writers set it to the type name (`src/checkout/service.ts:198`, `src/staff/session.ts:210`). | as cited |
| F18 | **An unmapped event type gets no 13999 fallback.** It becomes gap `S5_MAPPING` and the event is marked incomplete; a `basics` row is registered with an undefined code (`assemble.ts:852-855,867-872`). The 0010 precedent: 13003/13004 for sign-in/out, and 13999 on **separate** `basics` rows for the other two (`mapping-defaults.ts:58-63`). So AC-Z.44's entries are required, not cosmetic, and they come from lane saft (D-630). | as cited |
| F19 | Payload version is stored twice: `schemaVersion` in the JSON and `journal_event.schema_version` (`src/core/events.ts:50-60`), and a mismatch is refused (`finalise.ts:1737-1751`). `0011` only added two nullable columns (`0011:30-58`). CONTRACT §7.16 is at `docs/CONTRACT.md:1779-1811`. A contract change is a "Changed in X.Y.0" paragraph, numbered at integration (`CONTRACT.md:461`; version pinned in `types.ts:321` and `CONTRACT.md:3`, cross-checked by `migrate.test.ts:734-739`). | as cited |
| F20 | **Grants:** `0004` sets no default privileges (`0004_role_grants.sql:8-10`), so a new **table** needs its own `DO $grants$` block (`0010:130-146`) and a `PRIVILEGE_MATRIX` row (`tests/db/role-separation.test.ts:53,263`). A CHECK-only migration needs neither. | as cited |

### 1.4 The cash model (R-3)

| # | Fact | Where |
|---|---|---|
| F21 | `transaction_payment` has `payment_type` (a pointer), `amount_minor ≥ 0`, **`emp_id NOT NULL`**, `cur_code`, and no direction or rounding column (`0001:377-412`). The sign is the header's `amnt_tp`. Each payment's `emp_id` is free text that core does not check (item 6 F13). | `0001_event_core.sql:377-412` |
| F22 | Rounding is its own tender, `CASH_ROUNDING` (`src/checkout/payment.ts:53`). `roundCashDueDown` forgives 0–49 øre (`:56,89-93`), and a due under 50 øre yields only the rounding leg (D-424, `:110-112`). Core only checks Σ tenders = header (`finalise.ts:1239-1246`) and knows nothing of `CASH_ROUNDING`. | as cited |
| F23 | **D-403 holds:** cash given and change are never persisted (`payment.ts:10-11,113-114`; `service.ts:290`). | as cited |
| F24 | **R-3 answered from the code: a cash refund can be any øre amount.** A partial refund's amounts are whatever the caller supplies, capped per line (`correction.ts:36-37,162`). Refund tenders are free in kind and must total exactly (`:39-40,213,871`). A full cancellation copies the header, so cancelling the 32,49 sale needs 32,49 in refund tenders (`:570-589`). **No refund path applies 50-øre rounding**: `CASH_ROUNDING` is referenced only in `src/checkout`. Only in-process `recordCorrection` reaches this today, because no route exists (D-107). See D-653. | as cited |
| F25 | **`art_group_id` is NULL** on pre-`0011` lines, on option lines (`src/checkout/pricing.ts:212-215`) and on **every correction line**: `inheritLine` copies `line_type`, `description`, `art_id` and `tax_rule`, but not `art_group_id` or `ppu` (`correction.ts:767-799`). So every return lands in AC-Z.37's `artGroupId: null` bucket (G-Z5 is larger than the SPEC says). | as cited |
| F26 | Item 4: tender and finalisation are **one call** (`finaliseSale` takes all tenders in one transaction, item 6 F11). A cash payment "taken outside a session but finalised inside one" (reviewer note 2) **cannot happen under item 4**. It first becomes possible with item 6's `sale.tender_taken` legs. See D-653. | item 6 RESEARCH F11 |

### 1.5 Register and company settings

| # | Fact | Where |
|---|---|---|
| F27 | **No settings table exists.** `cash_register` has only identity columns (`0001:48-63`, `0002:366-371`). `company` has `cvr`, `name` and `tax_registration_country` (`0001:30-37`, `0006:49-50`). The one existing "setting", the idle timeout, is in-memory only (`src/staff/session.ts:91-93,112,149-152`). | as cited |
| F28 | `pos_app` has **table-level** UPDATE on `cash_register` (`0004:33`), so a boolean column would need no new grant block. But it would still be a migration in the 14 → 16 → 22 sequence, and the till's DB is rebuilt at every boot (F31), so a column would persist nothing. | as cited |

### 1.6 Till surfaces (sizing for AC-Z.48…52, read-only)

| # | Fact | Where |
|---|---|---|
| F29 | Nine routes (`apps/till/server/routes.ts:83-115`): GET `/api/view`, GET `/api/order`, POST `/api/order/lines`, `…/lines/:id/update`, `…/lines/:id/remove`, `/api/order/clear`, `/api/order/finalise` (`:97`), `/api/order/next`, GET `/api/receipts/:transactionId`. Bodies are parsed strictly: exactly the documented keys (`:41-75`). The file header says that adding a route is a review event (`:4-7`). | as cited |
| F30 | The pipeline binds a literal `127.0.0.1` and asserts the bound address (`server.ts:42,228-233`). A Host/Origin guard is reused from `apps/catalogue-admin/guard.ts:28-36`. POST requires JSON (415), an `Idempotency-Key` (`[A-Za-z0-9-]{16,64}`) and a body ≤ 16 KiB (`server.ts:179-188`). The idempotency cache is **memory-only**, 256 entries, keyed on a SHA-256 fingerprint, with 409 on a body mismatch (`:130-148,194-195`). CSP and DENY framing are in `headers.ts:14-23`. `TillApi` has 8 methods (`apps/till/shared/api.ts:94-103`); `ApiErrorDto.code` is at `api.ts:93`. | as cited |
| F31 | **Boot:** an in-memory PGlite with no `dataDir`, freshly minted company/location/register ids, `DEV-TILL-1`, one `TEST-FIXTURE` employee and an ephemeral dev key (`apps/till/server/boot.ts:16,47-88`). D-421 allows the till server **only with an in-memory DB**, and a stored DB is a **new S-1**. **Everything dies with the process: the journal, every Z, every drawer session.** | `boot.ts`; `DECISIONS.md` D-421 |
| F32 | One service instance per register holds one order in memory (`src/checkout/service.ts:5,131`), serialised through `serial()` (`:135-139,313-350`). `sale.started` is written at the first `addLine` (`:16,81`). `clear()` writes `sale.discontinued` only if `sale.started` was written (`:84`). **`updateLine`/`removeLine` journal nothing** (D-406), so the journal cannot tell an order whose lines were all removed from one that still has lines. | as cited |
| F33 | No drawer, float, count or shift concept exists anywhere in code. The only hit is the "Byttepenge" label (`apps/till/web/src/copy.ts:41`). | grep |
| F34 | **Where AC-Z.51 hangs:** the admin surface is `apps/catalogue-admin` (localhost-only and unauthenticated until item 5, D-168). U-A6 adds manager sign-in there. AC-Z.51 is one GET handler that calls `formatZDaySummary`/`formatZRangeSummary` behind U-A6's session check. **Every new till route (drawer open/close, X, Z) is a new S-1 under D-421**, which the SPEC already routes as Q-S1-A. | `apps/catalogue-admin/`; D-421, D-608 |

### 1.7 Item 6 interplay (`research/open-tabs` @ `83e4d47`)

- Item 6's seam is `listOpenOrders(db, { companyId, cashRegisterId }) => { count, openInclMinor, takenMinor,
  orders }`, derived from `rebuildOpenOrders`, which reads `journal_event`, `journal_transaction` (an order is
  settled iff a row with `id = saleEventId` exists) and `employee.emp_id`. It applies events by `orderSeq` (D-641),
  not `occurred_at`. **The SPEC's AC-Z.46 writes the query positionally, `(db, companyId, cashRegisterId)`.
  Item 6 uses an object. PLAN must freeze item 6's object shape**, so item 6 replaces only the body.
- D-640: item 6's "restart" is a **service-instance restart over the same driver**. A real process kill is
  impossible to test on the in-memory DB (F31). Item 6 states that C3 in production needs a stored DB, which is a
  new S-1 belonging to item 13.
- Migrations: item 7 adds 2 types (14 → 16, `0012` if it lands first). Item 6 rebases to 22 in its own migration
  (item 6 P7). Never one migration across lanes.
- Item 6 risk 1: U-A7a and item 6 both rewrite `src/checkout/service.ts`. AC-Z.31 also edits it. **Three units
  on one file.** Sequence: U-A7a, then item 7's AC-Z.31 hook, then item 6.

---

## 2. Spike results by reading, and spike designs (not executed)

All four spikes are **test-only files under `tests/reports/`** (not `tests/core/`, D-435/B-4), one PGlite per file,
closed in `afterAll`, with a Postgres leg via `it.runIf(DATABASE_URL)`. No `src/` change. Prototype functions live
inside the test file and move to `src/reports/` and `src/drawer/` at build.

### R-1: exact period boundary under concurrency. Size: 1 day. Design settled by reading (D-650)

**Mechanism (D-650).** `openDrawer`, `confirmClose`, `generateX` and `generateZ` each run in one READ COMMITTED write
transaction:
1. Take the company counter row with a new `lockCompanyCounter(tx, companyId)` in `src/numbering/`. It is the
   allocator's `SELECT … FOR UPDATE` plus the same lazy `INSERT … ON CONFLICT DO NOTHING`, but no increment.
2. Under the lock, read the drawer state, the last Z (by `zNumber`, not by time), and the register's highest `nr`
   using `ORDER_BY_NR` (F11).
3. Refuse, compute the figures with the extracted query layer (D-654) and append the event.
4. COMMIT, which releases the lock.

No finalisation or correction of the company can commit between steps 2 and 4, so `throughNr` and the figures
agree. A double `openDrawer` serialises at step 1, and the second sees the first's session and is refused. The cost
is that a Z briefly blocks the company's sales on other registers. That is the same cost the allocator already
accepts (`counter-allocator.ts` "THE COST").

**Proof criteria (pass/fail):**
1. Two Zs partition the register's rows, including training and voided rows. A period past midnight lists both
   `trans_date`s. The first Z covers everything.
2. **PG leg:** N = 20 iterations of `generateZ` racing `finaliseSale` on the same register. Each sale is in
   exactly one Z, the figures equal a recomputation over `throughNr`, and the overlap is printed and asserted
   (`correction-concurrency` precedent).
3. **PG leg:** two concurrent `openDrawer` calls give exactly one `drawer.opened`.
4. A negative control: the same race with the lock removed shows a miss on PG. That proves the test can fail.
5. **PGlite leg:** criteria 1–3 pass as a queue. This is reported as "serialised by construction", **not** as a
   race proof (F12).

**Outcome today:** criteria 2–4 are **PG17-unproven** until CI billing returns (D-224).

### R-2: replay of the four event types. Size: 0.5 day

Write a fixture day: open, sales, X, close, Z, open, sale, close, Z. Replay into a fresh store (§7.13).

**Proof criteria:**
- Replay appends `drawer.*` and `report.*` in pass 1, and they materialise nothing (`replay.ts:210-217`).
- Drawer state, `zNumber`s and `verifyZSequence` are identical before and after.
- Recomputing each Z from the replayed journal deep-equals its frozen payload.
- A planted clock regression (a `drawer.closed` whose `occurred_at` is earlier than its open) still derives the
  right state, because state pairs on `sessionId` (D-650).
- Expected change outside the test: `TRANSACTION_BEARING_EVENT_TYPES` is untouched. The only change is the CHECK
  and `EVENT_TYPES`.

### R-3: expected cash over the checkout fixtures. Size: 0.5 day. Answered by reading (F24, D-653)

Run AC-Z.25's formula over:
- the U-K2…U-K6 fixtures;
- a D-424 rounding-only sale (contributes 0);
- a full cancellation of the 32,49 sale refunded as **CASH 3249**. Expected falls by 32,49, while the drawer can
  pay out only 32,00 or 32,50. That is a **structural variance of ±49 øre or less**;
- the same cancellation refunded as **CASH 3200 + CASH_ROUNDING 49**. Expected falls by 32,00, so variance 0 is
  reachable;
- a card sale refunded in cash.

**Proof criteria:**
- `CASH` is the only drawer pointer in use (grep `PAYMENT_TYPE` over `src/`).
- The two refund shapes give the two predicted variances.
- The formula needs no change for a `CASH_ROUNDING` leg on a correction.

### R-4: open orders from the journal under item 4. Size: 0.5 day. Interim chosen (D-652)

**Read (item 6's shape):** `listOpenOrders(db, { companyId, cashRegisterId })`. Under item 4, an order is open iff:
- it is the register's **most recent** `sale.started`,
- it has at least one `sale.line_added`,
- it has no `sale.discontinued`,
- and no `journal_transaction.id = saleEventId` exists.

Older unsettled orders are abandoned **by construction**: one service holds one order at a time and never returns to
an earlier one (F32). "Most recent" is decided by UUID v7 `saleEventId` order *within one process* (`src/checkout/ids.ts`,
monotone per process), not by `occurred_at`.

**Proof criteria:**
1. An order with a line blocks V1. A finalised, cleared or empty order does not.
2. A service-instance restart over the same driver (D-640), followed by a new order's first line: the orphan no
   longer blocks.
3. The residual is stated and asserted: after an instance restart and before any new line, the orphan **does**
   block. This is reachable only in tests. In production a restart wipes the DB (F31).
4. D-406 case: an order whose only line was removed still blocks. The Danish refusal tells the closer to "ryd"
   (clear) it, and clearing writes `sale.discontinued` with the operator.
5. Nothing is written by the read. No system employee is needed. Item 6's re-ring denominator is untouched.

---

## 3. What the plan may assume

1. **Serialisation is the counter row lock (D-650).** No advisory lock and no new table. An in-process mutex is
   not the guarantee. Drawer state pairs on `sessionId`, and the last Z is found by `zNumber`.
2. **One CHECK-only migration** adds `drawer.opened`/`drawer.closed` (`0012` if item 7 lands first), with no
   table, grants block or `PRIVILEGE_MATRIX` change. It moves the F16 pins: 14 → 16, applied count 11 → 12, the
   migrate test's insert list, the field-contract test and the four docs.
3. **`requireDrawerSession` is a checkout-service dependency set at till boot, default `false`, with no migration
   (D-651).** The check runs in the service before `finaliseSale` and before a number is drawn (AC-Z.31). The
   till serialises drawer operations through the same `serial()` queue as the order, so on one till the check
   cannot race a close. The residual race on a future server is detected by `cashOutsideSessionsMinor`, not
   lost.
4. **The period figures come from an extracted query layer (D-654)** that takes a `Db` and a predicate (a
   business date, or an `nr` range under `ORDER_BY_NR`). `ORDER_BY_NR` (`repository.ts:472`) is only an
   `ORDER BY` string, so **PLAN builds an `nr` range-predicate helper beside it**, comparing
   `(char_length(nr), nr COLLATE "C")` as a tuple, and tests it with an `nr` longer than 19 digits, so nobody
   writes a plain text `<` or a `::bigint` cast. `computeZReportCore`'s signature, snapshot rule and
   cross-check are unchanged, so AC-Z.1…19 stay green. The period variant adds `sellers[]` (from
   `journal_transaction.emp_id`), `empPayments[]` (from `transaction_payment.emp_id`) and `artGroups[]`.
5. **The period variant does no projection cross-check.** The tripwires are `grandTotalCheck` (AC-Z.38) and
   AC-Z.53's equality test on whole-day periods (D-654).
6. **AC-Z.25 stands as written.** A cash refund written as `CASH` (rounded) plus `CASH_ROUNDING` (the remainder)
   is handled with no formula change (D-653).
7. **The open-orders read is item 6's object signature, with item 4's body (D-652).** This departs from the
   SPEC's R-4 wording ("no ghost order may block a Z", sweep or exclude; SPEC @ `5ff1590` :606-611), and it has
   two residual blocking cases: an orphan after a service-instance restart, until the next order's first line
   (tests only), and an order whose lines were all removed, until the closer clears it (production). **PLAN
   amends the SPEC's R-4/AC-Z.46 text to this rule and its two residuals before build** (the same move as item
   6's D-640).
8. **Lane saft supplies two `basics` rows and two mapping entries** (F18). Item 7 hard-codes no 13xxx.
9. **Memory:** item 7 needs **no change** to `finalise.ts` or `correction.ts`. The heavy `tests/core/*` files are
   not touched. Every new test goes under `tests/reports/` or `tests/drawer/`.

## 4. Findings against the SPEC: impossible, or larger than assumed

1. **On the shipped till, every Z-sequence promise holds only within one process lifetime** (F31, D-421). This
   covers "grand totals never reset" (AC-Z.38), "Z numbers 1, 2, 3 with no gap" (AC-Z.40), "since the previous
   Z" (AC-Z.34) and "carried-in legs" (AC-Z.46-V2). A till restart starts a new company with an empty journal.
   The ACs are provable in-process (T), and nothing in the code prevents them. But the **production** claim
   needs a stored till DB, which is a new S-1 under D-421 and item 13's territory. SUMMARY and the KR2.1/KR2.2
   readings must say so. This does not block the build. It must not be reported as "grand totals since
   installation".
2. **The period core cannot reuse `computeZReportCore` as is** (F3). It refuses a caller's transaction, and R-1
   needs the figures inside the Z's locked transaction. The extract is a medium refactor of `z-report.ts`, not a
   wrapper (D-654).
3. **`nr` is text.** Every SPEC formula written as `a < nr ≤ b` must be implemented with `ORDER_BY_NR`
   semantics (F11). A cast or a plain text comparison is a defect that passes small fixtures.
4. **R-4's ghost order cannot occur in production today** (F31). The SPEC's candidates (a sweep, or exclusion by
   the running service) are both unnecessary. D-652 uses a "latest `sale.started`" rule, which writes nothing.
5. **G-Z5 covers every return**, not only "correction lines" in the abstract (F25), because `inheritLine` drops
   `art_group_id`. Copying it is a `correction.ts` change in a memory-heavy file. It is left as a named gap and
   offered to BACKLOG.
6. **AC-Z.46's signature is positional, item 6's is an object** (§1.7). Freeze item 6's.
7. **`src/checkout/service.ts` is edited by U-A7a, by item 7 (AC-Z.31) and by item 6.** They must be sequenced
   (§1.7).
8. **Concurrency proof is PG-only** (F12). AC-Z.21/35 stay PG17-unproven while D-224 lasts.

## 5. What nobody knows yet

- **Q-S1-A / Q-S1-B** (security-architect, preparing them now): route envelope, and GA vs GB.
- **Whether a stored till DB will be approved** (a new S-1, item 13). Finding 1 rests on it.
- **Refund rounding** (D-653). When a refund surface exists (after U-A4 and a refund SPEC), must a cash refund
  round to 50 øre, and in which direction? It is a candidate **S-5** question, added to the advisor list
  unanswered. Until then only in-process `recordCorrection` can produce a non-50-øre cash refund.
- **S5-11…16, S5-32, S5-34…38**: unchanged, and the Z stays `provisional: true`.
- **PG17 behaviour** of the lock-then-read pattern and of the CHECK migration: unproven until CI billing
  (D-224).
- **Whether item 6 adopts V2.** Under V1, any long-lived item-6 order blocks the Z (SPEC §6.6 hand-off stands).

## 6. Risks for the plan

| Risk | Note |
|---|---|
| Memory (B-4, D-435) | Keep everything out of `tests/core/*`. No `finalise.ts`/`correction.ts` edit is needed (§3.9). |
| Migration order | Item 7 takes 14 → 16 at the next free number at READY (`0012` today). Item 6 rebases to 22. The integrator renumbers if another lane lands a migration first (`0010:9-17` checklist). |
| U-A2c | **On `main` since `b396214`** (contract 1.23.0, D-660, no migration). It no longer gates anything item 7 builds in-process. Till sign-in still needs U-A7a/b/c. |
| U-A6 | Gates AC-Z.51 only. |
| U-A7a/b/c | Gate AC-Z.48…50. U-A7a also gates the `OperatorContext` wiring into `src/checkout`: nothing in `src/checkout` calls `attributionFrom` yet (item 6 A1). |
| S-1 answers | Gate every route and UI (AC-Z.48…50). GB also needs U-A4 on `main`. |
| **AC-Z.31 integration note** | A contract-level change: a new `CheckoutError` `DRAWER_NOT_OPEN`, a new `ApiErrorDto.code` (`api.ts:93`), a new precondition on `POST /api/order/finalise` (`routes.ts:97`), and a new checkout-service dependency `requireDrawerSession` (boot default `false`). CONTRACT and till-API bumps are assigned by the integrator (R-2 numbering; `main` is at 1.23.0 and a peer has 1.24.0 queued). It may default on only together with, or after, AC-Z.48's open step (D-670). |
| Contract numbering | Payload v1 schemas for the four events go in a new CONTRACT §7.x, with the number assigned at integration. |
