/**
 * Tendering by legs — item 6, U-T4a: the PURE half. `service.ts` holds the half that writes (`takeLeg`).
 * Pure: no `node:`, no DB, so the till's in-browser fake can bundle it (R-9).
 */
import type { EventId, MinorUnits } from '../contract/types';
import { formatDanishPrice } from '../catalogue/price';
import { assertMinorUnits } from '../core/money';
import { CheckoutError } from './errors';
import { assertSaleTenderTakenV1, type SaleTenderTakenV1 } from './events';
import { SPLIT_WAYS_MAX, SPLIT_WAYS_MIN, type LegPaymentType, type TakeLegRequest, type TakenLeg } from './orders';
import { parseTenderRequest, type TenderRequest, type TenderResult } from './payment';

const COIN_MINOR = 50n;   // 50 øre, the smallest coin

const DA = {
  invalid: 'Betalingen kunne ikke gennemføres.',
  notCoin: 'Et kontant delbeløb skal gå op i 50 øre.',
  exceeds: 'Beløbet er større end det, der mangler at blive betalt.',
} as const;

const invalid = (detail: string): CheckoutError => new CheckoutError('INVALID_TENDER', DA.invalid, detail);

/**
 * AC-15: split `dueMinor` into `ways` shares that sum exactly to it. Counted in whole 50 øre, the larger shares first;
 * what is left under 50 øre goes on the last share, the closing leg, the only one that may be rounded. A due smaller than
 * `ways` coins gives shares of 0, which are nothing to pay. Throws when `ways` is outside
 * [SPLIT_WAYS_MIN, SPLIT_WAYS_MAX] or `dueMinor` is not a non-negative amount.
 */
export function evenShares(dueMinor: MinorUnits, ways: number): readonly MinorUnits[] {
  const due = assertMinorUnits(dueMinor, 'dueMinor');
  if (!Number.isInteger(ways) || ways < SPLIT_WAYS_MIN || ways > SPLIT_WAYS_MAX) {
    throw new RangeError(`evenShares: ways must be ${SPLIT_WAYS_MIN} to ${SPLIT_WAYS_MAX}`);
  }
  const coins = due / COIN_MINOR;
  const n = BigInt(ways);
  return Array.from({ length: ways }, (_, i) =>
    (coins / n + (BigInt(i) < coins % n ? 1n : 0n)) * COIN_MINOR + (i === ways - 1 ? due % COIN_MINOR : 0n));
}

const LEG_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const sumOf = (legs: readonly TakenLeg[]): MinorUnits => legs.reduce((s, l) => s + l.amountMinor, 0n);

/** What an order still owes: its total less its order-level legs. */
export const remainingOf = (dueMinor: MinorUnits, legs: readonly TakenLeg[]): MinorUnits => dueMinor - sumOf(legs);

/** Checks the request's shape. No value is echoed in an error: a refused one may be card data (D-404). */
export function parseTakeLegRequest(req: TakeLegRequest): TakeLegRequest {
  if (typeof req !== 'object' || req === null) throw invalid('a leg request must be an object');
  const { legId, target, amount } = req;
  if (typeof legId !== 'string' || !LEG_ID.test(legId)) throw invalid('legId is not a lower-case UUID v7');
  if (target?.kind === 'part') throw new CheckoutError('INVALID_PARTITION', DA.invalid, 'a leg on a part is U-T5');
  if (target?.kind !== 'order') throw invalid('unknown leg target');
  const tender = parseTenderRequest(req.tender);
  if (amount?.kind === 'remaining') return { legId, target: { kind: 'order' }, amount: { kind: 'remaining' }, tender };
  if (amount?.kind !== 'amount' || typeof amount.minor !== 'bigint' || amount.minor <= 0n) {
    throw invalid('a leg amount must be a positive bigint, or the remainder');
  }
  return { legId, target: { kind: 'order' }, amount: { kind: 'amount', minor: amount.minor }, tender };
}

export const legPaymentType = (tender: TenderRequest): LegPaymentType => (tender.method === 'cash' ? 'CASH' : 'CARD_MANUAL');

/**
 * The amount the leg covers, and whether it closes the order. A non-closing cash leg must be payable in coins (AC-16); a
 * closing one may be rounded (AC-17), so it may be any amount.
 */
export function legAmount(req: TakeLegRequest, remainingMinor: MinorUnits): { readonly amountMinor: MinorUnits; readonly closing: boolean } {
  const amountMinor = req.amount.kind === 'remaining' ? remainingMinor : req.amount.minor;
  if (amountMinor > remainingMinor) throw new CheckoutError('LEG_EXCEEDS_DUE', DA.exceeds, `leg ${req.legId} is above the remaining due`);
  const closing = amountMinor === remainingMinor;
  if (!closing && req.tender.method === 'cash' && amountMinor % COIN_MINOR !== 0n) {
    throw new CheckoutError('CASH_LEG_NOT_50', DA.notCoin, `cash leg ${req.legId} is not a multiple of 50 øre`);
  }
  return { amountMinor, closing };
}

export function saleTenderTakenPayload(
  orderId: string, orderSeq: number, saleEventId: EventId, legId: string, paymentType: LegPaymentType, amountMinor: MinorUnits,
): SaleTenderTakenV1 {
  return assertSaleTenderTakenV1({
    orderId, orderSeq, saleEventId: String(saleEventId), legId, paymentType, amountMinor: amountMinor.toString(10),
  });
}

/** A non-closing leg is journalled as one amount of one type, so the port must have approved exactly that. */
export function assertApprovedAsAsked(
  result: Extract<TenderResult, { status: 'approved' }>, paymentType: LegPaymentType, amountMinor: MinorUnits,
): void {
  const [leg, ...more] = result.legs;
  if (leg === undefined || more.length > 0 || String(leg.paymentType) !== paymentType || leg.amountMinor !== amountMinor) {
    throw new TypeError(`the ${paymentType} port approved something other than the leg it was asked for`);
  }
}

export type NotRecordedReason = 'LEG_ALREADY_TAKEN' | 'SALE_SETTLED' | 'ORDER_CHANGED' | 'DRAWER_CLOSED';

const WHY_DA: Readonly<Record<NotRecordedReason, string>> = {
  LEG_ALREADY_TAKEN: 'Delbetalingen var allerede registreret, så der er betalt to gange.',
  SALE_SETTLED: 'Ordren var allerede betalt, så beløbet hører ikke til noget salg.',
  ORDER_CHANGED: 'Ordren blev ændret imens, så betalingen er ikke registreret.',
  DRAWER_CLOSED: 'Kassen blev lukket imens, så betalingen er ikke registreret.',
};

const undoDa = (paymentType: LegPaymentType): string =>
  (paymentType === 'CASH' ? 'Giv kontantbeløbet tilbage' : 'Annullér denne betaling på kortterminalen');

/** D-744: the money was taken and is on no record. Says what staff must do about it. */
export function notRecordedDa(reason: NotRecordedReason, paymentType: LegPaymentType): string {
  return `${WHY_DA[reason]} ${undoDa(paymentType)}${reason === 'DRAWER_CLOSED' ? ', åbn kassen, og tag betalingen igen.' : '.'}`;
}

/**
 * The order was moved on before any port was called. A manual card is confirmed after the terminal took the money, and cash
 * may be in the cashier's hand, so the answer still says how to undo it. A card the terminal declined has nothing to undo.
 */
export function orderChangedError(tender: TenderRequest, detail: string): CheckoutError {
  const money = tender.method === 'card-manual' && tender.confirmation === 'declined'
    ? 'Ordren blev ændret imens.' : notRecordedDa('ORDER_CHANGED', legPaymentType(tender));
  return new CheckoutError('ORDER_CHANGED', `${money} Se ordren igennem, før du tager betaling igen.`, detail);
}

/** A leg as the journal holds it. */
export interface RecordedLeg {
  readonly orderId: string;
  readonly paymentType: LegPaymentType;
  readonly amountMinor: MinorUnits;
}

/**
 * A repeated `legId` is the same payment only if it asks for the same amount and type. Anything else is another payment, and
 * answering "taken" would hide money that is on no record. `remaining` is the closing leg, which is never recorded as one.
 */
export function assertSameLeg(req: TakeLegRequest, recorded: RecordedLeg): void {
  const paymentType = legPaymentType(req.tender);
  if (req.amount.kind === 'amount' && req.amount.minor === recorded.amountMinor && paymentType === recorded.paymentType) return;
  const held = `${formatDanishPrice(recorded.amountMinor)} ${recorded.paymentType === 'CASH' ? 'kontant' : 'med kort'}`;
  throw new CheckoutError('LEG_ID_REUSED',
    `Der er allerede registreret ${held}. Denne betaling er ikke registreret. Er pengene taget: ${undoDa(paymentType)}.`,
    `leg ${req.legId} is recorded with another amount or payment type`);
}
