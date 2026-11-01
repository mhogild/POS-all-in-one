/**
 * U-D3b — the `nr-range` scope of `queryPeriodFigures` and the Z's extra sections (item 7; SPEC AC-Z.34…Z.40, AC-Z.53;
 * D-861…D-866). TEST-ONLY fixture values (øre). PGlite (PG 18.3) only; PG17-UNPROVEN (D-224).
 *
 * Fixture-mechanics note (as U-D5a's D-834): a 20-digit `nr` and a planted line/header mismatch cannot be produced by the
 * shipped writers (the counter is `bigint`; `finaliseSale` checks the sums), so they are written by
 * `ALTER TABLE … DISABLE TRIGGER ALL`, an UPDATE, `ENABLE TRIGGER ALL` on the test's own PGlite. Test-only.
 */
import { afterEach, describe, expect, it } from 'vitest';

import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { Db } from '../../src/db/port';
import type { FinaliseSaleInput } from '../../src/core/finalise';
import { PAYMENT_TYPE } from '../../src/checkout/payment';
import { nrRangeSql } from '../../src/journal/repository';
import { computeZReportCore, ZReportError } from '../../src/reports';
import {
  KNOWN_PAYMENT_TYPES, nrRangePredicate, quantityMicroToText, queryPeriodFigures, type PeriodFigures, type PeriodScope,
} from '../../src/reports/period-query';
import { aPartialRefund, aSale, aTwoLineSale, closeAll, correct, eventId, ID, migratedDb, sell } from '../core/correction-fixture';

afterEach(closeAll);

const EMP_B = '018f7b00-0004-7000-8000-000000000044';
const G1 = `G${'a'.repeat(32)}`;
const range = (afterNr: string | null, throughNr: string, cashRegisterId: string = ID.register): PeriodScope =>
  ({ kind: 'nr-range', companyId: ID.company, cashRegisterId, afterNr, throughNr });
const figures = (db: { transaction: <T>(f: (tx: Db) => Promise<T>) => Promise<T> }, scope: PeriodScope): Promise<PeriodFigures> =>
  db.transaction((tx) => queryPeriodFigures(tx, scope));

const pay = (type: 'CASH' | 'CARD_MANUAL', amount: bigint, empId: string): FinaliseSaleInput['payments'] => [
  { nr: '1', paymentType: asPaymentType(PAYMENT_TYPE[type === 'CASH' ? 'cash' : 'cardManual'].paymentType),
    amountMinor: amount as MinorUnits, empId, label: type },
];
const line = (n: string, id: string, incl: bigint, ex: bigint, group: string | null, qnt: string): FinaliseSaleInput['lines'][number] => ({
  ...aSale().lines[0]!, nr: n, lineId: id, lineAmntInMinor: incl as MinorUnits, lineAmntExMinor: ex as MinorUnits, qnt,
  ...(group === null ? {} : { artGroupId: group }),
});
const cashSale = (suffix: string, extra: Partial<FinaliseSaleInput> = {}): FinaliseSaleInput =>
  aSale({ eventId: eventId(suffix), payments: pay('CASH', 12_500n, '1002'), ...extra });

const asRows = (m: Map<string, unknown>): unknown[] => [...m.values()];
const byKey = <T extends { currency: string }>(m: Map<string, T>, pick: (x: T) => string): Record<string, T> =>
  Object.fromEntries([...m.values()].map((x) => [pick(x), x]));

describe('quantityMicroToText', () => {
  it('is canonical: <= 6 fraction digits, no trailing zeros, never -0', () => {
    const cases: [bigint, string][] = [[0n, '0'], [1_000_000n, '1'], [350_000n, '0.35'], [-350_000n, '-0.35'], [1n, '0.000001'],
      [-1n, '-0.000001'], [12_500_000n, '12.5'], [1_234_567_123_456n, '1234567.123456'], [-5_000_000n, '-5']];
    for (const [v, t] of cases) expect(quantityMicroToText(v), t).toBe(t);
  });
});

describe('nr-range predicate', () => {
  it('is byte-identical to U-D2 nrRangeSql for every bound shape, and to the S-R1 spike text', () => {
    const t = (op: string, n: number) => `(char_length(t.nr), t.nr COLLATE "C") ${op} (char_length($${n}::text), $${n}::text COLLATE "C")`;
    expect(nrRangePredicate({ fromExclusiveParam: null, throughParam: 3 })).toBe(nrRangeSql('t.nr', { fromExclusiveParam: null, throughParam: 3 }));
    expect(nrRangePredicate({ fromExclusiveParam: 3, throughParam: 4 })).toBe(nrRangeSql('t.nr', { fromExclusiveParam: 3, throughParam: 4 }));
    expect(nrRangePredicate({ fromExclusiveParam: null, throughParam: 3 })).toBe(t('<=', 3));
    expect(nrRangePredicate({ fromExclusiveParam: 3, throughParam: 4 })).toBe(`(${t('>', 3)} AND ${t('<=', 4)})`);
  });

  it('KNOWN_PAYMENT_TYPES equals the checkout ports PAYMENT_TYPE (drift guard, D-787)', () => {
    expect([...KNOWN_PAYMENT_TYPES].sort()).toEqual(Object.values(PAYMENT_TYPE).map((p) => p.paymentType).sort());
  });

  it('refuses a malformed nr bound before any SQL (invalid-nr)', async () => {
    const db = await migratedDb();
    for (const bad of ['0', '01', '', '1.5', 'x', '1'.repeat(37)]) {
      await expect(figures(db, range(null, bad))).rejects.toMatchObject({ code: 'invalid-nr' });
      await expect(figures(db, range(bad, '5'))).rejects.toMatchObject({ code: 'invalid-nr' });
    }
  });
});

describe('nr-range figures — straddling midnight, another register, every section by hand', () => {
  async function fixture() {
    const db = await migratedDb({ withSecondRegister: true });
    // a second employee: the header `empId` must be the `employee.emp_id` of `employeeId` (finalise's emp-id-mismatch)
    await db.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, created_at) VALUES ($1, $2, '1003', 'Test', 'Medarbejder-1003', $3)`,
      [EMP_B, ID.company, '2026-05-01T08:00:00Z']);
    // A1 23:30 Copenhagen 1 Jun: 2 lines, seller+tenderer 1002, cash 200,00
    const a1 = await sell(db, aTwoLineSale({
      eventId: eventId('a1'), occurredAt: new Date('2026-06-01T21:30:00.000Z'), payments: pay('CASH', 20_000n, '1002'),
      // a weighed, fractional quantity (0.35 + 2 = 2.35) and a second line in the SAME group
      lines: [line('1', 'L-COFFEE', 12_500n, 10_000n, G1, '2.350000'), line('2', 'L-BUN', 7_500n, 6_000n, G1, '1.000000')],
    }));
    // another register's sale between A1 and A2 takes a company nr
    const b1 = await sell(db, cashSale('b1', { cashRegisterId: ID.registerB }));
    // A2 00:30 2 Jun: seller 1003 tenders card
    const a2 = await sell(db, aSale({
      eventId: eventId('a2'), occurredAt: new Date('2026-06-01T22:30:00.000Z'), employeeId: EMP_B, empId: '1003', payments: pay('CARD_MANUAL', 12_500n, '1003'),
      lines: [line('1', 'L1', 12_500n, 10_000n, G1, '1.000000')],
    }));
    const a3 = await sell(db, cashSale('a3', { trainingId: true }));
    const a4 = await sell(db, cashSale('a4', { voidTransaction: true }));
    const a5 = await correct(db, aPartialRefund(a1, eventId('a5'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }],
      { payments: pay('CASH', 7_500n, '1002') }));
    return { db, nr: { a1: String(a1.nr), b1: String(b1.nr), a2: String(a2.nr), a3: String(a3.nr), a4: String(a4.nr), a5: String(a5.nr) } };
  }

  it('whole period (afterNr null = from the first transaction), register A only', async () => {
    const { db, nr } = await fixture();
    expect(Number(nr.b1)).toBe(Number(nr.a1) + 1); // B really is interleaved
    const f = await figures(db, range(null, nr.a5));

    const t = f.totals.get('DKK');
    expect(t).toBeDefined();
    expect([t!.sales.count, t!.sales.incl, t!.sales.excl, t!.returns.count, t!.returns.incl, t!.returns.excl])
      .toEqual([2, 32_500n, 26_000n, 1, 7_500n, 6_000n]);
    expect(f.training.get('DKK')).toEqual({ count: 1, net: 12_500n });
    expect(f.voided.get('DKK')).toEqual({ count: 1, net: 12_500n });

    // SELLERS: header emp_id, signed net incl, count of included transactions
    const sellers = byKey(f.sellers, (x) => x.empId);
    expect([sellers['1002']!.count, sellers['1002']!.net, sellers['1003']!.count, sellers['1003']!.net]).toEqual([2, 12_500n, 1, 12_500n]);
    expect(f.sellers.size).toBe(2);

    // EMP_PAYMENTS: the tendering employee x payment_type; refund leg is signed negative
    const ep = byKey(f.empPayments, (x) => `${x.empId}/${x.paymentType}`);
    expect([ep['1002/CASH']!.count, ep['1002/CASH']!.net, ep['1003/CARD_MANUAL']!.count, ep['1003/CARD_MANUAL']!.net]).toEqual([2, 12_500n, 1, 12_500n]);
    expect(f.empPayments.size).toBe(2);

    // ART_GROUPS (D-873): G1 = A1's two lines + A2's coffee: 3 lines in 2 sales, net 125+75+125, qty 2.35+1+1;
    // null = A1's BUN is now G1, so only the correction line (no group, no qnt) is left: 1 line, -75,00, qty 0, 1 sale
    const ag = byKey(f.artGroups, (x) => String(x.artGroupId));
    expect([ag[G1]!.lineCount, ag[G1]!.saleCount, ag[G1]!.net, ag[G1]!.quantityMicro]).toEqual([3, 2, 32_500n, 4_350_000n]);
    expect(quantityMicroToText(ag[G1]!.quantityMicro)).toBe('4.35');
    expect([ag['null']!.lineCount, ag['null']!.saleCount, ag['null']!.net, ag['null']!.quantityMicro]).toEqual([1, 1, -7_500n, 0n]);
    expect(f.artGroups.size).toBe(2);

    // VAT per rate and a zero reconciliation
    const [v] = asRows(f.vat) as { c: { excl: bigint; vat: bigint }; d: { excl: bigint; vat: bigint } }[];
    expect([v!.c.excl, v!.c.vat, v!.d.excl, v!.d.vat]).toEqual([26_000n, 6_500n, 6_000n, 1_500n]);
    expect(f.vat.size).toBe(1);
    expect(f.vatReconciliation.get('DKK')).toEqual({ currency: 'DKK', diffExcl: 0n, diffIncl: 0n });
  });

  it('boundaries: afterNr exclusive, throughNr inclusive; two periods partition; another register is separate', async () => {
    const { db, nr } = await fixture();
    const first = await figures(db, range(null, nr.a2));
    const second = await figures(db, range(nr.a2, nr.a5));
    const all = await figures(db, range(null, nr.a5));
    expect(first.totals.get('DKK')!.sales.count).toBe(2); // A1 + A2, not B1
    expect(first.training.size).toBe(0);
    expect(second.totals.get('DKK')!.sales.count).toBe(0);
    expect(second.totals.get('DKK')!.returns.count).toBe(1);
    expect(second.training.get('DKK')!.count).toBe(1);
    expect(second.voided.get('DKK')!.count).toBe(1);
    expect(first.totals.get('DKK')!.sales.incl + second.totals.get('DKK')!.sales.incl).toBe(all.totals.get('DKK')!.sales.incl);
    // exclusive lower bound: (a1, a2] has A2 only (B1 sits between them)
    const only = await figures(db, range(nr.a1, nr.a2));
    expect([only.totals.get('DKK')!.sales.count, [...only.sellers.values()].map((s) => s.empId)]).toEqual([1, ['1003']]);
    // register B's own view
    const b = await figures(db, range(null, nr.a5, ID.registerB));
    expect([b.totals.get('DKK')!.sales.count, b.totals.get('DKK')!.sales.incl]).toEqual([1, 12_500n]);
    // M-1: swapped bounds are refused, not read as an empty period; equal bounds stay legal
    await expect(figures(db, range(nr.a5, nr.a2))).rejects.toMatchObject({ code: 'invalid-nr' });
    await expect(figures(db, range('10', '9'))).rejects.toMatchObject({ code: 'invalid-nr' });   // numeric, not text, order
    await expect(figures(db, range('9'.repeat(19), '9'))).rejects.toMatchObject({ code: 'invalid-nr' });
    // an empty period
    const empty = await figures(db, range(nr.a5, nr.a5));
    expect([empty.totals.size, empty.sellers.size, empty.vatReconciliation.size]).toEqual([0, 0, 0]);
  });
});

describe('nr-range ordering — numeric, never text', () => {
  it('nr 10 > 9 > 2: (2, 10] holds eight sales, (9, 10] exactly one', async () => {
    const db = await migratedDb();
    const nrs: string[] = [];
    for (let i = 1; i <= 11; i += 1) nrs.push(String((await sell(db, cashSale(`c${i.toString(16)}`))).nr));
    expect(nrs.slice(0, 11)).toEqual(Array.from({ length: 11 }, (_, i) => String(i + 1)));
    expect((await figures(db, range('2', '10'))).totals.get('DKK')!.sales.count).toBe(8); // text compare: 0
    expect((await figures(db, range('9', '10'))).totals.get('DKK')!.sales.count).toBe(1);
    expect((await figures(db, range(null, '9'))).totals.get('DKK')!.sales.count).toBe(9);
    expect((await figures(db, range('10', '11'))).totals.get('DKK')!.sales.count).toBe(1);
  }, 240_000);

  it('a 20-digit nr is above 19 nines and inside its own bound', async () => {
    const db = await migratedDb();
    for (const s of ['d1', 'd2', 'd3']) await sell(db, cashSale(s));
    const big = `1${'0'.repeat(19)}`; // 20 digits
    await db.query('ALTER TABLE journal_transaction DISABLE TRIGGER ALL');
    await db.query("UPDATE journal_transaction SET nr = $1 WHERE nr = '3'", [big]);
    await db.query('ALTER TABLE journal_transaction ENABLE TRIGGER ALL');
    expect((await figures(db, range(null, '9'.repeat(19)))).totals.get('DKK')!.sales.count).toBe(2);
    expect((await figures(db, range(null, big))).totals.get('DKK')!.sales.count).toBe(3);
    expect((await figures(db, range('9'.repeat(19), big))).totals.get('DKK')!.sales.count).toBe(1);
    expect((await figures(db, range('2', big))).totals.get('DKK')!.sales.count).toBe(1);
  }, 240_000);
});

describe('whole-day range equals the per-date core (AC-Z.53)', () => {
  it('totals, tenders, VAT and the transaction count equal computeZReportCore and proj_register_day_totals', async () => {
    const db = await migratedDb();
    const s1 = await sell(db, cashSale('e1'));
    const s2 = await sell(db, aTwoLineSale({ eventId: eventId('e2'), payments: pay('CARD_MANUAL', 20_000n, '1002') }));
    await correct(db, aPartialRefund(s2, eventId('e3'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }], { payments: pay('CASH', 7_500n, '1002') }));
    const last = await sell(db, cashSale('e4')); // still 1 Jun
    await sell(db, cashSale('e5', { occurredAt: new Date('2026-06-02T10:00:00.000Z') }));
    expect(String(s1.nr)).toBe('1');

    const core = await computeZReportCore(db, { companyId: ID.company, cashRegisterId: ID.register, businessDate: '2026-06-01' });
    const f = await figures(db, range(null, String(last.nr)));
    const t = f.totals.get('DKK')!;
    expect(core.totals).toHaveLength(1);
    expect([t.sales.count, t.sales.incl, t.sales.excl, t.returns.count, t.returns.incl]).toEqual(
      [core.totals[0]!.sales.count, core.totals[0]!.sales.inclMinor, core.totals[0]!.sales.exclMinor, core.totals[0]!.returns.count, core.totals[0]!.returns.inclMinor]);
    expect(f.tenders.size).toBe(core.tenders.length);
    for (const c of core.tenders) {
      const m = [...f.tenders.values()].find((x) => x.paymentType === c.paymentType);
      expect(m).toBeDefined();
      expect([m!.c.amount, m!.d.amount]).toEqual([c.sales.amountMinor, c.returns.amountMinor]);
    }
    expect(f.vat.size).toBe(core.vatRates.length);
    const proj = await db.query<{ n: string }>(
      "SELECT transaction_count::text AS n FROM proj_register_day_totals WHERE cash_register_id = $1 AND business_date = '2026-06-01'", [ID.register]);
    expect(t.sales.count + t.returns.count).toBe(Number(proj[0]!.n));
  }, 240_000);
});

describe('VAT reconciliation and unknown payment types', () => {
  it('a planted line/header mismatch is a figure, not an error, and not silently 0', async () => {
    const db = await migratedDb();
    await sell(db, cashSale('f1'));
    await sell(db, cashSale('f2'));
    await db.query('ALTER TABLE transaction_line DISABLE TRIGGER ALL');
    await db.query("UPDATE transaction_line SET line_amnt_ex_minor = line_amnt_ex_minor + 3, line_amnt_in_minor = line_amnt_in_minor + 5 WHERE line_id = 'L1' AND transaction_id = (SELECT id FROM journal_transaction WHERE nr = '1')");
    await db.query('ALTER TABLE transaction_line ENABLE TRIGGER ALL');
    const f = await figures(db, range(null, '2'));
    expect(f.vatReconciliation.get('DKK')).toEqual({ currency: 'DKK', diffExcl: 3n, diffIncl: 5n });
    // the header totals are untouched
    expect(f.totals.get('DKK')!.sales.excl).toBe(20_000n);
  });

  it('a payment type outside PAYMENT_TYPE refuses the nr-range period (named error) but not the date kind', async () => {
    const db = await migratedDb();
    await sell(db, cashSale('91'));
    await sell(db, cashSale('92'));
    await db.query('ALTER TABLE transaction_payment DISABLE TRIGGER ALL');
    await db.query("UPDATE transaction_payment SET payment_type = '201' WHERE transaction_id = (SELECT id FROM journal_transaction WHERE nr = '2')");
    await db.query('ALTER TABLE transaction_payment ENABLE TRIGGER ALL');
    const err = await figures(db, range(null, '2')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ZReportError);
    expect(err).toMatchObject({ code: 'unknown-payment-type' });
    expect(String((err as Error).message)).toContain('"201"');
    // the unknown row is outside this window: the window (null, 1] is fine
    expect((await figures(db, range(null, '1'))).tenders.size).toBe(1);
    // the date kind is the frozen day string: unchanged, still shows the type
    const d = await figures(db, { kind: 'date', companyId: ID.company, cashRegisterId: ID.register, businessDate: '2026-06-01' });
    expect([...d.tenders.values()].map((x) => x.paymentType).sort()).toEqual(['201', 'CASH']);
  });

  it('the default fixture type "101" is also refused (nothing is summed as zero)', async () => {
    const db = await migratedDb();
    await sell(db, aSale({ eventId: eventId('81') }));
    await expect(figures(db, range(null, '1'))).rejects.toMatchObject({ code: 'unknown-payment-type' });
  });
});
