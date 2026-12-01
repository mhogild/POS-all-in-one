/**
 * U-D11 — the till server's day-end routes (7-A = A, D-1128; PLAN §U-D11's frozen route set, the 7-A binding
 * conditions 1–7 as the reviewer's checklist):
 *
 *   POST /api/drawer/open   { floatMinor, denominations? }
 *   POST /api/drawer/count  { countedMinor, denominations? }  → the ONLY pre-confirm response with figures (cond. 3)
 *   POST /api/drawer/close  { reasonCode? }                   → 7-B = GA: no `grant` key exists (D-877)
 *   POST /api/drawer/recover { reasonCode }   (U-D14, YES D-1128: managers only, only from drawer-state-inconsistent)
 *   POST /api/reports/x     {}   ·   POST /api/reports/z  {}
 *   GET  /api/drawer        → { open } ONLY (cond. 4 / AC-Z.54 / D-755)
 *   GET  /api/reports/:eventId → a stored X/Z of THIS register
 *
 * Every route is `auth: 'bearer'` (cond. 1: server.ts resolves the token before anything else) and every body is
 * parsed STRICTLY: exactly the documented keys, so `employeeId`, `expectedMinor`, `throughNr`, `cashRegisterId`,
 * a register or a `grant` in a body are a 400 before any service call (AC-Z.50). The employee, register, expected
 * figure and period all come from the server's own state (D-749). No route here reads or writes either of the
 * machine-only host options (cond. 4; the route-table and surface tests pin it). Idempotency is server.ts's, its
 * fingerprint including SHA-256(token) (cond. T7-12).
 *
 * Errors: `DrawerError`, `DayEndReportError` and `ZReportError` are mapped HERE to one `DayEndRefusal`
 * (status + wire code + the SPEC §5.1 Danish text), which server.ts's `toErrorReply` passes through untouched —
 * the support message for `drawer-state-inconsistent` and the whole `ZReportError` family (PLAN-fix-4, D-938):
 * "Kassens tilstand kan ikke læses. Kontakt support." A refusal never journals anything (the services throw
 * before the append).
 *
 * This module is disjoint from lane item6's `routes/correction.ts` (D-107 stands: no correction route here).
 */
import type { DbDriver } from '../../../../src/db/port';
import type { DrawerService, DrawerErrorCode, DenominationCount, VarianceReasonCode } from '../../../../src/drawer/types';
import { DrawerError } from '../../../../src/drawer/errors';
import { DRAWER_ERROR_DA } from '../../../../src/drawer/messages';
import { DayEndReportError, type ReportService } from '../../../../src/reports/day-end';
import { DAY_END_REPORT_ERROR_DA, type DayEndReportErrorCode } from '../../../../src/reports/day-end';
import { ZReportError } from '../../../../src/reports/errors';
import type {
  DrawerCloseResponseDto, DrawerCountResponseDto, DrawerOpenResponseDto, DrawerStateDto,
  ReportGeneratedResponseDto, StoredReportDto,
} from '../../shared/api';
import { bad, empty, id, object, RequestError, type Route } from '../routes';

/** What server.ts hands every route as `input.dayEnd` (U-D11 wires the services at boot on D-699's shared runner). */
export interface DayEndInput {
  readonly drawer: DrawerService;
  readonly reports: ReportService;
  readonly db: DbDriver;
  readonly companyId: string;
  readonly cashRegisterId: string;
}

/** A day-end refusal leaving the route: status + wire code + the SPEC §5.1 Danish text, nothing else (D-436 (3)). */
export class DayEndRefusal extends Error {
  constructor(readonly status: number, readonly code: string, readonly messageDa: string) {
    super(code);
    this.name = 'DayEndRefusal';
  }
}

const upper = (kebab: string): string => kebab.replace(/-/g, '_').toUpperCase();

const DRAWER_STATUS: Readonly<Partial<Record<DrawerErrorCode, number>>> = {
  'invalid-input': 400, 'not-a-cash-amount': 400, 'invalid-denomination': 400, 'denomination-sum-mismatch': 400,
  'not-a-manager': 403,   // U-D14: the recovery is manager-only; the route checks the role first, this is the backstop
  // state refusals are 409, like the checkout's own state codes
};
const REPORT_STATUS: Readonly<Partial<Record<DayEndReportErrorCode, number>>> = { 'invalid-input': 400 };

function mapError(error: unknown): DayEndRefusal {
  if (error instanceof DrawerError) {
    // D-827/D-938: the inconsistent state is never guessed, over HTTP either — the support message goes out.
    const code = error.code === 'drawer-state-inconsistent' ? 'DRAWER_STATE_INCONSISTENT' : upper(error.code);
    return new DayEndRefusal(DRAWER_STATUS[error.code] ?? 409, code, DRAWER_ERROR_DA[error.code]);
  }
  if (error instanceof DayEndReportError) {
    return new DayEndRefusal(REPORT_STATUS[error.code] ?? 409, upper(error.code), DAY_END_REPORT_ERROR_DA[error.code]);
  }
  if (error instanceof ZReportError) {
    // PLAN-fix-4 (D-938): the whole ZReportError family maps to the support message, nothing else leaves.
    return new DayEndRefusal(409, 'DRAWER_STATE_INCONSISTENT', DRAWER_ERROR_DA['drawer-state-inconsistent']);
  }
  throw error;
}
/** Run a service call; day-end errors become one DayEndRefusal, anything else propagates to server.ts's generic 500. */
async function call<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (error) {
    throw mapError(error);
  }
}

const ORE = /^[0-9]{1,15}$/; // canonical base-10 minor units as text; the 50-øre rule is the service's (err.notCash)
function ore(v: unknown): bigint {
  if (typeof v !== 'string' || !ORE.test(v)) throw bad();
  return BigInt(v);
}
function denominations(v: unknown): DenominationCount[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > 64) throw bad();
  return v.map((d) => {
    const o = object(d, ['denominationMinor', 'count']);
    const dm = o['denominationMinor'];
    const c = o['count'];
    if (typeof dm !== 'number' || !Number.isInteger(dm) || typeof c !== 'number' || !Number.isInteger(c) || c < 0) throw bad();
    return { denominationMinor: dm, count: c };
  });
}

/** PLAN §U-D11's frozen route set (7-A = A). Spread into `ROUTES` by `routes.ts`. */
export function dayEndRoutes(): Route[] {
  return [
    {
      method: 'GET', path: '/api/drawer', auth: 'bearer',
      handler: async ({ dayEnd, operator }): Promise<DrawerStateDto> => {
        const st = await call(dayEnd.drawer.state(operator));
        return { open: st.open }; // AC-Z.54 / D-755: no float, opener, sequence or expected figure — ever
      },
    },
    {
      method: 'POST', path: '/api/drawer/open', auth: 'bearer',
      handler: async ({ dayEnd, operator, body }): Promise<DrawerOpenResponseDto> => {
        const o = object(body, ['floatMinor', 'denominations']);
        const r = await call(dayEnd.drawer.openDrawer(operator, { floatMinor: ore(o['floatMinor']), denominations: denominations(o['denominations']) }));
        return { eventId: r.eventId };
      },
    },
    {
      method: 'POST', path: '/api/drawer/count', auth: 'bearer',
      handler: async ({ dayEnd, operator, body }): Promise<DrawerCountResponseDto> => {
        const o = object(body, ['countedMinor', 'denominations']);
        const r = await call(dayEnd.drawer.submitCount(operator, { countedMinor: ore(o['countedMinor']), denominations: denominations(o['denominations']) }));
        // 7-A condition 3 (D-769/P-12): expected + variance are returned ONLY here, ONLY after a count.
        return { expectedMinor: r.expectedMinor.toString(), varianceMinor: r.varianceMinor.toString(), attempt: r.attempt };
      },
    },
    {
      method: 'POST', path: '/api/drawer/close', auth: 'bearer',
      handler: async ({ dayEnd, operator, body }): Promise<DrawerCloseResponseDto> => {
        const o = object(body, ['reasonCode']); // 7-B = GA (D-877): no `grant` key — an extra key is a 400 above
        const reason = o['reasonCode'];
        if (reason !== undefined && typeof reason !== 'string') throw bad();
        const r = await call(dayEnd.drawer.confirmClose(operator, reason === undefined ? {} : { reasonCode: reason as VarianceReasonCode }));
        // A CONFIRMED close's figures may be returned (D-769); on `count-required` the code tells the client to go back to the count (D-908).
        return {
          eventId: r.eventId, expectedMinor: r.payload.expectedMinor, countedMinor: r.payload.countedMinor,
          varianceMinor: r.payload.varianceMinor, reasonCode: r.payload.reasonCode,
        };
      },
    },
    {
      // U-D14 (YES, D-1128; D-1132): the recovery route. Managers only — the role on the RESOLVED OperatorContext is
      // checked BEFORE any query (T7-11 pattern); the service refuses `not-inconsistent` unless the register is wedged,
      // so the route is reachable only from `drawer-state-inconsistent`.
      method: 'POST', path: '/api/drawer/recover', auth: 'bearer',
      handler: async ({ dayEnd, operator, body }): Promise<{ eventId: string; reasonCode: string }> => {
        if (operator.role !== 'manager') throw new DayEndRefusal(403, 'FORBIDDEN', 'Adgang nægtet.');
        const o = object(body, ['reasonCode']); // required, closed list — an extra key (e.g. a grant) is a 400 above
        const reason = o['reasonCode'];
        if (typeof reason !== 'string') throw bad();
        const r = await call(dayEnd.drawer.recoverState(operator, { reasonCode: reason as VarianceReasonCode }));
        return { eventId: r.eventId, reasonCode: r.payload.reasonCode };
      },
    },
    {
      method: 'POST', path: '/api/reports/x', auth: 'bearer',
      handler: async ({ dayEnd, operator, body }): Promise<ReportGeneratedResponseDto> => {
        empty(body);
        const r = await call(dayEnd.reports.generateX(operator));
        return { eventId: r.eventId };
      },
    },
    {
      method: 'POST', path: '/api/reports/z', auth: 'bearer',
      handler: async ({ dayEnd, operator, body }): Promise<ReportGeneratedResponseDto> => {
        empty(body);
        const r = await call(dayEnd.reports.generateZ(operator, {}));
        return { eventId: r.eventId };
      },
    },
    {
      method: 'GET', path: '/api/reports/:eventId', auth: 'bearer',
      handler: async ({ dayEnd, params }): Promise<StoredReportDto> => {
        const eventId = id(params, 'eventId');
        const rows = await dayEnd.db.query<{ event_type: string; payload: unknown }>(
          `SELECT event_type, payload FROM journal_event
            WHERE event_id = $1 AND company_id = $2 AND cash_register_id = $3
              AND event_type IN ('report.x_generated', 'report.z_generated')`,
          [eventId, dayEnd.companyId, dayEnd.cashRegisterId],
        );
        const [row] = rows;
        if (rows.length !== 1 || row === undefined) throw new RequestError(404, 'NOT_FOUND');
        return { eventId, eventType: row.event_type, payload: row.payload };
      },
    },
  ];
}
