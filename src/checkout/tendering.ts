/**
 * Tendering by legs — item 6, U-T4a: the PURE half. `service.ts` holds the half that writes (`takeLeg`).
 * Pure: no `node:`, no DB, so the till's in-browser fake can bundle it (R-9).
 */
import type { EventId, MinorUnits } from '../contract/types';
import { formatDanishPrice } from '../catalogue/price';
import { assertMinorUnits } from '../core/money';
import { CheckoutError, type CheckoutErrorCode } from './errors';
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
 * Above the rest. A manual card is confirmed after the terminal took the money, so the text answers for it; the charge may
 * also be a part payment the order already holds, so then staff compare instead of cancelling (D-1422).
 */
function exceedsDa(tender: TenderRequest, taken: readonly RecordedPayment[]): string {
  if (isDeclined(tender)) return DA.exceeds;
  const undo = undoDa(legPaymentType(tender));
  const same = sameType(tender, taken);
  if (same.length === 0) return `${DA.exceeds} Betalingen er ikke registreret. Er pengene taget: ${undo}.`;
  return `${DA.exceeds} Ordren har allerede registreret ${listDa(same)}. Er denne betaling en af dem, skal du ikke gøre mere. Er den ikke, og er pengene taget: ${undo}.`;
}

/**
 * The amount the leg covers, and whether it closes the order. A non-closing cash leg must be payable in coins (AC-16); a
 * closing one may be rounded (AC-17), so it may be any amount.
 */
export function legAmount(req: TakeLegRequest, remainingMinor: MinorUnits, taken: readonly RecordedPayment[] = []): { readonly amountMinor: MinorUnits; readonly closing: boolean } {
  const amountMinor = req.amount.kind === 'remaining' ? remainingMinor : req.amount.minor;
  if (amountMinor > remainingMinor) throw new CheckoutError('LEG_EXCEEDS_DUE', exceedsDa(req.tender, taken), `leg ${req.legId} is above the remaining due`);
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

/**
 * D-744: the money was taken and is on no record. Says what staff must do about it. `undo` is false when nothing was taken
 * (a cash leg under 50 øre is all rounding), so there is nothing to give back.
 */
export function notRecordedDa(reason: NotRecordedReason, paymentType: LegPaymentType, undo = true): string {
  const retake = reason === 'DRAWER_CLOSED' ? ' Åbn kassen, og tag betalingen igen.' : '';
  if (!undo) return `${WHY_DA[reason]}${retake}`;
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

/**
 * A payment whose order is not the one on the counter, asked for before any port was called (U-T9). It is put on no order.
 * What staff do with the money depends on the order it was for: sold (judged by the payments on that sale, as
 * `latePaymentDa`), still open (register it there, but if it holds a payment of this type, compare first: this may be that
 * one), or gone (undo it). A declined card has no money to answer for.
 */
export type MeantOrder =
  | { readonly state: 'sold' | 'open'; readonly payments: readonly RecordedPayment[]; readonly label?: string | null }
  | { readonly state: 'gone' };
export function otherOrderError(tender: TenderRequest, meant: MeantOrder, detail: string): CheckoutError {
  const type = legPaymentType(tender);
  const messageDa = isDeclined(tender) ? 'Betalingen hører til en anden ordre end den, der er åben på kassen.'
    : meant.state === 'open' ? openElsewhereDa(sameType(tender, meant.payments), meant.label ?? null)
      : meant.state === 'gone' ? `Betalingen er ikke registreret, og den ordre, den hørte til, er ikke åben længere. ${undoDa(type)}.`
        : latePaymentDa(tender, meant.payments)!;
  return new CheckoutError('ORDER_CHANGED', messageDa, detail);
}

function openElsewhereDa(same: readonly RecordedPayment[], label: string | null): string {
  const order = label === null ? 'den ordre, den hører til' : `ordre ${label}`;
  return same.length === 0
    ? `Betalingen er ikke registreret. Åbn ${order}, og registrér betalingen dér uden at tage pengene igen.`
    : `Betalingen hører til en anden ordre, som allerede har registreret ${listDa(same)}. Det kan ikke ses, om denne betaling er en af dem. `
      + `Åbn ${order}, og sammenlign. Registrér kun betalingen, hvis den mangler, og tag ikke pengene igen.`;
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
  throw legIdReused(req, recorded);
}

/** The refusal for a leg id that stands for another payment: says what is held, and that this payment is on no record. */
export function legIdReused(req: TakeLegRequest, held: Omit<RecordedLeg, 'orderId'>): CheckoutError {
  const paymentType = legPaymentType(req.tender);
  const what = `${formatDanishPrice(held.amountMinor)} ${held.paymentType === 'CASH' ? 'kontant' : 'med kort'}`;
  return new CheckoutError('LEG_ID_REUSED',
    `Der er allerede registreret ${what}. Denne betaling er ikke registreret. Er pengene taget: ${undoDa(paymentType)}.`,
    `leg ${req.legId} is recorded with another amount or payment type`);
}

/** The same refusal when the payment the id stands for was never recorded: nothing is held, and this one is on no record. */
export const legIdReusedUnrecorded = (req: TakeLegRequest): CheckoutError => new CheckoutError('LEG_ID_REUSED',
  `Denne betaling er ikke registreret. Er pengene taget: ${undoDa(legPaymentType(req.tender))}.`, `leg ${req.legId} stands for another payment, which is not recorded`);

/** The retry of a leg the journal holds on an order that is no longer open here: the payment is recorded, and none is taken. */
export const legRecordedElsewhere = (detail: string): CheckoutError => new CheckoutError('ORDER_LOCKED',
  'Betalingen er allerede registreret på en anden ordre. Tag ikke pengene igen.', detail);

/**
 * A port approved and `finaliseSale` then refused the sale. Nothing is recorded, so the money must be given back: this is
 * said first, so a refusal after the money was taken is never read as "try again".
 */
export const refusedAfterApprovalDa = (paymentType: LegPaymentType, undo = true): string =>
  `Salget kunne ikke registreres, så betalingen er ikke registreret.${undo ? ` ${undoDa(paymentType)}.` : ''}`;

/** A payment as the journal holds it on a sale (`transaction_payment`). */
export interface RecordedPayment {
  readonly paymentType: string;
  readonly amountMinor: MinorUnits;
}

const isDeclined = (t: TenderRequest): boolean => t.method === 'card-manual' && t.confirmation === 'declined';
/** The recorded payments a tender could be one of. */
const sameType = (t: TenderRequest, recorded: readonly RecordedPayment[]): readonly RecordedPayment[] =>
  recorded.filter((p) => (t.method === 'cash' ? isCash(p) : p.paymentType === 'CARD_MANUAL'));
const listDa = (payments: readonly RecordedPayment[]): string => payments
  .map((p) => `${p.paymentType === 'CASH_ROUNDING' ? 'afrunding' : p.paymentType === 'CASH' ? 'kontant' : 'kort'} ${formatDanishPrice(p.amountMinor)}`).join(', ');
const isCash = (p: RecordedPayment): boolean => p.paymentType === 'CASH' || p.paymentType === 'CASH_ROUNDING';

/**
 * A payment with another leg id on an order that is already sold, asked for before any port was called. Another id does not
 * prove a second charge, so it is judged by what the sale holds. No recorded payment of this type: the money is certainly on
 * no record, and staff are told to undo it. One or more of this type: it cannot be known whether this is one of them, so staff
 * are given the recorded amounts to compare with the terminal or the drawer.
 */
export function lateLegError(tender: TenderRequest, recorded: readonly RecordedPayment[]): CheckoutError {
  const da = latePaymentDa(tender, recorded);
  return new CheckoutError('ORDER_LOCKED', da ?? 'Ordren er allerede betalt.', `a ${legPaymentType(tender)} leg on a sold order${da === null ? ' (declined)' : ''}`);
}

/** The same judgement as Danish text, for item 4's `finalise` too (U-T4c). Null: the card was declined, so no money was taken. */
export function latePaymentDa(tender: TenderRequest, recorded: readonly RecordedPayment[]): string | null {
  const type = legPaymentType(tender);
  if (isDeclined(tender)) return null;
  const same = sameType(tender, recorded);
  if (same.length === 0) {
    return `Ordren er allerede betalt, og denne betaling er ikke registreret på salget. ${undoDa(type)}.`;
  }
  const list = listDa(same);
  const [more, undo] = type === 'CASH' ? ['der er kommet mere i kassen end det', 'giv det ekstra beløb tilbage']
    : ['der er trukket mere på kortterminalen end det', 'annullér den ekstra betaling'];
  return `Ordren er allerede betalt, men det kan ikke ses, om denne betaling er en af dem, der er registreret på salget (${list}). `
    + `Hvis ${more}, så ${undo}.`;
}

/**
 * The closing leg id of an order this service took money for, offered again while another order is on the counter. It is
 * never put on this one. What staff are told depends on the first order: sold (the money is on its sale), still open (it is
 * on no record: register it there) or cleared (on no record: undo it).
 */
export function closedElsewhereError(paymentType: LegPaymentType, state: 'sold' | 'open' | 'cleared'): CheckoutError {
  const messageDa = state === 'sold' ? 'Betalingen hører til en anden ordre, som er betalt og registreret. Den er ikke lagt på denne.'
    : state === 'open' ? 'Betalingen er ikke registreret, og pengene er taget. Åbn den ordre, den hører til, og registrér betalingen dér uden at tage pengene igen.'
      : `Betalingen er ikke registreret, og den ordre, den hørte til, er ryddet. ${undoDa(paymentType)}.`;
  return new CheckoutError('ORDER_LOCKED', messageDa, `a closing leg id was offered for another order (${state})`);
}

const NOT_RECORDED_CODE: Readonly<Record<NotRecordedReason, CheckoutErrorCode>> = {
  LEG_ALREADY_TAKEN: 'ORDER_CHANGED', SALE_SETTLED: 'CHECK_PAYMENT', ORDER_CHANGED: 'ORDER_CHANGED', DRAWER_CLOSED: 'DRAWER_NOT_OPEN',
};

/**
 * D-744 for a whole-order finalise, whose frozen outcome has no `approved-not-recorded`: the same reason and the same
 * Danish undo text, as an error. The port approved, so the error says the money is on no record.
 */
export const notRecordedError = (reason: NotRecordedReason, paymentType: LegPaymentType, detail: string, undo = true): CheckoutError =>
  new CheckoutError(NOT_RECORDED_CODE[reason], notRecordedDa(reason, paymentType, undo), detail);
