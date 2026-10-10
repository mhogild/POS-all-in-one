/**
 * Z-2 — the bookkeeper day summary (`.planning/z-report/SPEC.md` § Addendum, AC-Z.10…16; PLAN §10,
 * J-56…J-60, review amendments ZB-2…ZB-8; D-317). PROVISIONAL, like the Z-1 core it renders.
 *
 * A pure, synchronous function: `ZReportCore` in, one string out. It writes nothing and sends nothing
 * — handing the string to a disk, a download or a mail is S-4 and has no code path (AC-Z.16).
 *
 * Format `pos-z-day-summary/1` (PLAN §10.4):
 * - one `;`-separated table, RFC 4180 quoting, 11 fixed columns ({@link Z_SUMMARY_COLUMNS});
 * - the string starts with U+FEFF and every record ends in CRLF, the last one included (J-58);
 * - amounts: decimal comma, exactly 2 decimals, `-` for a negative, no thousands separator (J-57);
 *   counts are bare integers; an empty cell means "not applicable";
 * - META rows carry all 11 columns, with `side`, `currency` and the figure cells empty; importers
 *   filter on `record <> 'META'` (ZB-7);
 * - a text cell starting with `= + - @`, TAB, CR or `'` gets a `'` prefix; decode by stripping one
 *   leading `'` (J-59, ZB-2).
 *
 * Every cell is a verbatim Z-1 field except `rate_pct` (a rendering of `rateBasisPoints`) and the `'`
 * prefix (ZB-8). No arithmetic, no clock. TENDER `key` is the `paymentType` POINTER and VAT `key` the
 * `vatCode` POINTER to a `vatCodeDetail` row — neither is ever a code.
 *
 * Usability assumptions for KR2.3 to test (ZB-6): English headers; English record and side codes;
 * Excel shows a numeric-looking pointer cell as a number and drops its leading zeros on display.
 */
import { vatPercFromBasisPoints } from '../core/tax';
import { ZReportError } from './errors';
import type { SignedMinorUnits, ZReportCore } from './z-report';

export const Z_SUMMARY_FORMAT = 'pos-z-day-summary/1';

export const Z_SUMMARY_COLUMNS: readonly string[] = Object.freeze([
  'record',
  'business_date',
  'cash_register_id',
  'side',
  'currency',
  'key',
  'rate_pct',
  'count',
  'amount_incl',
  'amount_excl',
  'vat',
]);

/** One row before encoding, in {@link Z_SUMMARY_COLUMNS} order minus `business_date`/`cash_register_id`. */
type Row = readonly [record: string, side: string, currency: string, key: string, ratePct: string,
  count: string, amountIncl: string, amountExcl: string, vat: string];

const FORMULA_TRIGGER = /^[=+\-@\t\r']/;
const NEEDS_QUOTES = /[;"\r\n]/;

/** J-59 + ZB-2: neutralise a formula trigger, then RFC 4180-quote. Identity for our own codes. */
function text(value: string): string {
  const guarded = FORMULA_TRIGGER.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** ZB-4: signed, decimal comma, 2 decimals; the sign is applied to the magnitude, so never `-0,00`. */
function amount(v: SignedMinorUnits): string {
  const mag = (m: bigint): string => `${String(m / 100n)},${String(m % 100n).padStart(2, '0')}`;
  return v < 0n ? `-${mag(-v)}` : mag(v);
}

const ratePct = (rateBasisPoints: string): string => vatPercFromBasisPoints(rateBasisPoints).replace('.', ',');

export function formatZDaySummary(report: ZReportCore): string {
  // ZB-8: a runtime/version guard — the types already say `true` and `1`.
  if ((report.provisional as unknown) !== true || (report.contentVersion as unknown) !== 1) {
    throw new ZReportError(
      'unsupported-content-version',
      `${Z_SUMMARY_FORMAT} renders only a provisional contentVersion 1 report.`,
    );
  }
  const rows: Row[] = [
    ['META', '', '', `format=${Z_SUMMARY_FORMAT}`, '', '', '', '', ''],
    ['META', '', '', 'provisional=true', '', '', '', '', ''],
    ['META', '', '', 'content_version=1', '', '', '', '', ''],
    ['META', '', '', `company_id=${report.companyId}`, '', '', '', '', ''],
  ];
  for (const t of report.totals) {
    rows.push(['TOTAL', 'SALES', t.currency, '', '', String(t.sales.count), amount(t.sales.inclMinor), amount(t.sales.exclMinor), '']);
    rows.push(['TOTAL', 'RETURNS', t.currency, '', '', String(t.returns.count), amount(t.returns.inclMinor), amount(t.returns.exclMinor), '']);
    rows.push(['TOTAL', 'NET', t.currency, '', '', String(t.journalTransactionCount), amount(t.net.inclMinor), amount(t.net.exclMinor), '']);
  }
  for (const t of report.totals) {
    for (const k of t.returns.byKind) {
      rows.push(['RETURN_KIND', 'RETURNS', t.currency, k.correctionKind ?? '', '', String(k.count), amount(k.inclMinor), amount(k.exclMinor), '']);
    }
  }
  for (const p of report.tenders) {
    rows.push(['TENDER', 'SALES', p.currency, p.paymentType, '', String(p.sales.count), amount(p.sales.amountMinor), '', '']);
    rows.push(['TENDER', 'RETURNS', p.currency, p.paymentType, '', String(p.returns.count), amount(p.returns.amountMinor), '', '']);
    rows.push(['TENDER', 'NET', p.currency, p.paymentType, '', String(p.net.count), amount(p.net.amountMinor), '', '']);
  }
  for (const v of report.vatRates) {
    const rate = ratePct(v.rateBasisPoints);
    for (const [side, f] of [['SALES', v.sales], ['RETURNS', v.returns], ['NET', v.net]] as const) {
      rows.push(['VAT', side, v.currency, v.vatCode ?? '', rate, '', '', amount(f.exclMinor), amount(f.vatMinor)]);
    }
  }
  for (const [record, buckets] of [['TRAINING', report.training], ['VOIDED', report.voided]] as const) {
    for (const b of buckets) rows.push([record, 'NET', b.currency, '', '', String(b.count), amount(b.netInclMinor), '', '']);
  }
  const lines = [Z_SUMMARY_COLUMNS.join(';')];
  for (const [record, side, currency, key, ...figures] of rows) {
    // Text cells are guarded (J-59); figure cells are ours and regex-shaped, so a `-` stays a sign.
    const texts = [record, report.businessDate, report.cashRegisterId, side, currency, key].map(text);
    lines.push([...texts, ...figures].join(';'));
  }
  return `\uFEFF${lines.map((line) => `${line}\r\n`).join('')}`;
}
