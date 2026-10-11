/**
 * The checkout service — item 4. The contract is FROZEN (PLAN §3, U-K3a lands it whole); this file holds
 * U-K3a's half: the order session up to tender. `finalise`, `next` and `receipt` are U-K3b's and throw
 * `not implemented` until it fills them.
 *
 * - **One open order per register, in memory, server-side (D-411).** The UI holds no price it could
 *   submit; the price and tax rule are snapshotted at `addLine` (SPEC §3.2) and never re-read.
 * - **Ids at creation (D-412).** An order mints `orderId` and the sale's `eventId` and `transId` (UUID
 *   v7) when it is created; every finalise attempt for it will reuse them.
 * - **Journalling (SPEC D-406, PLAN D-415).** The first add of an order writes `sale.started`, every add
 *   writes `sale.line_added` (the full snapshot), and `clear` on a started order writes
 *   `sale.discontinued`. `updateLine` and `removeLine` write nothing. Each event is its own
 *   `db.transaction`, and memory changes only after the event is in.
 * - **Caps (D-422).** Every add or change is checked against BOTH caps (`ORDER_LINES_MAX`,
 *   `JOURNAL_LINES_MAX`) on the CANDIDATE order before anything is written or committed.
 * - **Serialised.** Every call runs through one promise chain per service, so a double tap cannot
 *   interleave: two concurrent adds give two ordered lines and one `sale.started`.
 * - **Tenancy.** The register (and the employee row, when one is named) must belong to `ctx.companyId`,
 *   and the till view must be that company's; otherwise `TENANT_MISMATCH` and nothing is written.
 *
 * The service exposes only the methods above; none reaches a post-sale path (D-107).
 */
import { getTillView } from '../catalogue/till-view';
import type { TillView } from '../catalogue/types';
import { asEventId, asTransId, type EventId, type EventType, type TransId } from '../contract/types';
import type { FinaliseDeps } from '../core/finalise';
import type { Db, DbDriver } from '../db/port';
import { append } from '../journal/repository';
import { CheckoutError } from './errors';
import {
  PREFINAL_EVENT_SCHEMA_VERSION,
  PREFINAL_EVENT_TYPE,
  saleDiscontinuedV1,
  saleLineAddedV1,
  saleStartedV1,
} from './events';
import { uuidv7 } from './ids';
import type { CashTender, ManualCardTender, PaymentPort, TenderRequest } from './payment';
import { applyChange, orderTotals, snapshotLine } from './pricing';
import type { AddLineRequest, LineChange, OrderLine, OrderState, OrderTotals, SaleResult } from './types';

export interface TillContext {
  readonly companyId: string;
  readonly locationId: string;
  readonly cashRegisterId: string;
  readonly empId: string;            // signed field 7; from process config (D-405), never from a UI
  readonly employeeId: string | null;// journal_event.employee_id; null until lane staff's parameter lands
}
export interface CheckoutDeps {
  readonly db: DbDriver;             // in-memory PGlite at the till
  readonly finalise: FinaliseDeps;   // allocator + signerFor(tx) + now   (src/core/finalise.ts:741)
  readonly clock: () => Date;        // occurredAt of every event and of the sale
  readonly payments: { readonly cash: PaymentPort<CashTender>; readonly 'card-manual': PaymentPort<ManualCardTender> };
  readonly newId?: () => string;     // default uuidv7
}
export type FinaliseOutcome =
  | { readonly status: 'finalised'; readonly order: OrderState }   // order.sale.replayed tells a replay apart
  | { readonly status: 'declined'; readonly reasonDa: string; readonly order: OrderState };

export interface CheckoutService {
  view(): Promise<TillView>;
  current(): OrderState;                                    // the register's one order
  addLine(req: AddLineRequest): Promise<OrderState>;        // sale.started (first line) + sale.line_added
  updateLine(orderLineId: string, change: LineChange): Promise<OrderState>; // not journalled (D-406)
  removeLine(orderLineId: string): Promise<OrderState>;     // not journalled (D-406)
  clear(): Promise<OrderState>;                             // sale.discontinued if sale.started was written; new order
  finalise(tender: TenderRequest): Promise<FinaliseOutcome>;
  next(): Promise<OrderState>;                              // leaves 'finalised' (D-a12); new empty order
  receipt(transactionId: string): Promise<string | undefined>; // stored bytes at RENDERER_VERSION, reprint
}

/** The order as the service holds it: the frozen `OrderState` plus the sale ids minted with it (D-412). */
interface Order {
  readonly orderId: string;
  readonly saleEventId: EventId;     // U-K3b passes these to finaliseSale on every attempt
  readonly saleTransId: TransId;
  lines: readonly OrderLine[];
  totals: OrderTotals;
  startedAt: Date | null;            // set once sale.started is in the journal
  sale: SaleResult | null;
}

const DA = {
  locked: 'Ordren er betalt. Start en ny ordre.',
  unknownLine: 'Linjen findes ikke (længere) på ordren.',
  tenant: 'Kassen er sat forkert op. Kontakt ejeren.',
} as const;

const ZERO: OrderTotals = { inclMinor: 0n, exMinor: 0n };

export function createCheckoutService(deps: CheckoutDeps, ctx: TillContext): CheckoutService {
  const newId = deps.newId ?? ((): string => uuidv7());
  const fresh = (): Order => {
    const saleId = newId();
    return {
      orderId: newId(), saleEventId: asEventId(saleId), saleTransId: asTransId(saleId),
      lines: [], totals: ZERO, startedAt: null, sale: null,
    };
  };
  let order = fresh();
  let tenancyChecked = false;

  let chain: Promise<unknown> = Promise.resolve();
  function serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  }

  const state = (o: Order): OrderState => ({
    orderId: o.orderId,
    status: o.sale === null ? 'open' : 'finalised',
    lines: o.lines,
    totals: o.totals,
    startedAt: o.startedAt,
    sale: o.sale,
  });

  function assertOpen(): void {
    if (order.sale !== null) throw new CheckoutError('ORDER_LOCKED', DA.locked, `order ${order.orderId} is finalised`);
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
    if (ctx.employeeId !== null) {
      const employees = await deps.db.query<{ company_id: string }>(
        'SELECT company_id FROM employee WHERE id::text = $1', [ctx.employeeId]);
      if (employees[0]?.company_id !== ctx.companyId) {
        throw new CheckoutError('TENANT_MISMATCH', DA.tenant, `employee ${ctx.employeeId} is not an employee of company ${ctx.companyId}`);
      }
    }
    tenancyChecked = true;
  }

  async function tillView(): Promise<TillView> {
    await assertTenancy();
    const view = await getTillView(deps.db, ctx.companyId);
    if (view.companyId !== ctx.companyId) {
      throw new CheckoutError('TENANT_MISMATCH', DA.tenant, `till view of company ${view.companyId}, till of ${ctx.companyId}`);
    }
    return view;
  }

  /** One event, its own transaction. Returns the instant it carries. */
  async function journal(eventType: EventType, payload: unknown): Promise<Date> {
    const occurredAt = deps.clock();
    await deps.db.transaction((tx: Db) => append(tx, {
      eventId: asEventId(newId()),
      companyId: ctx.companyId,
      locationId: ctx.locationId,
      cashRegisterId: ctx.cashRegisterId,
      employeeId: ctx.employeeId,
      eventType,
      occurredAt,
      payload,
      schemaVersion: PREFINAL_EVENT_SCHEMA_VERSION,
      saftEventType: eventType,
      saftPredefinedBasicId: null,
    }));
    return occurredAt;
  }

  function indexOf(orderLineId: string): number {
    const i = order.lines.findIndex((l) => l.orderLineId === orderLineId);
    if (i < 0) throw new CheckoutError('UNKNOWN_ORDER_LINE', DA.unknownLine, `order line ${orderLineId} is not on order ${order.orderId}`);
    return i;
  }

  const notImplemented = (method: string): Promise<never> =>
    Promise.reject(new Error(`CheckoutService.${method}: not implemented (U-K3b)`));

  return {
    view: () => serial(tillView),

    current: () => state(order),

    addLine: (req) => serial(async () => {
      assertOpen();
      const view = await tillView();
      const line = snapshotLine(view, req, newId());
      const candidate = [...order.lines, line];
      const totals = orderTotals(candidate);   // D-422: both caps, before any write
      const payload = saleLineAddedV1(order.orderId, line);   // built (and asserted) before any write
      if (order.startedAt === null) {
        order.startedAt = await journal(PREFINAL_EVENT_TYPE.started, saleStartedV1(order.orderId, String(order.saleEventId)));
      }
      await journal(PREFINAL_EVENT_TYPE.lineAdded, payload);
      order.lines = candidate;
      order.totals = totals;
      return state(order);
    }),

    updateLine: (orderLineId, change) => serial(async () => {
      assertOpen();
      const i = indexOf(orderLineId);
      const view = await tillView();
      const candidate = order.lines.map((l, j) => (j === i ? applyChange(view, l, change) : l));
      order.totals = orderTotals(candidate);   // D-422: both caps, before the commit
      order.lines = candidate;
      return state(order);
    }),

    removeLine: (orderLineId) => serial(async () => {
      assertOpen();
      const i = indexOf(orderLineId);
      const candidate = order.lines.filter((_, j) => j !== i);
      order.totals = orderTotals(candidate);   // D-422: both caps, before the commit
      order.lines = candidate;
      return state(order);
    }),

    clear: () => serial(async () => {
      assertOpen();
      // A started order is discontinued in the journal even if every line was since removed: the
      // journal holds its sale.started and line_added events, and they must not be left open.
      if (order.startedAt !== null) {
        await assertTenancy();
        await journal(PREFINAL_EVENT_TYPE.discontinued,
          saleDiscontinuedV1(order.orderId, order.lines.length, order.totals.inclMinor));
        order = fresh();
      }
      return state(order);
    }),

    finalise: () => notImplemented('finalise'),
    next: () => notImplemented('next'),
    receipt: () => notImplemented('receipt'),
  };
}
