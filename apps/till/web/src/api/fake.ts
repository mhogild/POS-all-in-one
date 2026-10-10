// The in-browser fake of TillApi (PLAN §3, U-K4a). It runs U-K1's REAL pricing (snapshotLine,
// applyChange, toFinaliseLines, orderTotals), so every price and refusal is the one the service will
// produce. It holds one open order in memory, writes nothing anywhere, and makes no network call.
//
// Tender and finalisation are U-K4b: `finalise` and `next` reject until then.
import type { TillView } from '../../../../../src/catalogue/types';
import { CheckoutError } from '../../../../../src/checkout/errors';
import { uuidv7 } from '../../../../../src/checkout/ids';
import { applyChange, orderTotals, snapshotLine, toFinaliseLines } from '../../../../../src/checkout/pricing';
import type { OrderLine } from '../../../../../src/checkout/types';
import type { ApiErrorDto, OrderDto, OrderLineDto, TillApi, TillViewDto } from '../../../shared/api';
import { COPY } from '../copy';

/** JSON-safe view: bigints as base-10 text, and a tax rule reduced to its label. */
export function toViewDto(view: TillView): TillViewDto {
  return JSON.parse(JSON.stringify(view, (key, value: unknown) => {
    if (typeof value === 'bigint') return value.toString();
    if (key === 'taxRule') return { label: (value as { label: string }).label };
    return value;
  })) as TillViewDto;
}

function toLineDto(line: OrderLine): OrderLineDto {
  // One order line = its variant journal line plus one per option (D-160), priced exactly as at
  // finalisation. lineTotalIncl is the whole order line, so Σ lineTotalIncl = the order total.
  const [main, ...opts] = toFinaliseLines([line]);
  const total = [main, ...opts].reduce((sum, l) => sum + (l?.lineAmntInMinor ?? 0n), 0n);
  return {
    orderLineId: line.orderLineId,
    productId: line.productId,
    variantId: line.variantId,
    optionIds: line.options.map((o) => o.optionId),
    quantity: line.quantity,
    description: line.description,
    unitPriceIncl: line.unitPriceInclMinor.toString(),
    lineTotalIncl: total.toString(),
    options: line.options.map((o, i) => ({
      optionId: o.optionId,
      description: o.description,
      lineTotalIncl: (opts[i]?.lineAmntInMinor ?? 0n).toString(),
    })),
  };
}

const GENERIC: ApiErrorDto = { code: 'INTERNAL', messageDa: COPY.genericError };

function toApiError(err: unknown): ApiErrorDto {
  if (err instanceof CheckoutError) return { code: err.code, messageDa: err.messageDa };
  return GENERIC; // never a stack or a developer detail
}

export function createFakeTillApi(view: TillView, opts: { latencyMs?: number } = {}): TillApi {
  const orderId = uuidv7(); // clear() keeps the order; the service decides its own clear semantics (U-K3a)
  let lines: OrderLine[] = [];
  const status = 'open' as const;

  const orderDto = (): OrderDto => ({
    orderId,
    status,
    lines: lines.map(toLineDto),
    totalIncl: orderTotals(lines).inclMinor.toString(),
    sale: null,
  });

  /** Runs a mutation on a copy; the order changes only if pricing accepted the whole result. */
  async function call<T>(fn: () => T): Promise<T> {
    if (opts.latencyMs) await new Promise((r) => setTimeout(r, opts.latencyMs));
    try {
      return fn();
    } catch (err) {
      throw toApiError(err);
    }
  }

  const commit = (next: OrderLine[]): OrderDto => {
    orderTotals(next); // TOO_MANY_LINES and every line check, before anything is kept
    lines = next;
    return orderDto();
  };

  const find = (orderLineId: string): OrderLine => {
    const line = lines.find((l) => l.orderLineId === orderLineId);
    if (!line) throw new CheckoutError('UNKNOWN_ORDER_LINE', 'Linjen findes ikke længere i ordren.', `no line ${orderLineId}`); // (till)
    return line;
  };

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
        lines = [];
        return orderDto();
      }),
    finalise: () => Promise.reject<never>({ code: 'NOT_IMPLEMENTED', messageDa: GENERIC.messageDa }),
    next: () => Promise.reject<never>({ code: 'NOT_IMPLEMENTED', messageDa: GENERIC.messageDa }),
  };
}
