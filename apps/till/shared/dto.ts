/**
 * Domain -> `TillApi` DTO mapping — item 4, U-K5b (moved here from U-K4a's in-browser fake so the
 * fake and the HTTP server share ONE mapping instead of two that could drift).
 *
 * Pure: it imports only U-K1/U-K2's pure modules, so the fake can still bundle it and the server can
 * run it. Money leaves as base-10 øre text; a tax rule leaves as its label only.
 */
import type { TillView } from '../../../src/catalogue/types';
import { CheckoutError } from '../../../src/checkout/errors';
import { parseTenderRequest, type TenderRequest } from '../../../src/checkout/payment';
import { toFinaliseLines } from '../../../src/checkout/pricing';
import type { OrderLine, OrderState, SaleResult } from '../../../src/checkout/types';
import type { OrderDto, OrderLineDto, SaleDto, TillViewDto } from './api';

/** JSON-safe view: bigints as base-10 text, and a tax rule reduced to its label. */
export function toViewDto(view: TillView): TillViewDto {
  return JSON.parse(JSON.stringify(view, (key, value: unknown) => {
    if (typeof value === 'bigint') return value.toString();
    if (key === 'taxRule') return { label: (value as { label: string }).label };
    return value;
  })) as TillViewDto;
}

export function toLineDto(line: OrderLine): OrderLineDto {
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

export function toSaleDto(sale: SaleResult): SaleDto {
  return {
    nr: String(sale.nr),
    transactionId: sale.transactionId,
    totalIncl: sale.totalInclMinor.toString(),
    cashRounding: sale.cashRoundingMinor === null ? null : sale.cashRoundingMinor.toString(),
    change: sale.changeMinor === null ? null : sale.changeMinor.toString(), // display only (D-403)
    receiptText: sale.receiptText,
    replayed: sale.replayed,
  };
}

export function toOrderDto(state: OrderState): OrderDto {
  return {
    orderId: state.orderId,
    status: state.status,
    lines: state.lines.map(toLineDto),
    totalIncl: state.totals.inclMinor.toString(),
    sale: state.sale === null ? null : toSaleDto(state.sale),
    ...(state.noticeDa === undefined ? {} : { noticeDa: state.noticeDa }),
  };
}

/** Base-10 øre text: no sign, no leading zero, no fraction, at most 15 digits. */
export const ORE = /^(0|[1-9][0-9]{0,14})$/;

/** TenderDto -> U-K2's strict parse: `given` (øre text) becomes `givenMinor`; any other key is refused there. */
export function toTenderRequest(t: unknown): TenderRequest {
  if (typeof t !== 'object' || t === null || Array.isArray(t)) {
    throw new CheckoutError('INVALID_TENDER', 'Betalingen kunne ikke gennemføres.', 'tender is not an object');
  }
  const { given, ...rest } = t as Record<string, unknown>;
  const req: Record<string, unknown> = { ...rest };
  if (given !== undefined) {
    if (typeof given !== 'string' || !ORE.test(given)) throw new CheckoutError('INVALID_TENDER', 'Betalingen kunne ikke gennemføres.', 'given is not øre text');
    req['givenMinor'] = BigInt(given);
  }
  return parseTenderRequest(req);
}
