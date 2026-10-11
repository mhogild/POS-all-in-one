/**
 * Z-3 — range variant (`.planning/z-report/SPEC.md` § Addendum AC-Z.17…19; PLAN §10, J-61, ZB-1, ZB-8).
 * ZB-1 wins over the SPEC's 92/93: the cap is 184 days (ok) / 185 (refused). TEST-ONLY data.
 */
import { afterAll, describe, expect, it } from 'vitest';

import type { Db, DbDriver } from '../../src/db/port';
import {
  computeZReportCore,
  computeZReportRange,
  formatZDaySummary,
  formatZRangeSummary,
  Z_RANGE_MAX_DAYS,
  Z_SUMMARY_COLUMNS,
  ZReportError,
  type ZReportRange,
  type ZReportRangeQuery,
} from '../../src/reports';
import { aSale, closeAll, eventId, ID, migratedDb, sell } from '../core/correction-fixture';

afterAll(async () => {
  await closeAll();
});

const Q = (fromDate: string, toDate: string): ZReportRangeQuery =>
  ({ companyId: ID.company, cashRegisterId: ID.register, fromDate, toDate });
const HEADER = Z_SUMMARY_COLUMNS.join(';');

/** A root driver with no rows: every day is empty. Records each day's `$3` and counts statements. */
function emptyDriver() {
  const dates: string[] = [];
  let queries = 0;
  const tx: Db = {
    query: async (_sql, params) => {
      queries += 1;
      if (params !== undefined && !dates.includes(params[2] as string)) dates.push(params[2] as string);
      return [];
    },
    transaction: async () => { throw new Error('nested'); },
  };
  const db: DbDriver = {
    query: async () => { queries += 1; return []; },
    transaction: async (fn) => { queries += 1; return fn(tx) as never; },
    close: async () => {},
  };
  return { db, dates, queries: () => queries };
}

describe('computeZReportRange / formatZRangeSummary', () => {
  it('AC-Z.17: 3 days, empty middle day kept, date order; one header; 1-day range = the day string', async () => {
    const db = await migratedDb();
    await sell(db, aSale({ eventId: eventId('e1'), occurredAt: new Date('2026-06-01T10:00:00.000Z') }));
    await sell(db, aSale({ eventId: eventId('e3'), occurredAt: new Date('2026-06-03T10:00:00.000Z') }));
    const range = await computeZReportRange(db, Q('2026-06-01', '2026-06-03'));
    expect(range).toMatchObject({ provisional: true, contentVersion: 1, fromDate: '2026-06-01', toDate: '2026-06-03' });
    expect(range.days.map((d) => d.businessDate)).toEqual(['2026-06-01', '2026-06-02', '2026-06-03']);
    expect(range.days.map((d) => d.totals.length)).toEqual([1, 0, 1]);
    expect(range.days[1]).toMatchObject({ totals: [], tenders: [], vatRates: [], training: [], voided: [] });
    for (const day of range.days) {
      expect(day).toEqual(await computeZReportCore(db, { ...Q('', ''), businessDate: day.businessDate }));
    }

    const csv = formatZRangeSummary(range);
    expect(csv.startsWith(`\uFEFF${HEADER}\r\n`)).toBe(true);
    expect(csv.split(HEADER)).toHaveLength(2); // exactly one header
    expect(csv.split('\uFEFF')).toHaveLength(2); // exactly one BOM
    expect(csv.match(/^META;[^;]*;[^;]*;;;format=/gm)).toHaveLength(3); // every day opens its own block
    const bodies = range.days.map((d) => formatZDaySummary(d).slice(`\uFEFF${HEADER}\r\n`.length));
    expect(csv).toBe(`\uFEFF${HEADER}\r\n${bodies.join('')}`);

    const one = await computeZReportRange(db, Q('2026-06-01', '2026-06-01'));
    expect(one.days).toHaveLength(1);
    expect(formatZRangeSummary(one)).toBe(formatZDaySummary(one.days[0]!));
  });

  it.each([
    ['DST end (2026-10-25)', '2026-10-24', '2026-10-27', ['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27']],
    ['DST start (2026-03-29)', '2026-03-28', '2026-03-30', ['2026-03-28', '2026-03-29', '2026-03-30']],
    ['February month end', '2026-02-27', '2026-03-02', ['2026-02-27', '2026-02-28', '2026-03-01', '2026-03-02']],
    ['leap February', '2028-02-28', '2028-03-01', ['2028-02-28', '2028-02-29', '2028-03-01']],
    ['year end', '2026-12-31', '2027-01-01', ['2026-12-31', '2027-01-01']],
  ])('AC-Z.17 / ZB-1: steps by UTC calendar date across %s', async (_label, from, to, expected) => {
    const spy = emptyDriver();
    const range = await computeZReportRange(spy.db, Q(from, to));
    expect(range.days.map((d) => d.businessDate)).toEqual(expected);
    expect(spy.dates).toEqual(expected); // each query ran for exactly these dates, in order
  });

  it('AC-Z.18 / ZB-1: a 184-day span is accepted', async () => {
    expect(Z_RANGE_MAX_DAYS).toBe(184);
    const spy = emptyDriver();
    const range = await computeZReportRange(spy.db, Q('2026-01-01', '2026-07-03'));
    expect(range.days).toHaveLength(184);
    expect(range.days[183]!.businessDate).toBe('2026-07-03');
    expect(new Set(spy.dates).size).toBe(184);
  });

  it.each([
    ['invalid-date-range', '2026-06-02', '2026-06-01'], // from > to
    ['invalid-date-range', '2026-01-01', '2026-07-04'], // 185 days
    ['invalid-date-range', '2026-01-01', '2027-01-01'],
    ['invalid-business-date', '2026-02-30', '2026-03-02'],
    ['invalid-business-date', '2026-02-01', '2026-02-30'],
  ])('AC-Z.18: refuses %s (%s..%s) before any query runs', async (code, from, to) => {
    const spy = emptyDriver();
    const error = await computeZReportRange(spy.db, Q(from, to)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ZReportError);
    expect(error).toMatchObject({ code });
    expect(spy.queries()).toBe(0);
  });

  it('AC-Z.18: a bad bound names the field it came from; Z-1 still says businessDate', async () => {
    const spy = emptyDriver();
    await expect(computeZReportRange(spy.db, Q('2026-02-30', '2026-03-02')))
      .rejects.toThrow('z-report: fromDate is not a real YYYY-MM-DD calendar date. [invalid-business-date]');
    await expect(computeZReportRange(spy.db, Q('2026-02-01', '2026-02-30')))
      .rejects.toThrow('z-report: toDate is not a real YYYY-MM-DD calendar date. [invalid-business-date]');
    await expect(computeZReportCore(spy.db, { ...Q('', ''), businessDate: '2026-02-30' }))
      .rejects.toThrow('z-report: businessDate is not a real YYYY-MM-DD calendar date. [invalid-business-date]');
    expect(spy.queries()).toBe(0);
  });

  it('AC-Z.18: a bad id is refused before any query runs', async () => {
    const spy = emptyDriver();
    await expect(computeZReportRange(spy.db, { ...Q('2026-06-01', '2026-06-01'), companyId: 'x' }))
      .rejects.toMatchObject({ code: 'invalid-id' });
    expect(spy.queries()).toBe(0);
  });

  it('AC-Z.19 (J-51): a refusal on any one day fails the whole range, with no partial result', async () => {
    const db = await migratedDb();
    await sell(db, aSale({ eventId: eventId('f1'), occurredAt: new Date('2026-06-01T10:00:00.000Z') }));
    await sell(db, aSale({ eventId: eventId('f2'), occurredAt: new Date('2026-06-02T10:00:00.000Z') }));
    await db.query("UPDATE proj_register_day_totals SET total_in_minor = total_in_minor + 1 WHERE business_date = '2026-06-02'");
    let result: ZReportRange | undefined;
    const error = await computeZReportRange(db, Q('2026-06-01', '2026-06-03'))
      .then((r) => { result = r; }, (e: unknown) => e);
    expect(result).toBeUndefined();
    expect(error).toBeInstanceOf(ZReportError);
    expect(error).toMatchObject({ code: 'projection-disagrees-with-journal' });
  });

  it('ZB-8: needs-a-root-driver and any other day error pass through unwrapped', async () => {
    const db = await migratedDb();
    await db.transaction(async (tx: Db) => {
      // @ts-expect-error — a transaction handle is not a DbDriver
      const error = await computeZReportRange(tx, Q('2026-06-01', '2026-06-02')).catch((e: unknown) => e);
      // @ts-expect-error — same input to the core, for an identical refusal
      const direct = await computeZReportCore(tx, { ...Q('', ''), businessDate: '2026-06-01' }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ZReportError);
      expect(error).toMatchObject({ code: 'needs-a-root-driver', message: (direct as Error).message });
    });
    const boom = new Error('TEST-ONLY driver failure');
    const failing: DbDriver = { query: async () => [], transaction: async () => { throw boom; }, close: async () => {} };
    await expect(computeZReportRange(failing, Q('2026-06-01', '2026-06-02'))).rejects.toBe(boom);
  });

  it('P3-5: a day-2 cell that needs RFC 4180 quoting keeps range = joined day bodies, 11 cells a row', async () => {
    const empty = await computeZReportRange(emptyDriver().db, Q('2026-06-01', '2026-06-02'));
    const tender = (paymentType: string) => ({ paymentType, currency: 'DKK', sales: { count: 1, amountMinor: 100n },
      returns: { count: 0, amountMinor: 0n }, net: { count: 1, amountMinor: 100n } });
    const keys = ['a;b', 'say "hi"', '=1+1;"x"'];
    const range = { ...empty, days: [empty.days[0]!, { ...empty.days[1]!, tenders: keys.map(tender) }] } as ZReportRange;

    const csv = formatZRangeSummary(range);
    const bodies = range.days.map((d) => formatZDaySummary(d).slice(`﻿${HEADER}\r\n`.length));
    expect(bodies[1]).toContain('"a;b"');
    expect(bodies[1]).toContain('"say ""hi"""');
    expect(bodies[1]).toContain(`"'=1+1;""x"""`);
    expect(csv).toBe(`﻿${HEADER}\r\n${bodies.join('')}`);

    // Python csv.reader(delimiter=';', quotechar='"') semantics: every record has 11 cells.
    const records: string[][] = [];
    let cells: string[] = [];
    let cell = '';
    let quoted = false;
    for (let i = 1; i < csv.length; i++) { // i = 1 skips the BOM
      const c = csv[i]!;
      if (quoted) {
        if (c === '"' && csv[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ';') { cells.push(cell); cell = ''; } else if (c === '\r' && csv[i + 1] === '\n') {
        cells.push(cell); records.push(cells); cells = []; cell = ''; i++;
      } else cell += c;
    }
    expect(quoted).toBe(false);
    expect([cells, cell]).toEqual([[], '']); // ended on a CRLF
    expect(records).toHaveLength(1 + 4 + 4 + 9); // header, two 4-row META blocks, 3 tenders x 3 sides
    for (const r of records) expect(r, r.join('|')).toHaveLength(11);
    expect(records.filter((r) => r[0] === 'TENDER').map((r) => r[5])).toEqual(
      keys.flatMap((k) => [k, k, k]).map((k) => (k.startsWith('=') ? `'${k}` : k)));
  });

  it('formatZRangeSummary refuses a range that is not provisional contentVersion 1', () => {
    const range = { provisional: false, contentVersion: 1, companyId: ID.company, cashRegisterId: ID.register,
      fromDate: '2026-06-01', toDate: '2026-06-01', days: [] } as unknown as ZReportRange;
    expect(() => formatZRangeSummary(range)).toThrow(expect.objectContaining({ code: 'unsupported-content-version' }));
  });
});
