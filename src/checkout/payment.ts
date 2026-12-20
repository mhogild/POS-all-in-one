/**
 * The tender seam — item 4, build unit U-K2. FROZEN (PLAN §3, U-K2). SPEC AC-5, AC-6; D-402, D-403, D-404, D-413.
 *
 * `PaymentPort` is what item 10's card terminal plugs into: async, and answering approved/declined. Cash
 * and manual card are its two implementations here. Pure: no `node:`, no DB, so the till's browser fake
 * can bundle it (R-9).
 *
 * - **Cash (D-402).** The due is rounded DOWN to 50 øre. The forgiven øre are their own `CASH_ROUNDING`
 *   tender (CONTRACT §7.8), never an adjustment to a line, so Σ legs equals the signed header exactly and
 *   `assertTendersBalanceHeader` holds. The amount given and the change are returned for the screen only
 *   and appear on no leg (D-403): nothing downstream can persist what it is never handed.
 * - **Manual card (D-404).** An explicit staff `approved` is the whole input. No member of `TenderRequest`
 *   can hold card data or a free-text reference; `digitalPaymentRef` is always null here, because only
 *   item 10's terminal implementation may set it. A card tender is never rounded.
 * - **Codes (D-413).** `paymentType` is a pointer to a `basics` row; item 16 maps it to 12xxx. The till
 *   never infers a code (O-20), so `saftPredefinedBasicId` is null.
 */
import { asPaymentType, type EventId, type MinorUnits, type PaymentType } from '../contract/types';
import { assertMinorUnits, assertTendersBalanceHeader } from '../core/money';
import type { FinalisePaymentInput } from '../core/finalise';
import { CheckoutError } from './errors';

export type CashTender = { readonly method: 'cash'; readonly givenMinor?: MinorUnits }; // omitted = exact
export type ManualCardTender = { readonly method: 'card-manual'; readonly confirmation: 'approved' | 'declined' };
export type TenderRequest = CashTender | ManualCardTender; // item 10 adds a member; existing ones never change
// NO card-data field exists on any member: no PAN, expiry, CVV, name or free-text reference (D-404).

export interface TenderContext {
  readonly dueInclMinor: MinorUnits; // the order total, the signed header
  readonly currency: 'DKK';
  readonly saleEventId: EventId; // item 10's idempotency key at the terminal
  readonly legId?: string | null; // item 6 U-T0 (D-643): a taken leg's client-minted idempotency key; OPTIONAL, so the existing call in service.ts compiles unchanged (D-712)
}

export interface TenderLeg {
  readonly paymentType: PaymentType; // a pointer; see PAYMENT_TYPE
  readonly label: string; // printed on the receipt
  readonly amountMinor: MinorUnits;
  readonly digitalPaymentRef: string | null; // always null in item 4
}

export type TenderResult =
  | { readonly status: 'approved'; readonly legs: readonly TenderLeg[]; readonly changeMinor: MinorUnits | null }
  | { readonly status: 'declined'; readonly reasonDa: string };

export interface PaymentPort<R extends TenderRequest = TenderRequest> {
  readonly method: R['method'];
  tender(request: R, context: TenderContext): Promise<TenderResult>;
}

export const PAYMENT_TYPE = { // D-413
  cash: { paymentType: 'CASH', label: 'Kontant' },
  cardManual: { paymentType: 'CARD_MANUAL', label: 'Kort (ekstern terminal)' },
  cashRounding: { paymentType: 'CASH_ROUNDING', label: 'Afrunding' },
} as const;

const CASH_STEP_MINOR = 50n;
const INVALID_DA = 'Betalingen kunne ikke gennemføres.';

const invalid = (detail: string): CheckoutError => new CheckoutError('INVALID_TENDER', INVALID_DA, detail);

/**
 * Money in, or `INVALID_TENDER` out, by the core's own check. The `MoneyError` is dropped, not carried as
 * `cause`: its message echoes the raw value, and only the field name may leave this module.
 */
function money(value: unknown, field: string): MinorUnits {
  try {
    return assertMinorUnits(value, field);
  } catch {
    throw invalid(`${field} is not a non-negative bigint amount`);
  }
}

function leg(kind: keyof typeof PAYMENT_TYPE, amountMinor: MinorUnits): TenderLeg {
  const { paymentType, label } = PAYMENT_TYPE[kind];
  return { paymentType: asPaymentType(paymentType), label, amountMinor, digitalPaymentRef: null };
}

/** Σ legs = due exactly, by the core's own rule (§7 R-8); a mismatch here is a bug, not a user error. */
function balanced(legs: readonly TenderLeg[], due: MinorUnits): readonly TenderLeg[] {
  assertTendersBalanceHeader(legs.map((l) => l.amountMinor), due);
  return legs;
}

function dueOf(context: TenderContext): MinorUnits {
  if (context.currency !== 'DKK') throw invalid(`currency ${String(context.currency)} is not DKK`);
  return money(context.dueInclMinor, 'dueInclMinor');
}

/** D-402: down only, to a whole 50 øre. `roundingMinor` is what the customer is forgiven (0–49). */
export function roundCashDueDown(dueMinor: MinorUnits): { payableMinor: MinorUnits; roundingMinor: MinorUnits } {
  const due = money(dueMinor, 'dueMinor');
  const roundingMinor = due % CASH_STEP_MINOR;
  return { payableMinor: due - roundingMinor, roundingMinor };
}

export function cashPort(): PaymentPort<CashTender> {
  return {
    method: 'cash',
    tender(request: CashTender, context: TenderContext): Promise<TenderResult> {
      return Promise.resolve().then(() => {
        const parsed = parseTenderRequest(request);
        if (parsed.method !== 'cash') throw invalid(`the cash port was handed a ${parsed.method} tender`);
        const due = dueOf(context);
        const { payableMinor, roundingMinor } = roundCashDueDown(due);
        const given = parsed.givenMinor ?? payableMinor;
        if (given < payableMinor) {
          throw new CheckoutError('CASH_GIVEN_TOO_LITTLE', 'Det modtagne beløb er mindre end beløbet til betaling.',
            `given ${String(given)} is below the payable ${String(payableMinor)}`);
        }
        // D-424: a due under 50 øre is all rounding; no "Kontant 0,00" leg. A due of 0 keeps its CASH 0 leg.
        const legs = payableMinor > 0n || due === 0n ? [leg('cash', payableMinor)] : [];
        if (roundingMinor > 0n) legs.push(leg('cashRounding', roundingMinor));
        // D-403: the change is for the screen; it is on no leg.
        return { status: 'approved', legs: balanced(legs, due), changeMinor: given - payableMinor };
      });
    },
  };
}

export function manualCardPort(): PaymentPort<ManualCardTender> {
  return {
    method: 'card-manual',
    tender(request: ManualCardTender, context: TenderContext): Promise<TenderResult> {
      return Promise.resolve().then(() => {
        const parsed = parseTenderRequest(request);
        if (parsed.method !== 'card-manual') throw invalid(`the card port was handed a ${parsed.method} tender`);
        const due = dueOf(context);
        if (parsed.confirmation === 'declined') return { status: 'declined', reasonDa: 'Kortbetalingen blev afvist.' };
        // Never rounded; the reference stays null (only item 10's terminal sets one).
        return { status: 'approved', legs: balanced([leg('cardManual', due)], due), changeMinor: null };
      });
    },
  };
}

const ALLOWED_KEYS: Readonly<Record<TenderRequest['method'], readonly string[]>> = {
  cash: ['method', 'givenMinor'],
  'card-manual': ['method', 'confirmation'],
};

/** Strict: a plain object, a known method, only that method's keys. Returns a fresh object. */
export function parseTenderRequest(value: unknown): TenderRequest {
  if (typeof value !== 'object' || value === null || Object.getPrototypeOf(value) !== Object.prototype) {
    throw invalid('a tender must be a plain object');
  }
  const record = value as Record<string, unknown>;
  const method = record['method'];
  if (method !== 'cash' && method !== 'card-manual') throw invalid('unknown tender method');
  const extra = Object.keys(record).filter((k) => !ALLOWED_KEYS[method].includes(k));
  // The key names only: a refused value may be card data and is never echoed.
  if (extra.length > 0) throw invalid(`a ${method} tender has unknown keys: ${extra.join(', ')}`);
  if (method === 'cash') {
    if (!Object.hasOwn(record, 'givenMinor')) return { method };
    return { method, givenMinor: money(record['givenMinor'], 'givenMinor') };
  }
  const confirmation = record['confirmation'];
  if (confirmation !== 'approved' && confirmation !== 'declined') {
    throw invalid('a manual card tender needs confirmation approved or declined');
  }
  return { method, confirmation };
}

/** A payment already taken on the order (a `sale.tender_taken` leg), with the `emp_id` of the employee who took it. */
export interface TakenPayment {
  readonly paymentType: 'CASH' | 'CARD_MANUAL';
  readonly amountMinor: MinorUnits;
  readonly takerEmpId: string;
}

/**
 * Legs → the core's payment input: nr '1'..'n', no 12xxx code (D-413), no currency fields. `taken` are the legs staff took
 * earlier, numbered first in the order given, each under its own taker's `emp_id` (D-643 (4)). The legs the port just
 * approved follow them under `empId`, the finaliser's.
 */
export function toFinalisePayments(legs: readonly TenderLeg[], empId: string, taken: readonly TakenPayment[] = []): FinalisePaymentInput[] {
  if (legs.length + taken.length === 0) throw invalid('a sale needs at least one tender');
  const row = (i: number, l: TenderLeg, owner: string): FinalisePaymentInput => ({
    nr: String(i + 1),
    paymentType: l.paymentType,
    saftPredefinedBasicId: null,
    amountMinor: l.amountMinor,
    empId: owner,
    curCode: null,
    exchRt: null,
    digitalPaymentRef: l.digitalPaymentRef,
    label: l.label,
  });
  return [
    ...taken.map(({ paymentType, amountMinor, takerEmpId }, i) => {
      const { paymentType: code, label } = PAYMENT_TYPE[paymentType === 'CASH' ? 'cash' : 'cardManual'];
      return row(i, { paymentType: asPaymentType(code), label, amountMinor, digitalPaymentRef: null }, takerEmpId);
    }),
    ...legs.map((l, i) => row(taken.length + i, l, empId)),
  ];
}
