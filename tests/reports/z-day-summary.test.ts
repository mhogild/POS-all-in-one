/**
 * Z-2 — bookkeeper day summary (`.planning/z-report/SPEC.md` § Addendum AC-Z.10…15; PLAN §10.4,
 * J-56…J-60, ZB-2…ZB-8). Every id, pointer and amount here is a TEST-ONLY fixture value in øre.
 */
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import {
  computeZReportCore,
  formatZDaySummary,
  Z_SUMMARY_COLUMNS,
  ZReportError,
  type ZReportCore,
} from '../../src/reports';
import {
  aPartialRefund, aSale, aTwoLineSale, closeAll, correct, eventId, ID, migratedDb, REDUCED_RATE, sell, STANDARD_RATE,
} from '../core/correction-fixture';

afterAll(async () => {
  await closeAll();
});
afterEach(() => {
  vi.useRealTimers();
});

const COMPANY = '00000000-0000-4000-8000-0000000000c1'; // TEST-ONLY
const REGISTER = '00000000-0000-4000-8000-0000000000a1'; // TEST-ONLY
const zero = { exclMinor: 0n, vatMinor: 0n };

/** AC-Z.10: DKK at 25 % and 12,5 %; cash and card; one partial refund paid out in cash (cash net < 0). */
const GOLDEN_REPORT: ZReportCore = {
  provisional: true,
  contentVersion: 1,
  companyId: COMPANY,
  cashRegisterId: REGISTER,
  businessDate: '2026-06-01',
  totals: [{
    currency: 'DKK',
    sales: { count: 2, inclMinor: 23_750n as MinorUnits, exclMinor: 20_000n as MinorUnits },
    returns: {
      count: 1, inclMinor: 5_625n as MinorUnits, exclMinor: 5_000n as MinorUnits,
      byKind: [{ correctionKind: 'partial_refund', count: 1, inclMinor: 5_625n as MinorUnits, exclMinor: 5_000n as MinorUnits }],
    },
    net: { inclMinor: 18_125n, exclMinor: 15_000n },
    journalTransactionCount: 3,
  }],
  tenders: [
    { paymentType: '101', currency: 'DKK', sales: { count: 0, amountMinor: 0n as MinorUnits },
      returns: { count: 1, amountMinor: 5_625n as MinorUnits }, net: { count: 1, amountMinor: -5_625n } },
    { paymentType: '201', currency: 'DKK', sales: { count: 2, amountMinor: 23_750n as MinorUnits },
      returns: { count: 0, amountMinor: 0n as MinorUnits }, net: { count: 2, amountMinor: 23_750n } },
  ],
  vatRates: [
    { currency: 'DKK', rateBasisPoints: '2500', vatCode: 'TEST-V25',
      sales: { exclMinor: 10_000n as MinorUnits, vatMinor: 2_500n as MinorUnits }, returns: zero as ZReportCore['vatRates'][number]['returns'],
      net: { exclMinor: 10_000n, vatMinor: 2_500n } },
    { currency: 'DKK', rateBasisPoints: '1250', vatCode: null,
      sales: { exclMinor: 10_000n as MinorUnits, vatMinor: 1_250n as MinorUnits },
      returns: { exclMinor: 5_000n as MinorUnits, vatMinor: 625n as MinorUnits },
      net: { exclMinor: 5_000n, vatMinor: 625n } },
  ],
  training: [{ currency: 'DKK', count: 1, netInclMinor: 12_500n }],
  voided: [{ currency: 'DKK', count: 1, netInclMinor: -2_500n }],
};

const D = `2026-06-01;${REGISTER}`;
const GOLDEN = '\uFEFF' + [
  'record;business_date;cash_register_id;side;currency;key;rate_pct;count;amount_incl;amount_excl;vat',
  `META;${D};;;format=pos-z-day-summary/1;;;;;`,
  `META;${D};;;provisional=true;;;;;`,
  `META;${D};;;content_version=1;;;;;`,
  `META;${D};;;company_id=${COMPANY};;;;;`,
  `TOTAL;${D};SALES;DKK;;;2;237,50;200,00;`,
  `TOTAL;${D};RETURNS;DKK;;;1;56,25;50,00;`,
  `TOTAL;${D};NET;DKK;;;3;181,25;150,00;`,
  `RETURN_KIND;${D};RETURNS;DKK;partial_refund;;1;56,25;50,00;`,
  `TENDER;${D};SALES;DKK;101;;0;0,00;;`,
  `TENDER;${D};RETURNS;DKK;101;;1;56,25;;`,
  `TENDER;${D};NET;DKK;101;;1;-56,25;;`,
  `TENDER;${D};SALES;DKK;201;;2;237,50;;`,
  `TENDER;${D};RETURNS;DKK;201;;0;0,00;;`,
  `TENDER;${D};NET;DKK;201;;2;237,50;;`,
  `VAT;${D};SALES;DKK;TEST-V25;25,00;;;100,00;25,00`,
  `VAT;${D};RETURNS;DKK;TEST-V25;25,00;;;0,00;0,00`,
  `VAT;${D};NET;DKK;TEST-V25;25,00;;;100,00;25,00`,
  `VAT;${D};SALES;DKK;;12,50;;;100,00;12,50`,
  `VAT;${D};RETURNS;DKK;;12,50;;;50,00;6,25`,
  `VAT;${D};NET;DKK;;12,50;;;50,00;6,25`,
  `TRAINING;${D};NET;DKK;;;1;125,00;;`,
  `VOIDED;${D};NET;DKK;;;1;-25,00;;`,
].map((l) => `${l}\r\n`).join('');

/** RFC 4180 reader for `;` + CRLF, as a bookkeeper's importer would read it. Throws on malformed input. */
function parse(csv: string): string[][] {
  expect(csv.startsWith('\uFEFF')).toBe(true);
  const records: string[][] = [];
  let cells: string[] = [];
  let i = 1;
  for (;;) {
    let cell = '';
    if (csv[i] === '"') {
      for (i++; ; i++) {
        if (i >= csv.length) throw new Error('unterminated quote');
        if (csv[i] === '"' && csv[i + 1] === '"') { cell += '"'; i++; } else if (csv[i] === '"') { i++; break; } else cell += csv[i];
      }
    } else {
      while (i < csv.length && csv[i] !== ';' && csv[i] !== '\r' && csv[i] !== '\n') {
        if (csv[i] === '"') throw new Error(`bare quote at ${String(i)}`);
        cell += csv[i++];
      }
    }
    cells.push(cell);
    if (csv[i] === ';') { i++; continue; }
    if (csv.startsWith('\r\n', i)) { records.push(cells); cells = []; i += 2; if (i === csv.length) return records; continue; }
    throw new Error(`bare CR/LF or missing final CRLF at ${String(i)}`);
  }
}
/** ZB-2 decode: one leading `'` is stripped. */
const decode = (cell: string): string => (cell.startsWith("'") ? cell.slice(1) : cell);
const AMOUNT = /^-?(0|[1-9]\d*),\d{2}$/;

/** AC-Z.11 + ZB-3 over a whole output. */
function expectFramed(csv: string): string[][] {
  expect(csv.endsWith('\r\n')).toBe(true);
  const records = parse(csv); // throws on a bare CR/LF outside quotes or a missing final CRLF
  expect(records[0]).toEqual([...Z_SUMMARY_COLUMNS]);
  expect(csv.slice(1).split('\r\n')[0]).toBe('record;business_date;cash_register_id;side;currency;key;rate_pct;count;amount_incl;amount_excl;vat');
  for (const r of records) {
    expect(r).toHaveLength(11);
    if (r === records[0]) continue;
    expect(r[7]!, r.join(';')).toMatch(/^(\d+)?$/);
    for (const c of [r[8]!, r[9]!, r[10]!]) if (c !== '') expect(c, r.join(';')).toMatch(AMOUNT);
    if (r[6] !== '') expect(r[6]).toMatch(/^\d+,\d{2}$/);
  }
  return records.slice(1);
}

const minor = (cell: string): bigint => BigInt(cell.replace(',', ''));

/** AC-Z.12: each Z-1 field, found again by its row, parses back to itself; nothing else is in the table. */
function expectFaithful(report: ZReportCore): void {
  const rows = expectFramed(formatZDaySummary(report));
  const find = (record: string, side: string, currency: string, key = '', rate = ''): string[] => {
    const hits = rows.filter((r) => r[0] === record && r[3] === side && r[4] === currency && decode(r[5]!) === key && r[6] === rate);
    expect(hits, `${record} ${side} ${currency} ${key}`).toHaveLength(1);
    expect(hits[0]!.slice(1, 3)).toEqual([report.businessDate, report.cashRegisterId]);
    return hits[0]!;
  };
  expect(rows.slice(0, 4).map((r) => r[5])).toEqual(
    ['format=pos-z-day-summary/1', 'provisional=true', 'content_version=1', `company_id=${report.companyId}`]);
  let expected = 4;
  for (const t of report.totals) {
    const [s, r, n] = (['SALES', 'RETURNS', 'NET'] as const).map((side) => find('TOTAL', side, t.currency));
    expect([s, r, n].map((x) => Number(x![7]))).toEqual([t.sales.count, t.returns.count, t.journalTransactionCount]);
    expect([s, r, n].map((x) => minor(x![8]!))).toEqual([t.sales.inclMinor, t.returns.inclMinor, t.net.inclMinor]);
    expect([s, r, n].map((x) => minor(x![9]!))).toEqual([t.sales.exclMinor, t.returns.exclMinor, t.net.exclMinor]);
    for (const k of t.returns.byKind) {
      const row = find('RETURN_KIND', 'RETURNS', t.currency, k.correctionKind ?? '');
      expect([Number(row[7]), minor(row[8]!), minor(row[9]!)]).toEqual([k.count, k.inclMinor, k.exclMinor]);
    }
    expected += 3 + t.returns.byKind.length;
  }
  for (const p of report.tenders) {
    for (const [side, f] of [['SALES', p.sales], ['RETURNS', p.returns], ['NET', p.net]] as const) {
      const row = find('TENDER', side, p.currency, p.paymentType);
      expect([Number(row[7]), minor(row[8]!)]).toEqual([f.count, f.amountMinor]);
      if (f.amountMinor < 0n) expect(row[8]!.startsWith('-')).toBe(true);
    }
    expected += 3;
  }
  for (const v of report.vatRates) {
    for (const [side, f] of [['SALES', v.sales], ['RETURNS', v.returns], ['NET', v.net]] as const) {
      const rate = `${String(BigInt(v.rateBasisPoints) / 100n)},${String(BigInt(v.rateBasisPoints) % 100n).padStart(2, '0')}`;
      const row = find('VAT', side, v.currency, v.vatCode ?? '', rate);
      expect([minor(row[9]!), minor(row[10]!)]).toEqual([f.exclMinor, f.vatMinor]);
    }
    expected += 3;
  }
  for (const [record, buckets] of [['TRAINING', report.training], ['VOIDED', report.voided]] as const) {
    for (const b of buckets) {
      const row = find(record, 'NET', b.currency);
      expect([Number(row[7]), minor(row[8]!)]).toEqual([b.count, b.netInclMinor]);
    }
    expected += buckets.length;
  }
  expect(rows).toHaveLength(expected);
}

describe('formatZDaySummary', () => {
  it('AC-Z.10: the golden report serialises byte for byte', () => {
    const out = formatZDaySummary(GOLDEN_REPORT);
    expect(out).toBe(GOLDEN);
    expect(Buffer.from(out, 'utf8').equals(Buffer.from(GOLDEN, 'utf8'))).toBe(true);
    expect([...Buffer.from(out, 'utf8').subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  });

  it('AC-Z.11 + ZB-3: BOM, CRLF on every line, the header, 11 cells, amount and count shapes', () => {
    const out = formatZDaySummary(GOLDEN_REPORT);
    expect(out.match(/\r\n/g)).toHaveLength(23);
    expect(out).not.toMatch(/(?<!\r)\n|\r(?!\n)/);
    expect(expectFramed(out)).toHaveLength(22);
  });

  it('AC-Z.12: the golden report, field by field, including negative nets', () => {
    expectFaithful(GOLDEN_REPORT);
  });

  it('ZB-4: the signed amount renderer — sub-krone, zero, negative whole, and beyond 2^64', () => {
    const cases: Array<[bigint, string]> = [
      [-5n, '-0,05'], [0n, '0,00'], [-100n, '-1,00'], [5n, '0,05'],
      [123_456_789_012_345_678_901n, '1234567890123456789,01'], [-123_456_789_012_345_678_901n, '-1234567890123456789,01'],
    ];
    for (const [v, cell] of cases) {
      const out = formatZDaySummary({ ...GOLDEN_REPORT, totals: [], tenders: [], vatRates: [], voided: [],
        training: [{ currency: 'DKK', count: 1, netInclMinor: v }] });
      expect(out, String(v)).toContain(`\r\nTRAINING;${D};NET;DKK;;;1;${cell};;\r\n`);
    }
  });

  it('J-60: with a second currency, rows go kind first, then Z-1 currency order within a kind', () => {
    const t = GOLDEN_REPORT.totals[0]!;
    const eur = 'EUR'; // TEST-ONLY
    const report: ZReportCore = {
      ...GOLDEN_REPORT,
      totals: [t, { ...t, currency: eur }],
      tenders: [...GOLDEN_REPORT.tenders, { ...GOLDEN_REPORT.tenders[1]!, currency: eur }],
      vatRates: [...GOLDEN_REPORT.vatRates, { ...GOLDEN_REPORT.vatRates[0]!, currency: eur }],
      training: [...GOLDEN_REPORT.training, { ...GOLDEN_REPORT.training[0]!, currency: eur }],
      voided: [{ ...GOLDEN_REPORT.voided[0]!, currency: eur }, ...GOLDEN_REPORT.voided], // Z-1's order, verbatim
    };
    const rows = expectFramed(formatZDaySummary(report));
    const runs = rows.map((r) => `${r[0]!} ${r[4]!}`).filter((s, i, all) => s !== all[i - 1]);
    expect(runs).toEqual([
      'META ', 'TOTAL DKK', 'TOTAL EUR', 'RETURN_KIND DKK', 'RETURN_KIND EUR', 'TENDER DKK', 'TENDER EUR',
      'VAT DKK', 'VAT EUR', 'TRAINING DKK', 'TRAINING EUR', 'VOIDED EUR', 'VOIDED DKK',
    ]);
    expectFaithful(report);
  });

  it('AC-Z.13 + ZB-2: a free-text pointer is neutralised and quoted, and decodes to itself', () => {
    const cases: Array<[string, string]> = [
      ['=1+1', "'=1+1"], ['+1', "'+1"], ['-1', "'-1"], ['@x', "'@x"], ['\tx', "'\tx"], ['\rx', `"'\rx"`],
      ['a;b', '"a;b"'], ['a"b', '"a""b"'], ['a\nb', '"a\nb"'], ["'=x", "''=x"], ['=x', "'=x"], ['x', 'x'],
    ];
    const baseRecords = parse(GOLDEN).length;
    for (const [raw, encoded] of cases) {
      const report: ZReportCore = {
        ...GOLDEN_REPORT,
        tenders: [{ ...GOLDEN_REPORT.tenders[0]!, paymentType: raw }, GOLDEN_REPORT.tenders[1]!],
        vatRates: [{ ...GOLDEN_REPORT.vatRates[0]!, vatCode: raw }, GOLDEN_REPORT.vatRates[1]!],
      };
      const out = formatZDaySummary(report);
      expect(out, JSON.stringify(raw)).toContain(`TENDER;${D};NET;DKK;${encoded};;1;-56,25;;\r\n`);
      expect(out, JSON.stringify(raw)).toContain(`VAT;${D};NET;DKK;${encoded};25,00;;;100,00;25,00\r\n`);
      const records = parse(out);
      expect(records).toHaveLength(baseRecords);
      for (const r of records) expect(r).toHaveLength(11);
      const keys = records.filter((r) => r[0] === 'TENDER' || r[0] === 'VAT').map((r) => decode(r[5]!));
      expect(keys.filter((k) => k === raw), JSON.stringify(raw)).toHaveLength(6); // 3 TENDER + 3 VAT rows
    }
  });

  it('AC-Z.14: META rows open the block; a non-v1 or non-provisional report is refused', () => {
    const records = parse(formatZDaySummary(GOLDEN_REPORT)).slice(1, 5);
    expect(records.map((r) => r[0])).toEqual(['META', 'META', 'META', 'META']);
    for (const bad of [{ contentVersion: 2 }, { provisional: false }, { contentVersion: '1' }]) {
      const report = { ...GOLDEN_REPORT, ...bad } as unknown as ZReportCore;
      expect(() => formatZDaySummary(report)).toThrow(ZReportError);
      try { formatZDaySummary(report); } catch (e) { expect((e as ZReportError).code).toBe('unsupported-content-version'); }
    }
  });

  it('AC-Z.15: deterministic, clock-free; an empty day is the header plus 4 META rows', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2030-01-02T03:04:05Z'));
    const first = formatZDaySummary(GOLDEN_REPORT);
    vi.setSystemTime(new Date('2041-11-12T13:14:15Z'));
    expect(formatZDaySummary(GOLDEN_REPORT)).toBe(first);
    expect(first).not.toMatch(/\d{2}:\d{2}|T\d{2}|20(30|41)/);
    const empty = { ...GOLDEN_REPORT, totals: [], tenders: [], vatRates: [], training: [], voided: [] };
    expect(formatZDaySummary(empty)).toBe(GOLDEN.split('\r\n').slice(0, 5).join('\r\n') + '\r\n');
  });
});

describe('formatZDaySummary over computeZReportCore (PGlite)', () => {
  const run = (db: DbDriver) => computeZReportCore(db, { companyId: ID.company, cashRegisterId: ID.register, businessDate: '2026-06-01' });
  const line = (nr: string, lineId: string, incl: bigint, excl: bigint, taxRule = STANDARD_RATE) => ({
    nr, lineId, lineType: 'article', description: `TEST-ONLY ${lineId}`, lineAmntInMinor: incl as MinorUnits,
    lineAmntExMinor: excl as MinorUnits, qnt: '1.000000', artId: lineId, taxRule,
  });
  const pay = (nr: string, type: string, amount: bigint) =>
    ({ nr, paymentType: asPaymentType(type), amountMinor: amount as MinorUnits, empId: '1002', label: 'TEST-ONLY' });

  it('AC-Z.12: the AC-Z.2 day (two rates, split tender) round-trips', async () => {
    const db = await migratedDb();
    await sell(db, aSale({
      eventId: eventId('d1'),
      lines: [line('1', 'L-A', 12_500n, 10_000n), line('2', 'L-B', 11_250n, 10_000n, REDUCED_RATE)],
      transAmntInMinor: 23_750n, transAmntExMinor: 20_000n, payments: [pay('1', '101', 10_000n), pay('2', '201', 13_750n)],
    }));
    await sell(db, aSale({
      eventId: eventId('d2'), lines: [line('1', 'L-C', 5_625n, 5_000n, REDUCED_RATE)],
      transAmntInMinor: 5_625n, transAmntExMinor: 5_000n, payments: [pay('1', '201', 5_625n)],
    }));
    const report = await run(db);
    expect(report.vatRates).toHaveLength(2);
    expectFaithful(report);
  });

  it('AC-Z.12: the AC-Z.3 day (2 sales + 1 partial refund) round-trips, and a cash-only refund day renders a negative net', async () => {
    const db = await migratedDb();
    const twoLine = await sell(db, aTwoLineSale({ eventId: eventId('b1') }));
    await correct(db, aPartialRefund(twoLine, eventId('c1'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]));
    const refundOnly = await run(db); // cash: 0 sold, 75,00 paid out
    expectFaithful(refundOnly);
    expect(formatZDaySummary(refundOnly)).toContain(`TENDER;2026-06-01;${ID.register};NET;DKK;101;;1;-75,00;;\r\n`);
    await sell(db, aSale({ eventId: eventId('b2') }));
    const report = await run(db);
    expect(report.totals[0]!.journalTransactionCount).toBe(3);
    expectFaithful(report);
  });
});
