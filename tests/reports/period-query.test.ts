/**
 * U-D3a — the period query layer (`src/reports/period-query.ts`) run inside a CALLER's transaction yields the same
 * figures `computeZReportCore` reports for the same date (PLAN §5 U-D3a). TEST-ONLY fixture values (øre).
 */
import { afterAll, describe, expect, it } from 'vitest';

import { queryPeriodFigures, type PeriodScope } from '../../src/reports/period-query';
import { computeZReportCore } from '../../src/reports';
import { aSale, aTwoLineSale, aPartialRefund, closeAll, correct, eventId, ID, migratedDb, sell } from '../core/correction-fixture';

afterAll(async () => {
  await closeAll();
});

const DAY = '2026-06-01';
const SCOPE: PeriodScope = { kind: 'date', companyId: ID.company, cashRegisterId: ID.register, businessDate: DAY };

describe('queryPeriodFigures', () => {
  it('an empty day gives empty maps', async () => {
    const db = await migratedDb();
    const f = await db.transaction((tx) => queryPeriodFigures(tx, SCOPE));
    expect([f.totals.size, f.tenders.size, f.vat.size, f.training.size, f.voided.size]).toEqual([0, 0, 0, 0, 0]);
    expect([f.sellers.size, f.empPayments.size, f.artGroups.size, f.vatReconciliation.size]).toEqual([0, 0, 0, 0]);
  });

  it('inside a caller transaction equals computeZReportCore for the same date', async () => {
    const db = await migratedDb();
    const twoLine = await sell(db, aTwoLineSale({ eventId: eventId('b1') }));
    await sell(db, aSale({ eventId: eventId('b2') }));
    await correct(db, aPartialRefund(twoLine, eventId('c1'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]));

    const core = await computeZReportCore(db, { companyId: ID.company, cashRegisterId: ID.register, businessDate: DAY });
    const f = await db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      return queryPeriodFigures(tx, SCOPE);
    });

    expect(core.totals.length).toBeGreaterThan(0);
    expect(core.totals).toEqual(
      [...f.totals].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, t]) => ({
        currency,
        sales: { count: t.sales.count, inclMinor: t.sales.incl, exclMinor: t.sales.excl },
        returns: {
          count: t.returns.count, inclMinor: t.returns.incl, exclMinor: t.returns.excl,
          byKind: [...t.byKind].map(([correctionKind, k]) => ({ correctionKind, count: k.count, inclMinor: k.incl, exclMinor: k.excl })),
        },
        net: { inclMinor: t.sales.incl - t.returns.incl, exclMinor: t.sales.excl - t.returns.excl },
        journalTransactionCount: t.sales.count + t.returns.count,
      })),
    );
    expect(f.tenders.size).toBe(core.tenders.length);
    for (const t of core.tenders) {
      const m = [...f.tenders.values()].find((x) => x.paymentType === t.paymentType && x.currency === t.currency);
      expect(m).toBeDefined();
      expect([m!.c.count, m!.c.amount, m!.d.count, m!.d.amount]).toEqual([t.sales.count, t.sales.amountMinor, t.returns.count, t.returns.amountMinor]);
    }
    expect(f.vat.size).toBe(core.vatRates.length);
    for (const r of core.vatRates) {
      const m = [...f.vat.values()].find((x) => x.currency === r.currency && x.rateBasisPoints === r.rateBasisPoints && x.vatCode === r.vatCode);
      expect(m).toBeDefined();
      expect([m!.c.excl, m!.c.vat, m!.d.excl, m!.d.vat]).toEqual([r.sales.exclMinor, r.sales.vatMinor, r.returns.exclMinor, r.returns.vatMinor]);
    }
    // training and voided maps (U-D3a review nit): the day has none, in both
    expect(core.training).toEqual([]);
    expect(core.voided).toEqual([]);
    expect([...f.training.keys(), ...f.voided.keys()]).toEqual([]);
    // the new sections on the date kind: one seller, a zero reconciliation
    expect([...f.sellers.values()].map((x) => [x.empId, x.count])).toEqual([['1002', 3]]);
    expect([...f.vatReconciliation.values()].map((x) => [x.diffExcl, x.diffIncl])).toEqual([[0n, 0n]]);
  });
});
