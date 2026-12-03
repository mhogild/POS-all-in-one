/**
 * U-T6 · AC-23: the re-ring signature query (SPEC §2) on fixtures A/B/C. PGlite leg, plus PG when
 * DATABASE_URL is set (PG17-unproven, D-224).
 *
 * Fixture A (day 1): S1–S3 rung the ITEM-6 way — park/part events and finalised parts, NO
 * sale.discontinued → 0 on R1 and R2. Fixture B (day 2): S1 (qty-3 line re-rung 1+1+1 within 120 s) and S2
 * (ring, clear, re-ring smaller within 120 s) → R1 2 of 2. S3 (day 3): ring, clear, unrelated sale, re-ring
 * after 5 min same day → R1 0, R2 1. Fixture C (day 4): clear + unrelated sale, no re-ring → 0 on both.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { asPaymentType, type EventType } from '../../../src/contract/types';
import { OPEN_ORDER_EVENT_TYPE, PREFINAL_EVENT_TYPE } from '../../../src/checkout/events';
import { finaliseSale } from '../../../src/core/finalise';
import { append } from '../../../src/journal/repository';
import { QUERY_VERSION, reRingSignature } from '../../../src/reports/kr/re-ring-signature';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb, STANDARD_RATE } from '../../core/finalise-fixture';

const itP = LEG === 'PGlite' ? it : it.skip;
const E1 = ID.employee;

let db: Awaited<ReturnType<typeof migratedDb>>;

const put = async (suffix: string, type: string, payload: Record<string, unknown>, at: string, emp: string | null = E1): Promise<void> => {
  await db.transaction((tx) => append(tx, {
    eventId: eventId(suffix), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
    employeeId: emp, eventType: type as EventType, occurredAt: new Date(at),
    payload, schemaVersion: 1, saftEventType: type, saftPredefinedBasicId: null,
  }));
};

const lineV2 = (orderId: string, seq: number, lineId: string, artId: string, qnt: number, amnt: string) => ({
  orderId, orderLineId: lineId, productId: 'P', variantId: 'V', artId, artGroupId: 'AG-1',
  description: `Vare ${lineId}`, qnt: `${qnt}.000000`, orderSeq: seq, unitPriceInclMinor: amnt,
  lineAmntInMinor: String(BigInt(amnt) * BigInt(qnt)), lineAmntExMinor: String(BigInt(amnt) * BigInt(qnt) * 4n / 5n),
  taxRule: STANDARD_RATE, options: [],
});

const sale = (suffix: string, artId: string, qnt: number, unit: bigint, at: string) =>
  finaliseSale(db, deps(), aSale({
    eventId: eventId(suffix),
    occurredAt: new Date(at),
    transAmntInMinor: unit * BigInt(qnt), transAmntExMinor: unit * BigInt(qnt) * 4n / 5n,
    lines: [{ nr: '1', lineId: `L${suffix}`, lineType: 'article', description: `Vare ${artId}`, lineAmntInMinor: unit * BigInt(qnt), lineAmntExMinor: unit * BigInt(qnt) * 4n / 5n, qnt: `${qnt}.000000`, artId, taxRule: STANDARD_RATE }],
    payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: unit * BigInt(qnt), empId: '1002', curCode: null, exchRt: null, digitalPaymentRef: null, label: 'Kort' }],
  }));

beforeAll(async () => {
  if (LEG !== 'PGlite') return;
  db = await migratedDb();

  // ── Fixture A, day 2026-06-01: the item-6 way — park + part, finalised part, NO discontinued ──
  await put('a01', PREFINAL_EVENT_TYPE.started, { orderId: 'OA1', saleEventId: String(eventId('aa0')) }, '2026-06-01T10:00:00.000Z');
  await put('a02', PREFINAL_EVENT_TYPE.lineAdded, lineV2('OA1', 1, 'L_A1', 'COFFEE', 2, '2500'), '2026-06-01T10:00:01.000Z');
  await put('a03', OPEN_ORDER_EVENT_TYPE.parked, { orderId: 'OA1', orderSeq: 2, label: '4' }, '2026-06-01T10:00:02.000Z');
  await put('a04', OPEN_ORDER_EVENT_TYPE.partDeclared, { orderId: 'OA1', orderSeq: 3, partKey: '018f7b00-00aa-7000-8000-0000000000a1', saleEventId: String(eventId('aa1')), lines: [{ orderLineId: 'L_A1', qnt: '1.000000' }] }, '2026-06-01T10:00:03.000Z');
  await sale('aa1', 'COFFEE', 1, 2500n, '2026-06-01T10:00:30.000Z');

  // ── Fixture B, day 2026-06-02: S1 + S2 (R1 2 of 2) ──
  // S1: qty-3 line, discontinued at 10:00, re-rung 1+1+1 at +30/+60/+90 s (each contained, within 120 s)
  await put('b01', PREFINAL_EVENT_TYPE.started, { orderId: 'OB1', saleEventId: String(eventId('ab0')) }, '2026-06-02T10:00:00.000Z');
  await put('b02', PREFINAL_EVENT_TYPE.lineAdded, lineV2('OB1', 1, 'L_B1', 'COFFEE', 3, '2500'), '2026-06-02T10:00:01.000Z');
  await put('b03', PREFINAL_EVENT_TYPE.discontinued, { orderId: 'OB1', orderLineCount: 1, totalInclMinor: '7500' }, '2026-06-02T10:00:10.000Z');
  await sale('ab1', 'COFFEE', 1, 2500n, '2026-06-02T10:00:40.000Z');
  await sale('ab2', 'COFFEE', 1, 2500n, '2026-06-02T10:01:10.000Z');
  await sale('ab3', 'COFFEE', 1, 2500n, '2026-06-02T10:01:40.000Z');
  // S2: ring 2 units, clear, re-ring 1 unit within 120 s
  await put('b04', PREFINAL_EVENT_TYPE.started, { orderId: 'OB2', saleEventId: String(eventId('ab4')) }, '2026-06-02T11:00:00.000Z');
  await put('b05', PREFINAL_EVENT_TYPE.lineAdded, lineV2('OB2', 1, 'L_B2', 'BUTTER', 2, '1000'), '2026-06-02T11:00:01.000Z');
  await put('b06', PREFINAL_EVENT_TYPE.discontinued, { orderId: 'OB2', orderLineCount: 1, totalInclMinor: '2000' }, '2026-06-02T11:00:10.000Z');
  await sale('ab5', 'BUTTER', 1, 1000n, '2026-06-02T11:01:00.000Z');   // +50 s: contained, R1

  // ── S3, day 2026-06-03: ring, clear, UNRELATED sale, re-ring after 5 min (same day) → R1 0, R2 1 ──
  await put('c01', PREFINAL_EVENT_TYPE.started, { orderId: 'OC1', saleEventId: String(eventId('ac0')) }, '2026-06-03T10:00:00.000Z');
  await put('c02', PREFINAL_EVENT_TYPE.lineAdded, lineV2('OC1', 1, 'L_C1', 'COFFEE', 1, '2500'), '2026-06-03T10:00:01.000Z');
  await put('c03', PREFINAL_EVENT_TYPE.discontinued, { orderId: 'OC1', orderLineCount: 1, totalInclMinor: '2500' }, '2026-06-03T10:00:10.000Z');
  await sale('ac1', 'MUFFIN', 1, 3000n, '2026-06-03T10:01:00.000Z');   // unrelated sale in between
  await sale('ac2', 'COFFEE', 1, 2500n, '2026-06-03T10:05:10.000Z');   // +5 min: equal units, R2 not R1

  // ── Fixture C, day 2026-06-04: clear + unrelated sale, no re-ring → 0 on both ──
  await put('d01', PREFINAL_EVENT_TYPE.started, { orderId: 'OD1', saleEventId: String(eventId('ad0')) }, '2026-06-04T10:00:00.000Z');
  await put('d02', PREFINAL_EVENT_TYPE.lineAdded, lineV2('OD1', 1, 'L_D1', 'COFFEE', 1, '2500'), '2026-06-04T10:00:01.000Z');
  await put('d03', PREFINAL_EVENT_TYPE.discontinued, { orderId: 'OD1', orderLineCount: 1, totalInclMinor: '2500' }, '2026-06-04T10:00:10.000Z');
  await sale('ad1', 'MUFFIN', 2, 3000n, '2026-06-04T10:01:00.000Z');
}, 120_000);

afterAll(closeAll);

describe(`U-T6 · AC-23 re-ring signature [${LEG}]`, () => {
  itP('QUERY_VERSION is exported and the query is read-only', async () => {
    expect(QUERY_VERSION).toBe('1');
    const before = await db.query('SELECT count(*)::text AS c FROM journal_event');
    await reRingSignature(db, { companyId: ID.company, fromDay: '2026-06-01', toDay: '2026-06-04' });
    expect(await db.query('SELECT count(*)::text AS c FROM journal_event')).toEqual(before);
  });

  itP('fixture A (item-6 way, no discontinued): 0 on R1 and R2, ratios null', async () => {
    const rows = await reRingSignature(db, { companyId: ID.company, fromDay: '2026-06-01', toDay: '2026-06-01' });
    expect(rows).toEqual([]);   // no discontinued events at all → no bucket
  });

  itP('fixture B: S1 (1+1+1 re-ring) and S2 (smaller re-ring) within 120 s → R1 2 of 2', async () => {
    const rows = await reRingSignature(db, { companyId: ID.company, fromDay: '2026-06-02', toDay: '2026-06-02' });
    expect(rows).toEqual([{
      cashRegisterId: ID.register, day: '2026-06-02', discontinued: 2, r1: 2, r2: 0, r1Ratio: 1, r2Ratio: 0,   // R2 needs EQUAL units; the re-rings are contained, not equal
    }]);
  });

  itP('S3: re-ring after 5 min with an unrelated sale between → R1 0, R2 1', async () => {
    const rows = await reRingSignature(db, { companyId: ID.company, fromDay: '2026-06-03', toDay: '2026-06-03' });
    expect(rows).toEqual([{
      cashRegisterId: ID.register, day: '2026-06-03', discontinued: 1, r1: 0, r2: 1, r1Ratio: 0, r2Ratio: 1,
    }]);
  });

  itP('fixture C: clear + unrelated sale, no re-ring → 0 on both', async () => {
    const rows = await reRingSignature(db, { companyId: ID.company, fromDay: '2026-06-04', toDay: '2026-06-04' });
    expect(rows).toEqual([{
      cashRegisterId: ID.register, day: '2026-06-04', discontinued: 1, r1: 0, r2: 0, r1Ratio: 0, r2Ratio: 0,
    }]);
  });
});
