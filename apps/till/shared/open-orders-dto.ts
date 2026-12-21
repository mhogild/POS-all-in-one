/**
 * Open orders and payment legs: domain -> DTO, and the strict parsers of their request bodies (item 6, U-T9).
 * Pure, like `dto.ts`. A refused value is never echoed: it may be card data (D-404).
 */
import { CheckoutError } from '../../../src/checkout/errors';
import type { DeclaredPart, LegOutcome, LegTarget, OpenOrdersRead, OpenOrderState, TakeLegRequest, TakenLeg } from '../../../src/checkout/orders';
import type { TenderRequest } from '../../../src/checkout/payment';
import { ORE, toOrderDto, toSaleDto, toTenderRequest } from './dto';
import type { DeclaredPartDto, LegOutcomeDto, OpenOrderDto, OpenOrdersDto, TakenLegDto } from './open-orders-api';

const toLegDto = (l: TakenLeg): TakenLegDto =>
  ({ legId: l.legId, paymentType: l.paymentType, amountIncl: l.amountMinor.toString(), orderSeq: l.orderSeq });

// Helper parsers for U-T8c/U-T8b
function parseQuantity(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || !QNT.test(v)) throw invalid('quantity is not whole units');
  return v;
}
function parsePriceVatId(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length === 0) throw invalid('priceVatId is not valid');
  return v;
}
function parseManagerPin(v: unknown): string {
  if (typeof v !== 'string' || !/^[0-9]{4,6}$/.test(v)) throw invalid('managerPin is not a valid PIN');
  return v;
}

const toPartDto = (p: DeclaredPart): DeclaredPartDto => ({
  partKey: p.partKey,
  saleEventId: String(p.saleEventId),
  lines: p.lines.map((l) => ({ orderLineId: l.orderLineId, qnt: `${l.quantity}.000000` })),
  dueIncl: p.dueInclMinor.toString(),
  legs: p.legs.map(toLegDto),
});

export function toOpenOrderDto(o: OpenOrderState): OpenOrderDto {
  return {
    ...toOrderDto(o),
    label: o.label,
    parked: o.parked,
    legs: o.legs.map(toLegDto),
    parts: o.parts.map(toPartDto),
    paid: o.paidParts.map((p) => ({
      saleEventId: String(p.saleEventId), transactionId: p.transactionId, nr: String(p.nr), totalIncl: p.totalInclMinor.toString(),
    })),
    remainingIncl: o.remainingMinor.toString(),
  };
}

/** `nameOf` turns the parker's employee id into the name on their tile; no id leaves. */
export function toOpenOrdersDto(read: OpenOrdersRead, nameOf: (employeeId: string) => string | null): OpenOrdersDto {
  return {
    count: read.count,
    openTotalIncl: read.openValueMinor.toString(),
    takenIncl: read.takenLegsMinor.toString(),
    latestStartedOrderId: read.latestStartedOrderId,
    orders: read.orders.map((o) => ({
      orderId: o.orderId, label: o.label, parked: o.parked, active: o.active, lineCount: o.lineCount,
      openTotalIncl: o.openValueMinor.toString(), takenIncl: o.takenLegsMinor.toString(),
      startedAt: o.startedAt.toISOString(),
      parkedByName: o.parkedBy === null ? null : nameOf(o.parkedBy),
    })),
  };
}

export function toLegOutcomeDto(out: LegOutcome): LegOutcomeDto {
  const order = toOpenOrderDto(out.order);
  switch (out.status) {
    case 'taken': return { status: 'taken', order };
    case 'finalised': return { status: 'finalised', order, sale: toSaleDto(out.sale) };
    case 'declined': return { status: 'declined', reasonDa: out.reasonDa, order };
    case 'approved-not-recorded':
      return { status: out.status, reason: out.reason, paymentType: out.paymentType, amountIncl: out.amountMinor.toString(), reasonDa: out.reasonDa, order };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const QNT = /^([1-9][0-9]{0,2})\.000000$/;
const PART_LINES_MAX = 64;

const invalid = (detail: string): CheckoutError => new CheckoutError('INVALID_TENDER', 'Betalingen kunne ikke gennemføres.', detail);

/** Exactly `keys`, every one present. */
function exact(v: unknown, keys: readonly string[], what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw invalid(`${what} is not an object`);
  const o = v as Record<string, unknown>;
  if (Object.keys(o).length !== keys.length || keys.some((k) => !Object.hasOwn(o, k))) throw invalid(`${what} has a missing or an unknown key`);
  return o;
}
function uuid(v: unknown, what: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw invalid(`${what} is not a lower-case uuid`);
  return v;
}

/** `POST /api/order/finalise`: exactly `{ orderId, tender }`. */
export function parseFinalise(body: unknown): { readonly orderId: string; readonly tender: TenderRequest } {
  const o = exact(body, ['orderId', 'tender'], 'the finalise body');
  return { orderId: uuid(o['orderId'], 'orderId'), tender: toTenderRequest(o['tender']) };
}

function parseTarget(v: unknown): LegTarget {
  if ((v as { kind?: unknown } | null)?.kind === 'order') {
    exact(v, ['kind'], 'the leg target');
    return { kind: 'order' };
  }
  const o = exact(v, ['kind', 'partKey', 'lines'], 'the leg target');
  if (o['kind'] !== 'part') throw invalid('unknown leg target');
  const lines = o['lines'];
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > PART_LINES_MAX) throw invalid('the part lines are not a short list');
  return {
    kind: 'part',
    partKey: uuid(o['partKey'], 'partKey'),
    lines: lines.map((l: unknown) => {
      const line = exact(l, ['orderLineId', 'qnt'], 'a part line');
      const qnt = typeof line['qnt'] === 'string' ? QNT.exec(line['qnt']) : null;
      if (qnt === null) throw invalid('a part quantity is not whole units');
      return { orderLineId: uuid(line['orderLineId'], 'orderLineId'), quantity: Number(qnt[1]) };
    }),
  };
}

function parseAmount(v: unknown): TakeLegRequest['amount'] {
  if ((v as { kind?: unknown } | null)?.kind === 'remaining') {
    exact(v, ['kind'], 'the leg amount');
    return { kind: 'remaining' };
  }
  const o = exact(v, ['kind', 'minor'], 'the leg amount');
  if (o['kind'] !== 'amount' || typeof o['minor'] !== 'string' || !ORE.test(o['minor'])) throw invalid('the leg amount is not øre text');
  return { kind: 'amount', minor: BigInt(o['minor']) };
}

/** `POST /api/order/legs`: exactly `TakeLegDto`. Any other key, a `pan` included, is `INVALID_TENDER` (AC-20). */
export function parseTakeLeg(body: unknown): { readonly orderId: string; readonly request: TakeLegRequest } {
  const o = exact(body, ['orderId', 'legId', 'target', 'amount', 'tender'], 'the leg body');
  return {
    orderId: uuid(o['orderId'], 'orderId'),
    request: {
      legId: uuid(o['legId'], 'legId'),   // the service also requires version 7
      target: parseTarget(o['target']),
      amount: parseAmount(o['amount']),
      tender: toTenderRequest(o['tender']),
    },
  };
}

/** Exactly `required` present, at most `optional` more — nothing else. */
function exactOpt(v: unknown, required: readonly string[], optional: readonly string[], what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw invalid(`${what} is not an object`);
  const o = v as Record<string, unknown>;
  const allowed = new Set([...required, ...optional]);
  if (required.some((k) => !Object.hasOwn(o, k)) || Object.keys(o).some((k) => !allowed.has(k))) {
    throw invalid(`${what} has a missing or an unknown key`);
  }
  return o;
}

/** U-T8c: `POST /api/order/lines/:id/change-with-approval` - strictly the documented keys (quantity/priceVatId optional) */
export function parseLineChangeWithApproval(body: unknown): {
  readonly orderLineId: string;
  readonly quantity?: string;
  readonly priceVatId?: string;
  readonly changeKind: 'remove' | 'update';
  readonly managerEmployeeId: string;
  readonly managerPin: string;
} {
  const o = exactOpt(body, ['orderLineId', 'changeKind', 'managerEmployeeId', 'managerPin'], ['quantity', 'priceVatId'], 'the line-change-with-approval body');
  const changeKind = o['changeKind'];
  if (changeKind !== 'remove' && changeKind !== 'update') throw invalid('changeKind must be remove or update');
  return {
    orderLineId: uuid(o['orderLineId'], 'orderLineId'),
    quantity: parseQuantity(o['quantity']),
    priceVatId: parsePriceVatId(o['priceVatId']),
    changeKind,
    managerEmployeeId: uuid(o['managerEmployeeId'], 'managerEmployeeId'),
    managerPin: parseManagerPin(o['managerPin']),
  };
}

/** U-T8b: `POST /api/orders/:orderId/close-unpaid` - strictly exactly these keys */
const CLOSE_UNPAID_KEYS = ['managerEmployeeId', 'managerPin'] as const;
export function parseCloseUnpaid(body: unknown): { readonly managerEmployeeId: string; readonly managerPin: string } {
  const o = exact(body, CLOSE_UNPAID_KEYS, 'the close-unpaid body');
  return {
    managerEmployeeId: uuid(o['managerEmployeeId'], 'managerEmployeeId'),
    managerPin: parseManagerPin(o['managerPin']),
  };
}
