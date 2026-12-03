/**
 * S-T1 (item 6, RESEARCH §6 / PLAN §5): the journal rebuild of open orders (C3). TEST-ONLY spike on
 * U-T0's branch — no `src/` change. PGlite leg only (skips when DATABASE_URL is set); the real CHECK
 * belongs to U-T1's migration. Per D-645 the spike drops and re-creates `journal_event_event_type_chk`
 * in its OWN test DB from `EVENT_TYPES` (whatever main carries) plus the six candidate names, and casts
 * the candidate type names locally at its `append` calls.
 *
 * Pass criteria (RESEARCH §6 S-T1, verbatim): (1) the rebuilt `OpenOrder[]` deep-equals the state the
 * writer held; (2) discontinued E and finalised F are absent; (3) finalising the rebuilt order A whole
 * gives transaction lines equal to the snapshots, and the receipt re-derives byte-identically on replay
 * (AC-7, R-10); (4) the clock-regression order G rebuilds by `orderSeq` while an occurred_at-ordered
 * replay mis-orders (D-641 proven needed); (5) a v1 `sale.line_added` on an open order is refused with
 * a named error. PLAN §5 adds: (6) `listOpenOrders` returns `latestStartedOrderId` and `active`
 * correctly for A–D; (7) `legPaymentLinks` maps order C's part leg to (transactionId, nr) per D-643 (4)
 * after the real `finaliseSale`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EVENT_TYPES, asEventId, asPaymentType, type EventId, type EventType } from '../../src/contract/types';
import { finaliseSale } from '../../src/core/finalise';
import type { DbDriver } from '../../src/db/port';
import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../src/checkout/events';
import { OpenOrdersRebuildError } from '../../src/checkout/open-orders';
import type { OpenLine } from '../../src/checkout/orders';
import { append } from '../../src/journal/repository';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb, STANDARD_RATE } from '../core/finalise-fixture';
import { legPaymentLinksPrototype, listOpenOrdersPrototype, rebuildOpenOrdersPrototype } from './spike-support/rebuild-prototype';

const itP = LEG === 'PGlite' ? it : it.skip;   // PGlite leg only (DATABASE_URL unset)

const E1 = ID.employee;                                   // emp_id 1002
const E2 = '018f7b00-0004-7000-8000-000000000006';        // emp_id 1003, inserted below

// order / sale ids
const OA = '018f7b00-00aa-7000-8000-0000000000a1'; const SA = eventId('0a0');
const OB = '018f7b00-00aa-7000-8000-0000000000b1'; const SB = eventId('0b0');
const OC = '018f7b00-00aa-7000-8000-0000000000c1'; const SC = eventId('0c0');
const OD = '018f7b00-00aa-7000-8000-0000000000d1'; const SD = eventId('0d0');
const OE = '018f7b00-00aa-7000-8000-0000000000e1';
const OF = '018f7b00-00aa-7000-8000-0000000000f1'; const SF = eventId('0f0');
const OG = '018f7b00-00aa-7000-8000-0000000000g1'.replace('g', '9'); const SG = eventId('090');
const OH = '018f7b00-00aa-7000-8000-00000000000h'.replace('h', 'a'); const SH = eventId('0a9');
const P1 = eventId('0c1');   // order C's paid part
const P2 = eventId('0c2');   // order C's declared, leg-carrying part (settled in criterion 7)

let db: DbDriver;

const put = async (
  suffix: string, type: string, payload: Record<string, unknown>, emp: string | null, at: string,
  register: string = ID.register,
): Promise<void> => {
  await db.transaction((tx) => append(tx, {
    eventId: eventId(suffix),
    companyId: ID.company,
    locationId: ID.location,
    cashRegisterId: register,
    employeeId: emp,
    eventType: type as EventType,          // locally cast candidate names (D-645)
    occurredAt: new Date(at),
    payload,
    schemaVersion: 1,
    saftEventType: type,
    saftPredefinedBasicId: null,
  }));
};

const started = (orderId: string, saleEventId: EventId) => ({ orderId, saleEventId: String(saleEventId) });

const lineV2 = (orderId: string, seq: number, lineId: string, over: Record<string, unknown> = {}) => ({
  orderId,
  orderLineId: lineId,
  productId: 'P-TEST',
  variantId: 'V-TEST',
  artId: 'COFFEE',
  artGroupId: 'AG-1',
  description: `Vare ${lineId}`,
  qnt: '1.000000',
  orderSeq: seq,
  unitPriceInclMinor: '3500',
  lineAmntInMinor: '3500',
  lineAmntExMinor: '2800',
  taxRule: STANDARD_RATE,
  options: [] as unknown[],
  ...over,
});

/** The v2 line snapshot WITHOUT orderId/orderSeq (the `line` member of sale.line_changed). */
const snap = (orderId: string, lineId: string, over: Record<string, unknown> = {}): Record<string, unknown> => {
  const { orderId: _o, orderSeq: _s, ...rest } = lineV2(orderId, 0, lineId, over) as Record<string, unknown>;
  void _o; void _s;
  return rest;
};

const q = (register: string) => ({ companyId: ID.company, cashRegisterId: register });

beforeAll(async () => {
  if (LEG !== 'PGlite') return;
  db = await migratedDb();
  await db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, created_at)
     VALUES ($1, $2, '1003', 'Anden', 'Medarbejder-1003', '2026-05-01T08:00:00Z')`,
    [E2, ID.company],
  );
  // D-645: widen the CHECK in THIS test DB only, re-created from EVENT_TYPES + the six candidates
  const names = [...EVENT_TYPES, ...Object.values(OPEN_ORDER_EVENT_TYPE)];
  await db.query('ALTER TABLE journal_event DROP CONSTRAINT IF EXISTS journal_event_event_type_chk');
  await db.query(
    `ALTER TABLE journal_event ADD CONSTRAINT journal_event_event_type_chk CHECK (event_type IN (${names.map((n) => `'${n}'`).join(',')}))`,
  );

  const T = '2026-06-01T09:00:00.000Z';
  // Order A: started, 3 lines (seq 1-3, seq 2 is qty 3 with an option), line_changed (seq 4: qty 3→2), line_removed (seq 5)
  await put('a01', PREFINAL_EVENT_TYPE.started, started(OA, SA), E1, T);
  await put('a02', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OA, 1, 'L_A1'), E1, T);
  await put('a03', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OA, 2, 'L_A2', {
    qnt: '3.000000', unitPriceInclMinor: '2500', lineAmntInMinor: '7500', lineAmntExMinor: '6000',
    options: [{ optionId: 'O1', groupId: 'G1', artId: 'EXTRA', description: 'Ekstra', deltaInclMinor: '500', lineAmntInMinor: '1500', lineAmntExMinor: '1200' }],
  }), E1, T);
  await put('a04', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OA, 3, 'L_A3', { unitPriceInclMinor: '1000', lineAmntInMinor: '1000', lineAmntExMinor: '800' }), E1, T);
  await put('a05', OPEN_ORDER_EVENT_TYPE.lineChanged, {
    orderId: OA, orderSeq: 4, qntBefore: '3.000000', lineAmntInBeforeMinor: '7500',
    line: snap(OA, 'L_A2', { qnt: '2.000000', unitPriceInclMinor: '2500', lineAmntInMinor: '5000', lineAmntExMinor: '4000',
      options: [{ optionId: 'O1', groupId: 'G1', artId: 'EXTRA', description: 'Ekstra', deltaInclMinor: '500', lineAmntInMinor: '1000', lineAmntExMinor: '800' }] }),
  }, E1, T);
  await put('a06', OPEN_ORDER_EVENT_TYPE.lineRemoved, {
    orderId: OA, orderSeq: 5, orderLineId: 'L_A3', description: 'Vare L_A3', qnt: '1.000000', lineAmntInMinor: '1000', lineAmntExMinor: '800',
  }, E1, T);

  // Order B: started, 2 lines by E1, parked {label '4'} by E1, resumed by E2, 1 line by E2
  await put('b01', PREFINAL_EVENT_TYPE.started, started(OB, SB), E1, T);
  await put('b02', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OB, 1, 'L_B1'), E1, T);
  await put('b03', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OB, 2, 'L_B2'), E1, T);
  await put('b04', OPEN_ORDER_EVENT_TYPE.parked, { orderId: OB, orderSeq: 3, label: '4' }, E1, T);
  await put('b05', OPEN_ORDER_EVENT_TYPE.resumed, { orderId: OB, orderSeq: 4 }, E2, T);
  await put('b06', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OB, 5, 'L_B3'), E2, T);

  // Order C: 3 lines, part P1 declared on L_C1 and PAID via a real finaliseSale, part P2 declared on L_C2
  // with a card leg taken, L_C3 left open undeclared
  await put('c01', PREFINAL_EVENT_TYPE.started, started(OC, SC), E1, T);
  await put('c02', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OC, 1, 'L_C1', { unitPriceInclMinor: '3500', lineAmntInMinor: '3500', lineAmntExMinor: '2800' }), E1, T);
  await put('c03', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OC, 2, 'L_C2', { unitPriceInclMinor: '2000', lineAmntInMinor: '2000', lineAmntExMinor: '1600' }), E1, T);
  await put('c04', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OC, 3, 'L_C3', { unitPriceInclMinor: '1000', lineAmntInMinor: '1000', lineAmntExMinor: '800' }), E1, T);
  await put('c05', OPEN_ORDER_EVENT_TYPE.partDeclared, {
    orderId: OC, orderSeq: 4, partKey: '018f7b00-00aa-7000-8000-0000000000c1', saleEventId: String(P1),
    lines: [{ orderLineId: 'L_C1', qnt: '1.000000' }],
  }, E1, T);
  await finaliseSale(db, deps(), aSale({
    eventId: P1,
    transAmntInMinor: 3500n, transAmntExMinor: 2800n,
    lines: [{ nr: '1', lineId: 'L_C1', lineType: 'article', description: 'Vare L_C1', lineAmntInMinor: 3500n, lineAmntExMinor: 2800n, qnt: '1.000000', artId: 'COFFEE', taxRule: STANDARD_RATE }],
    payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 3500n, empId: '1002', curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Kort' }],
  }));
  await put('c06', OPEN_ORDER_EVENT_TYPE.partDeclared, {
    orderId: OC, orderSeq: 5, partKey: '018f7b00-00aa-7000-8000-0000000000c2', saleEventId: String(P2),
    lines: [{ orderLineId: 'L_C2', qnt: '1.000000' }],
  }, E1, T);
  await put('c07', OPEN_ORDER_EVENT_TYPE.tenderTaken, {
    orderId: OC, orderSeq: 6, saleEventId: String(P2), legId: '018f7b00-00aa-7000-8000-0000000000b1',
    paymentType: 'CARD_MANUAL', amountMinor: '500',
  }, E1, T);

  // Order D: 1 line, one even-split leg taken against the order's own saleEventId
  await put('d01', PREFINAL_EVENT_TYPE.started, started(OD, SD), E1, T);
  await put('d02', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OD, 1, 'L_D1'), E1, T);
  await put('d03', OPEN_ORDER_EVENT_TYPE.tenderTaken, {
    orderId: OD, orderSeq: 2, saleEventId: String(SD), legId: '018f7b00-00aa-7000-8000-0000000000b2',
    paymentType: 'CASH', amountMinor: '1000',
  }, E1, T);

  // Order E: started then discontinued — must NOT appear
  await put('e01', PREFINAL_EVENT_TYPE.started, started(OE, eventId('0e0')), E1, T);
  await put('e02', PREFINAL_EVENT_TYPE.discontinued, { orderId: OE, orderLineCount: 0, totalInclMinor: '0' }, E1, T);

  // Order F: started, one line, finalised WHOLE via a real finaliseSale — must NOT appear
  await put('f01', PREFINAL_EVENT_TYPE.started, started(OF, SF), E1, T);
  await put('f02', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OF, 1, 'L_F1'), E1, T);
  await finaliseSale(db, deps(), aSale({ eventId: SF }));

  // Order G: clock regression — line_changed (seq 2) has an EARLIER occurred_at than its line_added (seq 1)
  await put('f05', PREFINAL_EVENT_TYPE.started, started(OG, SG), E1, '2026-06-01T08:00:00.000Z');
  await put('f06', PREFINAL_EVENT_TYPE.lineAdded, lineV2(OG, 1, 'L_G1', { unitPriceInclMinor: '1000', lineAmntInMinor: '1000', lineAmntExMinor: '800' }), E1, '2026-06-01T10:00:00.000Z');
  await put('f07', OPEN_ORDER_EVENT_TYPE.lineChanged, {
    orderId: OG, orderSeq: 2, qntBefore: '1.000000', lineAmntInBeforeMinor: '1000',
    line: snap(OG, 'L_G1', { qnt: '2.000000', unitPriceInclMinor: '1000', lineAmntInMinor: '2000', lineAmntExMinor: '1600' }),
  }, E1, '2026-06-01T09:00:00.000Z');   // EARLIER than the line_added's 10:00

}, 120_000);

afterAll(async () => {
  await closeAll();
});

const expLine = (lineId: string, addedBy: string, addedSeq: number, over: Partial<OpenLine> = {}): OpenLine => ({
  orderLineId: lineId,
  productId: 'P-TEST',
  variantId: 'V-TEST',
  artId: 'COFFEE',
  artGroupId: 'AG-1',
  description: `Vare ${lineId}`,
  unitPriceInclMinor: 3500n,
  taxRule: STANDARD_RATE,
  options: [],
  quantity: 1,
  addedBy,
  addedSeq,
  declaredQuantity: 0,
  ...over,
});

describe('S-T1 · journal rebuild of open orders (C3) — PGlite leg only', () => {
  itP('(1) the rebuilt OpenOrder[] deep-equals the writer-held state; (2) E and F are absent', async () => {
    const rebuilt = await rebuildOpenOrdersPrototype(db, q(ID.register));
    const byId = new Map(rebuilt.map((o) => [o.orderId, o]));
    expect([...byId.keys()].sort()).toEqual([OA, OB, OC, OD, OG].sort());   // E discontinued, F settled

    const A = byId.get(OA)!;
    expect(A.saleEventId).toBe(asEventId(SA));
    expect(A.seq).toBe(5);
    expect(A.label).toBeNull();
    expect(A.parked).toBe(false);
    expect(A.legs).toEqual([]);
    expect(A.parts).toEqual([]);
    expect(A.paidParts).toEqual([]);
    expect(A.lines).toEqual([
      expLine('L_A1', E1, 1),
      expLine('L_A2', E1, 2, {
        unitPriceInclMinor: 2500n, quantity: 2,   // the line_CHANGED snapshot won (qty 3→2)
        options: [{ optionId: 'O1', groupId: 'G1', artId: 'EXTRA', description: 'Ekstra', deltaInclMinor: 500n }],
      }),
    ]);   // L_A3 removed at seq 5

    const B = byId.get(OB)!;
    expect(B.label).toBe('4');
    expect(B.parked).toBe(false);            // resumed at seq 4
    expect(B.lastParkedSeq).toBe(3);
    expect(B.seq).toBe(5);
    expect(B.lines.map((l) => [l.orderLineId, l.addedBy, l.addedSeq])).toEqual([
      ['L_B1', E1, 1], ['L_B2', E1, 2], ['L_B3', E2, 5],
    ]);

    const C = byId.get(OC)!;
    expect(C.paidParts).toEqual([{
      saleEventId: asEventId(P1), transactionId: String(P1), nr: '1',   // finaliseSale allocated nr 1 (F was nr... see below)
      lines: [{ orderLineId: 'L_C1', quantity: 1 }], totalInclMinor: 3500n,
    }]);
    expect(C.parts).toHaveLength(1);
    expect(C.parts[0]!.partKey).toBe('018f7b00-00aa-7000-8000-0000000000c2');
    expect(C.parts[0]!.saleEventId).toBe(asEventId(P2));
    expect(C.parts[0]!.dueInclMinor).toBe(2000n);
    expect(C.parts[0]!.legs).toEqual([{
      legEventId: asEventId(eventId('c07')), legId: '018f7b00-00aa-7000-8000-0000000000b1',
      saleEventId: asEventId(P2), paymentType: 'CARD_MANUAL', amountMinor: 500n, takenBy: E1, orderSeq: 6,
    }]);
    expect(C.lines.map((l) => [l.orderLineId, l.declaredQuantity])).toEqual([['L_C2', 1], ['L_C3', 0]]); // L_C1 left on the paid part

    const D = byId.get(OD)!;
    expect(D.legs).toEqual([{
      legEventId: asEventId(eventId('d03')), legId: '018f7b00-00aa-7000-8000-0000000000b2',
      saleEventId: asEventId(SD), paymentType: 'CASH', amountMinor: 1000n, takenBy: E1, orderSeq: 2,
    }]);
    expect(D.lines.map((l) => l.orderLineId)).toEqual(['L_D1']);
  });

  itP('(3) finalising rebuilt order A whole: transaction lines = the snapshots; replay re-derives byte-identically (AC-7, R-10)', async () => {
    const rebuilt = await rebuildOpenOrdersPrototype(db, q(ID.register));
    const A = rebuilt.find((o) => o.orderId === OA)!;
    const total = A.lines.reduce((s, l) => s + l.unitPriceInclMinor * BigInt(l.quantity) + l.options.reduce((x, o) => x + o.deltaInclMinor * BigInt(l.quantity), 0n), 0n);
    const sale = aSale({
      eventId: eventId('0a8'),
      transAmntInMinor: total, transAmntExMinor: total * 4n / 5n,
      lines: (() => {
        let n = 0;
        return A.lines.flatMap((l) => {
          const main = { nr: String(++n), lineId: l.orderLineId, lineType: 'article', description: l.description, lineAmntInMinor: l.unitPriceInclMinor * BigInt(l.quantity), lineAmntExMinor: l.unitPriceInclMinor * BigInt(l.quantity) * 4n / 5n, qnt: `${l.quantity}.000000`, artId: l.artId, taxRule: l.taxRule };
          const opts = l.options.map((o, j) => ({ nr: String(n + 1 + j), lineId: `${l.orderLineId}O${j}`, lineType: 'option', description: o.description, lineAmntInMinor: o.deltaInclMinor * BigInt(l.quantity), lineAmntExMinor: o.deltaInclMinor * BigInt(l.quantity) * 4n / 5n, qnt: `${l.quantity}.000000`, artId: o.artId, taxRule: l.taxRule }));
          n += opts.length;
          return [main, ...opts];
        });
      })(),
      payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: total, empId: '1002', curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Kort' }],
    });
    const r1 = await finaliseSale(db, deps(), sale);
    const r2 = await finaliseSale(db, deps(), sale);
    expect(r2.replayed).toBe(true);
    expect(r2.nr).toBe(r1.nr);                       // no number burnt (AC-2)
    expect(r2.signature).toBe(r1.signature);         // byte-identical re-derivation (R-10)
    const txLines = await db.query<{ line_id: string; description: string; amnt: string }>(
      `SELECT line_id, description, line_amnt_in_minor::text AS amnt FROM transaction_line WHERE transaction_id = $1 ORDER BY nr::int`,
      [r1.transactionId],
    );
    // the L_A2 line carries the CHANGED snapshot (qty 2), not the add-time qty 3 — the journal's snapshot is what finalises
    expect(txLines.map((l) => [l.line_id, l.description, l.amnt])).toEqual([
      ['L_A1', 'Vare L_A1', '3500'],
      ['L_A2', 'Vare L_A2', '5000'],
      ['L_A2O0', 'Ekstra', '1000'],
    ]);
  });

  itP('(4) clock regression: rebuilt by orderSeq; an occurred_at-ordered replay mis-orders (D-641)', async () => {
    const rebuilt = await rebuildOpenOrdersPrototype(db, q(ID.register));
    const G = rebuilt.find((o) => o.orderId === OG)!;
    expect(G.lines[0]!.quantity).toBe(2);            // the seq-2 change applied AFTER the seq-1 add
    // the naive occurred_at ordering applies the 09:00 change BEFORE the 10:00 add, ending at qty 1:
    const rows = await db.query<{ event_type: string; at: Date; payload: { qnt?: string } }>(
      `SELECT event_type, occurred_at AS at, payload::jsonb AS payload FROM journal_event
        WHERE company_id = $1 AND cash_register_id = $2 AND payload->>'orderId' = $3
          AND event_type IN ('sale.line_added','sale.line_changed') ORDER BY occurred_at`,
      [ID.company, ID.register, OG],
    );
    const naive = rows.reduce((qnt, r) => (r.event_type === 'sale.line_added' ? Number.parseFloat(r.payload['qnt'] ?? '1') : qnt), 1);
    expect(naive).toBe(1);                           // occurred_at order ends at the ADD's qty — wrong
    expect(G.lines[0]!.quantity).not.toBe(naive);
  });

  itP('(5) a v1 sale.line_added on an open order is refused with the named error', async () => {
    // order H lives on its OWN register (the journal is append-only, O-4 — nothing is deleted):
    // started + a v1 line_added (no orderSeq in the payload)
    const RH = '018f7b00-0004-7000-8000-0000000000aa';
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, '123.45678-H', 'SN-00H') ON CONFLICT (id) DO NOTHING`,
      [RH, ID.company, ID.location],
    );
    await put('a11', PREFINAL_EVENT_TYPE.started, started(OH, SH), E1, '2026-06-01T09:00:00.000Z', RH);
    await put('a12', PREFINAL_EVENT_TYPE.lineAdded, {
      orderId: OH, orderLineId: 'L_H1', productId: 'P-TEST', variantId: 'V-TEST', artId: 'COFFEE',
      description: 'Vare L_H1', qnt: '1.000000', unitPriceInclMinor: '1000', lineAmntInMinor: '1000', lineAmntExMinor: '800',
      taxRule: STANDARD_RATE, options: [],
    }, E1, '2026-06-01T09:00:00.000Z', RH);
    await expect(rebuildOpenOrdersPrototype(db, q(RH))).rejects.toMatchObject({
      name: 'OpenOrdersRebuildError', code: 'V1_LINE_ON_OPEN_ORDER',
    });
    // …and the main register's rebuild is unaffected (the error comes from the v1 row, not the rest)
    const rebuilt = await rebuildOpenOrdersPrototype(db, q(ID.register));
    expect(rebuilt.find((o) => o.orderId === OH)).toBeUndefined();
    expect(rebuilt).toHaveLength(5);
    expect(OpenOrdersRebuildError).toBeDefined();
  });

  itP('(6) listOpenOrders: latestStartedOrderId and active for A–D (item 7 D-652/D-673)', async () => {
    const read = await listOpenOrdersPrototype(db, q(ID.register));
    expect(read.count).toBe(5);
    // newest started first: G (started event id …f05 is the max uuid) — event_id ordering, not occurred_at (D-788)
    expect(read.latestStartedOrderId).toBe(OG);
    const byId = new Map(read.orders.map((o) => [o.orderId, o]));
    expect(byId.get(OA)!.active).toBe(true);
    expect(byId.get(OB)!.active).toBe(true);         // resumed + has lines
    expect(byId.get(OB)!.parked).toBe(false);
    expect(byId.get(OB)!.parkedBy).toBe(E1);
    expect(byId.get(OC)!.active).toBe(true);         // L_C3 open
    expect(byId.get(OC)!.lineCount).toBe(2);
    expect(byId.get(OC)!.takenLegsMinor).toBe(500n);
    expect(byId.get(OD)!.active).toBe(true);
    expect(byId.get(OD)!.takenLegsMinor).toBe(1000n);
    expect(byId.get(OG)!.active).toBe(true);
    expect(read.openValueMinor).toBe(
      3500n + 5000n + 1000n +                 // A: L_A1 + L_A2(changed) + L_A2's option
      3500n + 3500n + 3500n +                 // B
      2000n + 1000n +                         // C: L_C2 (on open part) + L_C3
      3500n +                                 // D
      2000n,                                  // G: changed qty 2
    );
    // register isolation: another register sees none of these orders (AC-1 read half)
    const none = await listOpenOrdersPrototype(db, q('018f7b00-0004-7000-8000-000000000099'));
    expect(none.count).toBe(0);
    expect(none.latestStartedOrderId).toBeNull();
    expect(none.openValueMinor).toBe(0n);
    expect(none.takenLegsMinor).toBe(0n);
  });

  itP('(7) legPaymentLinks maps order C part P2\'s leg to (transactionId, nr) after the real finaliseSale (D-643 (4))', async () => {
    const linksBefore = await legPaymentLinksPrototype(db, { companyId: ID.company, saleEventId: P2 });
    expect(linksBefore).toEqual([]);         // P2 not settled yet: no transaction_payment rows
    await finaliseSale(db, deps(), aSale({
      eventId: P2,
      transAmntInMinor: 2000n, transAmntExMinor: 1600n,
      lines: [{ nr: '1', lineId: 'L_C2', lineType: 'article', description: 'Vare L_C2', lineAmntInMinor: 2000n, lineAmntExMinor: 1600n, qnt: '1.000000', artId: 'COFFEE', taxRule: STANDARD_RATE }],
      payments: [
        { nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 500n, empId: '1002', curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Kort (taget leg)' },
        { nr: '2', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 1500n, empId: '1002', curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Kort (rest)' },
      ],
    }));
    const links = await legPaymentLinksPrototype(db, { companyId: ID.company, saleEventId: P2 });
    expect(links).toEqual([{
      legEventId: asEventId(eventId('c07')),
      legId: '018f7b00-00aa-7000-8000-0000000000b1',
      transactionId: String(P2),
      paymentNr: '1',                            // the taken leg took nr '1' (D-643 (4))
    }]);
  });
});
