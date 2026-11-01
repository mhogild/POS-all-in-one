/**
 * The drawer service. U-D4 (this file): `state`, `openDrawer`, `isDrawerSessionOpen`. `submitCount`/`confirmClose` are U-D5b.
 * The frozen interface is in `./types`; the refusals are `DrawerError` (`./errors`).
 *
 * Every write follows PLAN "Rules every unit inherits": attribution from the service's OWN register first (D-749; the employee id
 * is the operator context's, never input), inside `serial` if given, then ONE transaction that takes `lockCompanyCounter` (D-650)
 * before it reads, refuses, computes and appends. The strict payload check runs inside `appendDrawerOpened` (U-D0's, D-814).
 * Drawer events are unsigned and not in the sale chain (D-818, an accepted residual).
 */
import { asEventId } from '../contract/types';
import type { Db } from '../db/port';
import { PAYMENT_TYPE } from '../checkout/payment';
import { uuidv7 } from '../checkout/ids';
import { appendDrawerOpened } from '../journal/day-end-events';
import { NR_DESC } from '../journal/repository';
import { lockCompanyCounter } from '../numbering/counter-allocator';
import { attributionFrom, type OperatorContext } from '../staff/session';
import { parseCashAmount, parseDenominations } from './cash-amount';
import { DrawerError } from './errors';
import { listOpenOrders } from './open-orders-interim';
import { assertDrawerOpenedV1 } from './payload-checks';
import { deriveDrawerState } from './state';
import type {
  CashLegRef, DrawerDeps, DrawerOpenedV1, DrawerService, DrawerStateView, MinorText, RegisterQuery,
} from './types';

export { DrawerError } from './errors';
export type { DrawerDeps, DrawerErrorCode, DrawerService, DrawerStateView } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN_INPUT_KEYS = ['floatMinor', 'denominations'];

/** Read-only, for the checkout gate (U-D8). Derived from the journal; no table (AC-Z.22). Throws `drawer-state-inconsistent`. */
export async function isDrawerSessionOpen(db: Db, q: RegisterQuery): Promise<boolean> {
  return (await deriveDrawerState(db, q)).open;
}

export function createDrawerService(deps: DrawerDeps): DrawerService {
  if (!UUID_RE.test(deps.companyId) || !UUID_RE.test(deps.cashRegisterId)) {
    throw new DrawerError('invalid-input', 'companyId and cashRegisterId must be UUIDs');
  }
  // D-709: the standard float is machine configuration, validated once here. A bad value is a boot error, never a per-open refusal.
  const standardFloat = deps.standardFloatMinor === null ? null : parseCashAmount(deps.standardFloatMinor, 'standardFloatMinor');
  const own = { companyId: deps.companyId, cashRegisterId: deps.cashRegisterId } as const;
  const serial = deps.serial ?? (<T>(fn: () => Promise<T>) => fn());
  const readOpenOrders = deps.openOrders ?? listOpenOrders;
  const newId = deps.newId ?? (() => uuidv7());

  return {
    async state(operator: OperatorContext): Promise<DrawerStateView> {
      attributionFrom(deps.sessions, operator, own);
      const derived = await deriveDrawerState(deps.db, own);
      if (!derived.open || derived.latest === null) {
        return { open: false, sessionId: null, sessionSeq: null, openedBy: null, floatMinor: null };
      }
      const { opened, openedBy } = derived.latest;
      // No expected figure here, ever (AC-Z.24, D-755): the open session's own float is all the view carries.
      return { open: true, sessionId: opened.sessionId, sessionSeq: opened.sessionSeq, openedBy, floatMinor: BigInt(opened.floatMinor) };
    },

    async openDrawer(operator, input) {
      const { employeeId } = attributionFrom(deps.sessions, operator, own);
      if (typeof input !== 'object' || input === null || Object.keys(input).some((k) => !OPEN_INPUT_KEYS.includes(k))) {
        throw new DrawerError('invalid-input', 'input is exactly { floatMinor, denominations? }');
      }
      const floatMinor = parseCashAmount(input.floatMinor, 'floatMinor');
      const denominations = parseDenominations(input.denominations, floatMinor, 'denominations');

      return serial(() => deps.db.transaction(async (tx) => {
        await lockCompanyCounter(tx, own.companyId);
        const derived = await deriveDrawerState(tx, own);
        if (derived.open) throw new DrawerError('drawer-already-open', `register ${own.cashRegisterId} already has an open session`);

        const [seqRow] = await tx.query<{ last: string | null }>(
          `SELECT max((payload->>'sessionSeq')::bigint)::text AS last FROM journal_event
            WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'drawer.opened'`, [own.companyId, own.cashRegisterId]);
        const [zRow] = await tx.query<{ last: string | null }>(
          `SELECT max((payload->>'zNumber')::bigint)::text AS last FROM journal_event
            WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'report.z_generated' AND payload->>'zNumber' IS NOT NULL`,
          [own.companyId, own.cashRegisterId]);
        const [nrRow] = await tx.query<{ nr: string }>(
          `SELECT nr FROM journal_transaction WHERE company_id = $1 AND cash_register_id = $2 ORDER BY ${NR_DESC} LIMIT 1`,
          [own.companyId, own.cashRegisterId]);

        const orders = await readOpenOrders(tx, own);
        const carriedInCashLegs: CashLegRef[] = orders.orders.flatMap((o) => o.legs)
          .filter((l) => l.paymentType === PAYMENT_TYPE.cash.paymentType)
          .map((l) => ({ legEventId: l.legEventId, saleEventId: l.saleEventId, amountMinor: l.amountMinor.toString() }));

        const text = (v: bigint | null): MinorText | null => (v === null ? null : v.toString());
        const payload: DrawerOpenedV1 = assertDrawerOpenedV1({
          schemaVersion: 1,
          sessionId: newId(),
          sessionSeq: Number(BigInt(seqRow?.last ?? '0') + 1n),
          periodZNumber: Number(BigInt(zRow?.last ?? '0') + 1n),    // first period (no Z yet): 1
          cashRegisterId: own.cashRegisterId,
          floatMinor: floatMinor.toString(),
          denominations,
          openedAfterNr: nrRow?.nr ?? null,
          carriedInCashLegs,
          standardFloatMinor: text(standardFloat),
          floatDeviationMinor: standardFloat === null ? null : (floatMinor - standardFloat).toString(),
        });
        const eventId = newId();
        await appendDrawerOpened(tx, {
          eventId: asEventId(eventId), companyId: own.companyId, locationId: deps.locationId, cashRegisterId: own.cashRegisterId,
          employeeId, occurredAt: deps.clock(),
        }, payload);
        return { eventId, payload };
      }));
    },

    // U-D5b: the blind count and the close. Not part of U-D4.
    submitCount: () => Promise.reject(new Error('submitCount: not implemented — U-D5b')),
    confirmClose: () => Promise.reject(new Error('confirmClose: not implemented — U-D5b')),
  };
}
