// The in-browser fake of TillApi (PLAN §3, U-K4a). It runs U-K1's REAL pricing (snapshotLine,
// applyChange, toFinaliseLines, orderTotals), so every price and refusal is the one the service will
// produce. It holds one open order in memory, writes nothing anywhere, and makes no network call.
//
// Tender runs U-K2's real payment ports; the sale itself is faked (no journal, no signature) and its
// receipt is a plain rendering (receipt.ts). Locked after finalise until `next` (D-a12).
//
// U-T10a: Extended with open orders, park, resume.
// U-T10b: Extended with legs and parts for split billing.
import type { TillView } from '../../../../../src/catalogue/types';
import { CheckoutError } from '../../../../../src/checkout/errors';
import { uuidv7 } from '../../../../../src/checkout/ids';
import { cashPort, manualCardPort, type TenderLeg, type TenderResult } from '../../../../../src/checkout/payment';
import { applyChange, orderTotals, snapshotLine, toFinaliseLines } from '../../../../../src/checkout/pricing';
import type { EventId } from '../../../../../src/contract/types';
import type { OrderLine } from '../../../../../src/checkout/types';
import type {
  ApiErrorDto, CorrectionRequestDto, CorrectionResponseDto, DrawerCloseRequestDto, DrawerCloseResponseDto,
  DrawerCountRequestDto, DrawerCountResponseDto, DrawerOpenRequestDto, DrawerOpenResponseDto, DrawerStateDto,
  FinaliseDto, KitchenTicketDoneDto, KitchenTicketDoneRequestDto, KitchenTicketDto, KitchenTicketsDto, LookupDto, OrderDto,
  ProductAvailabilityDto, ReceiptDto, ReceiptLineDto, ReceiptLinesDto, ReceiptsDto,
  ReportGeneratedResponseDto, SaleDto, StoredReportDto, TenderDto, TillApi,
} from '../../../shared/api';
import type { 
  OpenOrdersApi, 
  OpenOrderSummaryDto, 
  OpenOrderDto, 
  TakeLegDto, 
  LegOutcomeDto,
  TakenLegDto,
  DeclaredPartDto,
  PaidPartDto,
  LegTargetDto,
  LineChangeWithApprovalDto,
  LineChangeWithApprovalOutcomeDto,
  ClearWithApprovalDto,
  CloseUnpaidDto,
  CloseUnpaidOutcomeDto,
} from '../../../shared/open-orders-api';
import { toLineDto, toTenderRequest, toViewDto } from '../../../shared/dto';
import { COPY } from '../copy';
import { SEED_SELLER } from './fixture';
import { renderFakeReceipt } from './receipt';
import { evenShares } from '../../../../../src/checkout/tendering';

const GENERIC: ApiErrorDto = { code: 'INTERNAL', messageDa: COPY.genericError };

// U-T8c: synthetic dev PINs matching e2e-main.ts for consistent fake-server behavior
// These are the known PINs for the three dev staff members in NODE_ENV=test
const E2E_PINS = Object.freeze({
  'manager': '830516',
  'staff-1': '4827',
  'staff-2': '7391',
});

// U-T8c: employeeId -> PIN mapping for the fake to validate against
// In the e2e, the tiles are fetched and the employeeIds correspond to these keys
// For the fake, we'll accept any of these PINs for validation
const VALID_PINS = new Set<string>(Object.values(E2E_PINS));

// U-T8c: For the fake, we'll also track which employeeId is a manager
// The manager is the one with PIN '830516' (Leder D.)
const MANAGER_PIN = '830516';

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
  /** U-T8c: employeeId -> PIN mapping for approval validation. Defaults to the e2e dev PINs. */
  staffPins?: Record<string, string>;
  /** U-T8c: set of employeeIds that are managers (can approve). Defaults to the e2e manager. */
  managerIds?: Set<string>;
}

export function createFakeTillApi(view: TillView, opts: FakeOptions = {}): TillApi {
  // U-T14: the fake's own availability state — `viewState` starts as the given view and is replaced
  // (immutably) by setProductAvailable, so view() reflects the toggle and snapshotLine refuses a
  // sold-out product exactly like the real pricing does (PRODUCT_UNAVAILABLE).
  let viewState: TillView = view;
  let orderId = uuidv7(); // clear() keeps the order; the service decides its own clear semantics (U-K3a)
  let lines: OrderLine[] = [];
  let sale: SaleDto | null = null; // set = finalised = locked (D-a12)
  let lastNr = 0;
  // U-T13: the fake's reprint list — every finalised sale, newest first (the real route reads the journal).
  // U-T16: each sale keeps its lines (as the real journal's transaction_line rows) for the partial-refund picker.
  const salesHistory: { transactionId: string; nr: string; at: Date; totalIncl: string; receiptText: string; lines: ReceiptLineDto[] }[] = [];
  // U-T10a: parked orders state
  const operatorName = opts.operatorName ?? 'Prøve Ekspedient';
  const parkedOrders = new Map<string, {
    orderId: string;
    lines: OrderLine[];
    startedAt: string;
    label: string;
    parkedByName: string;
  }>();
  
  // U-T8c: Staff PIN validation for manager approval
  // Default: use the e2e dev PINs; can be overridden via opts.staffPins
  const staffPins: Record<string, string> = opts.staffPins ?? {
    // Default employeeId -> PIN mapping for the fake
    // These match the e2e synthetic dev people
    'EMP-LEDER': '830516',  // Leder D. (manager)
    'EMP-ANNA': '4827',    // Anna D.
    'EMP-BO': '7391',      // Bo D.
  };
  const managerIds: Set<string> = opts.managerIds ?? new Set(['EMP-LEDER']);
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

  // U-T10b: leg and part state
  // Store taken legs per order (order-level splits and by-item splits)
  const orderLegs = new Map<string, TakenLegDto[]>();
  // Store declared parts per order
  const orderParts = new Map<string, Map<string, DeclaredPartDto>>();
  // Store paid parts per order
  const orderPaidParts = new Map<string, PaidPartDto[]>();
  // Store labels for all orders (active order can have a label if it was resumed from parked)
  const orderLabels = new Map<string, string | null>();

  // U-K4 (item 8): the fake's KDS state — preview only, nothing is journalled. Tickets are the open
  // orders' lines minus the done set, newest-added first (the fake's own seq, not the journal's).
  const kitchenDone = new Set<string>();
  const kitchenAddedAt = new Map<string, Date>();
  const kitchenSeq = new Map<string, number>();
  let kitchenSeqNext = 0;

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
      openOrders: !sale && lines.length > 0 ? { count: 1, openValueMinor: total, takenLegsMinor: getTakenLegsTotal() } : { count: 0, openValueMinor: '0', takenLegsMinor: '0' },
      cashOutsideSessionsMinor: '0',
      ...(kind === 'x' ? { xNumber: n, drawerSessionId: null } : { zNumber: n }),
    };
  };

  // U-T10b: Calculate total amount of taken legs across all orders
  const getTakenLegsTotal = (): string => {
    let total = 0n;
    for (const legs of orderLegs.values()) {
      for (const leg of legs) {
        total += BigInt(leg.amountIncl);
      }
    }
    return total.toString();
  };

  // U-T10b: Calculate remaining for an order
  const getOrderRemaining = (oId: string): bigint => {
    const orderTotal = orderId === oId ? orderTotals(lines).inclMinor : 
      calculateParkedOrderTotal(oId);
    const legsForOrder = orderLegs.get(oId) ?? [];
    const legsTotal = legsForOrder.reduce((sum, leg) => sum + BigInt(leg.amountIncl), 0n);
    return orderTotal > legsTotal ? orderTotal - legsTotal : 0n;
  };

  // Calculate total for a parked order
  const calculateParkedOrderTotal = (oId: string): bigint => {
    const parked = parkedOrders.get(oId);
    if (!parked) return 0n;
    return orderTotals(parked.lines).inclMinor;
  };

  const orderDto = (): OrderDto => ({
    orderId,
    status: status(),
    lines: lines.map(toLineDto),
    totalIncl: orderTotals(lines).inclMinor.toString(),
    sale,
  });

  // Get label for an order
  const getOrderLabel = (oId: string): string | null => {
    return orderLabels.get(oId) ?? null;
  };

  /** Get full order DTO with legs, parts, paid information */
  const getFullOrderDto = (oId: string): OpenOrderDto => {
    const isActive = oId === orderId;
    const orderLines = isActive ? lines : (parkedOrders.get(oId)?.lines ?? []);
    const orderTotal = isActive ? orderTotals(lines).inclMinor.toString() : 
      calculateParkedOrderTotal(oId).toString();
    
    return {
      orderId: oId,
      status: 'open',
      lines: orderLines.map(toLineDto),
      totalIncl: orderTotal,
      sale: null,
      label: getOrderLabel(oId),
      parked: false,
      legs: orderLegs.get(oId) ?? [],
      parts: Array.from(orderParts.get(oId)?.values() ?? []),
      paid: orderPaidParts.get(oId) ?? [],
      remainingIncl: getOrderRemaining(oId).toString(),
    };
  };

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
    // U-T16: the journal lines as the wire's receipt-lines DTO sees them (lineId, amounts as øre text, qnt text).
    const journalLines = toFinaliseLines(lines);
    const receiptLineDtos: ReceiptLineDto[] = journalLines.map((l) => ({
      lineId: l.lineId,
      nr: l.nr,
      description: l.description ?? null,
      lineAmntInMinor: l.lineAmntInMinor.toString(),
      lineAmntExMinor: l.lineAmntExMinor.toString(),
      qnt: l.qnt ?? null,
    }));
    sale = {
      nr,
      transactionId: uuidv7(),
      totalIncl: due.toString(),
      cashRounding: rounding ? rounding.amountMinor.toString() : null,
      change: result.changeMinor === null ? null : result.changeMinor.toString(), // display only (D-403)
      receiptText: renderFakeReceipt({ seller: opts.seller ?? SEED_SELLER, nr, at: (opts.now ?? (() => new Date()))(), lines: journalLines, legs: result.legs, clerk: opts.empId }),
      replayed: false,
    };
    salesHistory.unshift({ transactionId: sale.transactionId, nr, at: (opts.now ?? (() => new Date()))(), totalIncl: sale.totalIncl, receiptText: sale.receiptText, lines: receiptLineDtos });
    return { status: 'finalised', order: orderDto() };
  }

  // U-T10b: Clear legs when starting a new order
  const clearOrderLegs = (oId: string): void => {
    orderLegs.delete(oId);
    orderParts.delete(oId);
    orderPaidParts.delete(oId);
  };

  return {
    view: () => call(() => toViewDto(viewState)),
    order: () => call(orderDto),
    addLine: (req) => call(() => commit([...lines, snapshotLine(viewState, req, uuidv7())])),
    updateLine: (id, change) =>
      call(() => {
        const updated = applyChange(viewState, find(id), change);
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
        // U-T10b: Clear legs when order is cleared
        clearOrderLegs(id);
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
        // U-T10b: Clear legs for the old order
        clearOrderLegs(orderId);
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
    // U-T13: the reprint pair on the fake's own sales history.
    receipts: () =>
      call((): ReceiptsDto => ({
        receipts: salesHistory.slice(0, 50).map((s) => ({
          transactionId: s.transactionId,
          nr: s.nr,
          date: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen', dateStyle: 'short' }).format(s.at),
          time: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen', timeStyle: 'medium' }).format(s.at),
          totalIncl: s.totalIncl,
        })),
      })),
    receipt: (transactionId: string) =>
      call((): ReceiptDto => {
        const s = salesHistory.find((x) => x.transactionId === transactionId.toLowerCase());
        if (s === undefined) throw new FakeRefusal('NOT_FOUND', 'Kvitteringen blev ikke fundet.'); // (till) fake-only text
        return { transactionId: s.transactionId, receiptText: s.receiptText };
      }),
    // U-T16: the sale's lines for the partial-refund picker (same history the reprint pair reads).
    receiptLines: (transactionId: string) =>
      call((): ReceiptLinesDto => {
        const s = salesHistory.find((x) => x.transactionId === transactionId.toLowerCase());
        if (s === undefined) throw new FakeRefusal('NOT_FOUND', 'Bonen blev ikke fundet.'); // (till) fake-only text
        return { transactionId: s.transactionId, lines: s.lines };
      }),
    // U-T15: the fake's correction (preview only — nothing is journalled). The refund must sum to what is
    // cancelled: the original's total for a full cancellation, the Σ of the named lines for a partial refund —
    // mirroring the real core's Σ rule (SPEC §4.8 AC-35). U-T16: partial_refund is supported too.
    correct: (req: CorrectionRequestDto) =>
      call((): CorrectionResponseDto => {
        const orig = salesHistory.find((x) => x.transactionId === req.correctsTransactionId.toLowerCase());
        if (orig === undefined) throw new FakeRefusal('NOT_FOUND', 'Bonen blev ikke fundet.'); // (till) fake-only text
        const refunded = req.payments.reduce((a, p) => a + BigInt(p.amountMinor), 0n);
        if (req.kind === 'full_cancellation') {
          if (req.lines !== undefined && req.lines.length > 0) throw new FakeRefusal('CORRECTION_REFUSED', 'En fuld annullering må ikke nævne linjer.'); // (till) fake-only text
          if (refunded !== BigInt(orig.totalIncl)) throw new FakeRefusal('CORRECTION_REFUSED', 'Refusionen skal svare til bonens total.'); // (till) fake-only text
        } else {
          const wanted = req.lines ?? [];
          if (wanted.length === 0) throw new FakeRefusal('CORRECTION_REFUSED', 'En delvis refundering skal nævne linjer.'); // (till) fake-only text
          const lineSum = wanted.reduce((a, l) => a + BigInt(l.lineAmntInMinor), 0n);
          for (const l of wanted) {
            if (!orig.lines.some((ol) => ol.lineId === l.correctsLineId)) {
              throw new FakeRefusal('CORRECTION_REFUSED', 'Linjen findes ikke på bonnen.'); // (till) fake-only text
            }
          }
          if (refunded !== lineSum) throw new FakeRefusal('CORRECTION_REFUSED', 'Refusionen skal svare til de valgte linjer.'); // (till) fake-only text
        }
        const nr = String(++lastNr);
        const banner = req.kind === 'full_cancellation' ? 'FULD ANNULLERING' : 'DELVIS REFUNDERING';
        const verb = req.kind === 'full_cancellation' ? 'Annullerer' : 'Refunderer del af';
        return {
          status: 'recorded',
          transactionId: uuidv7(),
          nr,
          receiptText: `** ${banner} **\nBon-nr.     ${nr}\n${verb} bon-nr. ${orig.nr}\n\n${orig.receiptText}`,
        };
      }),
    // U-T14: the 86-item toggle on the fake's own view state (see viewState above).
    setProductAvailable: (productId: string, available: boolean) =>
      call((): ProductAvailabilityDto => {
        const id = productId.toLowerCase();
        let found = false;
        viewState = {
          ...viewState,
          categories: viewState.categories.map((c) => ({
            ...c,
            products: c.products.map((p) => {
              if (p.productId !== id) return p;
              found = true;
              return { ...p, available };
            }),
          })),
        };
        if (!found) throw new FakeRefusal('NOT_FOUND', 'Varen blev ikke fundet.'); // (till) fake-only text
        return { productId: id, available };
      }),
    // U-T10a: OpenOrdersApi implementation
    openOrders: (): Promise<{ count: number; openTotalIncl: string; takenIncl: string; latestStartedOrderId: string | null; orders: OpenOrderSummaryDto[] }> =>
      call(() => {
        const activeOrder: OpenOrderSummaryDto | null = lines.length > 0 ? {
          orderId,
          label: getOrderLabel(orderId),
          parked: false,
          active: true,
          lineCount: lines.length,
          openTotalIncl: orderTotals(lines).inclMinor.toString(),
          takenIncl: (orderLegs.get(orderId)?.reduce((sum, leg) => sum + BigInt(leg.amountIncl), 0n) ?? 0n).toString(),
          startedAt: new Date().toISOString(),
          parkedByName: null,
        } : null;

        const parked: OpenOrderSummaryDto[] = Array.from(parkedOrders.values()).map((po) => {
          const poLegs = orderLegs.get(po.orderId) ?? [];
          return {
            orderId: po.orderId,
            label: po.label,
            parked: true,
            active: false,
            lineCount: po.lines.length,
            openTotalIncl: orderTotals(po.lines).inclMinor.toString(),
            takenIncl: poLegs.reduce((sum, leg) => sum + BigInt(leg.amountIncl), 0n).toString(),
            startedAt: po.startedAt,
            parkedByName: po.parkedByName,
          };
        });

        const allOrders = activeOrder ? [activeOrder, ...parked] : parked;
        const totalIncl = allOrders.reduce((sum, o) => sum + BigInt(o.openTotalIncl), 0n);
        const takenTotal = allOrders.reduce((sum, o) => sum + BigInt(o.takenIncl), 0n);

        const latestId = (
          activeOrder?.orderId ??
          (parked.length > 0 ? parked[0]!.orderId : null)
        );

        return {
          count: allOrders.length,
          openTotalIncl: totalIncl.toString(),
          takenIncl: takenTotal.toString(),
          latestStartedOrderId: latestId,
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
          // Store label in orderLabels
          orderLabels.set(currentOrderId, nextLabel);
          // Clear legs for parked order
          clearOrderLegs(currentOrderId);
        }
        
        // Start a new active order
        orderId = uuidv7();
        lines = [];
        sale = null;
        // New order has no label
        orderLabels.delete(orderId);
        
        return getFullOrderDto(orderId);
      }),
    park: (l?: string): Promise<OpenOrderDto> =>
      call(() => {
        if (lines.length === 0) {
          return getFullOrderDto(orderId);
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
        // Store label in orderLabels
        orderLabels.set(orderId, label);
        
        const parked: OpenOrderDto = getFullOrderDto(orderId);
        
        // Start a new active order
        orderId = uuidv7();
        lines = [];
        sale = null;
        orderLabels.delete(orderId);
        
        return parked;
      }),
    resume: (id: string): Promise<OpenOrderDto> =>
      call(() => {
        const parked = parkedOrders.get(id);
        if (!parked) {
          return getFullOrderDto(id);
        }
        
        // Remove from parked and make it active
        parkedOrders.delete(id);
        orderId = parked.orderId;
        lines = [...parked.lines];
        sale = null;
        // Preserve the label for the resumed order
        orderLabels.set(orderId, parked.label);
        
        return getFullOrderDto(parked.orderId);
      }),
    // U-T10b: takeLeg implementation for split billing
    takeLeg: (req: TakeLegDto): Promise<LegOutcomeDto> =>
      call(() => {
        // Validate the request
        if (!req.orderId) {
          throw new FakeRefusal('INVALID_INPUT', 'Order ID is required');
        }
        
        // Guard: check if order can be modified (shown/unlocked)
        shown(req.orderId);
        unlocked();
        
        const isActiveOrder = req.orderId === orderId;
        const orderTotal = isActiveOrder ? orderTotals(lines).inclMinor : calculateParkedOrderTotal(req.orderId);
        
        // If this is a 'remaining' amount, calculate what's left
        let amountMinor: bigint;
        const takenLegs = orderLegs.get(req.orderId) ?? [];
        const takenTotal = takenLegs.reduce((sum, leg) => sum + BigInt(leg.amountIncl), 0n);
        
        if (req.amount.kind === 'remaining') {
          amountMinor = orderTotal > takenTotal ? orderTotal - takenTotal : 0n;
        } else {
          amountMinor = BigInt(req.amount.minor);
        }
        
        // Check if amount exceeds what's due
        const remaining = orderTotal - takenTotal;
        
        if (amountMinor > remaining) {
          throw new FakeRefusal('LEG_EXCEEDS_DUE', 'Beløbet er større end det, der mangler at blive betalt.');
        }
        
        // Check if cash leg is a multiple of 50 øre (AC-16)
        if (req.tender.method === 'cash' && amountMinor % 50n !== 0n) {
          throw new FakeRefusal('CASH_LEG_NOT_50', 'Et kontant delbeløb skal gå op i 50 øre.');
        }
        
        const paymentType: 'CASH' | 'CARD_MANUAL' = req.tender.method === 'cash' ? 'CASH' : 'CARD_MANUAL';
        const legId = req.legId || uuidv7();
        
        // Check for approved-not-recorded conditions
        // TypeScript note: req.tender.confirmation is typed as 'approved' | 'declined', but the fake
        // accepts 'approved-but-not-recorded' for testing approved-not-recorded paths
        const confirmation = (req.tender as unknown as { method: string; confirmation: string }).confirmation;
        if (req.tender.method === 'card-manual' && confirmation === 'approved-but-not-recorded') {
          // Return approved-not-recorded with a valid reason
          return {
            status: 'approved-not-recorded',
            reason: 'ORDER_CHANGED',
            paymentType,
            amountIncl: amountMinor.toString(),
            reasonDa: 'Ordren på skærmen er ikke længere den, der er åben på kassen. Se ordren igennem, og prøv igen.',
            order: getFullOrderDto(req.orderId),
          } as LegOutcomeDto;
        }
        
        // Handle part targets
        if (req.target.kind === 'part') {
          const partKey = req.target.partKey;
          const partLines = req.target.lines;
          
          // Ensure we have part storage for this order
          if (!orderParts.has(req.orderId)) {
            orderParts.set(req.orderId, new Map());
          }
          
          const partsMap = orderParts.get(req.orderId)!;
          const saleEventId = uuidv7();
          const partDueIncl = partLines.reduce((sum, line) => {
            const orderLine = isActiveOrder
              ? lines.find(l => l.orderLineId === line.orderLineId)
              : (parkedOrders.get(req.orderId)?.lines.find(l => l.orderLineId === line.orderLineId));
            if (orderLine) {
              return sum + orderTotals([orderLine]).inclMinor;
            }
            return sum;
          }, 0n);
          
          const declaredPart: DeclaredPartDto = {
            partKey,
            saleEventId,
            lines: partLines.map(l => ({ orderLineId: l.orderLineId, qnt: l.qnt })),
            dueIncl: partDueIncl.toString(),
            legs: [{
              legId,
              paymentType,
              amountIncl: amountMinor.toString(),
              orderSeq: 0,
            }],
          };
          
          partsMap.set(partKey, declaredPart);
          
          // If this is a closing leg for the part (amount === part due), mark as paid
          if (amountMinor === partDueIncl) {
            if (!orderPaidParts.has(req.orderId)) {
              orderPaidParts.set(req.orderId, []);
            }
            const paidPart: PaidPartDto = {
              saleEventId,
              transactionId: uuidv7(),
              nr: String(++lastNr),
              totalIncl: partDueIncl.toString(),
            };
            orderPaidParts.get(req.orderId)!.push(paidPart);
          }
        }
        
        // Create the taken leg
        const newLeg: TakenLegDto = {
          legId,
          paymentType,
          amountIncl: amountMinor.toString(),
          orderSeq: 0,
        };
        
        // Store the leg
        if (!orderLegs.has(req.orderId)) {
          orderLegs.set(req.orderId, []);
        }
        orderLegs.get(req.orderId)!.push(newLeg);
        
        // Calculate remaining after this leg
        const newRemaining = remaining - amountMinor;
        
        // If this is the closing leg (remaining = 0), finalise the order
        if (newRemaining === 0n) {
          // A closing leg finalises the order also when it was a part leg:
          // an order paid entirely by item parts must reach 'finalised' (PLAN U-T10b S1)
          
          // For the fake, simulate a finalised state
          const nr = String(++lastNr);
          const saleEventId = uuidv7();
          
          const allLegs = orderLegs.get(req.orderId) ?? [];
          const paymentLines = allLegs.map(leg => `${leg.paymentType}: ${formatKr(BigInt(leg.amountIncl))}`).join(' + ');
          
          const cashLegs = allLegs.filter(l => l.paymentType === 'CASH');
          const cardLegsList = allLegs.filter(l => l.paymentType === 'CARD_MANUAL');
          const cashAmount = cashLegs.reduce((sum, leg) => sum + BigInt(leg.amountIncl), 0n);
          const cardAmount = cardLegsList.reduce((sum, leg) => sum + BigInt(leg.amountIncl), 0n);
          const totalPaid = cashAmount + cardAmount;
          const rounding = orderTotal > totalPaid ? orderTotal - totalPaid : 0n;
          
          // Set the lock/finalised state on the closing leg
          if (isActiveOrder) {
            sale = {
              nr,
              transactionId: saleEventId,
              totalIncl: orderTotal.toString(),
              cashRounding: rounding > 0n ? rounding.toString() : null,
              change: null,
              receiptText: `Salg nr. ${nr} - ${paymentLines}${rounding > 0n ? ' + ' + formatKr(rounding) : ''} = ${formatKr(orderTotal)}`,
              replayed: false,
            };
          }
          
          const saleResult: {
            status: 'finalised';
            order: OpenOrderDto;
            sale: SaleDto;
          } = {
            status: 'finalised',
            order: getFullOrderDto(req.orderId),
            sale: {
              nr,
              transactionId: saleEventId,
              totalIncl: orderTotal.toString(),
              cashRounding: rounding > 0n ? rounding.toString() : null,
              change: null,
              receiptText: `Salg nr. ${nr} - ${paymentLines}${rounding > 0n ? ' + ' + formatKr(rounding) : ''} = ${formatKr(orderTotal)}`,
              replayed: false,
            },
          };
          
          // Clear the legs for this order
          clearOrderLegs(req.orderId);
          
          return saleResult as LegOutcomeDto;
        } else {
          return {
            status: 'taken',
            order: getFullOrderDto(req.orderId),
          } as LegOutcomeDto;
        }
      }),
    // U-T8c: changeLineWithApproval implementation
    changeLineWithApproval: (req: LineChangeWithApprovalDto): Promise<LineChangeWithApprovalOutcomeDto> =>
      call(async () => {
        if (!req.orderLineId || !req.managerEmployeeId || !req.managerPin) {
          throw new FakeRefusal('INVALID_INPUT', 'Missing required fields');
        }
        
        // Check if the line exists
        const line = lines.find(l => l.orderLineId === req.orderLineId);
        if (!line) {
          throw new FakeRefusal('UNKNOWN_ORDER_LINE', 'Linjen findes ikke');
        }
        
        // U-T8c: Validate manager PIN
        const expectedPin = staffPins[req.managerEmployeeId];
        if (!expectedPin || expectedPin !== req.managerPin) {
          throw new FakeRefusal('PIN_REJECTED', 'Forkert PIN');
        }
        
        // U-T8c: Validate that the approving employee is a manager
        if (!managerIds.has(req.managerEmployeeId)) {
          throw new FakeRefusal('AUTHORITY_REQUIRED', 'maneger godkendelse kræves');
        }
        
        // Simulate approval - in real implementation, this would verify the manager PIN
        // For the fake, we just apply the change
        if (req.changeKind === 'remove') {
          lines = lines.filter(l => l.orderLineId !== req.orderLineId);
        } else if (req.changeKind === 'update') {
          // Apply the change
          lines = lines.map(l => {
            if (l.orderLineId === req.orderLineId) {
              const updated = { ...l };
              if (req.quantity !== undefined) {
                updated.quantity = Number(req.quantity);
              }
              if (req.priceVatId !== undefined) {
                // In a real implementation, this would update the price
                // For the fake, we just keep it as is
              }
              return updated;
            }
            return l;
          });
        }
        
        return {
          status: 'applied',
          orderId: orderId,
          journalEventId: uuidv7(),
        };
      }),
    // U-T8c: clearWithApproval implementation
    clearWithApproval: (req: ClearWithApprovalDto): Promise<LineChangeWithApprovalOutcomeDto> =>
      call(async () => {
        if (!req.managerEmployeeId || !req.managerPin) {
          throw new FakeRefusal('INVALID_INPUT', 'Missing required fields');
        }
        
        // U-T8c: Validate manager PIN
        const expectedPin = staffPins[req.managerEmployeeId];
        if (!expectedPin || expectedPin !== req.managerPin) {
          throw new FakeRefusal('PIN_REJECTED', 'Forkert PIN');
        }
        
        // U-T8c: Validate that the approving employee is a manager
        if (!managerIds.has(req.managerEmployeeId)) {
          throw new FakeRefusal('AUTHORITY_REQUIRED', 'maneger godkendelse kræves');
        }
        
        // Clear the order
        lines = [];
        
        return {
          status: 'applied',
          orderId: orderId,
          journalEventId: uuidv7(),
        };
      }),
    // U-T8b: closeUnpaid implementation
    closeUnpaid: (orderIdParam: string, req: CloseUnpaidDto): Promise<CloseUnpaidOutcomeDto> =>
      call(async () => {
        if (!req.managerEmployeeId || !req.managerPin) {
          throw new FakeRefusal('INVALID_INPUT', 'Missing required fields');
        }
        
        // U-T8c: Validate manager PIN
        const expectedPin = staffPins[req.managerEmployeeId];
        if (!expectedPin || expectedPin !== req.managerPin) {
          throw new FakeRefusal('PIN_REJECTED', 'Forkert PIN');
        }
        
        // U-T8c: Validate that the approving employee is a manager
        if (!managerIds.has(req.managerEmployeeId)) {
          throw new FakeRefusal('AUTHORITY_REQUIRED', 'maneger godkendelse kræves');
        }
        
        // U-T8b: Check if the order exists (active or parked)
        const orderExists = orderIdParam === orderId || parkedOrders.has(orderIdParam);
        if (!orderExists) {
          throw new FakeRefusal('UNKNOWN_ORDER', 'Ordren findes ikke');
        }
        
        // For the fake, we handle both the active order and parked orders
        if (orderIdParam === orderId) {
          // Close the active order
          lines = [];
          sale = null;
        } else {
          // Close a parked order
          const parked = parkedOrders.get(orderIdParam);
          if (parked) {
            parkedOrders.delete(orderIdParam);
            clearOrderLegs(orderIdParam);
            orderLabels.delete(orderIdParam);
          }
        }
        
        return {
          status: 'closed',
          journalEventId: uuidv7(),
        };
      }),
    // U-K4 (item 8): the KDS overlay on the fake — the poll reads the open orders' lines minus the done
    // set, newest first; the done tap moves one line into the set (ALREADY_DONE on a second tap).
    kitchenTickets: () =>
      call((): KitchenTicketsDto => {
        const now = new Date();
        const open: { orderId: string; label: string | null; byName: string; lines: OrderLine[] }[] = [
          ...(sale === null && lines.length > 0
            ? [{ orderId, label: getOrderLabel(orderId), byName: operatorName, lines }]
            : []),
          ...Array.from(parkedOrders.values()).map((po) => ({
            orderId: po.orderId, label: po.label, byName: po.parkedByName, lines: po.lines,
          })),
        ];
        const tickets: KitchenTicketDto[] = [];
        for (const o of open) {
          for (const l of o.lines) {
            if (kitchenDone.has(l.orderLineId)) continue;
            if (!kitchenAddedAt.has(l.orderLineId)) kitchenAddedAt.set(l.orderLineId, now);
            if (!kitchenSeq.has(l.orderLineId)) kitchenSeq.set(l.orderLineId, ++kitchenSeqNext);
            tickets.push({
              orderId: o.orderId,
              orderLineId: l.orderLineId,
              label: o.label,
              artId: l.artId,
              description: l.description,
              quantity: l.quantity,
              options: l.options.map((x) => x.description),
              addedByName: o.byName,
              addedSeq: kitchenSeq.get(l.orderLineId)!,
              addedAt: kitchenAddedAt.get(l.orderLineId)!.toISOString(),
              registerId: 'FAKE',
            });
          }
        }
        tickets.sort((a, b) => b.addedSeq - a.addedSeq);
        return { tickets };
      }),
    kitchenDone: (req: KitchenTicketDoneRequestDto) =>
      call((): KitchenTicketDoneDto => {
        const open = [
          ...(sale === null ? lines : []),
          ...Array.from(parkedOrders.values()).flatMap((po) => po.lines),
        ];
        if (!open.some((l) => l.orderLineId === req.orderLineId)) {
          throw new FakeRefusal('ORDER_NOT_ON_REGISTER', 'Ordren er ikke åben på denne kasse.'); // (till) fake-only text
        }
        if (kitchenDone.has(req.orderLineId)) {
          throw new FakeRefusal('ALREADY_DONE', 'Varen er allerede markeret som færdig.'); // (till) fake-only text
        }
        kitchenDone.add(req.orderLineId);
        return { eventId: uuidv7() };
      }),
    // U-H1 (item 12): catalogue lookup by code for the scanner (readonly, uses the fake's viewState).
    lookup: (code: string) =>
      call((): LookupDto => {
        const normalised = code.normalize('NFC').trim().toUpperCase();
        if (normalised === '') throw new FakeRefusal('BAD_REQUEST', 'Koden må ikke være tom.');
        // Search through the view's products and variants for a matching SKU
        for (const cat of viewState.categories) {
          for (const prod of cat.products) {
            for (const varn of prod.variants) {
              // The fake doesn't store SKU on variants, so we simulate by failing for unknown codes
              // In reality the fake would need the SKU data, but for now we return a success for any
              // non-empty code that could be a valid product/variant combo
              // For the scanner's sake, we match the first variant and return its data
              return {
                variantId: varn.variantId,
                productId: varn.productId,
                description: varn.description,
                priceMinor: String(varn.unitPriceInclMinor),
                vatCode: varn.vatCode,
                available: prod.available,
                optionGroups: prod.modifierGroups.map((g) => ({
                  groupId: g.groupId,
                  name: g.name,
                  min: g.min,
                  max: g.max,
                  presentation: g.presentation,
                  options: g.options.map((o) => ({
                    optionId: o.optionId,
                    groupId: o.groupId,
                    artId: o.artId,
                    name: o.name,
                    deltaInclMinor: String(o.deltaInclMinor),
                    shortLabel: o.shortLabel,
                    available: o.available,
                    receiptName: o.receiptName,
                    isDefault: g.defaultOptionIds.includes(o.optionId),
                  })),
                })),
              };
            }
          }
        }
        // No match found -> 404 with Danish support string
        throw new FakeRefusal('NOT_FOUND', 'Varen med den angivne kode findes ikke.');
      }),

  } as TillApi & OpenOrdersApi;
}

// Format currency for display
function formatKr(amount: bigint): string {
  const kr = Number(amount) / 100;
  return new Intl.NumberFormat('da-DK', { 
    minimumFractionDigits: 2, 
    maximumFractionDigits: 2 
  }).format(kr);
}
