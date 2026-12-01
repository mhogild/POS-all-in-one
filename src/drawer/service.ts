/**
 * The drawer service. U-D4: `state`, `openDrawer`, `isDrawerSessionOpen`. U-D5b: `submitCount` (the blind count) and `confirmClose`.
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
import { appendDrawerClosed, appendDrawerOpened, appendDrawerStateCorrected } from '../journal/day-end-events';
import { NR_DESC } from '../numbering/nr-order';
import { lockCompanyCounter } from '../numbering/counter-allocator';
import { attributionFrom, type OperatorContext } from '../staff/session';
import { parseCashAmount, parseDenominations } from './cash-amount';
import { DrawerError } from './errors';
import { computeExpectedCash } from './expected-cash';
import { listOpenOrders } from './open-orders-interim';
import { assertDrawerClosedV1, assertDrawerOpenedV1, assertDrawerStateCorrectedV1, cashLegsProblem, isDrawerClosedV1 } from './payload-checks';
import { deriveDrawerState, type DrawerSessionRow } from './state';
import {
  MAX_COUNT_ATTEMPTS, VARIANCE_REASON_CODES,
  type CashLegRef, type CountAttemptV1, type DrawerClosedV1, type DrawerDeps, type DrawerOpenedV1, type DrawerService, type DrawerStateCorrectedV1, type DrawerStateView,
  type MinorText, type NrText, type RegisterQuery, type VarianceReasonCode,
} from './types';

export { DrawerError } from './errors';
export type { DrawerDeps, DrawerErrorCode, DrawerService, DrawerStateView } from './types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN_INPUT_KEYS = ['floatMinor', 'denominations'];
const COUNT_INPUT_KEYS = ['countedMinor', 'denominations'];
const CLOSE_INPUT_KEYS = ['reasonCode'];     // 7-B = B/C would add `grant` here (GB seam, SPEC §6.7); unanswered, so nothing wider (D-877)
const RECOVER_INPUT_KEYS = ['reasonCode'];   // U-D14: required, closed list — a recovery always names why

function strictInput(input: unknown, keys: readonly string[], shape: string): Record<string, unknown> {
  if (typeof input !== 'object' || input === null || Array.isArray(input) || Object.keys(input).some((k) => !keys.includes(k))) {
    throw new DrawerError('invalid-input', `input is exactly ${shape}`);
  }
  return input as Record<string, unknown>;
}

/** Of the open-orders view, the CASH legs held by open orders: the close's `heldCashLegs` (empty under item 4 / V1). */
function cashLegsOf(view: { readonly orders: readonly { readonly legs: readonly { readonly legEventId: string; readonly saleEventId: string; readonly paymentType: string; readonly amountMinor: bigint }[] }[] }): CashLegRef[] {
  return view.orders.flatMap((o) => o.legs)
    .filter((l) => l.paymentType === PAYMENT_TYPE.cash.paymentType)
    .map((l) => ({ legEventId: l.legEventId, saleEventId: l.saleEventId, amountMinor: l.amountMinor.toString() }));
}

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

  /** Count attempts of the open session, by `sessionId`. In memory, one service per till process (D-750, P-11). */
  const attemptsOf = new Map<string, CountAttemptV1[]>();

  async function openSession(tx: Db): Promise<DrawerSessionRow> {
    const derived = await deriveDrawerState(tx, own);
    if (!derived.open || derived.latest === null) throw new DrawerError('drawer-not-open', `register ${own.cashRegisterId} has no open session`);
    return derived.latest;
  }

  /** The previous session's `drawer.closed.heldCashLegs` (`sessionSeq - 1`); `[]` for the register's first session. */
  async function previousHeld(tx: Db, sessionSeq: number): Promise<CashLegRef[]> {
    if (sessionSeq === 1) return [];
    const rows = await tx.query<{ payload: unknown }>(
      `SELECT c.payload FROM journal_event o JOIN journal_event c
         ON c.company_id = o.company_id AND c.cash_register_id = o.cash_register_id AND c.event_type = 'drawer.closed'
        AND c.payload->>'sessionId' = o.payload->>'sessionId'
      WHERE o.company_id = $1 AND o.cash_register_id = $2 AND o.event_type = 'drawer.opened' AND o.payload->>'sessionSeq' = $3`,
      [own.companyId, own.cashRegisterId, String(sessionSeq - 1)]);
    const [row] = rows;
    if (rows.length !== 1 || row === undefined || !isDrawerClosedV1(row.payload)) {
      throw new DrawerError('drawer-state-inconsistent', `session ${sessionSeq - 1} has no single valid drawer.closed to read held legs from`);
    }
    return [...row.payload.heldCashLegs];
  }

  /** Expected cash NOW for the open session, in the caller's transaction (which holds the lock): window (openedAfterNr, register's highest nr]. */
  async function expectedNow(tx: Db, session: DrawerSessionRow): Promise<{ expectedMinor: bigint; throughNr: NrText | null; held: CashLegRef[] }> {
    const [nrRow] = await tx.query<{ nr: string }>(
      `SELECT nr FROM journal_transaction WHERE company_id = $1 AND cash_register_id = $2 ORDER BY ${NR_DESC} LIMIT 1`,
      [own.companyId, own.cashRegisterId]);
    const throughNr = nrRow?.nr ?? null;
    const held = cashLegsOf(await readOpenOrders(tx, own));
    const problem = cashLegsProblem(held, 'held legs');
    if (problem !== null) throw new DrawerError('drawer-state-inconsistent', problem);
    const o = session.opened;
    const b = await computeExpectedCash(tx, {
      cashRegisterId: own.cashRegisterId, floatMinor: BigInt(o.floatMinor), afterNr: o.openedAfterNr, throughNr,
      carriedIn: o.carriedInCashLegs, prevHeld: await previousHeld(tx, o.sessionSeq), held,
    });
    return { expectedMinor: BigInt(b.expectedMinor), throughNr, held };
  }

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
          sessionSeq: derived.maxSessionSeq + 1,   // U-D14: continues above every waived pre-correction seq (D-1132); equals latest+1 in consistent states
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

    /**
     * The blind count (AC-Z.24). Expected cash is computed here, under the lock, and returned only together with the variance of THIS count.
     * Attempts are held per session in this service instance (D-656, D-750, D-876): no frozen event type journals an attempt, so they are
     * written into `drawer.closed` at the confirm and are lost on a service restart (P-11).
     */
    async submitCount(operator, input) {
      const { employeeId } = attributionFrom(deps.sessions, operator, own);
      const i = strictInput(input, COUNT_INPUT_KEYS, '{ countedMinor, denominations? }');
      const countedMinor = parseCashAmount(i['countedMinor'], 'countedMinor');
      const denominations = parseDenominations(i['denominations'], countedMinor, 'denominations');

      return serial(() => deps.db.transaction(async (tx) => {
        await lockCompanyCounter(tx, own.companyId);
        const session = await openSession(tx);
        const attempts = attemptsOf.get(session.opened.sessionId) ?? [];
        const now = await expectedNow(tx, session);
        const last = attempts[attempts.length - 1];
        // P-1: refused only when >= 20 attempts exist AND the last one is not stale; a stale last attempt always allows one more.
        if (last !== undefined && attempts.length >= MAX_COUNT_ATTEMPTS && last.expectedMinor === now.expectedMinor.toString()) {
          throw new DrawerError('count-attempts-exhausted', `${attempts.length} attempts and the last is not stale`);
        }
        const varianceMinor = countedMinor - now.expectedMinor;
        const attempt: CountAttemptV1 = {
          countedMinor: countedMinor.toString(), denominations, expectedMinor: now.expectedMinor.toString(),
          varianceMinor: varianceMinor.toString(), throughNr: now.throughNr, submittedBy: employeeId,
        };
        attemptsOf.set(session.opened.sessionId, [...attempts, attempt]);      // last statement: nothing after it can fail
        return { expectedMinor: now.expectedMinor, varianceMinor, attempt: attempts.length + 1 };
      }));
    },

    /**
     * Closes the session on the last attempt. Zero variance needs no reason; a non-zero variance needs `reasonCode` and NO grant (GA, D-877).
     * D-748: stale iff the expected figure recomputed now differs from the last attempt's. `closedThroughNr` and `heldCashLegs` are the confirm's.
     */
    async confirmClose(operator, input) {
      const { employeeId } = attributionFrom(deps.sessions, operator, own);
      const i = strictInput(input, CLOSE_INPUT_KEYS, '{ reasonCode? }');
      const reasonCode = i['reasonCode'];
      if (reasonCode !== undefined && !(VARIANCE_REASON_CODES as readonly unknown[]).includes(reasonCode)) {
        throw new DrawerError('invalid-input', 'reasonCode is not one of the closed list');
      }

      return serial(() => deps.db.transaction(async (tx) => {
        await lockCompanyCounter(tx, own.companyId);
        const session = await openSession(tx);
        const sessionId = session.opened.sessionId;
        const attempts = attemptsOf.get(sessionId) ?? [];
        const last = attempts[attempts.length - 1];
        if (last === undefined) throw new DrawerError('count-required', `no count has been submitted for session ${sessionId}`);
        const now = await expectedNow(tx, session);
        if (now.expectedMinor.toString() !== last.expectedMinor) {
          throw new DrawerError('count-stale', `expected cash moved from ${last.expectedMinor} to ${now.expectedMinor} since the last count`);
        }
        const zero = BigInt(last.varianceMinor) === 0n;
        if (zero && reasonCode !== undefined) throw new DrawerError('reason-not-applicable', 'the variance is 0');
        if (!zero && reasonCode === undefined) throw new DrawerError('reason-required', `variance ${last.varianceMinor} needs a reason`);

        // P-2: the register's Xs run while this session was open, by xNumber (a JSON number; compared by length then text, never cast).
        const xs = await tx.query<{ event_id: string }>(
          `SELECT event_id FROM journal_event
            WHERE company_id = $1 AND cash_register_id = $2 AND event_type = 'report.x_generated' AND payload->>'drawerSessionId' = $3
            ORDER BY char_length(payload->>'xNumber'), payload->>'xNumber' COLLATE "C", event_id`,
          [own.companyId, own.cashRegisterId, sessionId]);

        const payload: DrawerClosedV1 = assertDrawerClosedV1({
          schemaVersion: 1,
          sessionId,
          cashRegisterId: own.cashRegisterId,
          floatMinor: session.opened.floatMinor,
          countedMinor: last.countedMinor,
          denominations: last.denominations,
          expectedMinor: last.expectedMinor,
          varianceMinor: last.varianceMinor,
          reasonCode: (reasonCode as VarianceReasonCode | undefined) ?? null,
          closedThroughNr: now.throughNr,
          countAttempts: attempts,
          heldCashLegs: now.held,
          xReportsInSession: xs.map((x) => x.event_id),
        });
        const eventId = newId();
        await appendDrawerClosed(tx, {
          eventId: asEventId(eventId), companyId: own.companyId, locationId: deps.locationId, cashRegisterId: own.cashRegisterId,
          employeeId, occurredAt: deps.clock(),
        }, payload);
        attemptsOf.delete(sessionId);
        return { eventId, payload };
      }));
    },

    /**
     * U-D14 (D-1128 YES, D-1132): the ONLY recovery from `drawer-state-inconsistent` — reachable only from the wedged
     * state (`not-inconsistent` otherwise), managers only (asserted here; the route checks the role first). Appends ONE
     * `drawer.state_corrected` event attributed to the operator inside serial + the counter lock; never updates or deletes
     * anything (append-only, D-852). After it, `deriveDrawerState` waives the pre-correction journal and `state` reads again.
     */
    async recoverState(operator, input) {
      const { employeeId } = attributionFrom(deps.sessions, operator, own);
      if (operator.role !== 'manager') throw new DrawerError('not-a-manager', 'recoverState needs role manager');
      const i = strictInput(input, RECOVER_INPUT_KEYS, '{ reasonCode }');
      const reasonCode = i['reasonCode'];
      if (typeof reasonCode !== 'string' || !(VARIANCE_REASON_CODES as readonly unknown[]).includes(reasonCode)) {
        throw new DrawerError('invalid-input', 'reasonCode is required and from the closed list');
      }

      return serial(() => deps.db.transaction(async (tx) => {
        await lockCompanyCounter(tx, own.companyId);
        let wedged = false;
        try {
          await deriveDrawerState(tx, own);
        } catch (error) {
          if (error instanceof DrawerError && error.code === 'drawer-state-inconsistent') wedged = true;
          else throw error;
        }
        if (!wedged) throw new DrawerError('not-inconsistent', `register ${own.cashRegisterId} reads fine; no recovery needed`);

        const payload: DrawerStateCorrectedV1 = assertDrawerStateCorrectedV1({
          schemaVersion: 1,
          cashRegisterId: own.cashRegisterId,
          reasonCode: reasonCode as VarianceReasonCode,
        });
        const eventId = newId();
        await appendDrawerStateCorrected(tx, {
          eventId: asEventId(eventId), companyId: own.companyId, locationId: deps.locationId, cashRegisterId: own.cashRegisterId,
          employeeId, occurredAt: deps.clock(),
        }, payload);
        return { eventId, payload };
      }));
    },
  };
}
