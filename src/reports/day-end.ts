/**
 * The X/Z report service's interface, refusals and the pure period read — item 7. Frozen interface: PLAN `plan/day-end` §3.
 * `computePeriodReport` (U-D7b) = assemble -> grand totals -> common payload, read-only. The WRITER (`createReportService`, U-D7b) lives in
 * `src/day-end/report-service.ts`: it needs the journal appender, the counter lock and the operator registry, none of which `src/reports`
 * may import (AC-Z.16, D-776, D-939).
 */
import type { Db, DbDriver } from '../db/port';
import type { OpenOrdersReader, OpenOrdersView, RegisterQuery, SerialRunner } from '../drawer/types';
import type { OperatorContext, OperatorSessionRegistry } from '../staff/session';
import { ZReportError } from './errors';
import { computeGrandTotals } from './grand-totals';
import { assemblePeriod } from './period-assembly';
import type { ReportPayloadCommonV1, XReportV1, ZReportV1 } from './period-types';
import { buildReportCommonV1 } from './report-events';

export type DayEndReportErrorCode = 'invalid-input' | 'drawer-open' | 'active-order';

/** PROPOSED wording, the product manager owns it (SPEC §5.1 keys err.countFirst / err.activeOrder; `invalid-input` is new).
 *  `active-order` does not say "parkér" yet: the till has no park button until U-T10a and U-T9; the unit that shows it adds the word (D-1425). */
export const DAY_END_REPORT_ERROR_DA: Readonly<Record<DayEndReportErrorCode, string>> = {
  'invalid-input': 'Ugyldig indtastning.',
  'drawer-open': 'Tæl kassen før Z-rapporten.',
  'active-order': 'Afslut eller ryd den aktive ordre før dagsafslutning.',
};

export class DayEndReportError extends Error {
  readonly messageDa: string;
  constructor(readonly code: DayEndReportErrorCode, detail: string, options?: { cause?: unknown }) {
    super(`${code}: ${detail}`, options);
    this.name = 'DayEndReportError';
    this.messageDa = DAY_END_REPORT_ERROR_DA[code];
  }
}

export interface ReportServiceDeps {
  readonly companyId: string;
  readonly cashRegisterId: string;   // the till's own register, D-749
  readonly db: DbDriver;
  readonly sessions: OperatorSessionRegistry;
  readonly locationId: string;
  readonly clock: () => Date;
  readonly newId?: () => string;
  readonly openOrders?: OpenOrdersReader;
  readonly serial?: SerialRunner;
}

export interface ReportService {
  generateX(operator: OperatorContext): Promise<{ eventId: string; payload: XReportV1 }>;
  /** Input object is strict; 7-B = B/C adds `grant`. */
  generateZ(operator: OperatorContext, input?: Record<string, never>): Promise<{ eventId: string; payload: ZReportV1 }>;
}

/**
 * Pure read inside the caller's (locked) transaction: assemble -> grand totals -> the common payload body (no `zNumber` / `xNumber`, no
 * constants). `openSessionId` must be what the journal says, or the call is refused: the caller's idea of the drawer and the journal's cannot differ.
 */
export async function computePeriodReport(tx: Db, q: RegisterQuery & { readonly openOrders: OpenOrdersView; readonly openSessionId: string | null }):
  Promise<Omit<ReportPayloadCommonV1, 'schemaVersion' | 'contentVersion' | 'provisional'>> {
  const a = await assemblePeriod(tx, { companyId: q.companyId, cashRegisterId: q.cashRegisterId });
  if (a.openSessionId !== q.openSessionId) {
    throw new ZReportError('period-state-inconsistent', `the caller names open session ${String(q.openSessionId)}, the journal says ${String(a.openSessionId)}`);
  }
  const { schemaVersion: _s, contentVersion: _c, provisional: _p, ...body } = buildReportCommonV1(a, await computeGrandTotals(tx, a), q.openOrders);
  void [_s, _c, _p];
  return body;
}
