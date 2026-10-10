/**
 * Z-1 — Z-report core (`.planning/z-report/SPEC.md` AC-Z.1…AC-Z.9, PLAN §5, ZA-1…ZA-6).
 *
 * Every transaction goes through the public API (`finaliseSale` / `recordCorrection`), via the U-4d
 * fixtures. All amounts are TEST-ONLY fixture values in øre, hand-computed in the comments.
 * `recordCorrection` is called from tests only (D-107).
 */
import { afterAll, describe, expect, it } from 'vitest';

import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { Db, DbDriver } from '../../src/db/port';
import { computeZReportCore, ZReportError, type ZReportCore, type ZReportQuery } from '../../src/reports';
import {
  aFullCancellation,
  aPartialRefund,
  aSale,
  aTwoLineSale,
  closeAll,
  correct,
  eventId,
  ID,
  migratedDb,
  REDUCED_RATE,
  sell,
  STANDARD_RATE,
} from '../core/correction-fixture';

afterAll(async () => {
  await closeAll();
});

const DAY = '2026-06-01'; // the fixtures' occurredAt (10:15Z / 11:00Z / 11:30Z) renders to this in Copenhagen
const Q: ZReportQuery = { companyId: ID.company, cashRegisterId: ID.register, businessDate: DAY };
const z = (db: DbDriver, q = Q): Promise<ZReportCore> => computeZReportCore(db, q);

const card = (nr: string, amount: bigint) => ({
  nr,
  paymentType: asPaymentType('201'),
  amountMinor: amount as MinorUnits,
  empId: '1002',
  label: 'Dankort',
});
const cash = (nr: string, amount: bigint) => ({ ...card(nr, amount), paymentType: asPaymentType('101'), label: 'Kontant' });
const line = (nr: string, lineId: string, incl: bigint, excl: bigint, taxRule = STANDARD_RATE) => ({
  nr,
  lineId,
  lineType: 'article',
  description: `TEST-ONLY ${lineId}`,
  lineAmntInMinor: incl as MinorUnits,
  lineAmntExMinor: excl as MinorUnits,
  qnt: '1.000000',
  artId: lineId,
  taxRule,
});

/** AC-Z.3's day: TEST-ONLY 200,00 card sale (two 25 % lines) + 125,00 cash sale + 75,00/60,00 cash refund. */
async function refundDay(db: DbDriver) {
  const twoLine = await sell(db, aTwoLineSale({ eventId: eventId('b1') }));
  await sell(db, aSale({ eventId: eventId('b2') }));
  await correct(db, aPartialRefund(twoLine, eventId('c1'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]));
  return twoLine;
}

/** AC-Z.5: Σ VAT net = totals net (excl and incl) per currency; Σ tenders = net incl for one currency. */
function expectBalanced(report: ZReportCore): void {
  for (const t of report.totals) {
    const rates = report.vatRates.filter((v) => v.currency === t.currency);
    expect(rates.reduce((s, v) => s + v.net.exclMinor, 0n)).toBe(t.net.exclMinor);
    expect(rates.reduce((s, v) => s + v.net.exclMinor + v.net.vatMinor, 0n)).toBe(t.net.inclMinor);
  }
  if (report.totals.length === 1) {
    expect(report.tenders.reduce((s, p) => s + p.net.amountMinor, 0n)).toBe(report.totals[0]!.net.inclMinor);
  }
}

describe('computeZReportCore', () => {
  it('AC-Z.1: a day with no included rows is empty, with no zero rows', async () => {
    const db = await migratedDb();
    expect(await z(db)).toEqual({
      provisional: true,
      contentVersion: 1,
      ...Q,
      totals: [],
      tenders: [],
      vatRates: [],
      training: [],
      voided: [],
    });
  });

  it('AC-Z.2 + AC-Z.5: two rates, split tender, every figure hand-computed to the øre', async () => {
    const db = await migratedDb();
    // Sale 1: 125,00/100,00 @25 % + 112,50/100,00 @12,5 % = 237,50/200,00; cash 100,00 + card 137,50.
    await sell(db, aSale({
      eventId: eventId('d1'),
      lines: [line('1', 'L-A', 12_500n, 10_000n), line('2', 'L-B', 11_250n, 10_000n, REDUCED_RATE)],
      transAmntInMinor: 23_750n,
      transAmntExMinor: 20_000n,
      payments: [cash('1', 10_000n), card('2', 13_750n)],
    }));
    // Sale 2: 56,25/50,00 @12,5 %, card.
    await sell(db, aSale({
      eventId: eventId('d2'),
      lines: [line('1', 'L-C', 5_625n, 5_000n, REDUCED_RATE)],
      transAmntInMinor: 5_625n,
      transAmntExMinor: 5_000n,
      payments: [card('1', 5_625n)],
    }));
    const report = await z(db);
    expect(report.totals).toEqual([{
      currency: 'DKK',
      sales: { count: 2, inclMinor: 29_375n, exclMinor: 25_000n },
      returns: { count: 0, inclMinor: 0n, exclMinor: 0n, byKind: [] },
      net: { inclMinor: 29_375n, exclMinor: 25_000n },
      journalTransactionCount: 2,
    }]);
    const none = { count: 0, amountMinor: 0n };
    expect(report.tenders).toEqual([
      { paymentType: '101', currency: 'DKK', sales: { count: 1, amountMinor: 10_000n }, returns: none, net: { count: 1, amountMinor: 10_000n } },
      { paymentType: '201', currency: 'DKK', sales: { count: 2, amountMinor: 19_375n }, returns: none, net: { count: 2, amountMinor: 19_375n } },
    ]);
    const zero = { exclMinor: 0n, vatMinor: 0n };
    expect(report.vatRates).toEqual([
      { currency: 'DKK', rateBasisPoints: '2500', vatCode: null, sales: { exclMinor: 10_000n, vatMinor: 2_500n }, returns: zero, net: { exclMinor: 10_000n, vatMinor: 2_500n } },
      { currency: 'DKK', rateBasisPoints: '1250', vatCode: null, sales: { exclMinor: 15_000n, vatMinor: 1_875n }, returns: zero, net: { exclMinor: 15_000n, vatMinor: 1_875n } },
    ]);
    expectBalanced(report);
  });

  it('AC-Z.3 + AC-Z.5 (D-110, ZA-2): 2 sales + 1 partial refund; counts equal the projection', async () => {
    const db = await migratedDb();
    await refundDay(db);
    const report = await z(db);
    expect(report.totals).toEqual([{
      currency: 'DKK',
      sales: { count: 2, inclMinor: 32_500n, exclMinor: 26_000n },
      returns: {
        count: 1,
        inclMinor: 7_500n,
        exclMinor: 6_000n,
        byKind: [{ correctionKind: 'partial_refund', count: 1, inclMinor: 7_500n, exclMinor: 6_000n }],
      },
      net: { inclMinor: 25_000n, exclMinor: 20_000n },
      journalTransactionCount: 3,
    }]);
    const [projection] = await db.query<{ transaction_count: bigint }>(
      'SELECT transaction_count FROM proj_register_day_totals WHERE cash_register_id = $1', [ID.register]);
    expect(Number(projection!.transaction_count)).toBe(3);
    expect(report.tenders.find((t) => t.paymentType === '101')).toEqual({
      paymentType: '101', currency: 'DKK',
      sales: { count: 1, amountMinor: 12_500n }, returns: { count: 1, amountMinor: 7_500n }, net: { count: 2, amountMinor: 5_000n },
    });
    expect(report.vatRates).toEqual([{
      currency: 'DKK', rateBasisPoints: '2500', vatCode: null,
      sales: { exclMinor: 26_000n, vatMinor: 6_500n }, returns: { exclMinor: 6_000n, vatMinor: 1_500n },
      net: { exclMinor: 20_000n, vatMinor: 5_000n },
    }]);
    expectBalanced(report);
  });

  it('AC-Z.4 (J-49, ZA-4): training and voided rows, incl. a voided correction, move no takings figure', async () => {
    const db = await migratedDb();
    const twoLine = await refundDay(db);
    const before = await z(db);
    const trainingSale = await sell(db, aSale({ eventId: eventId('e1'), trainingId: true }));
    await correct(db, aFullCancellation(trainingSale, eventId('e2'), { trainingId: true }));
    await sell(db, aSale({ eventId: eventId('e3'), trainingId: true, voidTransaction: true })); // training wins
    await sell(db, aSale({ eventId: eventId('e4'), voidTransaction: true }));
    await correct(db, aPartialRefund(twoLine, eventId('e5'), [{ lineId: 'L-COFFEE', inMinor: 2_500n, exMinor: 2_000n }], { voidTransaction: true }));
    const after = await z(db);
    expect(after.totals).toEqual(before.totals);
    expect(after.tenders).toEqual(before.tenders);
    expect(after.vatRates).toEqual(before.vatRates);
    expect(after.training).toEqual([{ currency: 'DKK', count: 3, netInclMinor: 12_500n }]); // +125 −125 +125
    expect(after.voided).toEqual([{ currency: 'DKK', count: 2, netInclMinor: 10_000n }]); // +125 −25
  });

  it('AC-Z.6 (J-51): a tampered day-totals projection row is refused by name', async () => {
    const db = await migratedDb();
    await refundDay(db);
    await db.query('UPDATE proj_register_day_totals SET total_in_minor = total_in_minor + 1');
    await expect(z(db)).rejects.toMatchObject({ code: 'projection-disagrees-with-journal' });
  });

  it('AC-Z.6 (J-51): a tampered tender projection row is refused by name', async () => {
    const db = await migratedDb();
    await refundDay(db);
    await db.query("UPDATE proj_tender_totals SET payment_count = payment_count + 1 WHERE payment_type = '201'");
    await expect(z(db)).rejects.toMatchObject({ code: 'projection-disagrees-with-journal' });
  });

  it('AC-Z.6 (J-51): a missing tender projection row is refused by name', async () => {
    const db = await migratedDb();
    await refundDay(db);
    await db.query("DELETE FROM proj_tender_totals WHERE payment_type = '201'");
    await expect(z(db)).rejects.toMatchObject({ code: 'projection-disagrees-with-journal' });
  });

  it('a malformed projection value is refused as malformed, not as a disagreement', async () => {
    const db = await migratedDb();
    await refundDay(db);
    // The columns are bigint read as ::text, so SQL cannot store a malformed value; the driver hands one over.
    const spy: DbDriver = {
      query: (sql, params) => db.query(sql, params),
      transaction: (fn) => db.transaction((tx) => fn({
        query: async <T>(sql: string, params?: unknown[]) => {
          const rows = await tx.query<T>(sql, params);
          return /FROM proj_register_day_totals/.test(sql) ? rows.map((r) => ({ ...r, incl: '01' })) : rows;
        },
        transaction: tx.transaction.bind(tx),
      })),
      close: async () => {},
    };
    await expect(z(spy)).rejects.toMatchObject({ code: 'projection-value-malformed' });
  });

  it('AC-Z.6 (ZA-1): a foreign-currency tender gives no false refusal and keeps its currency', async () => {
    const db = await migratedDb();
    await sell(db, aSale({ eventId: eventId('f1'), payments: [{ ...cash('1', 12_500n), curCode: 'EUR' }] }));
    const report = await z(db);
    expect(report.tenders.map((t) => [t.paymentType, t.currency, t.net.amountMinor])).toEqual([['101', 'EUR', 12_500n]]);
    expect(report.totals.map((t) => t.currency)).toEqual(['DKK']);
  });

  it('AC-Z.7 (J-50): another register, another date or another company never appears', async () => {
    const db = await migratedDb({ withSecondRegister: true });
    await sell(db, aSale({ eventId: eventId('a1') }));
    await sell(db, aSale({ eventId: eventId('a4'), trainingId: true }));
    await sell(db, aSale({ eventId: eventId('a5'), voidTransaction: true }));
    const before = await z(db);
    // Every group is non-empty for the right company, so the whole-report check below falsifies
    // the company filter of all five queries.
    expect([before.totals, before.tenders, before.vatRates, before.training, before.voided].map((a) => a.length))
      .toEqual([1, 1, 1, 1, 1]);
    await sell(db, aSale({ eventId: eventId('a2'), cashRegisterId: ID.registerB }));
    await sell(db, aSale({ eventId: eventId('a3'), occurredAt: new Date('2026-06-02T10:00:00.000Z') }));
    expect(await z(db)).toEqual(before);
    expect(before.totals[0]!.journalTransactionCount).toBe(1);
    const otherCompany = { ...Q, companyId: '018f7b00-0004-7000-8000-0000000000ff' };
    expect(await z(db, otherCompany)).toEqual({
      provisional: true,
      contentVersion: 1,
      ...otherCompany,
      totals: [],
      tenders: [],
      vatRates: [],
      training: [],
      voided: [],
    });
    expect((await z(db, { ...Q, cashRegisterId: ID.registerB, businessDate: '2026-06-02' })).totals).toEqual([]);
  });

  it('AC-Z.8: deterministic, flagged provisional, arrays in TypeScript order', async () => {
    const db = await migratedDb();
    await refundDay(db);
    const first = await z(db);
    expect(await z(db)).toEqual(first);
    expect(first.provisional).toBe(true);
    expect(first.contentVersion).toBe(1);
    expect(first.tenders.map((t) => t.paymentType)).toEqual(['101', '201']);
  });

  it('ZA-5 / J-55: owns a REPEATABLE READ, READ ONLY transaction; refuses a transaction handle', async () => {
    const db = await migratedDb();
    const seen: string[] = [];
    const spy: DbDriver = {
      query: (sql, params) => db.query(sql, params),
      transaction: (fn) => db.transaction((tx) => fn({
        query: (sql, params) => (seen.push(sql.trim()), tx.query(sql, params)),
        transaction: tx.transaction.bind(tx),
      })),
      close: async () => {},
    };
    await z(spy);
    expect(seen[0]).toBe('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    expect(seen.every((sql) => /^(SET TRANSACTION|SELECT)\b/.test(sql))).toBe(true);
    await db.transaction(async (tx: Db) => {
      // @ts-expect-error — a transaction handle is not a DbDriver
      await expect(computeZReportCore(tx, Q)).rejects.toMatchObject({ code: 'needs-a-root-driver' });
    });
  });

  it.each([
    ['invalid-business-date', { businessDate: '2026-6-1' }],
    ['invalid-business-date', { businessDate: '2026-02-30' }], // ZA-6
    ['invalid-business-date', { businessDate: '2026-13-01' }],
    ['invalid-business-date', { businessDate: '0000-06-01' }],
    ['invalid-id', { companyId: 'not-a-uuid' }],
    ['invalid-id', { cashRegisterId: 42 as unknown as string }],
  ])('AC-Z.9: refuses %s before any query runs (%o)', async (code, override) => {
    let queries = 0;
    const count = async () => { queries += 1; return [] as never; };
    const spy: DbDriver = { query: count, transaction: count, close: async () => {} };
    const error = await computeZReportCore(spy, { ...Q, ...override }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ZReportError);
    expect(error).toMatchObject({ code });
    expect(queries).toBe(0);
  });

  it('AC-Z.9 / ZA-6: a leap day is a real date', async () => {
    const db = await migratedDb();
    expect((await z(db, { ...Q, businessDate: '2028-02-29' })).totals).toEqual([]);
  });
});
