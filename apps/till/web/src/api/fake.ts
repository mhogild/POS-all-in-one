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
import type { ApiErrorDto, FinaliseDto, OrderDto, SaleDto, TenderDto, TillApi } from '../../../shared/api';
import { toLineDto, toTenderRequest, toViewDto } from '../../../shared/dto';
import { COPY } from '../copy';
import { SEED_SELLER } from './fixture';
import { renderFakeReceipt } from './receipt';

const GENERIC: ApiErrorDto = { code: 'INTERNAL', messageDa: COPY.genericError };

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
}

export function createFakeTillApi(view: TillView, opts: FakeOptions = {}): TillApi {
  let orderId = uuidv7(); // clear() keeps the order; the service decides its own clear semantics (U-K3a)
  let lines: OrderLine[] = [];
  let sale: SaleDto | null = null; // set = finalised = locked (D-a12)
  let lastNr = 0;
  let finalising: Promise<FinaliseDto> | null = null;
  const status = () => (sale ? 'finalised' : 'open') as OrderDto['status'];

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
    clear: () =>
      call(() => {
        unlocked();
        lines = [];
        return orderDto();
      }),
    // AC-7: a finalised order returns its stored outcome (replayed); a concurrent call shares the first.
    finalise: (tender) => {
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
  };
}
