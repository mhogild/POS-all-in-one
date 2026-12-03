/**
 * S-T2 (item 6, RESEARCH §6 / PLAN §5): crash safety across several payments. TEST-ONLY spike on U-T0's
 * branch — no `src/` change. PGlite leg only (skips when DATABASE_URL is set); same D-645 CHECK widening
 * in its own test DB. Mechanism: a fault-injecting `DbDriver` wrapper (precedent
 * tests/checkout/session.test.ts:179-205) and a counting port. "Restart" = drop the prototype service
 * instance and rebuild over the SAME driver (D-640). After each kill: restart, rebuild, assert, retry.
 *
 * Kill points (RESEARCH §6, AC-12/AC-18): K1 after `sale.part_declared` commits; K2 after a non-closing
 * `sale.tender_taken` commits, before the answer; K3 closing leg approved by the port, `finaliseSale`
 * fails before commit; K4 `finaliseSale` commits, then a throw; K5 the answer was lost after return.
 *
 * D-684: each K2 leg write takes the company counter row FOR UPDATE first via item 7's
 * `lockCompanyCounter` (on main). D-714: the port call is made BEFORE and OUTSIDE the transaction.
 *
 * Invariant (all points): every order line is on exactly one of {a finalised sale, open on the order, a
 * declared part}. Also: AC-17's rounding-only close finalises; each payment's empId is its taker.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EVENT_TYPES, asEventId, asPaymentType, type EventId, type EventType } from '../../src/contract/types';
import { finaliseSale, type FinaliseSaleInput } from '../../src/core/finalise';
import type { Db, DbDriver } from '../../src/db/port';
import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../src/checkout/events';
import { lockCompanyCounter } from '../../src/numbering/counter-allocator';
import { append } from '../../src/journal/repository';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb, STANDARD_RATE } from '../core/finalise-fixture';
import { rebuildOpenOrdersPrototype } from './spike-support/rebuild-prototype';

const itP = LEG === 'PGlite' ? it : it.skip;

const E1 = ID.employee;
const OA = '018f7b00-00bb-7000-8000-0000000000a1'; const SA = eventId('1a0');
const OB = '018f7b00-00bb-7000-8000-0000000000b1'; const SB = eventId('1b0');
const P1 = eventId('1c1');                                   // order A's declared part (saleEventId of the part)
const LEG1 = '018f7b00-00bb-7000-8000-0000000000e1';         // leg on the part, card 500
const LEG2 = '018f7b00-00bb-7000-8000-0000000000e2';         // order-level leg, cash 1000
const LEG3 = '018f7b00-00bb-7000-8000-0000000000e3';         // closing leg, card 2000 (order-level remainder)
const LEG4 = '018f7b00-00bb-7000-8000-0000000000e4';         // order B closing cash leg (rounding)

let db: DbDriver;
let portCalls = 0;

const counterValue = async (): Promise<string> => {
  const rows = await db.query<{ v: string }>('SELECT next_value::text AS v FROM consecutive_number_counter WHERE company_id = $1', [ID.company]);
  return rows[0]?.v ?? 'none';
};

const put = async (suffix: string, type: string, payload: Record<string, unknown>): Promise<void> => {
  await db.transaction((tx) => append(tx, {
    eventId: eventId(suffix), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
    employeeId: E1, eventType: type as EventType, occurredAt: new Date('2026-06-01T09:00:00.000Z'),
    payload, schemaVersion: 1, saftEventType: type, saftPredefinedBasicId: null,
  }));
};

const lineV2 = (orderId: string, seq: number, lineId: string, amnt: string) => ({
  orderId, orderLineId: lineId, productId: 'P-TEST', variantId: 'V-TEST', artId: 'COFFEE', artGroupId: 'AG-1',
  description: `Vare ${lineId}`, qnt: '1.000000', orderSeq: seq, unitPriceInclMinor: amnt,
  lineAmntInMinor: amnt, lineAmntExMinor: String(BigInt(amnt) * 4n / 5n), taxRule: STANDARD_RATE, options: [],
});

beforeAll(async () => {
  if (LEG !== 'PGlite') return;
  db = await migratedDb();
  const names = [...EVENT_TYPES, ...Object.values(OPEN_ORDER_EVENT_TYPE)];
  await db.query('ALTER TABLE journal_event DROP CONSTRAINT IF EXISTS journal_event_event_type_chk');
  await db.query(`ALTER TABLE journal_event ADD CONSTRAINT journal_event_event_type_chk CHECK (event_type IN (${names.map((n) => `'${n}'`).join(',')}))`);
  // Order A: L1 3500 + L2 2000 = 5500 due. Order B: one 1025 line (10,25 — AC-17's rounding-only close).
  await put('101', PREFINAL_EVENT_TYPE.started, { orderId: OA, saleEventId: String(SA) });
  await put('102', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OA, 1, 'L1', '3500'));
  await put('103', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OA, 2, 'L2', '2000'));
  await put('104', OPEN_ORDER_EVENT_TYPE.partDeclared, {
    orderId: OA, orderSeq: 3, partKey: '018f7b00-00bb-7000-8000-0000000000d1', saleEventId: String(P1),
    lines: [{ orderLineId: 'L1', qnt: '1.000000' }],
  });
  await put('105', PREFINAL_EVENT_TYPE.started, { orderId: OB, saleEventId: String(SB) });
  await put('106', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OB, 1, 'L3', '1025'));
}, 120_000);

afterAll(async () => {
  await closeAll();
});

// ── the prototyped take-leg flow (U-T4a's future shape) ────────────────────────────────────────────
interface LegReq {
  readonly legId: string; readonly orderId: string; readonly saleEventId: EventId;
  readonly paymentType: 'CASH' | 'CARD_MANUAL'; readonly amountMinor: bigint;
  readonly seq: number;
  readonly closingSale?: FinaliseSaleInput;
}
type LegResult =
  | { status: 'taken' } | { status: 'taken-replayed' }
  | { status: 'finalised'; nr: string } | { status: 'finalised-replayed'; nr: string };

/** The port is called BEFORE and OUTSIDE the transaction (D-714); a counting port always approves. */
async function takeLeg(driver: DbDriver, req: LegReq): Promise<LegResult> {
  // replay first: a journalled legId needs no port call (K2/K4/K5 retries)
  const existing = await driver.query<{ seid: string }>(
    `SELECT payload->>'saleEventId' AS seid FROM journal_event
      WHERE company_id = $1 AND event_type = $2 AND payload->>'legId' = $3`,
    [ID.company, OPEN_ORDER_EVENT_TYPE.tenderTaken, req.legId],
  );
  if (existing.length > 0) {
    const tx = await driver.query<{ id: string; nr: string }>('SELECT id::text AS id, nr FROM journal_transaction WHERE id = $1', [existing[0]!.seid.toLowerCase()]);
    if (tx.length > 0) return { status: 'finalised-replayed', nr: tx[0]!.nr };
    return { status: 'taken-replayed' };
  }
  portCalls += 1;   // the port call, outside and before any transaction (D-714)
  return driver.transaction(async (tx) => {
    await lockCompanyCounter(tx, ID.company);   // D-684: the leg write takes the counter row FOR UPDATE first
    await append(tx, {
      eventId: eventId(req.legId.slice(-2)),   // legIds end in a 2-hex suffix, reused as the event id
      companyId: ID.company, locationId: ID.location,
      cashRegisterId: ID.register, employeeId: E1, eventType: OPEN_ORDER_EVENT_TYPE.tenderTaken as EventType,
      occurredAt: new Date('2026-06-01T09:01:00.000Z'),
      payload: {
        orderId: req.orderId, orderSeq: req.seq, saleEventId: String(req.saleEventId),
        legId: req.legId, paymentType: req.paymentType, amountMinor: req.amountMinor.toString(10),
      },
      schemaVersion: 1, saftEventType: OPEN_ORDER_EVENT_TYPE.tenderTaken, saftPredefinedBasicId: null,
    });
    if (req.closingSale !== undefined) {
      const r = await finaliseSale(tx, deps(), req.closingSale);   // joins this transaction (SALE may)
      return { status: 'finalised', nr: String(r.nr) } as LegResult;
    }
    return { status: 'taken' } as LegResult;
  });
}

/** A fault-injecting wrapper over the same driver: K1/K2 throw on the Nth transaction, K3 fails the
 *  finalise insert, K4 commits the Nth transaction and then rejects. */
function flaky(plan: { throwOnTx?: number; throwAfterCommitTx?: number; failFinaliseTx?: number }): DbDriver {
  let txCount = 0;
  return {
    query: <R>(sql: string, params?: unknown[]) => db.query<R>(sql, params),
    transaction: <T>(fn: (tx: import('../../src/db/port').Db) => Promise<T>) => {
      txCount += 1;
      const n = txCount;
      if (plan.throwOnTx === n) return Promise.reject(new Error(`injected: tx ${n} refused (K1)`));   // BEFORE any write
      const run = db.transaction(async (realTx) => {
        if (plan.failFinaliseTx === n) {
          // a self-consistent fake tx (nested transaction() joins it): the finalise's
          // journal_transaction INSERT throws → the WHOLE outer transaction rolls back
          const fake: Db = {
            query: <R>(sql: string, p?: unknown[]) => {
              if (/INSERT INTO journal_transaction/.test(sql)) throw new Error('injected K3: finalise fails before commit');
              return realTx.query<R>(sql, p);
            },
            transaction: <T2>(f: (t: Db) => Promise<T2>) => f(fake),
          };
          return fn(fake);
        }
        return fn(realTx);
      });
      if (plan.throwAfterCommitTx === n) return run.then(() => { throw new Error('injected: answer lost after commit (K2/K4)'); });
      return run;
    },
    close: () => Promise.resolve(),
  } as unknown as DbDriver;
}

const q = { companyId: ID.company, cashRegisterId: ID.register };
const saleFor = (orderId: string, saleEventId: EventId, lines: FinaliseSaleInput['lines'], inMinor: bigint, payments: FinaliseSaleInput['payments']): FinaliseSaleInput =>
  aSale({ eventId: saleEventId, transAmntInMinor: inMinor, transAmntExMinor: inMinor * 4n / 5n, lines, payments });

const A_LINES = [
  { nr: '1', lineId: 'L1', lineType: 'article', description: 'Vare L1', lineAmntInMinor: 3500n, lineAmntExMinor: 2800n, qnt: '1.000000', artId: 'COFFEE', taxRule: STANDARD_RATE },
  { nr: '2', lineId: 'L2', lineType: 'article', description: 'Vare L2', lineAmntInMinor: 2000n, lineAmntExMinor: 1600n, qnt: '1.000000', artId: 'COFFEE', taxRule: STANDARD_RATE },
];
const pay = (nr: string, type: string, amountMinor: bigint): NonNullable<FinaliseSaleInput['payments']>[number] =>
  ({ nr, paymentType: asPaymentType(type), saftPredefinedBasicId: '12001', amountMinor, empId: '1002', curCode: null, exchRt: null, digitalPaymentRef: null, label: 'x' });

/** The invariant: every line is on exactly one of {a finalised sale, open on the order, a declared part}. */
async function invariant(orderId: string, lineIds: readonly string[]): Promise<void> {
  const rebuilt = await rebuildOpenOrdersPrototype(db, q);
  const o = rebuilt.find((x) => x.orderId === orderId);
  const settled = await db.query<{ id: string }>('SELECT id::text AS id FROM journal_transaction WHERE company_id = $1', [ID.company]);
  const onFinalised = new Set<string>();
  for (const t of settled) {
    const ls = await db.query<{ lid: string }>('SELECT line_id AS lid FROM transaction_line WHERE transaction_id = $1', [t.id]);
    ls.forEach((l) => onFinalised.add(l.lid));
  }
  const onOpen = new Set((o?.lines ?? []).filter((l) => l.declaredQuantity === 0).map((l) => l.orderLineId));
  const declared = await db.query<{ payload: { lines?: { orderLineId: string }[] } }>(
    `SELECT payload::jsonb AS payload FROM journal_event WHERE company_id = $1 AND event_type = $2 AND payload->>'orderId' = $3`,
    [ID.company, OPEN_ORDER_EVENT_TYPE.partDeclared, orderId],
  );
  const onPart = new Set(declared.flatMap((r) => (r.payload.lines ?? []).map((l) => l.orderLineId)));
  for (const lid of lineIds) {
    const places = [onFinalised.has(lid), onOpen.has(lid), onPart.has(lid)].filter(Boolean).length;
    expect(places, `line ${lid} on exactly one place`).toBe(1);
  }
}

describe('S-T2 · crash safety across several payments — PGlite leg only', () => {
  itP('K1: after part_declared commits, the next transaction is refused; retry attaches the leg to the part\'s saleEventId', async () => {
    const before = portCalls;
    await expect(takeLeg(flaky({ throwOnTx: 1 }), { legId: LEG1, orderId: OA, saleEventId: P1, paymentType: 'CARD_MANUAL', amountMinor: 500n, seq: 4 })).rejects.toThrow(/K1/);
    // restart + rebuild: the part's lines are frozen to it
    let rebuilt = await rebuildOpenOrdersPrototype(db, q);
    let A = rebuilt.find((o) => o.orderId === OA)!;
    expect(A.parts).toHaveLength(1);
    expect(A.parts[0]!.lines).toEqual([{ orderLineId: 'L1', quantity: 1 }]);
    expect(A.parts[0]!.legs).toEqual([]);           // the refused leg wrote nothing
    // retry on a healthy driver: the leg reuses the part's saleEventId
    const r = await takeLeg(db, { legId: LEG1, orderId: OA, saleEventId: P1, paymentType: 'CARD_MANUAL', amountMinor: 500n, seq: 4 });
    expect(r.status).toBe('taken');
    expect(portCalls).toBe(before + 2);   // the killed attempt called the port (D-714: before the tx); the retry too — nothing was journalled
    rebuilt = await rebuildOpenOrdersPrototype(db, q);
    A = rebuilt.find((o) => o.orderId === OA)!;
    expect(A.parts[0]!.legs.map((l) => [l.legId, l.amountMinor, String(l.saleEventId)])).toEqual([[LEG1, 500n, String(P1)]]);
    await invariant(OA, ['L1', 'L2']);
  });

  itP('K2: non-closing leg commits, answer lost; retry with the same legId writes nothing and the port is not called again (D-643)', async () => {
    const before = portCalls;
    await expect(takeLeg(flaky({ throwAfterCommitTx: 1 }), { legId: LEG2, orderId: OA, saleEventId: SA, paymentType: 'CASH', amountMinor: 1000n, seq: 5 })).rejects.toThrow(/K2/);
    const legsAfterKill = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM journal_event WHERE event_type = $1 AND payload->>\'legId\' = $2', [OPEN_ORDER_EVENT_TYPE.tenderTaken, LEG2]);
    expect(legsAfterKill[0]!.c).toBe('1');          // the leg DID commit
    const r = await takeLeg(db, { legId: LEG2, orderId: OA, saleEventId: SA, paymentType: 'CASH', amountMinor: 1000n, seq: 5 });
    expect(r.status).toBe('taken-replayed');
    expect(portCalls).toBe(before + 1);             // only the killed attempt called the port
    const legsAfterRetry = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM journal_event WHERE event_type = $1 AND payload->>\'legId\' = $2', [OPEN_ORDER_EVENT_TYPE.tenderTaken, LEG2]);
    expect(legsAfterRetry[0]!.c).toBe('1');         // no second write
    const rebuilt = await rebuildOpenOrdersPrototype(db, q);
    expect(rebuilt.find((o) => o.orderId === OA)!.legs.map((l) => l.legId)).toEqual([LEG2]);
  });

  itP('K3: closing leg approved, finalise fails inside the transaction → rollback: counter unchanged, leg untaken, no nr gap', async () => {
    const counterBefore = await counterValue();
    const before = portCalls;
    const closing = saleFor(OA, SA, [{ ...A_LINES[1]!, nr: '1' }], 2000n, [pay('1', 'CASH', 1000n), pay('2', '101', 1000n)]);
    await expect(takeLeg(flaky({ failFinaliseTx: 1 }), { legId: LEG3, orderId: OA, saleEventId: SA, paymentType: 'CARD_MANUAL', amountMinor: 2000n, seq: 6, closingSale: closing })).rejects.toThrow(/K3/);
    expect(await counterValue()).toBe(counterBefore);                 // allocate rolled back with the tx (F12)
    const txRows = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM journal_transaction');
    expect(txRows[0]!.c).toBe('0');                                  // no sale
    const legRows = await db.query<{ c: string }>('SELECT count(*)::text AS c FROM journal_event WHERE event_type = $1 AND payload->>\'legId\' = $2', [OPEN_ORDER_EVENT_TYPE.tenderTaken, LEG3]);
    expect(legRows[0]!.c).toBe('0');                                 // the closing leg is untaken
    // staff re-confirm: the retry finalises with NO gap in the consecutive series
    const r = await takeLeg(db, { legId: LEG3, orderId: OA, saleEventId: SA, paymentType: 'CARD_MANUAL', amountMinor: 2000n, seq: 6, closingSale: closing });
    expect(r.status).toBe('finalised');
    expect(r).toMatchObject({ nr: counterBefore });                  // nr = the un-burnt value: no gap
    expect(portCalls).toBe(before + 2);                             // killed attempt + retry both called the port (nothing was journalled)
    await invariant(OA, ['L1', 'L2']);   // L1 on the declared part, L2 on the finalised sale
  });

  itP('K4/K5: finalise commits, then the answer is lost; retry finds the transaction BEFORE the port, replayed, same nr', async () => {
    const before = portCalls;
    const counterBefore = await counterValue();
    // a second whole sale on order B… use a fresh sale event for the K4 leg: order B, card leg then close
    const closingB = saleFor(OB, SB, [{ nr: '1', lineId: 'L3', lineType: 'article', description: 'Vare L3', lineAmntInMinor: 1025n, lineAmntExMinor: 820n, qnt: '1.000000', artId: 'COFFEE', taxRule: STANDARD_RATE }], 1025n, [pay('1', '101', 1000n), pay('2', 'CASH_ROUNDING', 25n)]);
    await expect(takeLeg(flaky({ throwAfterCommitTx: 1 }), { legId: LEG4, orderId: OB, saleEventId: SB, paymentType: 'CASH', amountMinor: 25n, seq: 2, closingSale: closingB })).rejects.toThrow(/K2|K4/);
    // committed: transaction exists, counter bumped exactly once
    expect(await counterValue()).toBe(String(BigInt(counterBefore) + 1n));
    const r = await takeLeg(db, { legId: LEG4, orderId: OB, saleEventId: SB, paymentType: 'CASH', amountMinor: 25n, seq: 2, closingSale: closingB });
    expect(r.status).toBe('finalised-replayed');
    expect(r).toMatchObject({ nr: counterBefore });                  // same nr, no gap
    expect(portCalls).toBe(before + 1);                             // the retry did NOT call the port
    // AC-17: the rounding-only close finalised — CASH_ROUNDING 25 alone as the cash leg
    const pays = await db.query<{ pt: string; amnt: string }>('SELECT payment_type AS pt, amount_minor::text AS amnt FROM transaction_payment ORDER BY nr::int');
    expect(pays.map((p) => [p.pt, p.amnt])).toContainEqual(['CASH_ROUNDING', '25']);
    // each payment's empId is its taker's emp_id (E1 = '1002'; the header's empId is the finaliser's)
    const empIds = await db.query<{ e: string | null }>('SELECT DISTINCT emp_id AS e FROM transaction_payment');
    expect(empIds.map((r) => r.e)).toEqual(['1002']);
  });
});
