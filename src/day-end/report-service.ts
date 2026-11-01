/**
 * The X and Z writers — item 7, build unit U-D7b (AC-Z.32, 35, 39, 41, 46-V1, 47-GA; D-650, D-939…D-945).
 *
 * Lives outside `src/reports` on purpose: it appends to the journal, takes the company counter lock and reads the operator registry,
 * none of which the S-4 boundary lets `src/reports` import (AC-Z.16, D-776). The interface, the refusal class and the pure period read stay
 * in `src/reports/day-end.ts` (frozen, PLAN §3).
 *
 * Both writers follow the drawer service's pattern (`src/drawer/service.ts`): attribution from the service's OWN register first (D-749; the
 * employee id is the operator context's, never input), inside `serial` if given, then ONE transaction that takes `lockCompanyCounter`
 * (D-650, D-821) before it reads, refuses, computes and appends. Order inside the transaction:
 *   Z: lock -> drawer state (`drawer-open`, AC-Z.32) -> open orders (`open-order`, AC-Z.46-V1) -> assemble -> grand totals -> build -> append.
 *   X: lock -> assemble -> `xNumber` -> grand totals -> build -> append. An X never refuses on the drawer or on orders (AC-Z.39).
 * Every refusal is thrown BEFORE the append, so nothing is written (the lock is released with the rolled-back transaction).
 *
 * `zNumber` = the assembly's `periodZNumber` (previous Z + 1). A Z over an empty period, or a never-traded register, is written (D-706,
 * P-9); a second Z with nothing new between is such an empty-period Z, not a refusal (D-942). No grant is asked of anyone: any signed-in
 * role may issue an X or a Z (AC-Z.47-GA); a role check or a grant path is 7-B = B/C and does not exist here.
 *
 * Errors from the reads are mapped by {@link mapReportError}: the support-message refusal is `DrawerError('drawer-state-inconsistent')`
 * (`err.drawerState`), the only support-message code in the frozen code space (D-940).
 */
import { asEventId } from '../contract/types';
import type { Db } from '../db/port';
import { uuidv7 } from '../checkout/ids';
import { DrawerError } from '../drawer/errors';
import { listOpenOrders } from '../drawer/open-orders-interim';
import { deriveDrawerState } from '../drawer/state';
import { appendXReport, appendZReport } from '../journal/day-end-events';
import { lockCompanyCounter } from '../numbering/counter-allocator';
import { DayEndReportError, type ReportService, type ReportServiceDeps } from '../reports/day-end';
import { ZReportError } from '../reports/errors';
import { computeGrandTotals } from '../reports/grand-totals';
import { assemblePeriod } from '../reports/period-assembly';
import { buildXReportV1, buildZReportV1 } from '../reports/report-events';
import { attributionFrom, type OperatorContext } from '../staff/session';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SEQ_RE = '^[1-9][0-9]{0,14}$';

/**
 * The refusal mapping (D-940). A `ZReportError` of ANY code (`invalid-nr`, `unknown-payment-type`, `period-state-inconsistent`: a period the
 * rules cannot produce, or a journal that was edited) and a `DrawerError('drawer-state-inconsistent')` are the same answer to the operator:
 * "Kassens tilstand kan ikke læses. Kontakt support.", with the original as `cause`. Everything else passes through unchanged.
 */
export function mapReportError(e: unknown): unknown {
  if (e instanceof ZReportError) {
    return new DrawerError('drawer-state-inconsistent', `the period cannot be assembled: ${e.message}`, { cause: e });
  }
  return e;
}

export function createReportService(deps: ReportServiceDeps): ReportService {
  if (!UUID_RE.test(deps.companyId) || !UUID_RE.test(deps.cashRegisterId)) {
    throw new DayEndReportError('invalid-input', 'companyId and cashRegisterId must be UUIDs');
  }
  const own = { companyId: deps.companyId, cashRegisterId: deps.cashRegisterId } as const;
  const serial = deps.serial ?? (<T>(fn: () => Promise<T>) => fn());
  const readOpenOrders = deps.openOrders ?? listOpenOrders;
  const newId = deps.newId ?? (() => uuidv7());

  const ctx = (employeeId: string, eventId: string) => ({
    eventId: asEventId(eventId), companyId: own.companyId, locationId: deps.locationId, cashRegisterId: own.cashRegisterId,
    employeeId, occurredAt: deps.clock(),
  });

  /** The next `xNumber` of the period: the highest stored one with this `periodZNumber` + 1 (never reused, so a deleted X is not recycled). */
  async function nextXNumber(tx: Db, periodZNumber: number): Promise<number> {
    const where = `company_id = $1 AND cash_register_id = $2 AND event_type = 'report.x_generated' AND payload->>'periodZNumber' = $3`;
    const params = [own.companyId, own.cashRegisterId, String(periodZNumber)];
    const [malformed] = await tx.query<{ n: string }>(`SELECT count(*)::text AS n FROM journal_event WHERE ${where} AND COALESCE(payload->>'xNumber', '') !~ '${SEQ_RE}'`, params);
    if (malformed !== undefined && malformed.n !== '0') {
      throw new ZReportError('period-state-inconsistent', `${malformed.n} report.x_generated event(s) of period ${periodZNumber} with a malformed xNumber`);
    }
    const [top] = await tx.query<{ x: string }>(
      `SELECT payload->>'xNumber' AS x FROM journal_event WHERE ${where} ORDER BY char_length(payload->>'xNumber') DESC, payload->>'xNumber' COLLATE "C" DESC LIMIT 1`, params);
    return top === undefined ? 1 : Number(BigInt(top.x) + 1n);
  }

  return {
    async generateX(operator: OperatorContext) {
      const { employeeId } = attributionFrom(deps.sessions, operator, own);
      try {
        return await serial(() => deps.db.transaction(async (tx) => {
          await lockCompanyCounter(tx, own.companyId);
          const a = await assemblePeriod(tx, own);
          const xNumber = await nextXNumber(tx, a.periodZNumber);
          const payload = buildXReportV1(a, await computeGrandTotals(tx, a), await readOpenOrders(tx, own), { xNumber });
          const eventId = newId();
          await appendXReport(tx, ctx(employeeId, eventId), payload);
          return { eventId, payload };
        }));
      } catch (e) { throw mapReportError(e); }
    },

    async generateZ(operator: OperatorContext, input?: Record<string, never>) {
      const { employeeId } = attributionFrom(deps.sessions, operator, own);
      if (input !== undefined && (typeof input !== 'object' || input === null || Array.isArray(input) || Object.keys(input).length > 0)) {
        throw new DayEndReportError('invalid-input', 'generateZ takes no input');
      }
      try {
        return await serial(() => deps.db.transaction(async (tx) => {
          await lockCompanyCounter(tx, own.companyId);
          // AC-Z.32 first. `deriveDrawerState` refuses a contradictory journal itself (D-827); the assembly below cross-checks it.
          const drawer = await deriveDrawerState(tx, own);
          if (drawer.open) throw new DayEndReportError('drawer-open', `session ${drawer.latest?.opened.sessionId ?? '?'} is still open`);
          // AC-Z.46-V1: any open order refuses the Z, naming it; the CLOSE does not refuse (D-880).
          const orders = await readOpenOrders(tx, own);
          if (orders.count > 0) {
            throw new DayEndReportError('open-order', `${orders.count} open order(s): ${orders.orders.map((o) => o.orderId).join(', ') || '(unlisted)'}`);
          }
          const a = await assemblePeriod(tx, own);
          const payload = buildZReportV1(a, await computeGrandTotals(tx, a), orders);
          const eventId = newId();
          await appendZReport(tx, ctx(employeeId, eventId), payload);
          return { eventId, payload };
        }));
      } catch (e) { throw mapReportError(e); }
    },
  };
}
