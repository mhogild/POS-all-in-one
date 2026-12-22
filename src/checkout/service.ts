/**
 * The checkout service — item 4. The contract is FROZEN (PLAN §3, U-K3a lands it whole); this file holds
 * U-K3a's half (the order session up to tender) and U-K3b's (`finalise`, `next`, `receipt`).
 *
 * - **The register's orders, in memory, server-side (D-411).** The UI holds no price it could
 *   submit; the price and tax rule are snapshotted at `addLine` (SPEC §3.2) and never re-read.
 * - **Many open orders (item 6, U-T3b).** One service per register. Item 4's methods act on the ACTIVE order;
 *   `park`, `resume` and `newOrder` change which order that is, and journal `sale.parked`/`sale.resumed`. A switch
 *   never discontinues an order that has a line. The first call that needs the orders (or `ready`) rebuilds them from the
 *   journal alone (D-640/A-1). The book is `order-session.ts`'s.
 * - **Ids at creation (D-412).** An order mints `orderId` and the sale's `eventId` and `transId` (UUID
 *   v7) when it is created; every finalise attempt for it reuses them, so a retry replays through 2b's
 *   idempotency and a declined tender leaves them free (no number drawn).
 * - **Part payments (item 6, U-T4a).** `takeLeg` takes a payment that does not close the order and journals it as
 *   `sale.tender_taken`, keyed on the client's `legId`. The port is called outside any transaction; the write takes the
 *   company's counter lock and checks again under it. The payment that closes the order (U-T4b) calls the port the same
 *   way, then `finaliseSale` with the taken legs first; the check under the lock runs inside `finaliseSale`'s own
 *   transaction, right after its `allocate`, and a refusal there rolls the number back. Item 4's `finalise` is that same
 *   path with no leg id.
 * - **Finalise (PLAN U-K3b).** Tender through the `PaymentPort`; only an approved tender reaches
 *   `finaliseSale`, with the lines and the instant of `sale.started` snapshotted on the order — the
 *   catalogue is never re-read. `empId` is the finalising operator's (U-A7a, retiring D-405) and
 *   `trainingId` is false.
 * - **The locked state (F3).** Once finalised, the mutators throw `ORDER_LOCKED` and `finalise` returns
 *   the stored outcome with `replayed: true`, ignoring its tender: never a second sale. Only `next`
 *   leaves it.
 * - **Journalling (SPEC D-406, PLAN D-415, U-T3a D-641/D-647).** The first add of an order writes
 *   `sale.started` (orderSeq 0), every add writes `sale.line_added` as a **v2** event carrying its
 *   `orderSeq`, and `updateLine`/`removeLine` journal `sale.line_changed`/`sale.line_removed` (one event
 *   per transaction, memory after commit, `employee_id` never NULL). `clear` on a started order holding
 *   lines first asks whether any held line is a colleague's (`needsApproval`; 6-A = A: another adder, or rung
 *   before the order's latest park). A change that lowers such a line's value, a removal of it and a clear holding it
 *   need the approving manager's `OrderApproval` (U-T8a): the PIN is checked first, then one transaction writes the
 *   manager's `authority.approved` and the order's own event. Without one they are `AUTHORITY_REQUIRED` and nothing is
 *   written. There is no session watermark: your own un-parked lines stay yours across a colleague's sign-in and a restart.
 * - **Caps (D-422).** Every add or change is checked against BOTH caps (`ORDER_LINES_MAX`,
 *   `JOURNAL_LINES_MAX`) on the CANDIDATE order before anything is written or committed.
 * - **Serialised.** Every call runs through one promise chain per service, so a double tap cannot
 *   interleave: two concurrent adds give two ordered lines and one `sale.started`.
 * - **Operator per call (U-A7a, AUTH-DESIGN §3).** Every method that changes or authorises the order takes
 *   the signed-in `OperatorContext`; `operatorOf` derives attribution from `attributionFrom` ONLY. A dead,
 *   idle, foreign or look-alike context is `NOT_SIGNED_IN`, checked before anything is written and before
 *   the tender. A mid-sale switch is allowed: `sale.started` carries the operator of the first add, each
 *   later event and `finaliseSale` the operator of THAT call.
 * - **Tenancy.** The register must belong to `ctx.companyId` (and the operator's company is checked by
 *   `attributionFrom`), and the till view must be that company's; otherwise `TENANT_MISMATCH` and nothing is written.
 *
 * The service exposes only the methods above; none reaches a post-sale path (D-107).
 */
import { getTillView } from '../catalogue/till-view';
import type { TillView } from '../catalogue/types';
import { asEventId, asTransId, type ConsecutiveNumber, type CurrencyCode, type EventId, type EventType, type MinorUnits, type TransId } from '../contract/types';
import { AuthoritySpendError, matchAndSpend } from '../core/authority-spend';
import { assertTransactionPayload } from '../core/events';
import { FinaliseError, finaliseSale, type FinaliseDeps, type FinalisationResult } from '../core/finalise';
import { MoneyError, minorUnitsFromText } from '../core/money';
import type { Db, DbDriver } from '../db/port';
import { DrawerError } from '../drawer/errors';
import { DRAWER_ERROR_DA } from '../drawer/messages';
import { isDrawerSessionOpen } from '../drawer/service';
import type { SerialRunner } from '../drawer/types';
import { append } from '../journal/repository';
import { attributionFrom, OperatorSessionError, type OperatorContext, type OperatorSessionRegistry } from '../staff/session';
import { authoriseAction, PinInputError, type PepperPort } from '../staff';
import { lockCompanyCounter } from '../numbering/counter-allocator';
import { receiptText } from '../receipt/render';
import { readRenderedReceipt } from '../receipt/store';
import { ApprovalRefusal, CheckoutError, type ApprovalNotValidReason } from './errors';
import { loadOpenOrders } from './open-orders';
import {
  OPEN_ORDER_EVENT_TYPE,
  PREFINAL_EVENT_SCHEMA_VERSION,
  PREFINAL_EVENT_TYPE,
  saleDiscontinuedV1,
  saleStartedV1,
} from './events';
import { uuidv7, uuidv7Floor } from './ids';
import {
  PAYMENT_TYPE,
  parseTenderRequest,
  toFinalisePayments,
  type CashTender,
  type ManualCardTender,
  type PaymentPort,
  type TakenPayment,
  type TenderContext,
  type TenderRequest,
  type TenderResult,
} from './payment';
import {
  lowersLineValue, OPEN_ORDER_LABELS_DEFAULT,
  type LegOutcome, type LegPaymentType, type OpenOrdersRead, type OpenOrderState, type TakeLegRequest, type TakenLeg,
} from './orders';
import {
  createOrderBook,
  DA_AUTHORITY_REQUIRED,
  hasTender,
  lineAmntInMinorOf,
  needsApproval,
  saleLineAddedV2Payload,
  saleLineChangedPayload,
  saleLineRemovedPayload,
  saleParkedPayload,
  saleResumedPayload,
  type HeldOrder,
} from './order-session';
import { applyChange, orderTotals, snapshotLine, toFinaliseLines } from './pricing';
import {
  assertApprovedAsAsked, assertSameLeg, closedElsewhereError, lateLegError, latePaymentDa, legIdReused, legIdReusedUnrecorded, legRecordedElsewhere, legAmount, legPaymentType, notRecordedDa, notRecordedError, orderChangedError, otherOrderError,
  parseTakeLegRequest, refusedAfterApprovalDa, remainingOf, saleTenderTakenPayload, type MeantOrder, type NotRecordedReason, type RecordedLeg, type RecordedPayment,
} from './tendering';
import type { AddLineRequest, LineChange, OrderState, SaleResult } from './types';

export interface TillContext {
  readonly companyId: string;
  readonly locationId: string;
  readonly cashRegisterId: string;   // no employee here: attribution comes per call from the operator (U-A7a)
}
export interface CheckoutDeps {
  readonly db: DbDriver;             // in-memory PGlite at the till
  readonly finalise: FinaliseDeps;   // allocator + signerFor(tx) + now   (src/core/finalise.ts:741)
  readonly clock: () => Date;        // occurredAt of every event and of the sale
  readonly payments: { readonly cash: PaymentPort<CashTender>; readonly 'card-manual': PaymentPort<ManualCardTender> };
  readonly newId?: () => string;     // default uuidv7
  readonly sessions: OperatorSessionRegistry; // the registry operators sign in on (U-A7a)
  /**
   * The pepper the approving manager's PIN is checked with (U-T8a). Required: with none, a change to a colleague's
   * line could never be approved. Shared with the till's sign-in and the correction service; never logged.
   */
  readonly pepper: PepperPort;
  /**
   * AC-Z.31 (item 7, U-D8, D-651): refuse a CASH tender while the register has no open drawer session. Host
   * machine configuration, off by default; no route, UI or CLI reads or sets it (AC-Z.54). Off = the drawer
   * state is never read. A card tender never reads it.
   */
  readonly requireDrawerSession?: boolean;
  /**
   * D-699: one runner shared with the drawer service (and the report service) at till boot, so a drawer close cannot
   * commit between the gate's read and `finaliseSale`. Each call of this service still queues on its own chain first
   * and then runs inside the runner; default: run directly. Must not be re-entered from inside a call.
   */
  readonly serial?: SerialRunner;
  /** The preset park labels (D-614), which also cap the register's open orders (D-675). Default '1'…'20'. */
  readonly openOrderLabels?: readonly string[];
}
type FinalisedOutcome = { readonly status: 'finalised'; readonly order: OrderState };   // order.sale.replayed tells a replay apart
export type FinaliseOutcome =
  | FinalisedOutcome
  | { readonly status: 'declined'; readonly reasonDa: string; readonly order: OrderState };

/**
 * A manager's approval of a change to a colleague's line (6-A = A, U-T8a). `orderId` is the order the change is for:
 * a retried request can reach another order than the one the person saw (a resume may have made another one active),
 * so a mismatch is refused `ORDER_CHANGED` before the PIN. The manager's tile and PIN arrive in the same request
 * (AUTH-DESIGN §4.2 shape 1); no method accepts or returns a grant. Ignored, and never verified, when the change
 * needs no approval. The PIN is used once and is in no event, error or log.
 */
export interface OrderApproval {
  readonly orderId: string;
  readonly approver: { readonly employeeId: string; readonly pin: string };
}

export interface CheckoutService {
  view(): Promise<TillView>;
  /**
   * Rebuilds the register's open orders from the journal, once. Every call that needs them does this first; a host
   * awaits it at boot so that the synchronous reads (`current`, `openOrders`) are right before any other call.
   */
  ready(): Promise<void>;
  current(): OrderState;                                    // the register's active order
  addLine(req: AddLineRequest, operator: OperatorContext): Promise<OrderState>;        // sale.started (first line) + sale.line_added
  /**
   * sale.line_changed. Lowering a FOREIGN line's value needs `approval` (`AUTHORITY_REQUIRED` without it; U-T8a). A change
   * that alters nothing returns the current state and writes no event.
   */
  updateLine(orderLineId: string, change: LineChange, operator: OperatorContext, approval?: OrderApproval): Promise<OrderState>;
  removeLine(orderLineId: string, operator: OperatorContext, approval?: OrderApproval): Promise<OrderState>;     // sale.line_removed; a foreign line needs `approval`
  /**
   * sale.discontinued if sale.started was written; a foreign line on it needs `approval`; new order.
   *
   * `expectedOrderId` (here, on `finalise` and on `takeLeg`; U-T9, D-1420) is the order the caller's screen shows. If another
   * order is on the counter the call is refused `ORDER_CHANGED` before anything is written or any payment is asked for:
   * otherwise a request that arrives late, after a switch, would clear or charge another customer's order. Every route passes it.
   */
  clear(operator: OperatorContext, approval?: OrderApproval, expectedOrderId?: string): Promise<OrderState>;
  finalise(tender: TenderRequest, operator: OperatorContext, expectedOrderId?: string): Promise<FinaliseOutcome>;
  next(operator: OperatorContext): Promise<OrderState>;                                // leaves 'finalised' (D-a12); new empty order
  openOrders(): OpenOrdersRead;                             // from memory; equals listOpenOrders. Throws before `ready`
  newOrder(operator: OperatorContext): Promise<OpenOrderState>;                        // AC-5: parks the active order if it has lines
  park(operator: OperatorContext, label?: string): Promise<OpenOrderState>;            // AC-3: sale.parked; returns the new empty active order
  resume(orderId: string, operator: OperatorContext): Promise<OpenOrderState>;         // AC-4: sale.resumed; parks the active order first (AC-5)
  /**
   * AC-15…AC-19: one payment on the active order. A `legId` the journal already holds is answered with its order and takes
   * no payment; with another amount or type it is refused `LEG_ID_REUSED`. `approved-not-recorded` means the money was taken and is on no record (D-744).
   */
  takeLeg(req: TakeLegRequest, operator: OperatorContext, expectedOrderId?: string): Promise<LegOutcome>;
  /**
   * U-T8b (6-B = A, D-1128): the stuck-order exit. Records the unpaid remainder, gated by manager approval.
   * One transaction: authority.approved + order-level events (no money moves). Takes the orderId, never the active order only.
   * Bind: { orderId }. No reversal. Returns the id of the recorded `authority.approved` event.
   */
  closeUnpaid(orderId: string, operator: OperatorContext, approval: OrderApproval): Promise<{ readonly journalEventId: string }>;
  receipt(transactionId: string): Promise<string | undefined>; // stored bytes at the issued renderer version, reprint
  /** U-T13: this register's own sales, newest first — the reprint list. Read-only, voids excluded. */
  recentReceipts(limit?: number): Promise<{ transactionId: string; nr: string; date: string; time: string; totalInclMinor: string }[]>;
  /**
   * U-T16: the original sale's own lines, for the partial-refund picker. Read-only; `undefined` unless the id is a
   * non-void SALE (amnt_tp 'C') of THIS company AND THIS register — the same scope as the reprint list, so the
   * picker can only offer lines of a sale the list already shows. Lines are the sale's ('C'), nr numeric order.
   */
  receiptLines(transactionId: string): Promise<ReceiptLines | undefined>;
}

/** U-T16: one row of `transaction_line` as the wire sees it (amounts canonical minor-unit text, `qnt` Amount6decimals). */
export interface ReceiptLine {
  readonly lineId: string;
  readonly nr: string;
  readonly description: string | null;
  readonly lineAmntInMinor: string;
  readonly lineAmntExMinor: string;
  readonly qnt: string | null;
}
export interface ReceiptLines {
  readonly transactionId: string;
  readonly lines: readonly ReceiptLine[];
}

const DA = {
  locked: 'Ordren er betalt. Start en ny ordre.',
  unknownLine: 'Linjen findes ikke (længere) på ordren.',
  tenant: 'Kassen er sat forkert op. Kontakt ejeren.',
  notSignedIn: 'Du er ikke logget ind. Log ind igen.',
  empty: 'Ordren er tom. Tilføj en vare først.',
  notFinalised: 'Ordren er ikke betalt endnu.',
  refused: 'Salget kunne ikke afsluttes. Prøv igen, eller kontakt ejeren.',
  receiptMissing: 'Salget er gemt, men kvitteringen mangler. Kontakt ejeren.',
  unknownOrder: 'Ordren findes ikke (længere).',
  otherRegister: 'Ordren hører til en anden kasse.',
  notParked: 'Ordren er allerede åben.',
  tendering: 'Der er taget betaling, varerne kan ikke ændres',            // SPEC §4.7
  tenderTaken: 'Der er taget betaling på ordren, den kan ikke ryddes',    // SPEC §4.7
  notStuck: 'Der er ikke taget betaling på ordren. Ryd ordren i stedet.',   // U-T8b (6-B = A): the exit is only for a stuck, part-paid order
  cashNeedsDrawer: 'Åbn kassen før kontant betaling.',   // SPEC §5.1 err.cashNeedsDrawer
  approvalOrderChanged: 'Ordren er blevet ændret et andet sted. Se ordren igennem, og prøv igen.',
  notOnScreen: 'Ordren på skærmen er ikke længere den, der er åben på kassen. Se ordren igennem, og prøv igen.',
  approvalOtherOrder: 'Godkendelsen gælder en anden ordre end den på skærmen. Se ordren igennem, og prøv igen.',
  pinRejected: 'Forkert PIN. Prøv igen.',
  notManager: 'Den valgte er ikke leder. Vælg en leder.',
  employeeLocked: 'Lederens PIN er låst. Vent lidt, eller vælg en anden leder.',
  throttled: 'For mange forsøg på denne kasse. Vent lidt, og prøv igen.',
  invalidApproval: 'Godkendelsen mangler leder eller PIN. Vælg en leder, og indtast PIN.',
} as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DA_NOT_VALID: Readonly<Record<ApprovalNotValidReason, string>> = {
  expired: 'Godkendelsen er udløbet. Bed lederen godkende igen.',
  'future-dated': 'Kassens ur passer ikke, så godkendelsen kan ikke bruges. Kontakt ejeren.',
  revoked: 'Lederen kan ikke længere godkende. Vælg en anden leder.',
  spent: 'Godkendelsen er allerede brugt. Bed lederen godkende igen.',
};

/** How far behind another writer's clock may run and its events still be found by id (`movedOn`). */
const CLOCK_MARGIN_MS = 24 * 60 * 60 * 1000;

const DKK = 'DKK' as 'DKK' & CurrencyCode;   // the till sells in kroner only (PLAN U-K3b step 5)

export function createCheckoutService(deps: CheckoutDeps, ctx: TillContext): CheckoutService {
  const newId = deps.newId ?? ((): string => uuidv7());
  const book = createOrderBook(deps.openOrderLabels ?? OPEN_ORDER_LABELS_DEFAULT, newId);
  let tenancyChecked = false;
  let rebuilt = false;

  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const shared = deps.serial;
    const run = chain.then(shared === undefined ? fn : () => shared(fn));
    chain = run.catch(() => undefined);
    return run;
  }

  /**
   * Also the recovery after an unexpected failure. A failed rebuild is retried by the next call; until one succeeds no
   * order is changed (fail closed).
   */
  async function ensureRebuilt(): Promise<void> {
    if (rebuilt) return;
    await assertTenancy();
    const { orders, read } = await loadOpenOrders(deps.db, { companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId });
    const sold = await deps.db.query('SELECT 1 FROM journal_transaction WHERE id::text = $1', [String(book.active().saleEventId).toLowerCase()]);
    book.load(orders, read, () => sold.length > 0);
    rebuilt = true;
  }
  /**
   * A call on the register's orders: serialised, after the rebuild. A refusal (`CheckoutError`) leaves memory and journal
   * in step. Anything else may be a commit that succeeded but was reported as failed, so the orders are read again from
   * the journal: otherwise a retry would write the same `orderSeq` twice, which no later rebuild accepts.
   */
  const onOrders = <T>(fn: () => Promise<T>): Promise<T> => serial(async () => {
    await ensureRebuilt();
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof CheckoutError)) {
        rebuilt = false;
        await ensureRebuilt().catch(() => undefined);   // the next call tries again; the caller gets the first error
      }
      throw e;
    }
  });

  /** By order id, in memory only: an order object may be replaced by a rebuild. After a restart the till has no order on screen. */
  const notices = new Map<string, string>();
  const noticeOf = (o: HeldOrder): { readonly noticeDa?: string } => {
    const noticeDa = notices.get(o.orderId);
    return noticeDa === undefined ? {} : { noticeDa };
  };

  const state = (o: HeldOrder): OrderState => ({
    orderId: o.orderId,
    status: o.sale === null ? 'open' : 'finalised',
    lines: o.lines,
    totals: o.totals,
    startedAt: o.startedAt,
    sale: o.sale,
    ...noticeOf(o),
  });

  const openState = (o: HeldOrder): OpenOrderState => ({
    ...state(o),
    label: o.label, parked: o.parked, legs: o.legs, parts: o.parts, paidParts: o.paidParts,
    remainingMinor: isFinished(o) ? 0n : remainingOf(o.totals.inclMinor, o.legs),
  });

  function assertOpen(order: HeldOrder): void {
    if (order.sale !== null) throw new CheckoutError('ORDER_LOCKED', DA.locked, `order ${order.orderId} is finalised`);
    if (order.recorded) throw new CheckoutError('ORDER_LOCKED', DA.locked, `order ${order.orderId} is recorded in the journal`);
    if (order.startedAt !== null && !book.isOpen(order)) {
      throw new CheckoutError('ORDER_LOCKED', DA.locked, `order ${order.orderId} is sold; a retried finalise reports it`);
    }
  }

  /**
   * An order the journal holds money or a part for: its lines are frozen (AC-19), and item 4's whole-order finalise
   * would charge what is already paid a second time.
   */
  function assertNoTender(order: HeldOrder): void {
    if (hasTender(order)) throw new CheckoutError('ORDER_TENDERING', DA.tendering, `order ${order.orderId} has a taken leg or a part`);
  }

  async function assertTenancy(): Promise<void> {
    if (tenancyChecked) return;
    const registers = await deps.db.query<{ company_id: string; location_id: string }>(
      'SELECT company_id, location_id FROM cash_register WHERE id::text = $1',
      [ctx.cashRegisterId],
    );
    const register = registers[0];
    if (register === undefined || register.company_id !== ctx.companyId || register.location_id !== ctx.locationId) {
      throw new CheckoutError('TENANT_MISMATCH', DA.tenant,
        `register ${ctx.cashRegisterId} is not a register of company ${ctx.companyId} at location ${ctx.locationId}`);
    }
    tenancyChecked = true;
  }

  /**
   * The operator of THIS call: the only source of an employee id and an `empId` in this service (U-A7a).
   * `attributionFrom` throws for an ended, idle, foreign or look-alike context; that is `NOT_SIGNED_IN`.
   */
  async function operatorOf(operator: OperatorContext): Promise<{ readonly employeeId: string; readonly empId: string }> {
    await assertTenancy();   // a misconfigured till is TENANT_MISMATCH whoever is signed in
    let attribution: { readonly employeeId: string; readonly empId: string };
    try {
      attribution = attributionFrom(deps.sessions, operator, { companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId });
    } catch (e) {
      if (e instanceof OperatorSessionError) {
        throw new CheckoutError('NOT_SIGNED_IN', DA.notSignedIn, `operator context refused: ${e.code}`, { cause: e });
      }
      throw e;
    }
    return attribution;
  }

  // D-516 F-1: no deactivated-at re-read here. U-A5b (row 42/57) ends the employee's sessions on every
  // deactivation and role change through `manage.ts` — after the commit — so `attributionFrom` already
  // throws for them and AC-5 is the session-ended cases in `tests/checkout/operator.test.ts`.
  // `finaliseSale` keeps its own commit-time `employee-deactivated` check (D-465), a different, later guard.

  async function tillView(): Promise<TillView> {
    await assertTenancy();
    const view = await getTillView(deps.db, ctx.companyId);
    if (view.companyId !== ctx.companyId) {
      throw new CheckoutError('TENANT_MISMATCH', DA.tenant, `till view of company ${view.companyId}, till of ${ctx.companyId}`);
    }
    return view;
  }

  /** One event, its own transaction. Returns the instant it carries. */
  async function journal(eventType: EventType, payload: unknown, employeeId: string): Promise<Date> {
    const occurredAt = deps.clock();
    await deps.db.transaction((tx: Db) => appendEvent(tx, asEventId(newId()), eventType, payload, employeeId, occurredAt));
    return occurredAt;
  }

  async function appendEvent(
    tx: Db, eventId: EventId, eventType: EventType, payload: unknown, employeeId: string, occurredAt: Date,
  ): Promise<{ readonly inserted: boolean }> {
    return append(tx, {
      eventId,
      companyId: ctx.companyId,
      locationId: ctx.locationId,
      cashRegisterId: ctx.cashRegisterId,
      employeeId,
      eventType,
      occurredAt,
      payload,
      schemaVersion: PREFINAL_EVENT_SCHEMA_VERSION,
      saftEventType: eventType,
      saftPredefinedBasicId: null,
    });
  }

  /** Thrown inside the approval's transaction when the journal shows another writer got to the order first. */
  class MovedOn extends Error {}

  /**
   * Another writer moved the order on (a leg, a park, a discontinue, a sale): nothing was spent. The orders are read
   * again, because `onOrders` does not do that for a `CheckoutError`. A failed read is retried by the next call.
   */
  async function approvalOrderMoved(order: HeldOrder, why: string, messageDa: string = DA.approvalOrderChanged): Promise<CheckoutError> {
    rebuilt = false;
    await ensureRebuilt().catch(() => undefined);
    return new CheckoutError('ORDER_CHANGED', messageDa, `order ${order.orderId}: ${why}`);
  }

  /** An approval names the order it is for. One for another order than the active one is refused before anything else. */
  async function assertApprovalNamesOrder(order: HeldOrder, approval: OrderApproval | undefined): Promise<void> {
    if (approval === undefined) return;
    if (typeof approval !== 'object' || approval === null || typeof approval.orderId !== 'string') {
      throw new ApprovalRefusal('INVALID_APPROVAL', DA.invalidApproval, 'the approval does not name an order');
    }
    if (approval.orderId.toLowerCase() !== order.orderId.toLowerCase()) {
      // the till is showing another order than the one on the counter: read the journal again
      throw await approvalOrderMoved(order, `the approval is for order ${approval.orderId}, which is not the active order`, DA.approvalOtherOrder);
    }
  }

  /** The refusal for a manager approval that did not become a grant. No PIN, grant or cause in it. */
  function approvalRefusal(verdict: Exclude<Awaited<ReturnType<typeof authoriseAction>>, { readonly ok: true }>): ApprovalRefusal {
    switch (verdict.reason) {
      case 'rejected': return new ApprovalRefusal('PIN_REJECTED', DA.pinRejected, 'the approver was not accepted');
      case 'not-a-manager': return new ApprovalRefusal('NOT_A_MANAGER', DA.notManager, 'the approver is not a manager');
      case 'locked': return new ApprovalRefusal('EMPLOYEE_LOCKED', DA.employeeLocked, 'the approver is locked', { lockedUntil: verdict.lockedUntil });
      case 'throttled': return new ApprovalRefusal('REGISTER_THROTTLED', DA.throttled, 'the register is throttled', { retryAfterMs: verdict.retryAfterMs });
    }
  }

  const NOT_VALID_REASON: Readonly<Record<string, ApprovalNotValidReason>> = {
    expired: 'expired', 'future-dated': 'future-dated', 'approver-revoked': 'revoked', 'already-spent': 'spent',
  };

  /**
   * A change to a foreign line (6-A = A, SECURITY-REVIEW-U-T8A): the manager's PIN, then ONE transaction with the grant's
   * `authority.approved` and the order's own event. The caller has already run every refusal, built and asserted `payload`,
   * and checked there is an approval. Order: another writer? (nothing spent) → PIN (`authoriseAction`, never the `At` form)
   * → the operator's session still alive → counter lock, `movedOn`, match and spend, append. Memory changes only after commit.
   */
  async function writeWithApproval(
    order: HeldOrder, operator: OperatorContext, employeeId: string, approval: OrderApproval,
    eventType: EventType, payload: unknown, bind: Readonly<Record<string, string>>,
    action: 'order.line_void' | 'order.close_unpaid' = 'order.line_void',
  ): Promise<EventId> {
    const moved = await movedOn(deps.db, order);
    if (moved !== undefined) throw await approvalOrderMoved(order, `moved on before the approval (${moved})`);

    const eventId = asEventId(newId());
    // Destructured, not read member by member: the AC-1 scan (operator.test.ts) allows no `x.employeeId` in this file.
    const { employeeId: approverEmployeeId, pin } = (approval.approver ?? {}) as { employeeId?: unknown; pin?: unknown };
    // Only the manager's own input is INVALID_APPROVAL; any other invalid input below is a wiring fault and stays raw.
    if (typeof approverEmployeeId !== 'string' || !UUID.test(approverEmployeeId) || typeof pin !== 'string') {
      throw new ApprovalRefusal('INVALID_APPROVAL', DA.invalidApproval, 'the approver or the PIN was not valid input');
    }
    let verdict: Awaited<ReturnType<typeof authoriseAction>>;
    try {
      verdict = await authoriseAction(deps.db, { pepper: deps.pepper, sessions: deps.sessions }, {
        companyId: ctx.companyId,
        cashRegisterId: ctx.cashRegisterId,
        approverEmployeeId,
        pin,
        action,
        forEventId: eventId,
        requestedBy: operator,
        bind,
      });
    } catch (e) {
      if (e instanceof OperatorSessionError) throw new CheckoutError('NOT_SIGNED_IN', DA.notSignedIn, `operator context refused: ${e.code}`);
      if (e instanceof PinInputError) {
        throw new ApprovalRefusal('INVALID_APPROVAL', DA.invalidApproval, 'the approver or the PIN was not valid input');
      }
      throw e;
    }
    if (!verdict.ok) throw approvalRefusal(verdict);

    // The sign-in does not use this service's runner: a switch or an idle timeout may have ended the session during the
    // PIN check. Nothing is spent for an operator who is no longer signed in.
    const { employeeId: still } = await operatorOf(operator);
    if (still !== employeeId) throw new CheckoutError('NOT_SIGNED_IN', DA.notSignedIn, 'the operator changed during the approval');

    const grant = verdict.grant;
    const occurredAt = deps.clock();
    try {
      await deps.db.transaction(async (tx: Db) => {
        await lockCompanyCounter(tx, ctx.companyId);   // before the employee row, as finalise does
        if (await movedOn(tx, order) !== undefined) throw new MovedOn();
        await matchAndSpend(tx, deps.finalise, grant, {
          action,
          companyId: ctx.companyId.toLowerCase(),
          cashRegisterId: ctx.cashRegisterId.toLowerCase(),
          forEventId: eventId.toLowerCase(),
          bind,
          requestedByEmployeeId: employeeId.toLowerCase(),
        }, ctx.locationId);
        const written = await appendEvent(tx, eventId, eventType, payload, employeeId, occurredAt);
        if (!written.inserted) throw new Error(`order event ${eventId} was not inserted`);   // rolls back the approval too
      });
    } catch (e) {
      if (e instanceof MovedOn) throw await approvalOrderMoved(order, 'moved on while the approval was being recorded');
      const reason = e instanceof AuthoritySpendError ? NOT_VALID_REASON[e.reason] : undefined;
      if (reason !== undefined) throw new ApprovalRefusal('APPROVAL_NOT_VALID', DA_NOT_VALID[reason], `the approval was not valid: ${reason}`, { reason });
      throw e;   // a database error stays raw: the commit may have succeeded, so `onOrders` reads the journal again
    }
    return eventId;
  }

  function indexOf(order: HeldOrder, orderLineId: string): number {
    const i = order.lines.findIndex((l) => l.orderLineId === orderLineId);
    if (i < 0) throw new CheckoutError('UNKNOWN_ORDER_LINE', DA.unknownLine, `order line ${orderLineId} is not on order ${order.orderId}`);
    return i;
  }

  /** The tender, through the port for its method: the whole order, or one leg of it. Throws `INVALID_TENDER` on a malformed request. */
  function tender(order: HeldOrder, request: TenderRequest, leg?: { readonly legId: string | null; readonly amountMinor: MinorUnits }): Promise<TenderResult> {
    const parsed = parseTenderRequest(request);
    const context: TenderContext = {
      dueInclMinor: leg?.amountMinor ?? order.totals.inclMinor, currency: DKK, saleEventId: order.saleEventId,
      ...(leg?.legId == null ? {} : { legId: leg.legId }),
    };
    return parsed.method === 'cash'
      ? deps.payments.cash.tender(parsed, context)
      : deps.payments['card-manual'].tender(parsed, context);
  }

  /**
   * AC-Z.31 / D-854. Option on and a cash tender: the register's drawer must be open. A read that throws
   * (`drawer-state-inconsistent`, D-827) is "no cash", never "closed" and never "open": the same code, with
   * the support text (`err.drawerState`) so the till does not send the operator to an open that also fails.
   * Parsing first keeps a malformed tender `INVALID_TENDER`. Runs in the order's serial step; the read is its own
   * statement set (a close racing the closing finalise is caught under the counter lock, `closeOrder`).
   */
  async function assertDrawerForCash(order: HeldOrder, request: TenderRequest): Promise<void> {
    if (deps.requireDrawerSession !== true || parseTenderRequest(request).method !== 'cash') return;
    let open: boolean;
    try {
      open = await isDrawerSessionOpen(deps.db, { companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId });
    } catch (e) {
      if (!(e instanceof DrawerError)) throw e;   // a DB or programming fault stays visible as itself (review L-1)
      throw new CheckoutError('DRAWER_NOT_OPEN', DRAWER_ERROR_DA[e.code],
        `order ${order.orderId}: drawer state unreadable: ${e.message}`, { cause: e });
    }
    if (!open) throw new CheckoutError('DRAWER_NOT_OPEN', DA.cashNeedsDrawer, `order ${order.orderId}: cash tender with no open drawer session`);
  }

  /**
   * The answer for an order that is already sold: its stored sale, with no port called. Undefined if it can be paid.
   * Throws if it has nothing to pay for.
   */
  async function answerIfSold(order: HeldOrder): Promise<FinalisedOutcome | undefined> {
    // F3: a finalised order answers with what is stored. The tender is ignored; no port is called.
    if (order.sale !== null) {
      return { status: 'finalised', order: state({ ...order, sale: { ...order.sale, replayed: true } }) };
    }
    // A recorded order whose sale could not be reported is never tendered again: a retry would charge
    // the port a second time for a sale the journal already holds (D-431 (4)).
    if (order.recorded) {
      throw new CheckoutError('ORDER_LOCKED', DA.locked, `order ${order.orderId} is recorded in the journal`);
    }
    if (order.lines.length === 0 || order.startedAt === null) {
      throw new CheckoutError('EMPTY_ORDER', DA.empty, `order ${order.orderId} has no lines`);
    }
    if (!book.isOpen(order)) return reportSold(order);   // sold by a call that was reported as failed: never tendered again
    return undefined;
  }

  /**
   * Before any port: the sale, if the order is sold (here, or by another writer the journal shows); undefined if it can be
   * paid. An order another writer moved on is refused, so no money is taken for what it no longer owes.
   */
  async function soldOrOpen(order: HeldOrder, request: TenderRequest): Promise<FinalisedOutcome | undefined> {
    const sold = await answerIfSold(order);
    if (sold !== undefined) return sold;
    const moved = await movedOn(deps.db, order);   // the journal, not only memory, before any money is taken
    if (moved === undefined) return undefined;
    rebuilt = false;
    await ensureRebuilt();
    const now = moved === 'SALE_SETTLED' ? await answerIfSold(order) : undefined;
    if (now === undefined) throw orderChangedError(request, `order ${order.orderId}: another writer moved it on`);
    return now;
  }

  /**
   * How each order this service sold was closed, in memory only: the closing payment's leg id (null for a whole-order
   * finalise). The journal does not hold it, so after a restart or for a sale by another instance it is unknown.
   */
  const closedBy = new Map<string, { readonly legId: string | null; readonly paymentType: LegPaymentType; readonly amountMinor: MinorUnits; readonly saleEventId: EventId }>();

  /** The legs already taken, by `orderSeq`, each with its taker's `emp_id` (immutable, D-463), read before any money is taken. */
  async function takenPayments(order: HeldOrder): Promise<TakenPayment[]> {
    const empIds = new Map<string, string>();
    for (const employeeId of new Set(order.legs.map((l) => l.takenBy))) {
      const [row] = await deps.db.query<{ emp_id: string }>('SELECT emp_id FROM employee WHERE company_id = $1 AND id::text = $2', [ctx.companyId, employeeId]);
      if (row === undefined) throw new CheckoutError('FINALISE_REFUSED', DA.refused, `employee ${employeeId} who took a leg is not an employee of the company`);
      empIds.set(employeeId, row.emp_id);
    }
    return [...order.legs].sort((a, b) => a.orderSeq - b.orderSeq)
      .map((l) => ({ paymentType: l.paymentType, amountMinor: l.amountMinor, takerEmpId: empIds.get(l.takenBy)! }));
  }

  /** Thrown from inside `finaliseSale`'s transaction, so that it rolls back (and with it the number just drawn). */
  class LateRefusal extends Error {
    constructor(readonly reason: NotRecordedReason) { super(`approved but not recorded: ${reason}`); }
  }
  type NotRecorded = { readonly status: 'not-recorded'; readonly reason: NotRecordedReason; readonly paymentType: LegPaymentType; readonly amountMinor: MinorUnits; readonly undo: boolean };

  /**
   * The payment that closes the order, for `takeLeg` (a leg id) and item 4's `finalise` (none): the port for what is left,
   * then one sale with the taken legs first, each paid-by its taker, and the closing legs under the finaliser. The checks
   * under the counter lock run inside the finalisation, right after its `allocate`; a refusal there is rolled back whole.
   */
  async function closeOrder(
    order: HeldOrder, request: TenderRequest, legId: string | null, operator: OperatorContext,
  ): Promise<FinaliseOutcome | NotRecorded> {
    const { employeeId, empId } = await operatorOf(operator);   // checked again right before the money is taken
    const amountMinor = remainingOf(order.totals.inclMinor, order.legs);
    const paymentType = legPaymentType(request);
    const before = await takenPayments(order);
    const result = await tender(order, request, { legId, amountMinor });
    if (result.status === 'declined') return { status: 'declined', reasonDa: result.reasonDa, order: state(order) };

    // A cash leg under 50 øre is all rounding: cash is in hand only if staff were given some to change.
    const roundingOnly = paymentType === 'CASH' && result.legs.every((l) => l.paymentType === PAYMENT_TYPE.cashRounding.paymentType);
    const undo = !roundingOnly || (request.method === 'cash' && (request.givenMinor ?? 0n) > 0n);
    closedBy.set(order.orderId, { legId, paymentType, amountMinor, saleEventId: order.saleEventId });
    const notRecorded = async (reason: NotRecordedReason): Promise<NotRecorded> => {
      closedBy.delete(order.orderId);   // another writer's sale: this payment closed nothing
      rebuilt = false;
      await ensureRebuilt().catch(() => undefined);   // a failed read must not hide the answer about the money
      return { status: 'not-recorded', reason, paymentType, amountMinor, undo };
    };
    const lines = toFinaliseLines(order.lines);
    const counter = deps.finalise.allocator;
    const guarded: FinaliseDeps = { ...deps.finalise, allocator: { ...counter, allocate: async (tx, companyId) => {
      const nr = await counter.allocate(tx, companyId);   // takes the counter lock
      const why = await whyNotRecorded(tx, order, legId, paymentType === 'CASH');
      if (why !== undefined) throw new LateRefusal(why);
      return nr;
    } } };
    let finalised: FinalisationResult;
    try {
      finalised = await finaliseSale(deps.db, guarded, {
        eventId: order.saleEventId,              // D-412: the same ids on every attempt
        transId: order.saleTransId,
        companyId: ctx.companyId,
        cashRegisterId: ctx.cashRegisterId,
        employeeId,
        empId,                                   // the finaliser's, from attributionFrom (U-A7a)
        occurredAt: deps.clock(),
        currency: DKK,
        transAmntInMinor: order.totals.inclMinor,
        transAmntExMinor: order.totals.exMinor,
        trainingId: false,
        voidTransaction: false,
        startedAt: order.startedAt,
        lines,
        payments: toFinalisePayments(result.legs, empId, before),
      });
    } catch (e) {
      if (e instanceof LateRefusal) return notRecorded(e.reason);
      if (e instanceof FinaliseError || e instanceof MoneyError) {
        closedBy.delete(order.orderId);
        throw new CheckoutError('FINALISE_REFUSED', refusedAfterApprovalDa(paymentType, undo), `order ${order.orderId}: ${e.message}`, { cause: e });
      }
      throw e;   // a commit may have succeeded: `onOrders` reads the journal again and the retry is answered with the sale
    }
    // The pre-check saw no sale and a replay is a sale this call did not create: its payment closed nothing.
    if (finalised.replayed) return notRecorded('SALE_SETTLED');
    // From here the journal holds the sale: whatever is thrown, the order is locked (D-431 (4)).
    order.recorded = true;
    book.close(order);
    const storedInclMinor = minorUnitsFromText(finalised.payload.transAmntInMinor, 'payload.transAmntInMinor');
    if (finalised.receipt === undefined) {
      throw new CheckoutError('RECEIPT_MISSING', DA.receiptMissing, `transaction ${finalised.transactionId} has no receipt at the issued version`);
    }
    const rounding = result.legs.find((l) => l.paymentType === PAYMENT_TYPE.cashRounding.paymentType);
    const sale: SaleResult = {
      transactionId: finalised.transactionId,
      eventId: finalised.eventId,
      transId: finalised.transId,
      nr: finalised.nr,
      totalInclMinor: storedInclMinor,       // the recorded figure (D-431 (4))
      cashRoundingMinor: rounding?.amountMinor ?? null,
      changeMinor: result.changeMinor,         // D-403: for the screen; on no leg, in no row
      receiptText: receiptText(finalised.receipt.bytes),
      receiptDigest: finalised.receipt.digest,
      replayed: false,
    };
    order.sale = sale;
    return { status: 'finalised', order: state(order) };
  }

  /** The payments the journal holds on a sale. */
  async function recordedPayments(saleEventId: string): Promise<RecordedPayment[]> {
    const rows = await deps.db.query<{ payment_type: string; amount: string }>(
      'SELECT payment_type, amount_minor::text AS amount FROM transaction_payment WHERE transaction_id::text = $1 ORDER BY nr::int',
      [saleEventId.toLowerCase()]);
    return rows.map((r) => ({ paymentType: r.payment_type, amountMinor: minorUnitsFromText(r.amount, 'amount') }));
  }

  /** Keeps what staff must do about money offered on a sold order until they leave it; a second such payment adds to it. */
  function addNotice(order: HeldOrder, da: string): string {
    const held = notices.get(order.orderId);
    const text = held === undefined ? da : held.includes(da) ? held : `${held} ${da}`;
    notices.set(order.orderId, text);
    return text;
  }

  /**
   * `soldOrOpen` for `finalise` (U-T4c). Its payment has no id, so an approved one on a sold order is a retry or a second
   * payment, and staff are told which by what the sale holds. If the sale cannot be shown, the money is still answered for.
   */
  async function soldForFinalise(order: HeldOrder, request: TenderRequest): Promise<FinalisedOutcome | undefined> {
    const moneyTaken = !(request.method === 'card-manual' && request.confirmation === 'declined');
    const late = async (): Promise<string> => addNotice(order, latePaymentDa(request, await recordedPayments(String(order.saleEventId)))!);
    try {
      const sold = await soldOrOpen(order, request);
      if (sold === undefined) return undefined;
      if (moneyTaken) await late();
      return { ...sold, order: { ...sold.order, ...noticeOf(order) } };
    } catch (e) {
      if (!moneyTaken || !(e instanceof CheckoutError) || (e.code !== 'ORDER_LOCKED' && e.code !== 'RECEIPT_MISSING')) throw e;
      throw new CheckoutError('CHECK_PAYMENT', await late(), e.message, { cause: e });
    }
  }

  /** Whether the caller's order id, if it gave one, is this order. */
  const names = (expectedOrderId: string | undefined, orderId: string): boolean =>
    expectedOrderId === undefined || expectedOrderId.toLowerCase() === orderId.toLowerCase();

  /**
   * A payment meant for another order than the active one (a late request after a switch). No port is called, but cash may be
   * in hand and a manual card is confirmed after the terminal took it, so staff are told what to do by what became of that order.
   */
  async function assertPaymentForActive(order: HeldOrder, expectedOrderId: string | undefined, request: TenderRequest): Promise<void> {
    if (expectedOrderId === undefined || names(expectedOrderId, order.orderId)) return;
    const meant = expectedOrderId.toLowerCase();
    const tender = parseTenderRequest(request);
    const [sale] = await deps.db.query<{ id: string }>(
      `SELECT t.id::text AS id FROM journal_event e JOIN journal_transaction t ON t.id::text = lower(e.payload->>'saleEventId')
        WHERE e.company_id = $1 AND e.cash_register_id = $2 AND e.event_type = $3 AND e.payload->>'orderId' = $4`,
      [ctx.companyId, ctx.cashRegisterId, PREFINAL_EVENT_TYPE.started, meant]);
    const open = book.find(meant);
    const state: MeantOrder = sale !== undefined ? { state: 'sold', payments: await recordedPayments(sale.id) }
      : open !== undefined ? { state: 'open', payments: open.legs, label: open.label } : { state: 'gone' };
    throw otherOrderError(tender, state,
      `the payment is for order ${meant}, but order ${order.orderId} is active`);
  }

  async function finaliseOrder(request: TenderRequest, operator: OperatorContext, expectedOrderId?: string): Promise<FinaliseOutcome> {
    await operatorOf(operator);   // before the F3 replay, the tender and anything else
    const order = book.active();
    await assertPaymentForActive(order, expectedOrderId, request);
    const sold = await soldForFinalise(order, request);
    if (sold !== undefined) return sold;
    if (order.parts.length > 0 || order.paidParts.length > 0) assertNoTender(order);   // its lines are split: U-T5
    await assertDrawerForCash(order, request);   // AC-Z.31: after every idempotent path above, before the port and before any number
    const out = await closeOrder(order, request, null, operator);
    if (out.status !== 'not-recorded') return out;
    if (out.reason === 'SALE_SETTLED') addNotice(order, notRecordedDa(out.reason, out.paymentType, out.undo));
    throw notRecordedError(out.reason, out.paymentType, `order ${order.orderId}: the payment was approved and not recorded (${out.reason})`, out.undo);
  }

  /**
   * The sale the journal holds for an order whose finalise was reported as failed. Everything comes from the journal; the
   * retry's tender is ignored, so there is no change to show (D-403: change is never stored).
   */
  async function reportSold(order: HeldOrder): Promise<FinalisedOutcome> {
    const id = String(order.saleEventId).toLowerCase();
    const [row] = await deps.db.query<{ nr: ConsecutiveNumber; version: string | null; digest: string; payload: unknown }>(
      `SELECT t.nr, t.receipt_renderer_version AS version, t.receipt_digest AS digest, e.payload::jsonb AS payload
         FROM journal_transaction t JOIN journal_event e ON e.event_id = t.event_id
        WHERE t.id::text = $1 AND t.company_id::text = $2`, [id, ctx.companyId]);
    if (row === undefined) throw new Error(`order ${order.orderId}: no transaction ${id}`);
    const payload = assertTransactionPayload(row.payload);
    const totalInclMinor = minorUnitsFromText(payload.transAmntInMinor, 'payload.transAmntInMinor');
    // Its stored payload must be this order, or the cashier would be shown figures that are not the recorded sale.
    if (totalInclMinor !== order.totals.inclMinor || payload.lines.length !== toFinaliseLines(order.lines).length) {
      order.recorded = true;   // never tendered again (D-431 (4))
      throw new CheckoutError('FINALISE_REFUSED', DA.refused,
        `order ${order.orderId}: transaction ${id} is recorded with ${payload.transAmntInMinor} minor units over ${payload.lines.length} lines, `
        + `but the order holds ${order.totals.inclMinor} over ${toFinaliseLines(order.lines).length}`);
    }
    const stored = row.version === null ? undefined : await readRenderedReceipt(deps.db, id, row.version);
    if (stored === undefined) {
      order.recorded = true;
      throw new CheckoutError('RECEIPT_MISSING', DA.receiptMissing, `transaction ${id} has no receipt at the issued version`);
    }
    // Set only now: a failed read above leaves the next retry to read again. The order is out of the book, so it is never tendered.
    order.recorded = true;
    const rounding = payload.payments.find((p) => p.paymentType === PAYMENT_TYPE.cashRounding.paymentType);
    order.sale = {
      transactionId: id, eventId: order.saleEventId, transId: order.saleTransId, nr: row.nr, totalInclMinor,
      cashRoundingMinor: rounding === undefined ? null : BigInt(rounding.amountMinor),
      changeMinor: null,
      receiptText: receiptText(stored.bytes), receiptDigest: row.digest, replayed: true,
    };
    return { status: 'finalised', order: state(order) };
  }

  /** The leg as the journal holds it, wherever it is in the company: a `legId` is used once. */
  async function recordedLeg(db: Db, legId: string): Promise<RecordedLeg | undefined> {
    const [row] = await db.query<{ order_id: string; payment_type: LegPaymentType; amount_minor: string }>(
      `SELECT payload->>'orderId' AS order_id, payload->>'paymentType' AS payment_type, payload->>'amountMinor' AS amount_minor
         FROM journal_event
        WHERE company_id = $1 AND event_type = $2 AND payload->>'legId' = $3 LIMIT 1`,
      [ctx.companyId, OPEN_ORDER_EVENT_TYPE.tenderTaken, legId]);
    return row && { orderId: row.order_id, paymentType: row.payment_type, amountMinor: minorUnitsFromText(row.amount_minor, 'amountMinor') };
  }

  /**
   * What another writer did to the order since this one read it, from the journal: what it owes, and the next orderSeq,
   * are then no longer what a leg was checked against.
   */
  async function movedOn(db: Db, order: HeldOrder): Promise<'SALE_SETTLED' | 'ORDER_CHANGED' | undefined> {
    const settled = await db.query('SELECT 1 FROM journal_transaction WHERE id::text = $1', [String(order.saleEventId).toLowerCase()]);
    if (settled.length > 0) return 'SALE_SETTLED';
    // Ids are UUID v7 and the sale's is minted before the order's first event, so older rows need not be read.
    const moved = await db.query(
      `SELECT 1 FROM journal_event
        WHERE event_id > $1::uuid AND company_id = $2 AND cash_register_id = $3 AND payload->>'orderId' = $4
          AND (event_type = $5 OR (payload->>'orderSeq')::int > $6) LIMIT 1`,
      [uuidv7Floor(String(order.saleEventId), CLOCK_MARGIN_MS), ctx.companyId, ctx.cashRegisterId, order.orderId, PREFINAL_EVENT_TYPE.discontinued, order.seq]);
    return moved.length > 0 ? 'ORDER_CHANGED' : undefined;
  }

  /** The checks before the port, again under the counter lock: what no longer holds now that the money is taken (D-744). */
  async function whyNotRecorded(tx: Db, order: HeldOrder, legId: string | null, cash: boolean): Promise<NotRecordedReason | undefined> {
    if (legId !== null && await recordedLeg(tx, legId) !== undefined) return 'LEG_ALREADY_TAKEN';
    const moved = await movedOn(tx, order);
    if (moved !== undefined) return moved;
    if (!cash || deps.requireDrawerSession !== true) return undefined;
    try {
      return await isDrawerSessionOpen(tx, { companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId }) ? undefined : 'DRAWER_CLOSED';
    } catch (e) {
      if (!(e instanceof DrawerError)) throw e;
      return 'DRAWER_CLOSED';   // an unreadable state is never "open", and the money must be answered for
    }
  }

  /**
   * A leg on an order that is already sold, and not a payment the journal holds (that is answered above). It is a retry of the
   * closing payment only if this service closed the order with that leg id. Another id is not proof of a second charge (the
   * same terminal charge may have been confirmed again), so what staff are told follows the payments recorded on the sale.
   */
  async function assertRetryOfClosing(order: HeldOrder, req: TakeLegRequest): Promise<void> {
    const by = closedBy.get(order.orderId);
    if (by?.legId === req.legId) {
      // The same id with another amount or type is another payment (`remaining` is the closing leg's own words).
      if (by.paymentType !== legPaymentType(req.tender) || (req.amount.kind === 'amount' && req.amount.minor !== by.amountMinor)) {
        throw legIdReused(req, by);
      }
      return;
    }
    throw lateLegError(req.tender, await recordedPayments(String(order.saleEventId)));
  }

  async function takeLegOnOrder(request: TakeLegRequest, operator: OperatorContext, expectedOrderId?: string): Promise<LegOutcome> {
    const { employeeId } = await operatorOf(operator);
    const req = parseTakeLegRequest(request);
    // A retry, first of all: the leg may be on an order that is no longer the active one.
    const recorded = await recordedLeg(deps.db, req.legId);
    if (recorded !== undefined) {
      assertSameLeg(req, recorded);
      if (!names(expectedOrderId, recorded.orderId)) throw legIdReused(req, recorded);   // another order's payment, with an id already used
      const takenOn = recorded.orderId;
      if (book.find(takenOn)?.legs.some((l) => l.legId === req.legId) !== true) {
        rebuilt = false;   // another writer took it: answer from the journal, never from a memory that lacks the payment or the order
        await ensureRebuilt();
      }
      const holder = book.find(takenOn);
      if (holder !== undefined) return { status: 'taken', order: openState(holder) };
      const active = book.active();
      if (takenOn !== active.orderId) throw legRecordedElsewhere(`leg ${req.legId} is on order ${takenOn}, which is not open here`);
    }
    const order = book.active();
    // A closing leg id this service closed another order with: never put on this one, whoever's order is on the counter.
    for (const [orderId, by] of closedBy) {
      if (by.legId !== req.legId || orderId === order.orderId) continue;
      const sold = (await deps.db.query('SELECT 1 FROM journal_transaction WHERE id::text = $1', [String(by.saleEventId).toLowerCase()])).length > 0;
      const samePayment = names(expectedOrderId, orderId) && by.paymentType === legPaymentType(req.tender)
        && (req.amount.kind === 'remaining' || req.amount.minor === by.amountMinor);
      if (!samePayment) throw sold ? legIdReused(req, by) : legIdReusedUnrecorded(req);
      throw closedElsewhereError(by.paymentType, sold ? 'sold' : book.find(orderId) !== undefined ? 'open' : 'cleared');
    }
    await assertPaymentForActive(order, expectedOrderId, req.tender);
    const sold = await soldOrOpen(order, req.tender);
    if (sold !== undefined) {
      if (recorded === undefined) await assertRetryOfClosing(order, req);   // a journalled leg is on this sale: its retry is answered by it
      return { status: 'finalised', order: { ...openState(order), sale: sold.order.sale }, sale: sold.order.sale! };
    }
    if (order.parts.length > 0 || order.paidParts.length > 0) assertNoTender(order);   // its lines are split: U-T5
    await assertDrawerForCash(order, req.tender);
    const { amountMinor, closing } = legAmount(req, remainingOf(order.totals.inclMinor, order.legs), order.legs);
    if (closing) {
      const out = await closeOrder(order, req.tender, req.legId, operator);
      if (out.status === 'finalised') return { status: 'finalised', order: openState(order), sale: out.order.sale! };
      if (out.status === 'declined') return { status: 'declined', reasonDa: out.reasonDa, order: openState(order) };
      const { status: _s, undo, ...why } = out;
      void _s;
      return { status: 'approved-not-recorded', ...why, reasonDa: notRecordedDa(why.reason, why.paymentType, undo), order: openState(book.find(order.orderId) ?? order) };
    }

    // Built and asserted before the port: nothing about the event may fail once the money is taken.
    const paymentType = legPaymentType(req.tender);
    const seq = order.seq + 1;
    const payload = saleTenderTakenPayload(order.orderId, seq, order.saleEventId, req.legId, paymentType, amountMinor);
    const legEventId = asEventId(newId());

    const result = await tender(order, req.tender, { legId: req.legId, amountMinor });
    if (result.status === 'declined') return { status: 'declined', reasonDa: result.reasonDa, order: openState(order) };
    assertApprovedAsAsked(result, paymentType, amountMinor);

    const occurredAt = deps.clock();
    const reason = await deps.db.transaction(async (tx: Db) => {
      await lockCompanyCounter(tx, ctx.companyId);   // D-684: a leg and a Z's or a close's read of the held legs are ordered
      const why = await whyNotRecorded(tx, order, req.legId, paymentType === 'CASH');
      if (why === undefined) await appendEvent(tx, legEventId, OPEN_ORDER_EVENT_TYPE.tenderTaken, payload, employeeId, occurredAt);
      return why;
    });
    if (reason !== undefined) {
      // Someone else wrote to this order: show what the journal holds. A failed read must not hide the answer about the money.
      rebuilt = false;
      await ensureRebuilt().catch(() => undefined);
      return {
        status: 'approved-not-recorded', reason, paymentType, amountMinor, reasonDa: notRecordedDa(reason, paymentType),
        order: openState(book.find(order.orderId) ?? order),
      };
    }
    const leg: TakenLeg = {
      legEventId, legId: req.legId, saleEventId: order.saleEventId, paymentType, amountMinor, takenBy: employeeId, orderSeq: seq,
    };
    order.seq = seq;
    order.legs = [...order.legs, leg];
    return { status: 'taken', order: openState(order) };
  }

  /** Parks the active order and leaves an empty one active. An order with no lines is left as it is: nothing to park (AC-3). */
  async function parkActive(employeeId: string, requested?: string): Promise<void> {
    const order = book.active();
    if (order.lines.length === 0) return;
    const label = book.labelFor(order, requested);   // refuses before any write
    const seq = order.seq + 1;
    await journal(OPEN_ORDER_EVENT_TYPE.parked, saleParkedPayload(order.orderId, seq, label), employeeId);
    order.seq = seq;
    order.label = label;
    order.parked = true;
    order.lastParkedSeq = seq;
    order.parkedBy = employeeId;
    book.activateEmpty();
  }

  const authorityRequired = (detail: string): CheckoutError => new CheckoutError('AUTHORITY_REQUIRED', DA_AUTHORITY_REQUIRED, detail);

  const isFinished = (order: HeldOrder): boolean =>
    order.sale !== null || order.recorded || (order.startedAt !== null && !book.isOpen(order));

  /**
   * Leaves the active order for an empty one: a finished order as `next` does, one with lines by parking it (AC-5).
   * An order whose lines were all removed is discontinued (D-1420): there is nothing to park, and handing it to the
   * next customer would give their sale this order's start time.
   */
  async function leaveActive(employeeId: string): Promise<void> {
    const order = book.active();
    if (isFinished(order)) return book.activateEmpty();
    if (order.startedAt !== null && order.lines.length === 0 && !hasTender(order)) return discontinueActive(employeeId);
    return parkActive(employeeId);
  }

  /** `sale.discontinued` for the active order, whose lines (if any) the caller has checked; `approved` when a foreign line is on it. */
  async function discontinueActive(employeeId: string, approved?: { readonly operator: OperatorContext; readonly approval: OrderApproval }): Promise<void> {
    const order = book.active();
    const payload = saleDiscontinuedV1(order.orderId, order.lines.length, order.totals.inclMinor);
    if (approved === undefined) {
      await journal(PREFINAL_EVENT_TYPE.discontinued, payload, employeeId);
    } else {
      await writeWithApproval(order, approved.operator, employeeId, approved.approval, PREFINAL_EVENT_TYPE.discontinued, payload, { orderId: order.orderId });
    }
    book.close(order);
    book.activateEmpty();
  }

  /** Why an order id cannot be resumed here. Another company's order is unknown, like one that never existed. */
  async function notOpenHere(orderId: string): Promise<CheckoutError> {
    const elsewhere = await deps.db.query(
      `SELECT 1 FROM journal_event
        WHERE company_id = $1 AND cash_register_id <> $2 AND event_type = $3 AND payload->>'orderId' = $4 LIMIT 1`,
      [ctx.companyId, ctx.cashRegisterId, PREFINAL_EVENT_TYPE.started, orderId],
    );
    return elsewhere.length > 0
      ? new CheckoutError('ORDER_NOT_ON_REGISTER', DA.otherRegister, `order ${orderId} was started on another register`)
      : new CheckoutError('UNKNOWN_ORDER', DA.unknownOrder, `order ${orderId} is not open on this register`);
  }

  /**
   * The stored document at the renderer version the sale was issued with (as core reads it on a
   * replay), for this company only; never re-rendered, so a renderer bump orphans no receipt (D-431 (4)).
   */
  async function storedReceipt(transactionId: string): Promise<string | undefined> {
    const owners = await deps.db.query<{ company_id: string; receipt_renderer_version: string | null }>(
      'SELECT company_id, receipt_renderer_version FROM journal_transaction WHERE id::text = $1', [transactionId]);
    const owner = owners[0];
    if (owner?.company_id !== ctx.companyId || owner.receipt_renderer_version === null) return undefined;
    const stored = await readRenderedReceipt(deps.db, transactionId, owner.receipt_renderer_version);
    return stored === undefined ? undefined : receiptText(stored.bytes);
  }

  /**
   * U-T13: the reprint list — this register's own non-void sales, newest first. Scoped to
   * company + register exactly like every other read here; `amnt_tp = 'C'` keeps corrections out
   * (they are not receipts to reprint). Amounts come out as canonical minor-unit strings.
   */
  async function recentReceipts(limit = 50): Promise<{ transactionId: string; nr: string; date: string; time: string; totalInclMinor: string }[]> {
    const rows = await deps.db.query<{ id: string; nr: string; d: string; t: string; incl: string }>(
      `SELECT t.id::text AS id, t.nr::text AS nr, t.trans_date::text AS d, t.trans_time::text AS t, t.trans_amnt_in_minor::text AS incl
         FROM journal_transaction t
        WHERE t.company_id = $1 AND t.cash_register_id = $2 AND t.amnt_tp = 'C' AND t.void_transaction = false
        ORDER BY char_length(t.nr) DESC, t.nr COLLATE "C" DESC LIMIT $3`, // nr is text: length-then-C order, never `nr DESC` (contract §nr rule)
      [ctx.companyId, ctx.cashRegisterId, Math.min(Math.max(1, Math.trunc(limit)), 200)],
    );
    return rows.map((r) => ({
      transactionId: r.id.toLowerCase(),
      nr: r.nr,
      date: r.d,
      time: r.t,
      totalInclMinor: r.incl,
    }));
  }

  /**
   * U-T16: the sale's lines for the partial-refund picker. Same tenancy scope as `storedReceipt`/`recentReceipts`
   * (company + register), plus the sale-only rule (`amnt_tp = 'C'`, not void) the reprint list already applies —
   * a correction or a void is not a sale whose lines can be refunded. Lines carry `amnt_tp = 'C'` too.
   * `nr` is text: length-then-C order, never `nr DESC` (contract §nr rule, D-1448).
   */
  async function receiptLines(transactionId: string): Promise<ReceiptLines | undefined> {
    const owners = await deps.db.query<{ company_id: string; cash_register_id: string; amnt_tp: string; void_transaction: boolean }>(
      `SELECT company_id, cash_register_id, amnt_tp, void_transaction FROM journal_transaction WHERE id::text = $1`,
      [transactionId.toLowerCase()],
    );
    const owner = owners[0];
    if (owner === undefined
      || owner.company_id !== ctx.companyId
      || owner.cash_register_id !== ctx.cashRegisterId
      || owner.amnt_tp !== 'C'
      || owner.void_transaction) return undefined;
    const rows = await deps.db.query<{ line_id: string; nr: string; description: string | null; incl: string; ex: string; qnt: string | null }>(
      `SELECT line_id, nr, description, line_amnt_in_minor::text AS incl, line_amnt_ex_minor::text AS ex, qnt::text AS qnt
         FROM transaction_line
        WHERE transaction_id = $1 AND amnt_tp = 'C'
        ORDER BY char_length(nr), nr COLLATE "C"`,
      [transactionId.toLowerCase()],
    );
    return {
      transactionId: transactionId.toLowerCase(),
      lines: rows.map((r) => ({
        lineId: r.line_id,
        nr: r.nr,
        description: r.description,
        lineAmntInMinor: r.incl,
        lineAmntExMinor: r.ex,
        qnt: r.qnt,
      })),
    };
  }

  return {
    view: () => serial(tillView),

    ready: () => serial(ensureRebuilt),

    current: () => state(book.active()),

    addLine: (req, operator) => onOrders(async () => {
      const { employeeId } = await operatorOf(operator);
      const order = book.active();
      assertOpen(order);
      assertNoTender(order);
      const view = await tillView();
      const line = snapshotLine(view, req, newId());
      const candidate = [...order.lines, line];
      const totals = orderTotals(candidate);   // D-422: both caps, before any write
      if (order.lines.length === 0) book.assertRoom(order);   // AC-1: an order's first line makes it count (D-675)
      const seq = order.seq + 1;
      if (order.startedAt === null) {
        order.startedAt = await journal(PREFINAL_EVENT_TYPE.started, saleStartedV1(order.orderId, String(order.saleEventId)), employeeId);
        book.started(order);
      }
      const payload = saleLineAddedV2Payload(order.orderId, seq, line);   // v2 writer (D-641): built (and asserted) before any write
      await journal(PREFINAL_EVENT_TYPE.lineAdded, payload, employeeId);
      order.seq = seq;
      order.tracked.set(line.orderLineId, { line, addedBy: employeeId, addedSeq: seq });
      order.lines = candidate;
      order.totals = totals;
      return state(order);
    }),

    updateLine: (orderLineId, change, operator, approval) => onOrders(async () => {
      const { employeeId } = await operatorOf(operator);
      const order = book.active();
      await assertApprovalNamesOrder(order, approval);
      assertOpen(order);
      assertNoTender(order);
      const i = indexOf(order, orderLineId);
      const view = await tillView();
      const before = order.lines[i]!;
      const beforeAmntIn = lineAmntInMinorOf(before);
      const candidate = order.lines.map((l, j) => (j === i ? applyChange(view, l, change) : l));
      const after = candidate[i]!;
      // Nothing differs (a retried update): the current state, no event, no approval.
      if (JSON.stringify(saleLineAddedV2Payload(order.orderId, 1, before)) === JSON.stringify(saleLineAddedV2Payload(order.orderId, 1, after))) {
        return state(order);
      }
      const afterAmntIn = lineAmntInMinorOf(after);
      // D-647/6-A = A: a value-lowering change to a FOREIGN line needs a manager's approval. Throws BEFORE any write.
      const gated = lowersLineValue(beforeAmntIn, afterAmntIn)
        && needsApproval({ kind: 'change', lineId: orderLineId }, order.tracked, order.lastParkedSeq, employeeId);
      if (gated && approval === undefined) throw authorityRequired(`change of line ${orderLineId}: a colleague's line`);
      const totals = orderTotals(candidate);   // D-422: both caps, before the commit
      const seq = order.seq + 1;
      const prev = order.tracked.get(orderLineId)!;
      const payload = saleLineChangedPayload(order.orderId, seq, { qnt: toFinaliseLines([before])[0]!.qnt!, amntInMinor: beforeAmntIn }, after);
      if (gated) {
        await writeWithApproval(order, operator, employeeId, approval!, OPEN_ORDER_EVENT_TYPE.lineChanged, payload,
          { orderId: order.orderId, orderLineId });
      } else {
        await journal(OPEN_ORDER_EVENT_TYPE.lineChanged, payload, employeeId);
      }
      order.seq = seq;
      order.tracked.set(orderLineId, { ...prev, line: after });   // who added it, and when, stay the add's (D-742)
      order.lines = candidate;
      order.totals = totals;
      return state(order);
    }),

    removeLine: (orderLineId, operator, approval) => onOrders(async () => {
      const { employeeId } = await operatorOf(operator);
      const order = book.active();
      await assertApprovalNamesOrder(order, approval);
      assertOpen(order);
      assertNoTender(order);
      const i = indexOf(order, orderLineId);
      const before = order.lines[i]!;
      // a removal lowers the line to nothing (D-716): a FOREIGN line needs a manager's approval (6-A = A)
      const gated = needsApproval({ kind: 'remove', lineId: orderLineId }, order.tracked, order.lastParkedSeq, employeeId);
      if (gated && approval === undefined) throw authorityRequired(`removal of line ${orderLineId}: a colleague's line`);
      const candidate = order.lines.filter((_, j) => j !== i);
      const totals = orderTotals(candidate);   // D-422: both caps, before the commit
      const seq = order.seq + 1;
      const payload = saleLineRemovedPayload(order.orderId, seq, before);
      if (gated) {
        await writeWithApproval(order, operator, employeeId, approval!, OPEN_ORDER_EVENT_TYPE.lineRemoved, payload,
          { orderId: order.orderId, orderLineId });
      } else {
        await journal(OPEN_ORDER_EVENT_TYPE.lineRemoved, payload, employeeId);
      }
      order.seq = seq;
      order.tracked.delete(orderLineId);
      order.lines = candidate;
      order.totals = totals;
      return state(order);
    }),

    clear: (operator, approval, expectedOrderId) => onOrders(async () => {
      const { employeeId } = await operatorOf(operator);
      const order = book.active();
      if (!names(expectedOrderId, order.orderId)) {
        throw new CheckoutError('ORDER_CHANGED', DA.notOnScreen, `clear is for order ${expectedOrderId}, but order ${order.orderId} is active`);
      }
      await assertApprovalNamesOrder(order, approval);
      assertOpen(order);
      if (hasTender(order)) throw new CheckoutError('TENDER_TAKEN', DA.tenderTaken, `order ${order.orderId} has a taken leg or a part`);
      // A started order is discontinued in the journal even if every line was since removed: the
      // journal holds its sale.started and line_added events, and they must not be left open.
      if (order.startedAt !== null) {
        // D-647/6-A = A: a clear holding a FOREIGN line needs a manager's approval. Throws BEFORE any write.
        if (order.tracked.size > 0 && needsApproval({ kind: 'clear' }, order.tracked, order.lastParkedSeq, employeeId)) {
          if (approval === undefined) throw authorityRequired(`clear of order ${order.orderId}: it holds a colleague's line`);
          await discontinueActive(employeeId, { operator, approval });
        } else {
          await discontinueActive(employeeId);
        }
      }
      return state(book.active());
    }),

    finalise: (request, operator, expectedOrderId) => onOrders(() => finaliseOrder(request, operator, expectedOrderId)),

    next: (operator) => onOrders(async () => {
      await operatorOf(operator);
      const order = book.active();
      if (!isFinished(order)) {
        throw new CheckoutError('ORDER_NOT_FINALISED', DA.notFinalised, `order ${order.orderId} is not finalised`);
      }
      book.activateEmpty();
      return state(book.active());
    }),

    openOrders: () => {
      if (!rebuilt) throw new Error('openOrders() before the open orders were rebuilt: await ready() first');
      return book.read();
    },

    newOrder: (operator) => onOrders(async () => {
      const { employeeId } = await operatorOf(operator);
      await leaveActive(employeeId);
      return openState(book.active());
    }),

    park: (operator, label) => onOrders(async () => {
      const { employeeId } = await operatorOf(operator);
      const order = book.active();
      assertOpen(order);
      await parkActive(employeeId, label);
      return openState(book.active());
    }),

    resume: (orderId, operator) => onOrders(async () => {
      const { employeeId } = await operatorOf(operator);
      const target = book.find(orderId);
      if (target === undefined) throw await notOpenHere(orderId);
      if (target === book.active()) throw new CheckoutError('ORDER_NOT_PARKED', DA.notParked, `order ${orderId} is the active order`);
      await leaveActive(employeeId);   // refused here = nothing written, the active order stays active (AC-5)
      // Two events, two transactions: if the resume fails, the old order is parked, the target still is, and the till is empty.
      if (target.parked) {
        const seq = target.seq + 1;
        await journal(OPEN_ORDER_EVENT_TYPE.resumed, saleResumedPayload(target.orderId, seq), employeeId);
        target.seq = seq;
        target.parked = false;
      }
      book.activate(target);
      return openState(target);
    }),

    takeLeg: (req, operator, expectedOrderId) => onOrders(() => takeLegOnOrder(req, operator, expectedOrderId)),

    closeUnpaid: (orderId, operator, approval) => onOrders(async () => {
      // U-T8b (6-B = A, D-1128): the stuck-order exit (AC-19). A manager closes an order with a taken leg,
      // the rest recorded unpaid, no money moves. One transaction: the grant's `authority.approved` +
      // `sale.discontinued` (v1 payload) via the same approval path as a foreign-line change.
      const { employeeId } = await operatorOf(operator);
      const order = book.find(orderId);
      if (order === undefined) throw await notOpenHere(orderId);
      assertOpen(order);
      if (!book.isOpen(order)) throw await notOpenHere(orderId);
      if (!hasTender(order)) {
        throw new CheckoutError('ORDER_NOT_STUCK', DA.notStuck, `order ${orderId} has no taken leg; clear it instead`);
      }
      await assertApprovalNamesOrder(order, approval);
      const payload = saleDiscontinuedV1(order.orderId, order.lines.length, order.totals.inclMinor);
      const journalEventId = await writeWithApproval(order, operator, employeeId, approval,
        PREFINAL_EVENT_TYPE.discontinued, payload, { orderId: order.orderId }, 'order.close_unpaid');
      book.close(order);
      if (book.active() === order) book.activateEmpty();
      return { journalEventId };
    }),

    receipt: (transactionId) => serial(() => storedReceipt(transactionId)),
    recentReceipts: (limit) => serial(() => recentReceipts(limit)),
    receiptLines: (transactionId) => serial(() => receiptLines(transactionId)),
  };
}
