/**
 * Z-3 — the range variant of the Z-report core and the bookkeeper summary (`.planning/z-report/SPEC.md`
 * § Addendum, AC-Z.17…19; PLAN §10, J-61, ZB-1, ZB-8; D-317). PROVISIONAL, like Z-1 and Z-2.
 *
 * One `computeZReportCore` per business date over an inclusive `fromDate…toDate`, run SEQUENTIALLY
 * (PGlite has one connection), each in its own REPEATABLE READ snapshot (J-61). Empty days are kept.
 * Any day's error fails the whole range and is rethrown as is — no partial result, no wrapping (ZB-8).
 * Bounds are checked before any query. Dates step in UTC calendar arithmetic (`setUTCDate`), never in
 * milliseconds, so a DST change cannot skip or repeat a day (ZB-1).
 */
import type { DbDriver } from '../db/port';
import { acceptBusinessDate, acceptId } from './dates';
import { ZReportError } from './errors';
import { computeZReportCore, type ZReportCore } from './z-report';
import { formatZDaySummary, Z_SUMMARY_COLUMNS } from './z-summary';

/** ZB-1: 184 days, so a half-year VAT period fits. */
export const Z_RANGE_MAX_DAYS = 184;

export interface ZReportRangeQuery {
  readonly companyId: string;
  readonly cashRegisterId: string;
  /** `YYYY-MM-DD`, inclusive. */
  readonly fromDate: string;
  /** `YYYY-MM-DD`, inclusive. */
  readonly toDate: string;
}

export interface ZReportRange {
  readonly provisional: true;
  readonly contentVersion: 1;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly fromDate: string;
  readonly toDate: string;
  /** One per business date, ascending; empty days kept. */
  readonly days: readonly ZReportCore[];
}

const iso = (d: Date): string =>
  `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-` +
  String(d.getUTCDate()).padStart(2, '0');

/** Every date in `from…to`, inclusive; refused if `from > to` or the span exceeds the cap. */
function businessDates(fromDate: string, toDate: string): string[] {
  if (fromDate > toDate) {
    throw new ZReportError('invalid-date-range', 'fromDate is after toDate.');
  }
  const cursor = new Date(0);
  cursor.setUTCFullYear(Number(fromDate.slice(0, 4)), Number(fromDate.slice(5, 7)) - 1, Number(fromDate.slice(8, 10)));
  const dates = [fromDate];
  while (dates[dates.length - 1] !== toDate) {
    if (dates.length >= Z_RANGE_MAX_DAYS) {
      throw new ZReportError('invalid-date-range', `the span exceeds ${Z_RANGE_MAX_DAYS} days.`);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    dates.push(iso(cursor));
  }
  return dates;
}

export async function computeZReportRange(db: DbDriver, query: ZReportRangeQuery): Promise<ZReportRange> {
  const companyId = acceptId(query?.companyId, 'companyId');
  const cashRegisterId = acceptId(query?.cashRegisterId, 'cashRegisterId');
  const fromDate = acceptBusinessDate(query?.fromDate, 'fromDate');
  const toDate = acceptBusinessDate(query?.toDate, 'toDate');
  const dates = businessDates(fromDate, toDate);
  const days: ZReportCore[] = [];
  for (const businessDate of dates) {
    // Sequential by design; a refusal (incl. `needs-a-root-driver`) propagates unwrapped (ZB-8).
    days.push(await computeZReportCore(db, { companyId, cashRegisterId, businessDate }));
  }
  return { provisional: true, contentVersion: 1, companyId, cashRegisterId, fromDate, toDate, days };
}

/**
 * One header, then each day's block (its four META rows and figures) in date order. For a 1-day
 * range the string equals `formatZDaySummary` of that day (AC-Z.17).
 */
export function formatZRangeSummary(range: ZReportRange): string {
  if ((range.provisional as unknown) !== true || (range.contentVersion as unknown) !== 1) {
    throw new ZReportError('unsupported-content-version', 'a range renders only when provisional, contentVersion 1.');
  }
  if (range.days.length === 0) return `\uFEFF${Z_SUMMARY_COLUMNS.join(';')}\r\n`; // header only
  return range.days
    .map((day, i) => {
      const block = formatZDaySummary(day);
      // Drop the BOM and header line from every day after the first.
      return i === 0 ? block : block.slice(block.indexOf('\r\n') + 2);
    })
    .join('');
}
