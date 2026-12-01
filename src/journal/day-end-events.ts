/**
 * Day-end journal append helpers — item 7, build unit U-D1 (AC-Z.43).
 *
 * VALIDATE-AND-APPEND ONLY. Each helper runs U-D0's strict payload check, then `append`s one event in the CALLER'S
 * transaction (never opens its own, like `append`). No figure is computed here (U-D4/U-D5/U-D7), no id or number is
 * allocated, no lock is taken: the caller holds the company counter row lock (D-650) and mints the ids.
 *
 * Lives under `src/journal/`, not `src/reports/`: the reports import allow-list (D-776) must not widen to the journal.
 *
 * Row shape (CONTRACT "Day-end events"): `saft_event_type` = the event-type name verbatim (the pointer; NOT NULL since
 * `0008`), `saft_predefined_basic_id` NULL (lane saft assigns the `basics` row, U-D1s; no SAF-T `1xxxx` value here),
 * `schema_version` 1, `employee_id` = the operator, `cash_register_id` = the till's own register. The payload's
 * `cashRegisterId` must equal the row's. These events carry no `transId` and are not transaction-bearing, so they are not
 * signed into the sale chain; the journal is append-only by `0003`'s triggers regardless.
 *
 * A refusal throws `DayEndEventError` BEFORE any write: nothing is appended.
 */
import type { EventId } from '../contract/types';
import type { Db } from '../db/port';
import { drawerClosedV1Problem, drawerOpenedV1Problem, drawerStateCorrectedV1Problem } from '../drawer/payload-checks';
import { DAY_END_PAYLOAD_SCHEMA_VERSION } from '../drawer/types';
import type { DrawerClosedV1, DrawerOpenedV1, DrawerStateCorrectedV1 } from '../drawer/types';
import { xReportV1Problem, zReportV1Problem } from '../reports/period-payload-checks';
import type { XReportV1, ZReportV1 } from '../reports/period-types';
import { append } from './repository';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DayEndEventErrorCode = 'invalid-payload' | 'register-mismatch' | 'journal-not-written';

export class DayEndEventError extends Error {
  constructor(readonly code: DayEndEventErrorCode, detail: string) {
    super(`day-end event: ${detail} [${code}]`);
    this.name = 'DayEndEventError';
  }
}

/** Who and where the row is attributed to. `cashRegisterId` is the till's own register (D-749). */
export interface DayEndEventContext {
  readonly eventId: EventId;
  readonly companyId: string;
  readonly locationId: string;
  readonly cashRegisterId: string;
  readonly employeeId: string;
  readonly occurredAt: Date;
}

async function validateAndAppend(
  tx: Db,
  eventType: 'drawer.opened' | 'drawer.closed' | 'drawer.state_corrected' | 'report.x_generated' | 'report.z_generated',
  ctx: DayEndEventContext,
  payload: { readonly cashRegisterId: string },
  problem: string | null,
): Promise<void> {
  if (problem !== null) throw new DayEndEventError('invalid-payload', `${eventType} v1: ${problem}`);
  // `cash_register_id` is a uuid column: a non-uuid would be a driver error that aborts the caller's PG transaction.
  if (!UUID_RE.test(ctx.cashRegisterId)) throw new DayEndEventError('invalid-payload', `${eventType}: row cashRegisterId is not a UUID`);
  if (payload.cashRegisterId !== ctx.cashRegisterId) {
    throw new DayEndEventError('register-mismatch', `${eventType} payload cashRegisterId differs from the row's register`);
  }
  const { inserted } = await append(tx, {
    eventId: ctx.eventId,
    companyId: ctx.companyId,
    locationId: ctx.locationId,
    cashRegisterId: ctx.cashRegisterId,
    employeeId: ctx.employeeId,
    eventType,
    occurredAt: ctx.occurredAt,
    payload,
    schemaVersion: DAY_END_PAYLOAD_SCHEMA_VERSION,
    saftEventType: eventType,
    saftPredefinedBasicId: null,
  });
  if (!inserted) throw new DayEndEventError('journal-not-written', `${eventType} ${ctx.eventId} was not inserted (duplicate event id)`);
}

export const appendDrawerOpened = (tx: Db, ctx: DayEndEventContext, payload: DrawerOpenedV1): Promise<void> =>
  validateAndAppend(tx, 'drawer.opened', ctx, payload as { cashRegisterId: string }, drawerOpenedV1Problem(payload));

export const appendDrawerClosed = (tx: Db, ctx: DayEndEventContext, payload: DrawerClosedV1): Promise<void> =>
  validateAndAppend(tx, 'drawer.closed', ctx, payload as { cashRegisterId: string }, drawerClosedV1Problem(payload));

/** U-D14 (1.34.0 at merge, migration `0013`): the manager-attributed corrective event — append-only, never an update. */
export const appendDrawerStateCorrected = (tx: Db, ctx: DayEndEventContext, payload: DrawerStateCorrectedV1): Promise<void> =>
  validateAndAppend(tx, 'drawer.state_corrected', ctx, payload as { cashRegisterId: string }, drawerStateCorrectedV1Problem(payload));

export const appendXReport = (tx: Db, ctx: DayEndEventContext, payload: XReportV1): Promise<void> =>
  validateAndAppend(tx, 'report.x_generated', ctx, payload as { cashRegisterId: string }, xReportV1Problem(payload));

export const appendZReport = (tx: Db, ctx: DayEndEventContext, payload: ZReportV1): Promise<void> =>
  validateAndAppend(tx, 'report.z_generated', ctx, payload as { cashRegisterId: string }, zReportV1Problem(payload));
