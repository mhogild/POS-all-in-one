/**
 * U-D13 — `GET /api/reports/summary`: the manager's download of the bookkeeper day/range summary
 * (AC-Z.51/AC-Z.52; 7-A = A, D-1128; SPEC §6.9 as amended by D-721/D-734/D-810/D-812; THREAT-MODEL AC-25/T7-11/T7-13).
 *
 *   ?date=YYYY-MM-DD          → `formatZDaySummary(computeZReportCore(...))` for that business date
 *   ?from=YYYY-MM-DD&to=…     → `formatZRangeSummary(computeZReportRange(...))`, span ≤ 184 days (AC-Z.18)
 *
 * Rules, all pinned by `tests/checkout/till-server/z-download.test.ts`:
 *   - `role === 'manager'` on the RESOLVED `OperatorContext`, checked BEFORE any query runs; staff → 403, no token → 401.
 *   - The register is the till's OWN `cashRegisterId` from server state. A request naming a register — any key,
 *     query parameter or body — is a 400 with no figures and no query (D-810). The date/range is the ONLY input, and
 *     it only SELECTS which business dates are summarised: it never sets a Z period bound, never starts a Z, and
 *     writes nothing to the journal (D-812).
 *   - A malformed date, `from > to`, a span over 184 days, or a date later than the till's current business date in
 *     Europe/Copenhagen are all 400 BEFORE any query runs (review Q-2).
 *   - The bytes equal the in-process `formatZDaySummary`/`formatZRangeSummary` string exactly (AC-Z.51 bytes rule).
 *   - Served as `text/csv; charset=utf-8` with `Content-Disposition: attachment` and `Cache-Control: no-store`;
 *     no CORS ever (server.ts). The bearer is in page memory, not a cookie, so no ambient credential (T7-13).
 *   - AC-Z.52: this module is inside the no-sending scan (`tests/reports/reports-boundary.test.ts` scans it for
 *     `fetch`, `XMLHttpRequest`, `WebSocket`, SMTP and HTTP-client imports) — it imports nothing of the kind.
 *
 * Read-only: the journal's event count is unchanged by a download, and the next Z's `fromNrExclusive`/`zNumber`
 * are untouched. PGlite-till proof only on the PG17 leg is unproven (R-4a, D-956).
 */
import { acceptBusinessDate } from '../../../../src/reports/dates';
import { ZReportError } from '../../../../src/reports/errors';
import { computeZReportCore } from '../../../../src/reports/z-report';
import { formatZDaySummary } from '../../../../src/reports/z-summary';
import { computeZReportRange, formatZRangeSummary, Z_RANGE_MAX_DAYS } from '../../../../src/reports/z-range';
import { bad, RawReply, type Route } from '../routes';
import { DayEndRefusal } from './day-end';

const CSV_TYPE = 'text/csv; charset=utf-8';
const INVALID_INPUT_DA = 'Ugyldig indtastning.'; // SPEC §5.1 err.invalidInput

/** The till's current business date in Europe/Copenhagen — the "future" reference of review Q-2. */
const businessDateNow = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Copenhagen', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Whole days in [from, to], both real `YYYY-MM-DD` (UTC calendar arithmetic, never ms). */
const spanDays = (from: string, to: string): number =>
  (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;

/** The route's path is named here, as SPEC §6.9 requires at U-D13's assignment. */
export function zDownloadRoute(): Route {
  return {
    method: 'GET', path: '/api/reports/summary', auth: 'bearer',
    handler: async ({ dayEnd, operator, query }): Promise<RawReply> => {
      // AC-Z.51: the role check runs before any figure is computed — and before any query.
      if (operator.role !== 'manager') throw new DayEndRefusal(403, 'FORBIDDEN', 'Adgang nægtet.');

      // D-810: the only legal input is the date selector — exactly `date`, or exactly `from` + `to`.
      const keys = [...query.keys()];
      const isDay = keys.length === 1 && keys[0] === 'date';
      const isRange = keys.length === 2 && keys.includes('from') && keys.includes('to');
      if (!isDay && !isRange) throw bad(); // incl. any `cashRegisterId` — 400, no query runs

      const today = businessDateNow();
      let body: string;
      let filename: string;
      try {
        if (isDay) {
          const date = acceptBusinessDate(query.get('date'), 'date');
          if (date > today) throw new ZReportError('invalid-business-date', 'the date is in the future');
          const core = await computeZReportCore(dayEnd.db, {
            companyId: dayEnd.companyId, cashRegisterId: dayEnd.cashRegisterId, businessDate: date,
          });
          body = formatZDaySummary(core);
          filename = `z-day-summary-${date}.csv`;
        } else {
          const from = acceptBusinessDate(query.get('from'), 'from');
          const to = acceptBusinessDate(query.get('to'), 'to');
          if (from > to) throw new ZReportError('invalid-date-range', 'fromDate is after toDate');
          if (to > today) throw new ZReportError('invalid-business-date', 'the range ends in the future');
          if (spanDays(from, to) > Z_RANGE_MAX_DAYS) throw new ZReportError('invalid-date-range', 'the span exceeds the cap');
          const range = await computeZReportRange(dayEnd.db, {
            companyId: dayEnd.companyId, cashRegisterId: dayEnd.cashRegisterId, fromDate: from, toDate: to,
          });
          body = formatZRangeSummary(range);
          filename = `z-range-summary-${from}-${to}.csv`;
        }
      } catch (error) {
        // Input refusals are 400 with the SPEC's Danish text; anything else (a report error) is the generic 500 path.
        if (error instanceof ZReportError) throw new DayEndRefusal(400, 'INVALID_INPUT', INVALID_INPUT_DA);
        throw error;
      }

      return new RawReply(200, CSV_TYPE, body, {
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      });
    },
  };
}
