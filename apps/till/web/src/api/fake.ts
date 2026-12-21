// The in-browser fake of TillApi (PLAN §3, U-K4a). It runs U-K1's REAL pricing (snapshotLine,
// applyChange, toFinaliseLines, orderTotals), so every price and refusal is the one the service will
// produce. It holds one open order in memory, writes nothing anywhere, and makes no network call.
//
// Tender runs U-K2's real payment ports; the sale itself is faked (no journal, no signature) and its
// receipt is a plain rendering (receipt.ts). Locked after finalise until `next` (D-a12).
import type { TillView } from '../../../../../src/catalogue/types';
import { CheckoutError } from '../../../../../src/checkout/errors';
import { uuidv7 } from '../../../../../src/checkout/ids';
import { cashPort, manualCardPort, type TenderLeg, type TenderResult } from '../../../../../src/checkout/payment';
import { applyChange, orderTotals, snapshotLine, toFinaliseLines } from '../../../../../src/checkout/pricing';
import type { EventId } from '../../../../../src/contract/types';
import type { OrderLine } from '../../../../../src/checkout/types';
import type {
  ApiErrorDto, DrawerCloseRequestDto, DrawerCloseResponseDto, DrawerCountRequestDto, DrawerCountResponseDto,
  DrawerOpenRequestDto, DrawerOpenResponseDto, DrawerStateDto, FinaliseDto, OrderDto, ReportGeneratedResponseDto,
  SaleDto, StoredReportDto, TenderDto, TillApi,
} from '../../../shared/api';
import type { OpenOrdersApi, OpenOrderSummaryDto, OpenOrderDto, TakeLegDto, LegOutcomeDto, OpenOrdersDto } from '../../../shared/open-orders-api';
import { toLineDto, toTenderRequest, toViewDto } from '../../../shared/dto';
import { COPY } from '../copy';
import { SEED_SELLER } from './fixture';
import { renderFakeReceipt } from './receipt';

const GENERIC: ApiErrorDto = { code: 'INTERNAL', messageDa: COPY.genericError };

/** A refusal with exactly the wire shape (the fake never journals anything, so it has no server to copy from). */
class FakeRefusal extends Error {
  constructor(readonly code: string, readonly messageDa: string) {
    super(code);
    this.name = 'FakeRefusal';
  }
}

/** CheckoutError, or U-K2's PaymentError (same shape until U-K3a merges them): code + Danish text only. */
function toApiError(err: unknown): ApiErrorDto {
  if (err instanceof Error && 'code' in err && 'messageDa' in err && typeof err.code === 'string' && typeof err.messageDa === 'string') {
    return { code: err.code, messageDa: err.messageDa };
  }
  return GENERIC; // never a stack or a developer detail
}

export interface FakeOptions {
  latencyMs?: number;
  seller?: { name: string; cvr: string };
  now?: () => Date;
  /** U-A7c: the signed-in employee's empId for the fake receipt's Ekspedient row (the real receipt prints empId, render.ts:1326). */
  empId?: string;
  /** U-T10a: the signed-in operator's display name, recorded as parkedByName on parked orders (the fake has no employee master). */
  operatorName?: string;
  /** U-D12 test seam: a wedged register — every drawer read/write refuses DRAWER_STATE_INCONSISTENT (the support message, D-827). */
  drawerWedged?: boolean;
}

export function createFakeTillApi(view: TillView, opts: FakeOptions = {}): TillApi {
  let orderId = uuidv7(); // clear() keeps the order; the service decides its own clear semantics (U-K3a)
  let lines: OrderLine[] = [];
  let sale: SaleDto | null = null; // set = finalised = locked (D-a12)
  let lastNr = 0;
  // U-T10a: parked orders state
  const operatorName = opts.operatorName ?? 'Prøve Ekspedient';
  const parkedOrders = new Map<string, {
    orderId: string;
    lines: OrderLine[];
    startedAt: string;
    label: string;
    parkedByName: string;
  }>();
  let finalising: Promise<FinaliseDto> | null = null;
  // U-D12: the in-browser drawer/day-end model. No network, nothing journalled; the refusals are the
  // SPEC §5.1 Danish texts (COPY.deErr) under the same wire codes the server sends.
  const wedged = opts.drawerWedged ?? false;
  let drawerOpen = false;
  let floatMinor: bigint | null = null;
  let cashSinceOpen = 0n; // cash legs banked since the open
  let cashAtCount = 0n; // cashSinceOpen at the last accepted count (a later cash sale makes it stale, D-768)
  let countRes: DrawerCountResponseDto | null = null;
  let countAttempts = 0;
  let xCount = 0;
  let zCount = 0;
  const reports = new Map<string, StoredReportDto>();
  const status = () => (sale ? 'finalised' : 'open') as OrderDto['status'];

  const wedgedRefusal = (): never => {
    throw new FakeRefusal('DRAWER_STATE_INCONSISTENT', COPY.deErr.drawerState);
  };
  const notCash = (): never => {
    throw new FakeRefusal('NOT_A_CASH_AMOUNT', COPY.deErr.notCash);
  };
  /** A stored X/Z shaped like the wire payload (the subset the report screens read). */
  const reportPayload = (kind: 'x' | 'z', n: number): Record<string, unknown> => {
    const total = orderTotals(lines).inclMinor.toString();
    const tenderType = kind === 'x' ? 'CASH' : 'CASH';
    return {
      schemaVersion: 1, contentVersion: 1, provisional: true,
      cashRegisterId: 'FAKE', periodZNumber: n,
      fromNrExclusive: null, throughNr: lastNr > 0 ? String(lastNr) : null,
      firstNr: lastNr > 0 ? '1' : null, lastNr: lastNr > 0 ? String(lastNr) : null,
      transDates: [(opts.now ?? (() => new Date()))().toISOString().slice(0, 10)],
      totals: [{ currency: 'DKK', sales: { count: lastNr, amountMinor: total }, returns: { count: 0, amountMinor: '0', byKind: [] }, net: { count: lastNr, amountMinor: total }, journalTransactionCount: lastNr }],
      tenders: [{ paymentType: tenderType, currency: 'DKK', sales: { count: lastNr, amountMinor: total }, returns: { count: 0, amountMinor: '0' }, net: { count: lastNr, amountMinor: total } }],
      vatRates: [{ currency: 'DKK', rateBasisPoints: '2500', vatCode: '1', sales: { exclMinor: '0', vatMinor: '0' }, returns: { exclMinor: '0', vatMinor: '0' }, net: { exclMinor: '0', vatMinor: '0' } }],
      training: [], voided: [],
      vatReconciliation: [{ currency: 'DKK', diffExclMinor: '0', diffInclMinor: '0' }],
      sellers: [{ empId: opts.empId ?? 'fake-employee', currency: 'DKK', count: lastNr, netInclMinor: total }],
      empPayments: [], artGroups: [],
      openingFloatMinor: floatMinor === null ? null : floatMinor.toString(),
      drawerSessions: [], openCashBoxCount: drawerOpen ? 1 : 0,
      grandTotals: [{ currency: 'DKK', salesInclMinor: total, returnsInclMinor: '0', netInclMinor: total }],
      grandTotalCheck: [{ currency: 'DKK', ok: true, journal: { salesInclMinor: total, returnsInclMinor: '0', netInclMinor: total }, carried: { salesInclMinor: '0', returnsInclMinor: '0', netInclMinor: '0' } }],
      zeroByAbsence: { receiptProformaCount: 0, receiptProformaAmountMinor: '0', discountCount: 0, discountAmountMinor: '0', receiptDeliveryCount: 0, receiptDeliveryAmountMinor: '0' },
      openOrders: !sale && lines.length > 0 ? { count: 1, openValueMinor: total, takenLegsMinor: '0' } : { count: 0, openValueMinor: '0', takenLegsMinor: '0' },
      cashOutsideSessionsMinor: '0',
      ...(kind === 'x' ? { xNumber: n, drawerSessionId: null } : { zNumber: n }),
    };
  };

  const orderDto = (): OrderDto => ({
    orderId,
    status: status(),
    lines: lines.map(toLineDto),
    totalIncl: orderTotals(lines).inclMinor.toString(),
    sale,
  });

  /** Runs a mutation on a copy; the order changes only if pricing accepted the whole result. */
  async function call<T>(fn: () => T | Promise<T>): Promise<T> {
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
    try {
      return await fn();
    } catch (err) {
      throw toApiError(err);
    }
  }

  const unlocked = (): void => {
    if (sale) throw new CheckoutError('ORDER_LOCKED', 'Salget er afsluttet og kan ikke ændres.', 'order is finalised'); // (till)
  };

  /** U-T9: the order the caller's screen shows must be the open one, as on the server. */
  const shown = (id: string): void => {
    if (id !== orderId) throw new CheckoutError('ORDER_CHANGED', 'Ordren på skærmen er ikke længere den, der er åben på kassen. Se ordren igennem, og prøv igen.', 'another order is active'); // (till)
  };

  const commit = (next: OrderLine[]): OrderDto => {
    unlocked();
    orderTotals(next); // TOO_MANY_LINES and every line check, before anything is kept
    lines = next;
    return orderDto();
  };

  const find = (orderLineId: string): OrderLine => {
    const line = lines.find((l) => l.orderLineId === orderLineId);
    if (!line) throw new CheckoutError('UNKNOWN_ORDER_LINE', 'Linjen findes ikke længere i ordren.', `no line ${orderLineId}`); // (till)
    return line;
  };

  async function finaliseOnce(tender: TenderDto): Promise<FinaliseDto> {
    if (lines.length === 0) throw new CheckoutError('EMPTY_ORDER', 'Ordren er tom.', 'no lines'); // (till)
    const request = toTenderRequest(tender);
    const due = orderTotals(lines).inclMinor;
    const context = { dueInclMinor: due, currency: 'DKK' as const, saleEventId: uuidv7() as EventId };
    const result: TenderResult = request.method === 'cash' ? await cashPort().tender(request, context) : await manualCardPort().tender(request, context);
    if (result.status === 'declined') return { status: 'declined', reasonDa: result.reasonDa, order: orderDto() };
    const nr = String(++lastNr);
    const rounding = result.legs.find((l: TenderLeg) => l.paymentType === 'CASH_ROUNDING');
    // U-D12: a cash sale while the drawer is open moves the expected figure (the next count sees it).
    if (drawerOpen && request.method === 'cash') {
      const cashLeg = result.legs.find((l: TenderLeg) => l.paymentType === 'CASH');
      if (cashLeg) cashSinceOpen += cashLeg.amountMinor;
    }
    sale = {
      nr,
      transactionId: uuidv7(),
      totalIncl: due.toString(),
      cashRounding: rounding ? rounding.amountMinor.toString() : null,
      change: result.changeMinor === null ? null : result.changeMinor.toString(), // display only (D-403)
      receiptText: renderFakeReceipt({ seller: opts.seller ?? SEED_SELLER, nr, at: (opts.now ?? (() => new Date()))(), lines: toFinaliseLines(lines), legs: result.legs, clerk: opts.empId }),
      replayed: false,
    };
    return { status: 'finalised', order: orderDto() };
  }

  return {
    view: () => call(() => toViewDto(view)),
    order: () => call(orderDto),
    addLine: (req) => call(() => commit([...lines, snapshotLine(view, req, uuidv7())])),
    updateLine: (id, change) =>
      call(() => {
        const updated = applyChange(view, find(id), change);
        return commit(lines.map((l) => (l.orderLineId === id ? updated : l)));
      }),
    removeLine: (id) =>
      call(() => {
        find(id);
        return commit(lines.filter((l) => l.orderLineId !== id));
      }),
    clear: (id) =>
      call(() => {
        shown(id);
        unlocked();
        lines = [];
        return orderDto();
      }),
    // AC-7: a finalised order returns its stored outcome (replayed); a concurrent call shares the first.
    finalise: (id, tender) => {
      if (id !== orderId) return call(() => { shown(id); throw new Error('unreachable'); });
      if (sale) return call(() => ({ status: 'finalised' as const, order: { ...orderDto(), sale: { ...sale!, replayed: true } } }));
      finalising ??= call(() => finaliseOnce(tender)).finally(() => (finalising = null));
      return finalising;
    },
    next: () =>
      call(() => {
        if (!sale) throw new CheckoutError('ORDER_NOT_FINALISED', 'Afslut salget, før du starter en ny ordre.', 'order is open'); // (till)
        sale = null;
        lines = [];
        orderId = uuidv7();
        return orderDto();
      }),
    // ── U-D12: the day-end calls (in-browser model, no network, nothing journalled) ─────────────
    drawerState: () =>
      call((): DrawerStateDto => {
        if (wedged) wedgedRefusal();
        return { open: drawerOpen }; // { open } only (AC-Z.54 / D-755)
      }),
    openDrawer: (req: DrawerOpenRequestDto) =>
      call((): DrawerOpenResponseDto => {
        if (wedged) wedgedRefusal();
        if (drawerOpen) throw new FakeRefusal('DRAWER_ALREADY_OPEN', COPY.deErr.drawerOpen);
        const f = BigInt(req.floatMinor);
        if (f < 0n || f % 50n !== 0n) notCash();
        drawerOpen = true;
        floatMinor = f;
        cashSinceOpen = 0n;
        cashAtCount = 0n;
        countRes = null;
        countAttempts = 0;
        return { eventId: uuidv7() };
      }),
    submitCount: (req: DrawerCountRequestDto) =>
      call((): DrawerCountResponseDto => {
        if (wedged) wedgedRefusal();
        if (!drawerOpen) throw new FakeRefusal('DRAWER_NOT_OPEN', COPY.deErr.drawerNotOpen);
        const c = BigInt(req.countedMinor);
        if (c < 0n || c % 50n !== 0n) notCash();
        if (countAttempts >= 20) throw new FakeRefusal('COUNT_ATTEMPTS_EXHAUSTED', COPY.deErr.countExhausted);
        const expected = (floatMinor ?? 0n) + cashSinceOpen;
        countAttempts += 1;
        cashAtCount = cashSinceOpen;
        countRes = { expectedMinor: expected.toString(), varianceMinor: (c - expected).toString(), attempt: countAttempts };
        return countRes; // the ONLY pre-confirm response with figures (7-A condition 3, D-769)
      }),
    confirmClose: (req: DrawerCloseRequestDto) =>
      call((): DrawerCloseResponseDto => {
        if (wedged) wedgedRefusal();
        if (!drawerOpen) throw new FakeRefusal('DRAWER_NOT_OPEN', COPY.deErr.drawerNotOpen);
        if (countRes === null) throw new FakeRefusal('COUNT_REQUIRED', COPY.deErr.countRequired);
        if (cashSinceOpen !== cashAtCount) throw new FakeRefusal('COUNT_STALE', COPY.deErr.countStale);
        const variance = BigInt(countRes.varianceMinor);
        const reason = req.reasonCode ?? null;
        if (reason !== null && !(reason in COPY.deReasons)) throw new FakeRefusal('INVALID_INPUT', COPY.deErr.invalidInput);
        if (variance !== 0n && reason === null) throw new FakeRefusal('REASON_REQUIRED', COPY.deErr.reasonRequired);
        if (variance === 0n && reason !== null) throw new FakeRefusal('REASON_NOT_APPLICABLE', COPY.deErr.reasonNotApplicable);
        const r: DrawerCloseResponseDto = {
          eventId: uuidv7(), expectedMinor: countRes.expectedMinor,
          countedMinor: (BigInt(countRes.expectedMinor) + variance).toString(),
          varianceMinor: countRes.varianceMinor, reasonCode: reason,
        };
        drawerOpen = false;
        floatMinor = null;
        countRes = null;
        return r;
      }),
    generateX: () =>
      call((): ReportGeneratedResponseDto => {
        if (wedged) wedgedRefusal();
        const eventId = uuidv7();
        xCount += 1;
        reports.set(eventId, { eventId, eventType: 'report.x_generated', payload: reportPayload('x', xCount) });
        return { eventId };
      }),
    generateZ: () =>
      call((): ReportGeneratedResponseDto => {
        if (wedged) wedgedRefusal();
        if (drawerOpen) throw new FakeRefusal('DRAWER_OPEN', COPY.deErr.countFirst); // err.countFirst
        if (!sale && lines.length > 0) throw new FakeRefusal('ACTIVE_ORDER', COPY.deErr.activeOrder); // err.activeOrder (AC-Z.46-V2)
        const eventId = uuidv7();
        zCount += 1;
        reports.set(eventId, { eventId, eventType: 'report.z_generated', payload: reportPayload('z', zCount) });
        return { eventId };
      }),
    report: (eventId: string) =>
      call((): StoredReportDto => {
        const r = reports.get(eventId);
        if (r === undefined) throw new FakeRefusal('NOT_FOUND', 'Rapporten blev ikke fundet.'); // (till) fake-only text
        return r;
      }),
    // U-T10a: OpenOrdersApi implementation
    openOrders: (): Promise<OpenOrdersDto> =>
      call(() => {
        const activeOrder: OpenOrderSummaryDto | null = lines.length > 0 ? {
          orderId,
          label: null,
          parked: false,
          active: true,
          lineCount: lines.length,
          openTotalIncl: orderTotals(lines).inclMinor.toString(),
          takenIncl: '0',
          startedAt: new Date().toISOString(),
          parkedByName: null,
        } : null;

        const parked: OpenOrderSummaryDto[] = Array.from(parkedOrders.values()).map((po) => ({
          orderId: po.orderId,
          label: po.label,
          parked: true,
          active: false,
          lineCount: po.lines.length,
          openTotalIncl: orderTotals(po.lines).inclMinor.toString(),
          takenIncl: '0',
          startedAt: po.startedAt,
          parkedByName: po.parkedByName,
        }));

        const allOrders = activeOrder ? [activeOrder, ...parked] : parked;
        const totalIncl = allOrders.reduce((sum, o) => sum + BigInt(o.openTotalIncl), 0n);

        return {
          count: allOrders.length,
          openTotalIncl: totalIncl.toString(),
          takenIncl: '0',
          latestStartedOrderId: activeOrder?.orderId ?? null,
          orders: allOrders,
        };
      }),
    newOrder: (): Promise<OpenOrderDto> =>
      call(() => {
        // If there's an active order with lines, park it first (A-6)
        if (lines.length > 0) {
          const currentStartedAt = new Date().toISOString();
          const currentLines = [...lines];
          const currentOrderId = orderId;
          
          // Find the next available label
          let nextLabel = '1';
          while (Array.from(parkedOrders.values()).some(p => p.label === nextLabel)) {
            nextLabel = (parseInt(nextLabel) + 1).toString();
          }
          
          // Store the current order as parked
          parkedOrders.set(currentOrderId, {
            orderId: currentOrderId,
            lines: currentLines,
            startedAt: currentStartedAt,
            label: nextLabel,
            parkedByName: operatorName,
          });
        }
        
        // Start a new active order
        orderId = uuidv7();
        lines = [];
        sale = null;
        
        return {
          orderId,
          status: 'open',
          lines: [],
          totalIncl: '0',
          sale: null,
          label: null,
          parked: false,
          legs: [],
          parts: [],
          paid: [],
          remainingIncl: '0',
        };
      }),
    park: (l?: string): Promise<OpenOrderDto> =>
      call(() => {
        if (lines.length === 0) {
          return {
            orderId,
            status: 'open',
            lines: [],
            totalIncl: '0',
            sale: null,
            label: null,
            parked: false,
            legs: [],
            parts: [],
            paid: [],
            remainingIncl: '0',
          };
        }
        const label = l || '1';
        const currentStartedAt = new Date().toISOString();
        const currentLines = [...lines];
        
        // Store the current order as parked
        parkedOrders.set(orderId, {
          orderId,
          lines: currentLines,
          startedAt: currentStartedAt,
          label,
          parkedByName: operatorName,
        });
        
        const parked: OpenOrderDto = {
          orderId,
          status: 'open',
          lines: currentLines.map(toLineDto),
          totalIncl: orderTotals(currentLines).inclMinor.toString(),
          sale: null,
          label,
          parked: true,
          legs: [],
          parts: [],
          paid: [],
          remainingIncl: orderTotals(currentLines).inclMinor.toString(),
        };
        
        // Start a new active order
        orderId = uuidv7();
        lines = [];
        sale = null;
        
        return parked;
      }),
    resume: (id: string): Promise<OpenOrderDto> =>
      call(() => {
        const parked = parkedOrders.get(id);
        if (!parked) {
          return {
            orderId: id,
            status: 'open',
            lines: [],
            totalIncl: '0',
            sale: null,
            label: null,
            parked: false,
            legs: [],
            parts: [],
            paid: [],
            remainingIncl: '0',
          };
        }
        
        // Remove from parked and make it active
        parkedOrders.delete(id);
        orderId = parked.orderId;
        lines = [...parked.lines];
        sale = null;
        
        return {
          orderId: parked.orderId,
          status: 'open',
          lines: parked.lines.map(toLineDto),
          totalIncl: orderTotals(parked.lines).inclMinor.toString(),
          sale: null,
          label: parked.label,
          parked: false,
          legs: [],
          parts: [],
          paid: [],
          remainingIncl: orderTotals(parked.lines).inclMinor.toString(),
        };
      }),
    takeLeg: (_req: TakeLegDto): Promise<LegOutcomeDto> =>
      call(() => { throw new FakeRefusal('NOT_IMPLEMENTED', 'takeLeg not implemented in fake'); }),
  } as TillApi & OpenOrdersApi;
}
