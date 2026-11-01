/**
 * **AC-2 — the headline promise of item 2b.** Sub-unit **U-4c**.
 *
 * > *Replaying a recorded stream into an empty store produces byte-identical projections, and
 * > replaying the same stream twice produces no duplicate rows and no changed projection.*
 *
 * Obligations proved here: **O-5** (incremental-vs-replay, clock skew) · **O-7** (fresh tender ids do
 * not double `proj_tender_totals`) · **O-13** projection half (training and void excluded) · **O-18**
 * (`replay-does-not-reallocate-nr`) · **O-24** replay half (`replayed-receipt-verifies-intact`) ·
 * **O-29** (the counter continues the series) · **O-31** (replay twice changes nothing).
 *
 * ===========================================================================
 *  HOW "AN EMPTY STORE" IS BUILT, AND WHY IT IS BUILT THIS WAY
 * ===========================================================================
 *
 * On the **Postgres leg the database is shared for the whole run**, so two live stores cannot exist
 * side by side — `migratedDb()` resets the public schema. The PGlite leg would allow two, and using
 * two there and one here would mean the two legs ran different tests, which is precisely the
 * divergence P-D2 exists to catch. So one sequence runs on both legs:
 *
 *   1. record the stream incrementally through the **real `finaliseSale`**, then capture, as plain
 *      JavaScript values: the master data, the event stream, the projection dump, the row counts and
 *      every row id;
 *   2. **`DROP SCHEMA public CASCADE`**, re-migrate, and re-insert the master data verbatim — §7 R-6's
 *      *"provisioned identically"*, done literally. The journal is genuinely empty: not truncated,
 *      not filtered, **gone**;
 *   3. replay the captured stream into it — twice;
 *   4. then finalise one more sale, to prove the series continues (O-29).
 *
 * That sequence is expensive (nine signed finalisations), so it runs **once**, in `beforeAll`, and
 * each named test below asserts one property of the captured result. Every test still fails on its
 * own evidence.
 *
 * ===========================================================================
 *  ⚠️ WHY THIS TEST CAN FAIL — READ BEFORE TRUSTING IT
 * ===========================================================================
 *
 * Three tests in this run compared a value to its own producer and could not fail (D-97 M9, D-100
 * M27, D-101). A byte comparison of two dumps has exactly that shape available to it: a serialiser
 * that returned `''` for every store would make AC-2 green. So the comparison is **not** the only
 * assertion:
 *
 *  * `EXPECTED_PROJECTION` below is computed **by hand, in this file**, from the sale table in
 *    `recordStream`. The incremental dump is asserted against it BEFORE the replay is compared to
 *    anything. If the projection arithmetic, the netting, the exclusions or the tender currency key
 *    are wrong, that assertion fails whatever replay does.
 *  * the dump is asserted to be non-empty and to have the expected number of rows;
 *  * the stream deliberately contains the cases that discriminate: two registers under one CVR,
 *    two business dates, a **training** sale, a **voided** sale, a **split tender of two identical
 *    cash rows**, one tender with an **explicit** `curCode` and one without on the same key, two
 *    different `empId`s, two events that bear **no** transaction, and a **`D`** transaction whose
 *    clock ran backwards.
 */
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { migrate } from '../../db/migrate';
import { asPaymentType, asTransId, type EventId, type MinorUnits } from '../../src/contract/types';
import { finaliseSale } from '../../src/core/finalise';
import { projectionDump, projectionDumpRows, PROJECTION_STATEMENTS, projectTransaction, projectionSubjectFromPayload } from '../../src/core/projections';
import {
  assertTransactionPayload,
  assertTransactionPayloadV1,
  type TransactionPayloadCoreV1,
} from '../../src/core/events';
import { receiptSourceFromPayload } from '../../src/core/receipt-source';
import {
  readReplayStream,
  replayEvents,
  TRANSACTION_BEARING_EVENT_TYPES,
  ReplayMasterDataMissingError,
  ReplayReceiptMismatchError,
  type ReplayResult,
} from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { canonicalMessage } from '../../src/format/canonical';
import { findJournalMutations, JOURNAL_TABLES } from '../../src/journal/append-only';
import {
  append,
  appendTransaction,
  appendTransactionLine,
  appendTransactionPayment,
  readTransactionsByNr,
  type JournalEventRow,
} from '../../src/journal/repository';
import { createCounterAllocator } from '../../src/numbering/counter-allocator';
import { RENDERER_VERSION, render } from '../../src/receipt/render';
import { appendRenderedReceipt, verifyStoredReceipt } from '../../src/receipt/store';
import { chainTipSignature } from '../../src/signing/chain';
import {
  aSale,
  closeAll,
  deps,
  eventId,
  ID,
  LEG,
  migratedDb,
  seed,
  signerFor,
  STANDARD_RATE,
} from '../core/finalise-fixture';
import { grantFor } from '../support/authority';
import { ownerFor } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

const COMPANY = ID.company;
const DKK = 'DKK';
const CASH = '101';
const CARD = '102';

/** The five tables no application code path may `UPDATE` or `DELETE` (§7.5, `JOURNAL_TABLES`). */
const PROTECTED_TABLES = [
  'journal_event',
  'journal_transaction',
  'transaction_line',
  'transaction_payment',
  'rendered_receipt',
] as const;

/** The six tables §7 R-6 calls master data: **not events**, and replay requires them provisioned. */
const MASTER_TABLES = [
  'company',
  'location',
  'cash_register',
  'employee',
  'signing_key',
  'chain_segment',
] as const;

// ---------------------------------------------------------------------------
// Capture, reset, provision
// ---------------------------------------------------------------------------

type Rows = readonly Record<string, unknown>[];

async function captureMaster(db: Db): Promise<Map<string, Rows>> {
  const out = new Map<string, Rows>();
  for (const table of MASTER_TABLES) {
    out.set(table, await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`));
  }
  return out;
}

/**
 * §7 R-6, done literally: the same master rows, column for column and value for value.
 *
 * Inserted in `MASTER_TABLES` order, which is foreign-key order (`chain_segment` references
 * `signing_key`, which references `cash_register`, …). The column list comes off the captured row, so
 * a column added by a later migration travels without this helper being edited.
 */
async function provisionMaster(db: Db, master: Map<string, Rows>): Promise<void> {
  for (const table of MASTER_TABLES) {
    for (const row of master.get(table) ?? []) {
      const keys = Object.keys(row);
      const columns = keys.join(', ');
      const placeholders = keys.map((_, index) => `$${String(index + 1)}`).join(', ');
      await db.query(
        `INSERT INTO ${table} (${columns}) VALUES (${placeholders})`,
        keys.map((key) => row[key]),
      );
    }
  }
}

async function countRows(db: Db): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const table of PROTECTED_TABLES) {
    const rows = await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`);
    out[table] = String(rows[0]?.n ?? 0n);
  }
  return out;
}

async function rowIds(db: Db, table: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(`SELECT id FROM ${table} ORDER BY id`);
  return rows.map((row) => row.id);
}

/** `nr` per `trans_id`, which is what O-18 compares across the two stores. */
async function nrByTransId(db: Db): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const row of await readTransactionsByNr(db, COMPANY)) out[row.trans_id] = row.nr;
  return out;
}

async function counterNextValue(db: Db): Promise<string | undefined> {
  const rows = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [COMPANY],
  );
  const value = rows[0]?.next_value;
  return value === undefined ? undefined : String(value);
}

interface Snapshot {
  readonly dump: string;
  readonly dumpRows: readonly { table: string; fields: Readonly<Record<string, string>> }[];
  readonly counts: Record<string, string>;
  readonly lineIds: string[];
  readonly tenderIds: string[];
  readonly receiptIds: string[];
  readonly nrByTransId: Record<string, string>;
  readonly counter: string | undefined;
}

async function snapshot(db: Db): Promise<Snapshot> {
  return {
    dump: await projectionDump(db, COMPANY),
    dumpRows: await projectionDumpRows(db, COMPANY),
    counts: await countRows(db),
    lineIds: await rowIds(db, 'transaction_line'),
    tenderIds: await rowIds(db, 'transaction_payment'),
    receiptIds: await rowIds(db, 'rendered_receipt'),
    nrByTransId: await nrByTransId(db),
    counter: await counterNextValue(db),
  };
}

// ---------------------------------------------------------------------------
// The stream
// ---------------------------------------------------------------------------

interface Tender {
  readonly nr: string;
  readonly paymentType: string;
  readonly amountMinor: bigint;
  readonly curCode?: string;
  /** Defaults to the sale's `empId`. Set it to prove the projections do not key on the tender. */
  readonly empId?: string;
}

interface SaleSpec {
  readonly id: string;
  readonly register: string;
  readonly occurredAt: string;
  readonly empId: string;
  readonly inMinor: bigint;
  readonly exMinor: bigint;
  readonly lines: readonly { readonly inMinor: bigint; readonly exMinor: bigint }[];
  readonly tenders: readonly Tender[];
  readonly trainingId?: boolean;
  readonly voidTransaction?: boolean;
}

/**
 * The stream, as a table. Every amount is exact at 25 % VAT (`ex = in × 0,8`), which is what the
 * ingress VAT cross-check (§7.11) requires, and Σ tenders equals the inclusive header exactly (R-8).
 *
 * `occurredAt` is UTC; `trans_date` is the Europe/Copenhagen rendering of it (+02:00 in June), so
 * everything on 2026-06-01 lands on business date `2026-06-01` and everything on 06-02 on
 * `2026-06-02`.
 */
const SALES: readonly SaleSpec[] = [
  // Register A, day 1.
  {
    id: 'a1',
    register: ID.register,
    occurredAt: '2026-06-01T10:15:30.000Z',
    empId: '1002',
    inMinor: 12_500n,
    exMinor: 10_000n,
    lines: [{ inMinor: 12_500n, exMinor: 10_000n }],
    tenders: [{ nr: '1', paymentType: CASH, amountMinor: 12_500n }],
  },
  // Register B, day 1, a DIFFERENT seller and a split across two tender types.
  {
    id: 'b1',
    register: ID.registerB,
    occurredAt: '2026-06-01T11:00:00.000Z',
    empId: '1003',
    inMinor: 5_000n,
    exMinor: 4_000n,
    lines: [{ inMinor: 5_000n, exMinor: 4_000n }],
    // ⚠️ The TENDERS are taken by a different server (`1002`) than the one who rang the sale up
    // (`1003`). `transaction_payment.emp_id` is a per-payment column and not an inference (§4.3), and
    // this is what makes `proj_seller_totals`'s key a checked choice: keyed on the tender's `empId`
    // instead of the transaction's, this sale would be credited to the wrong server.
    tenders: [
      { nr: '1', paymentType: CASH, amountMinor: 2_500n, empId: '1002' },
      { nr: '2', paymentType: CARD, amountMinor: 2_500n, empId: '1002' },
    ],
  },
  // Register A, day 1. Two card tenders on ONE key: one with an EXPLICIT `curCode: 'DKK'` and one
  // without. `COALESCE(cur_code, currency)` must put both on ('102','DKK') — total 3000, count 2.
  {
    id: 'a2',
    register: ID.register,
    occurredAt: '2026-06-01T12:00:00.000Z',
    empId: '1002',
    inMinor: 3_000n,
    exMinor: 2_400n,
    lines: [{ inMinor: 3_000n, exMinor: 2_400n }],
    tenders: [
      { nr: '1', paymentType: CARD, amountMinor: 1_500n, curCode: DKK },
      { nr: '2', paymentType: CARD, amountMinor: 1_500n },
    ],
  },
  // TRAINING. J-17: a training registration is not a sale. Excluded from all three projections.
  {
    id: 'a3',
    register: ID.register,
    occurredAt: '2026-06-01T13:00:00.000Z',
    empId: '1002',
    inMinor: 9_900n,
    exMinor: 7_920n,
    lines: [{ inMinor: 9_900n, exMinor: 7_920n }],
    tenders: [{ nr: '1', paymentType: CASH, amountMinor: 9_900n }],
    trainingId: true,
  },
  // VOID. Signed, chained, numbered — and not takings. Excluded from all three.
  {
    id: 'b2',
    register: ID.registerB,
    occurredAt: '2026-06-01T14:00:00.000Z',
    empId: '1003',
    inMinor: 7_700n,
    exMinor: 6_160n,
    lines: [{ inMinor: 7_700n, exMinor: 6_160n }],
    tenders: [{ nr: '1', paymentType: CASH, amountMinor: 7_700n }],
    voidTransaction: true,
  },
  // Register A, day 2, two lines and a split of TWO IDENTICAL cash tenders. D-21's row: before
  // `0002` §2 a replay minting fresh ids turned these into four rows.
  {
    id: 'a4',
    register: ID.register,
    occurredAt: '2026-06-02T09:00:00.000Z',
    empId: '1002',
    inMinor: 25_000n,
    exMinor: 20_000n,
    lines: [
      { inMinor: 12_500n, exMinor: 10_000n },
      { inMinor: 12_500n, exMinor: 10_000n },
    ],
    tenders: [
      { nr: '1', paymentType: CASH, amountMinor: 12_500n },
      { nr: '2', paymentType: CASH, amountMinor: 12_500n },
    ],
  },
  // Register B, day 2 — seller 1002 on register B, so a seller key spans registers.
  {
    id: 'b3',
    register: ID.registerB,
    occurredAt: '2026-06-02T10:00:00.000Z',
    empId: '1002',
    inMinor: 4_000n,
    exMinor: 3_200n,
    lines: [{ inMinor: 4_000n, exMinor: 3_200n }],
    tenders: [{ nr: '1', paymentType: CARD, amountMinor: 4_000n }],
  },
  // ⚠️ **A LATE SALE, AND THE ROW THAT MAKES `business_date` CHECKABLE.** 22:30 UTC on 06-02 is
  // 00:30 Europe/Copenhagen on **06-03**, so the UTC date and the business date genuinely disagree
  // here and nowhere else in this stream. Without it, `business_date = trans_date` and
  // `business_date = occurred_at::date` would produce identical projections and §7 R-7's first rule
  // would have no test — the mutant would survive.
  {
    id: 'b4',
    register: ID.registerB,
    occurredAt: '2026-06-02T22:30:00.000Z',
    empId: '1003',
    inMinor: 1_000n,
    exMinor: 800n,
    lines: [{ inMinor: 1_000n, exMinor: 800n }],
    // ⚠️ **AND the tender is taken by a different server again — this time on a key NOTHING ELSE
    // TOUCHES.** `b1` has the same shape, and a mutant keying `proj_seller_totals` on the tender's
    // `empId` SURVIVED against `b1` alone: the recompute is self-healing, so `b2` — a later
    // transaction on the same register and date naming the right `empId` — rebuilt the key correctly
    // and the wrong key left no trace. `b4` is the only transaction on 06-03, so there is no second
    // chance and the mutant dies. (The self-healing is a real property, and it is why the wrong key
    // had to be cornered rather than merely present.)
    tenders: [{ nr: '1', paymentType: CASH, amountMinor: 1_000n, empId: '1002' }],
  },
];

/**
 * **The expected projections, computed by hand from `SALES` plus the correction.** This is the
 * assertion that makes the byte comparison mean something.
 *
 * Included: a1, b1, a2, a4, b3, b4 and the correction. Excluded: a3 (training), b2 (void).
 *
 *  * **register A / 2026-06-01**: a1 12 500 + a2 3 000 − correction 3 000 = **12 500** in,
 *    10 000 + 2 400 − 2 400 = **10 000** ex, **3** transactions (the correction is one of them).
 *  * **register A / 2026-06-02**: a4 alone → 25 000 / 20 000, 1.
 *  * **register B / 2026-06-01**: b1 alone → 5 000 / 4 000, 1 (b2 is void).
 *  * **register B / 2026-06-02**: b3 alone → 4 000 / 3 200, 1.
 *  * **register B / 2026-06-03**: b4 alone → 1 000 / 800, 1. **Its `occurred_at` is on 06-02**
 *    (22:30 UTC); the business date is the *signed* Copenhagen rendering.
 *  * **seller B / 06-01 / 1003**: b1 — whose TENDERS were taken by `1002`. Credited to `1003`.
 *  * **tenders A / 06-01 / cash**: a1 12 500 − correction 3 000 = **9 500**, **2** rows.
 *  * **tenders A / 06-01 / card**: a2's two rows, one with an explicit `curCode: 'DKK'` and one
 *    without → one key, 3 000, 2.
 *  * **tenders A / 06-02 / cash**: a4's two identical rows → 25 000, **2**.
 */
const EXPECTED_PROJECTION: readonly { table: string; fields: Record<string, string> }[] = [
  {
    table: 'proj_register_day_totals',
    fields: {
      cashRegisterId: ID.register,
      businessDate: '2026-06-01',
      currency: DKK,
      totalInMinor: '12500',
      totalExMinor: '10000',
      transactionCount: '3',
    },
  },
  {
    table: 'proj_register_day_totals',
    fields: {
      cashRegisterId: ID.register,
      businessDate: '2026-06-02',
      currency: DKK,
      totalInMinor: '25000',
      totalExMinor: '20000',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_register_day_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-01',
      currency: DKK,
      totalInMinor: '5000',
      totalExMinor: '4000',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_register_day_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-02',
      currency: DKK,
      totalInMinor: '4000',
      totalExMinor: '3200',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_register_day_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-03',
      currency: DKK,
      totalInMinor: '1000',
      totalExMinor: '800',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_seller_totals',
    fields: {
      cashRegisterId: ID.register,
      businessDate: '2026-06-01',
      empId: '1002',
      currency: DKK,
      totalInMinor: '12500',
      totalExMinor: '10000',
      transactionCount: '3',
    },
  },
  {
    table: 'proj_seller_totals',
    fields: {
      cashRegisterId: ID.register,
      businessDate: '2026-06-02',
      empId: '1002',
      currency: DKK,
      totalInMinor: '25000',
      totalExMinor: '20000',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_seller_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-01',
      empId: '1003',
      currency: DKK,
      totalInMinor: '5000',
      totalExMinor: '4000',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_seller_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-02',
      empId: '1002',
      currency: DKK,
      totalInMinor: '4000',
      totalExMinor: '3200',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_seller_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-03',
      empId: '1003',
      currency: DKK,
      totalInMinor: '1000',
      totalExMinor: '800',
      transactionCount: '1',
    },
  },
  {
    table: 'proj_tender_totals',
    fields: {
      cashRegisterId: ID.register,
      businessDate: '2026-06-01',
      paymentType: CASH,
      currency: DKK,
      totalMinor: '9500',
      paymentCount: '2',
    },
  },
  {
    table: 'proj_tender_totals',
    fields: {
      cashRegisterId: ID.register,
      businessDate: '2026-06-01',
      paymentType: CARD,
      currency: DKK,
      totalMinor: '3000',
      paymentCount: '2',
    },
  },
  {
    table: 'proj_tender_totals',
    fields: {
      cashRegisterId: ID.register,
      businessDate: '2026-06-02',
      paymentType: CASH,
      currency: DKK,
      totalMinor: '25000',
      paymentCount: '2',
    },
  },
  {
    table: 'proj_tender_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-01',
      paymentType: CASH,
      currency: DKK,
      totalMinor: '2500',
      paymentCount: '1',
    },
  },
  {
    table: 'proj_tender_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-01',
      paymentType: CARD,
      currency: DKK,
      totalMinor: '2500',
      paymentCount: '1',
    },
  },
  {
    table: 'proj_tender_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-02',
      paymentType: CARD,
      currency: DKK,
      totalMinor: '4000',
      paymentCount: '1',
    },
  },
  {
    table: 'proj_tender_totals',
    fields: {
      cashRegisterId: ID.registerB,
      businessDate: '2026-06-03',
      paymentType: CASH,
      currency: DKK,
      totalMinor: '1000',
      paymentCount: '1',
    },
  },
];

/** The second employee's `employee.id` (`emp_id` `1003`), inserted by `setUp`. */
const EMPLOYEE_1003 = '018f7b00-0004-7000-8000-000000000014';

/**
 * S-U2 (AC-11): `employeeId` must name the row whose `emp_id` equals the signed `empId`, so each
 * spec's `empId` is mapped to its own row rather than inheriting `aSale()`'s `ID.employee` (`1002`).
 */
function employeeIdFor(empId: string): string {
  if (empId === '1002') return ID.employee;
  if (empId === '1003') return EMPLOYEE_1003;
  throw new Error(`replay fixture: no employee row for empId ${empId}`);
}

function saleInput(spec: SaleSpec): Parameters<typeof finaliseSale>[2] {
  const id = eventId(spec.id);
  return {
    ...aSale(),
    eventId: id,
    transId: asTransId(String(id)),
    cashRegisterId: spec.register,
    employeeId: employeeIdFor(spec.empId),
    empId: spec.empId,
    occurredAt: new Date(spec.occurredAt),
    transAmntInMinor: spec.inMinor,
    transAmntExMinor: spec.exMinor,
    trainingId: spec.trainingId ?? false,
    voidTransaction: spec.voidTransaction ?? false,
    lines: spec.lines.map((line, index) => ({
      nr: String(index + 1),
      lineId: `L${String(index + 1)}`,
      lineType: 'article',
      description: 'Kaffe, stor',
      lineAmntInMinor: line.inMinor,
      lineAmntExMinor: line.exMinor,
      qnt: '1.000000',
      artId: 'COFFEE',
      taxRule: STANDARD_RATE,
    })),
    payments: spec.tenders.map((tender) => ({
      nr: tender.nr,
      paymentType: asPaymentType(tender.paymentType),
      saftPredefinedBasicId: tender.paymentType === CASH ? '12001' : null,
      amountMinor: tender.amountMinor,
      empId: tender.empId ?? spec.empId,
      ...(tender.curCode === undefined ? {} : { curCode: tender.curCode }),
      label: tender.paymentType === CASH ? 'Kontant' : 'Kort',
    })),
  };
}

// ---------------------------------------------------------------------------
// ⚠️ A REPLAY FIXTURE FOR A CORRECTION — **NOT U-4d's CORRECTION WRITER**
// ---------------------------------------------------------------------------

/**
 * Records one `correction.recorded` transaction directly, so this file can replay a stream that
 * contains one.
 *
 * *** THIS IS NOT U-4d. *** It enforces **no correction policy** — not R-11's "no corrections of
 * corrections", not the cumulative-refund ceiling, not the full-versus-partial rule. Those are
 * U-4d's and belong in `src/core/correction.ts`. This helper exists because two of U-4c's own
 * obligations cannot be exercised without a `D` transaction in the stream, and `finaliseSale` writes
 * only `SALE`:
 *
 *  * **§7 R-7's netting rule** — `C` adds and `D` subtracts. With sales alone, every amount is `C`
 *    and dropping the sign entirely would leave the projections identical. There would be no test.
 *  * **O-5's second half** — an original must precede its correction under replay even when the
 *    correction's clock ran backwards. That needs a correction whose `occurred_at` is earlier than
 *    its original's, which is exactly what this records.
 *
 * It uses the **real** allocator, the **real** signer bound to `tx`, the **real** canonical formatter
 * and the **real** renderer, so what lands in the journal is a genuinely signed, chained, numbered
 * transaction that the replay path must accept on its own terms — the digest check at §7 R-5 would
 * refuse anything else.
 */
async function recordCorrection(
  db: Db,
  options: {
    readonly id: string;
    readonly register: string;
    readonly occurredAt: string;
    readonly empId: string;
    readonly correctsTransactionId: string;
    readonly correctsTransactionNr: string;
    readonly inMinor: bigint;
    readonly exMinor: bigint;
  },
): Promise<{ readonly nr: string; readonly transactionId: string }> {
  const id = eventId(options.id);
  const occurredAt = new Date(options.occurredAt);
  const allocator = createCounterAllocator();

  return db.transaction(async (tx) => {
    const context = (
      await tx.query<{
        cvr: string;
        seller_name: string;
        register_id: string;
        location_id: string;
        location_name: string | null;
      }>(
        `SELECT c.cvr, c.name AS seller_name, r.register_id, r.location_id, l.name AS location_name
           FROM cash_register r
           JOIN company c ON c.id = r.company_id
           LEFT JOIN location l ON l.id = r.location_id
          WHERE r.id = $1 AND r.company_id = $2`,
        [options.register, COMPANY],
      )
    )[0]!;
    const segment = (
      await tx.query<{ id: string }>(
        `SELECT id FROM chain_segment
          WHERE company_id = $1 AND cash_register_id = $2 AND closed_at IS NULL`,
        [COMPANY, options.register],
      )
    )[0]!;

    const nr = await allocator.allocate(tx, COMPANY);
    const previousSignature = await chainTipSignature(tx, segment.id);

    // The Europe/Copenhagen rendering, produced once — the same rule §7 R-4 puts on finalisation.
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Copenhagen',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(occurredAt);
    const transDate = parts.slice(0, 10);
    const transTime = parts.slice(11, 19);

    const signedMessage = canonicalMessage({
      previousSignature,
      nr,
      transId: asTransId(String(id)),
      transType: 'PARTIAL_REFUND',
      transDate,
      transTime,
      empId: options.empId,
      transAmntIn: options.inMinor as MinorUnits,
      transAmntEx: options.exMinor as MinorUnits,
      registerId: context.register_id,
      companyIdent: context.cvr,
    });

    const signer = signerFor()(tx);
    const signingKeyId = await signer.currentKeyId(COMPANY, options.register);
    const issued = await signer.sign(COMPANY, options.register, signedMessage);

    // Pinned to payload VERSION 1, literally (U-K6): this hand-built correction is the stream's
    // genuine v1 event, written as the pre-v2 writer wrote it, so AC-2 replays a MIXED stream —
    // finaliseSale's v2 sales and this v1 correction — byte-identically.
    const payload = assertTransactionPayloadV1({
      schemaVersion: 1,
      transactionId: String(id),
      eventId: String(id),
      transId: String(id),
      nr,
      transType: 'PARTIAL_REFUND',
      transDate,
      transTime,
      occurredAt: occurredAt.toISOString(),
      empId: options.empId,
      currency: DKK,
      amntTp: 'D',
      transAmntInMinor: String(options.inMinor),
      transAmntExMinor: String(options.exMinor),
      voidTransaction: false,
      trainingId: false,
      correctionKind: 'partial_refund',
      correctsTransactionId: options.correctsTransactionId,
      correctsTransactionNr: options.correctsTransactionNr,
      signature: issued.signature,
      previousSignature,
      signedMessage,
      signingKeyId,
      chainSegmentId: segment.id,
      receiptContext: {
        cvr: context.cvr,
        sellerName: context.seller_name,
        ...(context.location_name === null ? {} : { locationName: context.location_name }),
        registerId: context.register_id,
      },
      lines: [
        {
          nr: '1',
          lineId: 'R1',
          lineType: 'article',
          description: 'Kaffe, stor',
          amntTp: 'D',
          lineAmntInMinor: String(options.inMinor),
          lineAmntExMinor: String(options.exMinor),
          qnt: '1.000000',
          artId: 'COFFEE',
          // AC-3 / O-30: the ORIGINAL line's rule, verbatim. Never today's rate.
          taxRule: STANDARD_RATE,
        },
      ],
      payments: [
        {
          nr: '1',
          paymentType: CASH,
          saftPredefinedBasicId: '12001',
          amountMinor: String(options.inMinor),
          empId: options.empId,
          label: 'Kontant',
        },
      ],
      // Filled in below, once the render exists. `assertTransactionPayloadV1` needs both, so the
      // render happens first against the core shape and these two are the render's own answer.
      receiptDigest: 'f'.repeat(64),
      receiptRendererVersion: RENDERER_VERSION,
    });

    const rendered = render(receiptSourceFromPayload(payload));
    const full = assertTransactionPayloadV1({
      ...payload,
      receiptDigest: rendered.digest,
      receiptRendererVersion: rendered.rendererVersion,
    });

    await append(tx, {
      eventId: id,
      companyId: COMPANY,
      locationId: context.location_id,
      cashRegisterId: options.register,
      employeeId: ID.employee,
      eventType: 'correction.recorded',
      occurredAt,
      payload: full,
      schemaVersion: 1,
      saftEventType: 'correction.recorded',
      saftPredefinedBasicId: null,
    });
    await appendTransaction(tx, {
      id: full.transactionId,
      eventId: id,
      companyId: COMPANY,
      cashRegisterId: options.register,
      nr,
      transId: asTransId(String(id)),
      transType: 'PARTIAL_REFUND',
      transDate,
      transTime,
      empId: options.empId,
      transAmntInMinor: options.inMinor as MinorUnits,
      transAmntExMinor: options.exMinor as MinorUnits,
      currency: DKK as unknown as Parameters<typeof appendTransaction>[1]['currency'],
      amntTp: 'D',
      signature: issued.signature,
      previousSignature,
      signedMessage,
      signingKeyId,
      chainSegmentId: segment.id,
      finalisedAt: occurredAt,
      voidTransaction: false,
      trainingId: false,
      saftPredefinedBasicId: null,
      receiptDigest: rendered.digest,
      receiptRendererVersion: rendered.rendererVersion,
      correctsTransactionId: options.correctsTransactionId,
      correctionKind: 'partial_refund',
    });
    for (const line of full.lines) {
      await appendTransactionLine(tx, {
        id: randomUUID(),
        transactionId: full.transactionId,
        nr: line.nr,
        lineId: line.lineId,
        lineType: line.lineType,
        lineAmntInMinor: BigInt(line.lineAmntInMinor),
        lineAmntExMinor: BigInt(line.lineAmntExMinor),
        amntTp: line.amntTp,
        artId: line.artId ?? null,
        description: line.description ?? null,
        qnt: line.qnt ?? null,
        taxRule: line.taxRule,
      });
    }
    for (const tender of full.payments) {
      await appendTransactionPayment(tx, {
        id: randomUUID(),
        transactionId: full.transactionId,
        nr: tender.nr,
        paymentType: asPaymentType(tender.paymentType),
        saftPredefinedBasicId: tender.saftPredefinedBasicId ?? null,
        amountMinor: BigInt(tender.amountMinor),
        empId: tender.empId,
        curCode: null,
        exchRt: null,
        digitalPaymentRef: null,
      });
    }
    await appendRenderedReceipt(tx, {
      id: randomUUID(),
      transactionId: full.transactionId,
      rendered,
    });
    await projectTransaction(
      tx,
      projectionSubjectFromPayload(full, { companyId: COMPANY, cashRegisterId: options.register }),
    );

    return { nr: String(nr), transactionId: full.transactionId };
  });
}

// ---------------------------------------------------------------------------
// The one expensive run
// ---------------------------------------------------------------------------

interface Recording {
  readonly events: readonly JournalEventRow[];
  readonly master: Map<string, Rows>;
  readonly incremental: Snapshot;
  readonly correctionNr: string;
}

async function recordStream(db: DbDriver): Promise<Recording> {
  for (const spec of SALES) {
    const input = saleInput(spec);
    // U-A4a: the void needs a genuine `sale.void` grant (it adds `staff.signed_in` + `authority.approved`
    // to the stream — two more events that bear no transaction).
    const authority = input.voidTransaction
      ? await grantFor(db, {
          companyId: input.companyId,
          cashRegisterId: input.cashRegisterId,
          requesterEmployeeId: input.employeeId ?? ID.employee,
          action: 'sale.void',
          forEventId: input.eventId,
          bind: {},
        })
      : undefined;
    await finaliseSale(db, deps(), authority === undefined ? input : { ...input, authority });
  }

  // Two events that bear NO transaction. Pass 1 must replay them; pass 2 must ignore them. Without
  // one of these in the stream, "pass 1 appends every event" would be untested — and the natural
  // wrong implementation (append lazily, per transaction) would silently drop them.
  await append(db, {
    eventId: eventId('e1') as EventId,
    companyId: COMPANY,
    locationId: ID.location,
    cashRegisterId: ID.register,
    employeeId: ID.employee,
    eventType: 'sale.started',
    occurredAt: new Date('2026-06-01T10:15:00.000Z'),
    payload: { note: 'a sale was begun; payload v1 does not govern this event type' },
    schemaVersion: 1,
    saftEventType: 'sale.started',
    saftPredefinedBasicId: null,
  });
  await append(db, {
    eventId: eventId('e2') as EventId,
    companyId: COMPANY,
    locationId: ID.location,
    cashRegisterId: ID.registerB,
    employeeId: null,
    eventType: 'system.clock_adjusted',
    occurredAt: new Date('2026-06-02T08:00:00.000Z'),
    payload: { skewMs: -3_600_000 },
    schemaVersion: 1,
    saftEventType: 'system.clock_adjusted',
    saftPredefinedBasicId: null,
  });

  // The correction. ⚠️ Its `occurred_at` (2026-06-01T08:00Z) is EARLIER than its original's
  // (10:15:30Z) — the D-22 clock-skew shape — while its `nr` is the highest in the stream. Retrieval
  // order therefore puts it FIRST and pass 2 puts it LAST, which is the whole of §7 R-1.
  const correction = await recordCorrection(db, {
    id: 'c1',
    register: ID.register,
    occurredAt: '2026-06-01T08:00:00.000Z',
    empId: '1002',
    correctsTransactionId: String(eventId('a1')),
    correctsTransactionNr: '1',
    inMinor: 3_000n,
    exMinor: 2_400n,
  });

  return {
    events: await readReplayStream(db, COMPANY),
    master: await captureMaster(db),
    incremental: await snapshot(db),
    correctionNr: correction.nr,
  };
}

/**
 * The driver `beforeAll` leaves behind, holding the **replayed** store.
 *
 * ⚠️ Every test in the first describe reads it, so no test before them may call `migratedDb()` — on
 * the Postgres leg that drops the schema underneath it. The refusal tests further down do exactly
 * that, deliberately, and are therefore declared last.
 */
let store: DbDriver;
let recording: Recording;
let firstReplay: ReplayResult;
let secondReplay: ReplayResult;
let afterFirst: Snapshot;
let afterSecond: Snapshot;

/**
 * The one expensive sequence, run by the AC-2 describe's own `beforeAll`.
 *
 * ⚠️ **Scoped to that describe deliberately, not to the file.** A file-level `beforeAll` fails every
 * test in the file when it throws — and it DOES throw under several mutants, because a broken replay
 * trips a constraint rather than an assertion. That silently took the independently-falsifiable
 * ordering test in the second describe down with it, so the mutant "pass 2 does not sort" killed the
 * suite without ever reaching the assertion that is supposed to catch it. Scoping the hook keeps the
 * two describes' evidence separate.
 */
async function setUp(): Promise<void> {
  const db = await migratedDb({ withSecondRegister: true });
  store = db;
  // A second employee, for `proj_seller_totals` to have more than one key. `empId` is the SAF-T
  // signed field and free text; the `employee` row is what `journal_event.employee_id` points at.
  await db.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, $3, 'Test', 'Medarbejder-' || $3::text)`, [
    EMPLOYEE_1003,
    COMPANY,
    '1003',
  ]);

  recording = await recordStream(db);

  // -- THE EMPTY STORE. Not truncated, not filtered — the schema is dropped. -----------------
  await resetPublicSchema(ownerFor(db));
  await migrate(ownerFor(db));
  await provisionMaster(db, recording.master);
  const emptyCounts = await countRows(db);
  for (const table of PROTECTED_TABLES) {
    if (emptyCounts[table] !== '0') {
      throw new Error(`the replay target is not empty: ${table} holds ${String(emptyCounts[table])} rows`);
    }
  }

  firstReplay = await replayEvents(db, COMPANY, recording.events);
  afterFirst = await snapshot(db);

  secondReplay = await replayEvents(db, COMPANY, recording.events);
  afterSecond = await snapshot(db);
  // ⚠️ O-29's sale is finalised INSIDE its own test, not here. Dropping the counter upsert makes that
  // finalisation collide on `UNIQUE (company_id, nr)` — which is exactly the hazard O-29 names — and
  // in this hook the collision would take the whole describe down before the named assertion ran.
}

afterAll(closeAll);

// ---------------------------------------------------------------------------
// AC-2
// ---------------------------------------------------------------------------

describe(`AC-2 · replay (${LEG})`, () => {
  beforeAll(setUp);

  it('the-incremental-projections-are-what-this-file-computed-by-hand', () => {
    // ⚠️ **THE ASSERTION THAT MAKES THE BYTE COMPARISON MEAN ANYTHING.** Compared against
    // `EXPECTED_PROJECTION`, computed by hand in this file from the `SALES` table — not against
    // anything the code under test produced. If the netting, the exclusions, the tender currency key
    // or the counts are wrong, this fails and every comparison below is irrelevant.
    expect(recording.incremental.dumpRows).toEqual(EXPECTED_PROJECTION);
    expect(recording.incremental.dump.length).toBeGreaterThan(500);
    expect(recording.incremental.dumpRows).toHaveLength(17);
  });

  it('two-register-interleaved-stream-replay-is-byte-identical', () => {
    // AC-2's first half, as a STRING comparison of the canonical dump (§4): each `proj_*` table
    // ordered by its primary key, every bigint as base-10 text, fixed key order, compared as bytes.
    expect(afterFirst.dump).toBe(recording.incremental.dump);
    // …and not vacuously: both sides carry the rows computed by hand above. (The count is asserted
    // by `toHaveLength` there and deliberately NOT restated here — a number in prose beside the
    // assertion that owns it is exactly what went stale twice on this branch.)
    expect(afterFirst.dumpRows).toEqual(EXPECTED_PROJECTION);
    // The record itself replayed too, row for row on all five protected tables.
    expect(afterFirst.counts).toEqual(recording.incremental.counts);
    // 13 = 9 transactions + 2 non-transaction events + the void's `staff.signed_in` and `authority.approved` (U-A4a).
    expect(afterFirst.counts['journal_event']).toBe('13');
    expect(afterFirst.counts['journal_transaction']).toBe('9');
  });

  it('replay-twice-no-duplicate-rows-no-changed-projection', () => {
    // **O-31.** Idempotent by construction: every append carries `ON CONFLICT … DO NOTHING` (§3.4)
    // and the projections are RECOMPUTED per key rather than accumulated (§7 R-7).
    expect(secondReplay.eventsAppended).toBe(0);
    expect(secondReplay.eventsAlreadyPresent).toBe(recording.events.length);
    expect(secondReplay.transactions.every((transaction) => !transaction.inserted)).toBe(true);
    expect(afterSecond.counts).toEqual(afterFirst.counts);
    expect(afterSecond.dump).toBe(afterFirst.dump);
    // The second replay minted FRESH row ids for every line, tender and receipt. Not one landed.
    expect(afterSecond.lineIds).toEqual(afterFirst.lineIds);
    expect(afterSecond.tenderIds).toEqual(afterFirst.tenderIds);
    expect(afterSecond.receiptIds).toEqual(afterFirst.receiptIds);
  });

  it('replay-does-not-reallocate-nr', () => {
    // **O-18**, by that exact name. `nr` is read from the payload (§2): a replay that re-derived it
    // would renumber the two registers' interleaved transactions the moment retrieval order differed
    // from allocation order — which, in this stream, it does.
    expect(afterFirst.nrByTransId).toEqual(recording.incremental.nrByTransId);
    expect(Object.keys(afterFirst.nrByTransId)).toHaveLength(9);
    expect(new Set(Object.values(afterFirst.nrByTransId)).size).toBe(9);
    expect(afterFirst.nrByTransId[String(eventId('a1'))]).toBe('1');
    // The correction carries the HIGHEST nr while carrying the EARLIEST `occurred_at`.
    expect(afterFirst.nrByTransId[String(eventId('c1'))]).toBe(recording.correctionNr);
    expect(recording.correctionNr).toBe('9');
  });

  it('replay-materialises-in-nr-order-not-in-retrieval-order', () => {
    // **§7 R-1, and the mechanism O-5's correction half rests on.** Pass 1 appends in retrieval
    // order (`occurred_at`, `event_id`); pass 2 materialises in numeric `nr` order. The correction's
    // clock ran backwards, so the two orders genuinely disagree in this stream — which is what makes
    // this assertion capable of failing.
    const retrieval = recording.events.map((event) => event.event_id);
    const materialised = firstReplay.transactions.map((transaction) => transaction.eventId);
    expect(firstReplay.transactions.map((transaction) => transaction.nr)).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
    ]);
    // The correction is FIRST in retrieval order and LAST in materialisation order.
    expect(retrieval[0]).toBe(String(eventId('c1')));
    expect(materialised.at(-1)).toBe(String(eventId('c1')));
    expect(materialised).not.toEqual(retrieval.filter((id) => materialised.includes(id)));
  });

  it('correction-with-skewed-clock-replays-after-its-original', () => {
    // **O-5, second half.** The correction's `occurred_at` is 2026-06-01T08:00Z and its original's is
    // 10:15:30Z, so a replay ordering on the clock would materialise the refund BEFORE the sale it
    // refunds. Ordering on `nr` cannot: every finalisation under one CVR serialises on the counter
    // row lock (§7.6), so an original always draws a lower number than its correction.
    const order = firstReplay.transactions.map((transaction) => transaction.eventId);
    const original = order.indexOf(String(eventId('a1')));
    const correction = order.indexOf(String(eventId('c1')));
    expect(original).toBeGreaterThanOrEqual(0);
    expect(correction).toBeGreaterThan(original);
    const correctionEvent = recording.events.find((event) => event.event_id === String(eventId('c1')))!;
    const originalEvent = recording.events.find((event) => event.event_id === String(eventId('a1')))!;
    expect(correctionEvent.occurred_at.getTime()).toBeLessThan(originalEvent.occurred_at.getTime());
    // And the refund is NET against the original's day, not added to it: 12 500 + 3 000 − 3 000.
    expect(
      afterFirst.dumpRows.find(
        (row) =>
          row.table === 'proj_register_day_totals' &&
          row.fields['cashRegisterId'] === ID.register &&
          row.fields['businessDate'] === '2026-06-01',
      )?.fields['totalInMinor'],
    ).toBe('12500');
  });

  it('offline-skew-incremental-equals-replay', () => {
    // **O-5, first half — D-22's scenario.** Two registers whose clocks disagree with the order they
    // finalised in: `sale.started` at 10:15:00 and the correction at 08:00 are both stamped before
    // transactions that were recorded earlier. Retrieval order is therefore NOT recording order, and
    // the projections are byte-identical anyway — because they are commutative aggregates recomputed
    // per key (§7 R-7), not a fold over an ordered stream.
    const occurredOrder = recording.events.map((event) => event.occurred_at.getTime());
    expect([...occurredOrder].sort((a, b) => a - b)).toEqual(occurredOrder);
    // The stream is genuinely skewed: the FIRST event by clock is not the first transaction by nr.
    expect(recording.events[0]?.event_id).not.toBe(String(eventId('a1')));
    expect(afterFirst.dump).toBe(recording.incremental.dump);
  });

  it('replay-with-fresh-payment-ids-does-not-double-tender-totals', () => {
    // **O-7.** `transaction_payment`'s conflict target is the business key `(transaction_id, nr)`
    // since `0002` §2 (D-21), not `id` — replay mints a fresh uuid for every tender row. Before that
    // change this stream's cash totals would have read double.
    expect(new Set(afterFirst.tenderIds).size).toBe(afterFirst.tenderIds.length);
    expect(afterFirst.counts['transaction_payment']).toBe(
      recording.incremental.counts['transaction_payment'],
    );
    const cashDayTwo = afterFirst.dumpRows.find(
      (row) =>
        row.table === 'proj_tender_totals' &&
        row.fields['cashRegisterId'] === ID.register &&
        row.fields['businessDate'] === '2026-06-02' &&
        row.fields['paymentType'] === CASH,
    );
    // a4's two IDENTICAL 125,00 cash tenders: two rows, 250,00 — not one row, and not 500,00.
    expect(cashDayTwo?.fields['totalMinor']).toBe('25000');
    expect(cashDayTwo?.fields['paymentCount']).toBe('2');
  });

  it('no-server-generated-id-is-load-bearing', () => {
    // AC-2's third clause. Every primary key U-4 writes is caller-minted; the ones that are NOT
    // deterministic (line, tender and receipt row ids) are freshly minted on replay, and the
    // projections come out byte-identical anyway.
    expect(afterFirst.lineIds).not.toEqual(recording.incremental.lineIds);
    expect(afterFirst.tenderIds).not.toEqual(recording.incremental.tenderIds);
    expect(afterFirst.receiptIds).not.toEqual(recording.incremental.receiptIds);
    expect(afterFirst.lineIds).toHaveLength(recording.incremental.lineIds.length);
    expect(afterFirst.dump).toBe(recording.incremental.dump);
    // …while the two keys that ARE load-bearing are reproduced exactly: `journal_transaction.id`
    // (the event id) and `nr`.
    expect(afterFirst.nrByTransId).toEqual(recording.incremental.nrByTransId);
  });

  it('training-transactions-excluded-from-projections', () => {
    // **O-13's projection half, J-17.** a3 is a 99,00 training ring and b2 is a 77,00 void. Both are
    // signed, chained and numbered — the journal holds them — and neither is takings.
    expect(afterFirst.counts['journal_transaction']).toBe('9');
    expect(recording.incremental.dump).toBe(afterFirst.dump);
    // Their amounts appear NOWHERE in either dump. (Belt for the structural assertion above: no
    // expected total is 9900 or 7700, and none contains either as a substring.)
    for (const dump of [recording.incremental.dump, afterFirst.dump]) {
      expect(dump).not.toContain('9900');
      expect(dump).not.toContain('7920');
      expect(dump).not.toContain('7700');
      expect(dump).not.toContain('6160');
    }
    // Register B day 1 counts ONE transaction, not two: b1 is a sale, b2 is void.
    expect(
      afterFirst.dumpRows.find(
        (row) =>
          row.table === 'proj_register_day_totals' &&
          row.fields['cashRegisterId'] === ID.registerB &&
          row.fields['businessDate'] === '2026-06-01',
      )?.fields['transactionCount'],
    ).toBe('1');
  });

  it('replayed-receipt-verifies-intact', async () => {
    // **O-24's replay half, D-86.** `verifyStoredReceipt` is strict by default: it reads the journal's
    // digest AND the version it belongs to, re-hashes the stored bytes and compares. Every replayed
    // transaction — including the correction and the excluded training and void rows, which are
    // still statutory records — reads `'intact'`. Run against the store the replay landed in.
    expect(firstReplay.transactions).toHaveLength(9);
    for (const transaction of firstReplay.transactions) {
      const integrity = await verifyStoredReceipt(store, transaction.transactionId);
      expect(integrity.status, `${transaction.nr} / ${transaction.transactionId}`).toBe('intact');
      expect(integrity.intact).toBe(true);
      expect(integrity.issuedRendererVersion).toBe(RENDERER_VERSION);
    }
  });

  it('replay-does-not-reproduce-the-server-stamps', async () => {
    // ⚠️ **A STATED LIMITATION, PROVEN BY EXECUTION so it cannot be rounded up.** Payload v1 carries
    // no `finalised_at`, no `started_at` and no `recorded_at`. They are server/caller stamps, and
    // replay therefore does NOT reproduce them: `finalised_at` becomes the event's `occurred_at`,
    // `started_at` becomes NULL, and `recorded_at` is the target's own `now()`.
    //
    // Payload v1 is CLOSED (§7.7), so widening it is a **payload v2** question and not an edit. None
    // of the three is in a projection, in the signed message or on the receipt — which is what keeps
    // AC-2's claim true while this stands. Reported as a finding, not as a defect fixed in passing.
    const rows = await store.query<{
      trans_date: string;
      finalised_at: Date;
      started_at: Date | null;
      occurred_at: Date;
    }>(
      `SELECT t.trans_date, t.finalised_at, t.started_at, e.occurred_at
         FROM journal_transaction t
         JOIN journal_event e ON e.event_id = t.event_id
        WHERE t.company_id = $1 AND t.nr = '1'`,
      [COMPANY],
    );
    const row = rows[0]!;
    expect(row.started_at).toBeNull();
    expect(row.finalised_at.toISOString()).toBe(row.occurred_at.toISOString());
    // …and `finalised_at` is NOT what the incremental run recorded, which was the fixed test clock.
    expect(row.finalised_at.toISOString()).not.toBe('2026-06-01T12:00:00.000Z');
    // The signed values, by contrast, ARE reproduced exactly — that is the line between the two.
    expect(row.trans_date).toBe('2026-06-01');
  });

  it('projection-upserts-do-not-trip-the-append-only-guard', () => {
    // U4-BRIEF §2's closing requirement: projection upserts on `proj_*` are legal (§7.5) and U-4c must
    // SHOW the guard does not false-positive on them. Checked with U-1's own scanner, not a regex
    // written here — and the statements do name `journal_transaction` in their `FROM`, which is
    // exactly the shape a sloppier pattern would have flagged.
    // The spelled-out counts in this file's own prose, made assert-backed (F-3): "the three
    // recomputations", "the five protected tables", "the six tables R-6 calls master data". Each is a
    // number stated in a comment, and each is now checked — including against U-1's own
    // `JOURNAL_TABLES`, so the five cannot drift apart from the guard they mirror.
    expect(Object.keys(PROJECTION_STATEMENTS)).toHaveLength(3);
    expect([...PROTECTED_TABLES]).toEqual([...JOURNAL_TABLES]);
    expect(MASTER_TABLES).toHaveLength(6);
    for (const [name, sql] of Object.entries(PROJECTION_STATEMENTS)) {
      expect(findJournalMutations(sql), name).toEqual([]);
      expect(sql).toMatch(/DO UPDATE/);
      expect(sql).toMatch(/FROM (journal_transaction|transaction_payment)/);
    }
  });

  it('replay-imports-no-allocator-and-no-key-material', async () => {
    // **O-18's structural half**, and the ESCALATION §1 tripwire for this file. "Replay does not
    // allocate" and "replay loads no key" are claims a comment cannot keep, so they are asserted over
    // the import graph. `nr` travels in the payload and the signature is written verbatim.
    const { readFile } = await import('node:fs/promises');
    const { resolve } = await import('node:path');
    const source = await readFile(resolve(import.meta.dirname, '../../src/core/replay.ts'), 'utf8');
    // Comments stripped: this file's own prose names all of these, on purpose.
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const forbidden of [
      /from '\.\.\/numbering\//,
      /from '\.\.\/signing\/dev-key-driver'/,
      /from '\.\.\/signing\/key-store'/,
      /from '\.\.\/format\/canonical'/,
      /\ballocate\s*\(/,
      /\bprivateKey/i,
      /FROM\s+signing_key\b/i,
    ]) {
      expect(code, String(forbidden)).not.toMatch(forbidden);
    }
    // And the two things it MUST read from the payload are actually read from it.
    expect(code).toMatch(/nr:\s*payload\.nr as ConsecutiveNumber/);
    expect(code).toMatch(/signature:\s*payload\.signature/);
  });

  it('finalise-after-replay-continues-the-series', async () => {
    // **O-29, §7 R-6.** Replay upserts `next_value = GREATEST(existing, max(nr) + 1)`. Without it the
    // counter would still be at 1 in the replayed store and the next real sale would collide on
    // `UNIQUE (company_id, nr)` — at a till, on a café's first sale after a restore. The sale is
    // finalised HERE rather than in the hook so that collision fails this test by name.
    expect(firstReplay.counterNextValue).toBe('10');
    expect(afterFirst.counter).toBe('10');
    const next = await finaliseSale(store, deps(), saleInput({ ...SALES[0]!, id: 'a9' }));
    expect(next.nr).toBe('10');
    expect(await counterNextValue(store)).toBe('11');
  });

  it('business-date-is-the-signed-copenhagen-date-not-the-utc-date', () => {
    // **§7 R-7's first rule**, and the reason `b4` is in the stream. `b4` occurred at 22:30 UTC on
    // 2026-06-02, which is 00:30 Europe/Copenhagen on 06-03. `business_date` is `trans_date` — the
    // rendering that was SIGNED — so the sale belongs to the 06-03 trading day, which is also the day
    // the café's own Z report will claim it on. Re-deriving it from `occurred_at` would put it on
    // 06-02, and every other instant in this stream renders to the same date either way, so this row
    // is the only thing standing between that mutation and a green suite.
    const late = recording.events.find((event) => event.event_id === String(eventId('b4')))!;
    expect(late.occurred_at.toISOString().slice(0, 10)).toBe('2026-06-02');
    for (const dump of [recording.incremental.dumpRows, afterFirst.dumpRows]) {
      const row = dump.find(
        (candidate) =>
          candidate.table === 'proj_register_day_totals' &&
          candidate.fields['cashRegisterId'] === ID.registerB &&
          candidate.fields['totalInMinor'] === '1000',
      );
      expect(row?.fields['businessDate']).toBe('2026-06-03');
    }
    // …and there is no 06-02 row on register B carrying b4's money.
    expect(
      afterFirst.dumpRows.find(
        (row) =>
          row.table === 'proj_register_day_totals' &&
          row.fields['cashRegisterId'] === ID.registerB &&
          row.fields['businessDate'] === '2026-06-02',
      )?.fields['totalInMinor'],
    ).toBe('4000');
  });

  it('the-second-replay-really-re-attempts-every-append', async () => {
    // ⚠️ **Without this, `replay-twice-…` would pass for the wrong reason.** A replay that SKIPPED the
    // lines, tenders and receipt whenever the header was already present would leave every row count
    // and every row id unchanged too — and would be asserting that nothing ran, not that the appends
    // no-op. So a third replay is run through a recording `Db`, and the statements are counted.
    const statements: string[] = [];
    const recorder = (inner: Db): Db => ({
      query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
        statements.push(sql.replace(/\s+/g, ' ').trim());
        return inner.query<T>(sql, params);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> =>
        inner.transaction<T>((tx) => fn(recorder(tx))),
    });

    const before = await snapshot(store);
    const third = await replayEvents(recorder(store), COMPANY, recording.events);
    const after = await snapshot(store);

    const count = (pattern: RegExp): number =>
      statements.filter((sql) => pattern.test(sql)).length;
    // Every append was ATTEMPTED, and the counts are EXACT (F-3): a `toBeGreaterThanOrEqual` let a
    // stated number go stale unchallenged, which is the one failure mode this branch has already had
    // twice. 11 events, 9 headers, 10 lines (a4 has two), 12 tenders (b1, a2 and a4 have two each),
    // 9 receipts — and every literal is cross-checked against the STREAM below (not against the
    // store's row counts, which by this point also hold O-29's sale), so neither this comment nor
    // these literals can drift from `SALES` without a test going red.
    expect(count(/^INSERT INTO journal_event/i)).toBe(13); // U-A4a: + signed_in + authority.approved
    expect(count(/^INSERT INTO journal_transaction/i)).toBe(9);
    expect(count(/^INSERT INTO transaction_line/i)).toBe(10);
    expect(count(/^INSERT INTO transaction_payment/i)).toBe(12);
    expect(count(/^INSERT INTO rendered_receipt/i)).toBe(9);

    // …and the literals above are tied to the STREAM, not restated beside it. A count derived from
    // `recording.events` cannot go stale when a sale is added to `SALES`, and the four `toBe`s below
    // fail if the derivation and the literals ever disagree. (Deliberately NOT the store's own row
    // counts: by the time this test runs, O-29's sale has landed too, so the store holds one more
    // transaction than the stream does — which is exactly the kind of off-by-one a stated number
    // hides.)
    const bearing = recording.events.filter((event) =>
      TRANSACTION_BEARING_EVENT_TYPES.includes(event.event_type),
    );
    const payloads = bearing.map((event) => assertTransactionPayload(event.payload));
    expect(recording.events.length).toBe(13);
    expect(recording.events.filter((event) => event.event_type === 'authority.approved')).toHaveLength(1);
    expect(bearing.length).toBe(9);
    expect(payloads.reduce((n, payload) => n + payload.lines.length, 0)).toBe(10);
    expect(payloads.reduce((n, payload) => n + payload.payments.length, 0)).toBe(12);
    expect(count(/^INSERT INTO journal_event/i)).toBe(recording.events.length);
    expect(count(/^INSERT INTO journal_transaction/i)).toBe(bearing.length);
    expect(count(/^INSERT INTO transaction_line/i)).toBe(
      payloads.reduce((n, payload) => n + payload.lines.length, 0),
    );
    expect(count(/^INSERT INTO transaction_payment/i)).toBe(
      payloads.reduce((n, payload) => n + payload.payments.length, 0),
    );
    expect(count(/^INSERT INTO rendered_receipt/i)).toBe(bearing.length);
    // …and every one of them no-opped: `ON CONFLICT … DO NOTHING` on the business key (§3.4).
    expect(third.eventsAppended).toBe(0);
    expect(after.counts).toEqual(before.counts);
    expect(after.lineIds).toEqual(before.lineIds);
    expect(after.tenderIds).toEqual(before.tenderIds);
    expect(after.dump).toBe(before.dump);
  });

  it('replay-never-moves-the-counter-backwards', async () => {
    // **§7 R-6's `GREATEST`**, and the branch the first replay cannot reach: into an empty store the
    // upsert takes the INSERT path, so `DO UPDATE` never runs and an assignment would look identical.
    // Here the counter is already at 10 (a real sale landed after the replay), and replaying the OLD
    // stream — whose highest `nr` is 9 — must not pull it back to 10 from above or hand out a number
    // that is already taken.
    expect(await counterNextValue(store)).toBe('11');
    const again = await replayEvents(store, COMPANY, recording.events);
    expect(again.counterNextValue).toBe('11');
    expect(await counterNextValue(store)).toBe('11');
  });
});

// ---------------------------------------------------------------------------
// What replay REFUSES
// ---------------------------------------------------------------------------

/**
 * ⚠️ Everything below calls `migratedDb()`, which **drops the public schema** on the Postgres leg.
 * These describes must stay AFTER the AC-2 block, which reads the store `beforeAll` left behind.
 */
describe(`AC-2 · what replay refuses (${LEG})`, () => {
  /**
   * ⚠️ **ONE driver for this whole describe, reused. Here is what that is and is not measured on.**
   *
   * Each `migratedDb()` boots a *separate* in-process PGlite — a whole WASM Postgres — and
   * `finalise-fixture.ts` keeps every one of them open until `closeAll()` in `afterAll`, by design.
   * The eight tests below each wanted their own empty store, so the first version of this file left
   * **nine live WASM instances resident at once**. Reusing one driver and re-migrating per test is the
   * same isolation those tests already relied on, at one ninth of the memory, and it took this file
   * from **11.0 s to 5.6 s** locally.
   *
   * ⚠️ **CORRECTION, AND IT MATTERS MORE THAN THE CHANGE.** The commit that made this change claimed
   * CI evidence for it — that the PGlite leg had gone from about 3½ minutes to still running at 45,
   * and that a run had to be cancelled. **That measurement is false and no such slowdown was ever
   * observed.** Run `36316972348` ran 11:49:29Z → 11:51:59Z, **two and a half minutes**, and was
   * cancelled by hand on a misread of repeated "in_progress" polls whose waits had not actually
   * elapsed. The healthy run before it took 8m03s end to end. So: the memory reduction is real and
   * the local timing is real; **the CI slowdown was invented by inference and never happened.**
   */
  let refusalStore: DbDriver;

  beforeAll(async () => {
    refusalStore = await migratedDb();
  });

  /** A genuinely empty, freshly seeded store on the one driver: schema dropped, re-migrated, seeded. */
  async function freshStore(options: Parameters<typeof seed>[1] = {}): Promise<DbDriver> {
    await resetPublicSchema(ownerFor(refusalStore));
    await migrate(ownerFor(refusalStore));
    await seed(refusalStore, options);
    return refusalStore;
  }

  /** One sale, then a genuinely empty store with the master data provisioned. */
  async function oneSale(options: { readonly provision: boolean }): Promise<{
    readonly db: DbDriver;
    readonly events: JournalEventRow[];
  }> {
    const db = await freshStore();
    await finaliseSale(db, deps(), saleInput(SALES[0]!));
    const events = await readReplayStream(db, COMPANY);
    const master = await captureMaster(db);
    await resetPublicSchema(ownerFor(db));
    await migrate(ownerFor(db));
    if (options.provision) await provisionMaster(db, master);
    return { db, events };
  }

  it('replay-refuses-a-payload-whose-renderer-version-is-not-the-issued-one', async () => {
    // **§7 R-5.** Replay re-renders from the payload and refuses to store bytes that are not the
    // document that was issued. The alternative — writing today's bytes under yesterday's version —
    // would put a different document in `rendered_receipt` while `verifyStoredReceipt` reported
    // `'intact'`, which is the worst available outcome for AC-15.
    const { db, events } = await oneSale({ provision: true });
    const tampered = events.map((event) => ({
      ...event,
      payload: {
        ...(event.payload as Record<string, unknown>),
        receiptRendererVersion: 'text-40col-da-v1',
      },
    }));
    await expect(replayEvents(db, COMPANY, tampered)).rejects.toThrow(ReplayReceiptMismatchError);
    // Nothing was written: the whole replay is one transaction.
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-a-payload-whose-digest-is-not-what-re-rendering-produces', async () => {
    // The same guard on the other half of §7 R-5's pair. A digest that disagrees at the SAME renderer
    // version is more serious than a version bump: it would mean the renderer is no longer
    // deterministic (P-D5), or the payload has been edited.
    const { db, events } = await oneSale({ provision: true });
    const tampered = events.map((event) => ({
      ...event,
      payload: { ...(event.payload as Record<string, unknown>), receiptDigest: '0'.repeat(64) },
    }));
    await expect(replayEvents(db, COMPANY, tampered)).rejects.toThrow(ReplayReceiptMismatchError);
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-a-store-whose-master-data-is-not-provisioned', async () => {
    // **§7 R-6, and the sentence no summary may soften: 2b does NOT claim restore-from-events.**
    // `company`, `location`, `cash_register`, `employee`, `signing_key` and `chain_segment` are master
    // data. Replay names the missing table rather than surfacing a foreign-key error from inside a
    // wasm driver — and it refuses BEFORE writing anything.
    const { db, events } = await oneSale({ provision: false });
    await expect(replayEvents(db, COMPANY, events)).rejects.toThrow(ReplayMasterDataMissingError);
    await expect(replayEvents(db, COMPANY, events)).rejects.toThrow(/company/);
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-an-event-belonging-to-another-company', async () => {
    // The tenant boundary, one layer out from D-99's finding. A stream is replayed per CVR, and an
    // event from somebody else in the middle of it would put another café's signed record — and its
    // printable receipt — into this store, counted into this store's projections.
    const { db, events } = await oneSale({ provision: true });
    const foreign = events.map((event) => ({
      ...event,
      company_id: '018f7b00-0004-7000-8000-0000000000ff',
    }));
    await expect(replayEvents(db, COMPANY, foreign)).rejects.toThrow(
      /event-belongs-to-another-company/,
    );
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-a-payload-under-the-wrong-event', async () => {
    // The payload IS the replay source (§7 R-3), so a payload sitting under another event's id would
    // replay one transaction under another's identity — with that transaction's `nr`, signature and
    // receipt. Refused by name.
    const { db, events } = await oneSale({ provision: true });
    const swapped = events.map((event) => ({
      ...event,
      payload: { ...(event.payload as Record<string, unknown>), eventId: String(eventId('ff')) },
    }));
    await expect(replayEvents(db, COMPANY, swapped)).rejects.toThrow(/payload-names-another-event/);
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-a-stream-with-two-events-claiming-one-nr', async () => {
    // `UNIQUE (company_id, nr)` would catch it as a constraint violation. Refused here instead,
    // before anything is written, because pass 2 SORTS on `nr` (§7 R-1) and a tie has no order — so
    // the materialisation order would be whatever the sort happened to do.
    const { db, events } = await oneSale({ provision: true });
    const original = events.find((event) => event.event_type === 'sale.finalised')!;
    const twin: JournalEventRow = {
      ...original,
      event_id: String(eventId('ee')),
      payload: {
        ...(original.payload as Record<string, unknown>),
        eventId: String(eventId('ee')),
        transactionId: String(eventId('ee')),
      },
    };
    await expect(replayEvents(db, COMPANY, [...events, twin])).rejects.toThrow(
      /duplicate-nr-in-stream/,
    );
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  // -------------------------------------------------------------------------
  // F-1 and F-2 — the refusal branches that had no test at all
  // -------------------------------------------------------------------------
  //
  // ⚠️ **"24 mutants, 24 killed" was never branch coverage, and must never be reported as if it
  // were.** A mutation pass only probes the lines a test already reaches. Four refusals that CONTRACT
  // §7.13 advertises to callers — `duplicate-event-in-stream`, `duplicate-transaction-id-in-stream`,
  // `nr-exceeds-counter-range` and `transaction-event-without-register` — had no test at all, so
  // turning any of their guards into a `continue` would have left the suite green while a stream with
  // a duplicated `event_id` silently materialised one fewer transaction and `eventsRead` still
  // reported the full count.

  /**
   * A crafted payload that is still SELF-CONSISTENT: re-rendered, so its digest and renderer version
   * are the ones replay will compute.
   *
   * Without it, every crafted payload trips `ReplayReceiptMismatchError` at §7 R-5 *first*, and a test
   * aimed at a later branch would pass for a reason that has nothing to do with the branch — the
   * green-for-the-wrong-reason shape this run has been bitten by three times. It weakens no check: it
   * satisfies §7 R-5 honestly so that the branch under test is the one that fires.
   */
  function recraft(payload: unknown, overrides: Record<string, unknown>): Record<string, unknown> {
    const merged = { ...(payload as Record<string, unknown>), ...overrides };
    const rendered = render(receiptSourceFromPayload(merged as unknown as TransactionPayloadCoreV1));
    return { ...merged, receiptDigest: rendered.digest, receiptRendererVersion: rendered.rendererVersion };
  }

  it('replay-refuses-a-stream-containing-the-same-event-twice', async () => {
    // **F-1.** The event id is THE dedup key (§2), so a stream carrying it twice is not a stream this
    // store can have produced. Refused rather than skipped: skipping would let `eventsRead` report a
    // count that does not match what was materialised.
    const { db, events } = await oneSale({ provision: true });
    await expect(replayEvents(db, COMPANY, [...events, events[0]!])).rejects.toThrow(
      /duplicate-event-in-stream/,
    );
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-two-events-claiming-one-transaction-id', async () => {
    // **F-1.** `payload.transactionId` becomes `journal_transaction.id`, a PRIMARY KEY. The twin carries
    // a distinct `nr`, so the `nr` guard passes and this is the branch that must fire.
    const { db, events } = await oneSale({ provision: true });
    const original = events.find((event) => event.event_type === 'sale.finalised')!;
    const twin: JournalEventRow = {
      ...original,
      event_id: String(eventId('ee')),
      payload: recraft(original.payload, { eventId: String(eventId('ee')), nr: '2' }),
    };
    await expect(replayEvents(db, COMPANY, [...events, twin])).rejects.toThrow(
      /duplicate-transaction-id-in-stream/,
    );
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-an-nr-past-the-counter-range', async () => {
    // **F-1.** SAF-T types `nr` as `IdentificationString36`, so a 19-digit value is expressible;
    // `consecutive_number_counter.next_value` is a `bigint`, so it is not one this product can continue
    // the series from. Named here rather than surfacing as a numeric overflow from inside the driver.
    //
    // ⚠️ The guard lives in `upsertCounter`, which runs at the END of the replay transaction — after
    // every append. So this also exercises the rollback: the journal rows are written, then unwound.
    const { db, events } = await oneSale({ provision: true });
    const huge = events.map((event) =>
      event.event_type === 'sale.finalised'
        ? { ...event, payload: recraft(event.payload, { nr: '9223372036854775807' }) }
        : event,
    );
    await expect(replayEvents(db, COMPANY, huge)).rejects.toThrow(/nr-exceeds-counter-range/);
    const counts = await countRows(db);
    expect(counts['journal_event']).toBe('0');
    expect(counts['journal_transaction']).toBe('0');
  });

  it('replay-refuses-a-transaction-bearing-event-with-no-cash-register', async () => {
    // **F-1.** `journal_event.cash_register_id` is NULLABLE — a `system.clock_adjusted` legitimately has
    // none — but `journal_transaction.cash_register_id` is `NOT NULL` and the signature chain is per
    // register. A transaction-bearing event naming no register names no chain.
    const { db, events } = await oneSale({ provision: true });
    const homeless = events.map((event) =>
      event.event_type === 'sale.finalised' ? { ...event, cash_register_id: null } : event,
    );
    await expect(replayEvents(db, COMPANY, homeless)).rejects.toThrow(
      /transaction-event-without-register/,
    );
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-a-correction-whose-original-is-in-neither-the-stream-nor-the-store', async () => {
    // **F-2.** `journal_transaction.corrects_transaction_id` is a foreign key, so this already failed —
    // with a raw `journal_transaction_corrects_transaction_id_fkey` from inside the WASM driver, which
    // is exactly the outcome `ReplayMasterDataMissingError`'s own docblock says this module exists to
    // prevent. Six refusals named themselves; this one did not. **Replaying one register of a
    // multi-register CVR is the likely way to reach it.**
    const { db, events } = await oneSale({ provision: true });
    const orphan = events.map((event) =>
      event.event_type === 'sale.finalised'
        ? {
            ...event,
            payload: recraft(event.payload, {
              correctionKind: 'partial_refund',
              correctsTransactionId: '018f7b00-0004-7000-8000-0000000000fe',
              amntTp: 'D',
            }),
          }
        : event,
    );
    await expect(replayEvents(db, COMPANY, orphan)).rejects.toThrow(/corrects-transaction-not-found/);
    // …and it NAMES what is missing, which is the whole of the finding.
    await expect(replayEvents(db, COMPANY, orphan)).rejects.toThrow(/0000000000fe/);
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-a-correction-numbered-below-its-own-original', async () => {
    // **F-2's added narrowing, and it is reported as an addition rather than as part of the finding.**
    // Presence in the stream is not enough: pass 2 sorts on `nr`, so a correction with a LOWER `nr`
    // than its original would still be materialised first and the foreign key would fire — the same
    // unnamed driver error, one step along. No real stream can do this (both are serialised on the
    // per-CVR counter lock at finalisation and the original goes first), so this refuses only a stream
    // this product cannot have produced.
    const { db, events } = await oneSale({ provision: true });
    const original = events.find((event) => event.event_type === 'sale.finalised')!;
    const originalId = (original.payload as { transactionId: string }).transactionId;
    const renumbered: JournalEventRow = { ...original, payload: recraft(original.payload, { nr: '2' }) };
    const correction: JournalEventRow = {
      ...original,
      event_id: String(eventId('ed')),
      event_type: 'correction.recorded',
      payload: recraft(original.payload, {
        eventId: String(eventId('ed')),
        transactionId: String(eventId('ed')),
        // A distinct `trans_id` too: `UNIQUE (company_id, trans_id)` is a SECOND identity constraint,
        // and cloning a payload without moving it refuses for the wrong reason.
        transId: String(eventId('ed')),
        nr: '1',
        amntTp: 'D',
        correctionKind: 'partial_refund',
        correctsTransactionId: originalId,
      }),
    };
    await expect(replayEvents(db, COMPANY, [renumbered, correction])).rejects.toThrow(
      /correction-precedes-its-original/,
    );
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-refuses-a-correction-that-corrects-itself', async () => {
    // **F-2.** A `corrects_transaction_id` pointing at its own row is a self-reference the foreign key
    // would happily accept, and it is not a correction of anything.
    const { db, events } = await oneSale({ provision: true });
    const selfish = events.map((event) => {
      if (event.event_type !== 'sale.finalised') return event;
      const id = (event.payload as { transactionId: string }).transactionId;
      return {
        ...event,
        payload: recraft(event.payload, {
          correctionKind: 'partial_refund',
          correctsTransactionId: id,
          amntTp: 'D',
        }),
      };
    });
    await expect(replayEvents(db, COMPANY, selfish)).rejects.toThrow(/correction-corrects-itself/);
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-accepts-a-correction-whose-original-is-already-in-the-target', async () => {
    // **F-2's other side, and what makes the refusal above meaningful rather than merely strict.** A
    // correction replayed into a store that ALREADY holds its original must succeed — that is the
    // incremental-restore case, and a pre-check that refused it would be worse than the raw
    // foreign-key error it replaces.
    const db = await freshStore();
    await finaliseSale(db, deps(), saleInput(SALES[0]!));
    const sale = (await readReplayStream(db, COMPANY))[0]!;
    const original = sale.payload as { transactionId: string; signature: string };
    const originalId = original.transactionId;
    const correction: JournalEventRow = {
      ...sale,
      event_id: String(eventId('ec')),
      event_type: 'correction.recorded',
      payload: recraft(sale.payload, {
        eventId: String(eventId('ec')),
        transactionId: String(eventId('ec')),
        // See the note above: `UNIQUE (company_id, trans_id)` is its own identity constraint.
        transId: String(eventId('ec')),
        // …and it CHAINS from the original, as a real correction does:
        // `UNIQUE (chain_segment_id, previous_signature)` refuses two rows claiming one predecessor.
        previousSignature: original.signature,
        nr: '2',
        amntTp: 'D',
        correctionKind: 'partial_refund',
        correctsTransactionId: originalId,
      }),
    };
    // ONLY the correction is replayed. Its original is not in this stream; it is already in the store.
    const result = await replayEvents(db, COMPANY, [correction]);
    expect(result.transactions.map((transaction) => transaction.nr)).toEqual(['2']);
    expect((await countRows(db))['journal_transaction']).toBe('2');
  });

  it('replay-refuses-a-payload-carrying-a-key-version-1-does-not-know', async () => {
    // §7.7: **version 1 is CLOSED. An unknown key is REFUSED, not carried.** The payload is validated
    // on write AND on read-back (§7 R-3), and replay is the read-back path — so a key this validator
    // cannot account for is a key it cannot promise to reproduce in year five.
    const { db, events } = await oneSale({ provision: true });
    // Since U-K6 the sale is written as version 2, which is closed the same way; the same event
    // relabelled as version 1 (its lines state neither v2 key) is held to version 1's key set.
    for (const version of [2, 1]) {
      const widened = events.map((event) => ({
        ...event,
        schema_version: version,
        payload: {
          ...(event.payload as Record<string, unknown>),
          schemaVersion: version,
          roundingTender: 'true',
        },
      }));
      await expect(replayEvents(db, COMPANY, widened)).rejects.toThrow(
        new RegExp(`roundingTender.*not part of transaction payload version ${String(version)}`, 's'),
      );
    }
    expect((await countRows(db))['journal_event']).toBe('0');
  });

  it('replay-orders-by-nr-even-with-no-correction-in-the-stream', async () => {
    // ⚠️ **THIS TEST EXISTS BECAUSE OF A MUTATION RESULT, and the reason belongs in the file.**
    // `replay-materialises-in-nr-order-not-in-retrieval-order` cannot actually fail in the main
    // stream: removing the `nr` sort kills that replay in `beforeAll` with
    // `journal_transaction_corrects_transaction_id_fkey`, because the correction reaches the INSERT
    // before the transaction it corrects exists. That is a **second, stronger** line of defence and it
    // is good news — but it means the ordering ASSERTION is never reached, so on its own it proves
    // nothing about the sort.
    //
    // Here there is no correction, so no foreign key can fire, and the ordering assertion is the only
    // thing standing: two sales on two registers whose clocks disagree with the order they finalised
    // in. Retrieval order is `nr` 2 then `nr` 1; materialisation order must be 1 then 2.
    const db = await freshStore({ withSecondRegister: true });
    const base = SALES[0]!;
    const first = await finaliseSale(
      db,
      deps(),
      saleInput({ ...base, id: 'e5', occurredAt: '2026-06-05T12:00:00.000Z' }),
    );
    const second = await finaliseSale(
      db,
      deps(),
      saleInput({
        ...base,
        id: 'e6',
        register: ID.registerB,
        // EARLIER than the sale that was finalised before it — a till that buffered offline (C3).
        occurredAt: '2026-06-05T08:00:00.000Z',
      }),
    );
    expect(first.nr).toBe('1');
    expect(second.nr).toBe('2');

    const events = await readReplayStream(db, COMPANY);
    // Retrieval order really is the reverse of `nr` order, or this test proves nothing.
    expect(events.map((event) => event.event_id)).toEqual([String(eventId('e6')), String(eventId('e5'))]);

    const master = await captureMaster(db);
    await resetPublicSchema(ownerFor(db));
    await migrate(ownerFor(db));
    await provisionMaster(db, master);
    const result = await replayEvents(db, COMPANY, events);

    expect(result.transactions.map((transaction) => transaction.nr)).toEqual(['1', '2']);
    expect(result.transactions.map((transaction) => transaction.eventId)).toEqual([
      String(eventId('e5')),
      String(eventId('e6')),
    ]);
  });

  it('a-tender-in-another-currency-gets-its-own-projection-key', async () => {
    // §7.12's `COALESCE(cur_code, currency)`, on the one shape that distinguishes it from reading the
    // transaction's currency: a tender whose `cur_code` is NOT the transaction's. `amount_minor` is
    // denominated in the tender's currency, so merging the two keys would add euros to kroner inside
    // one `total_minor` — a figure a Z report reads.
    //
    // ⚠️ **A NOTE ON THE SHAPE, not a claim that it is the right one.** §4.3 carries `cur_code` and
    // `exch_rt` as real optional columns, and §7 R-8 requires Σ `amountMinor` to equal the inclusive
    // header **exactly** — which means 2b today treats every tender magnitude as comparable to the
    // header regardless of its currency. So this sale is *accepted* by the current boundary. Whether
    // it *should* be is the **tender item's** (item 4) question, alongside cash rounding; §7.12's
    // COALESCE is what keeps the two currencies from being silently added together until it answers.
    const db = await freshStore();
    const base = SALES[0]!;
    await finaliseSale(
      db,
      deps(),
      saleInput({
        ...base,
        id: 'd1',
        inMinor: 2_000n,
        exMinor: 1_600n,
        lines: [{ inMinor: 2_000n, exMinor: 1_600n }],
        tenders: [
          { nr: '1', paymentType: CASH, amountMinor: 1_500n },
          { nr: '2', paymentType: CASH, amountMinor: 500n, curCode: 'EUR' },
        ],
      }),
    );
    const rows = (await projectionDumpRows(db, COMPANY)).filter(
      (row) => row.table === 'proj_tender_totals',
    );
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => [row.fields['currency'], row.fields['totalMinor']])).toEqual([
      ['DKK', '1500'],
      ['EUR', '500'],
    ]);
    // Not one row of 2 000 with the currencies collapsed.
    expect(rows.some((row) => row.fields['totalMinor'] === '2000')).toBe(false);
  });
});
