/**
 * U-K2 · AC-6 / D-404, the type-level half: no tender member can hold card data or a free-text reference.
 *
 * NOT run by vitest (`tests/**\/*.test.ts` only). `npm run typecheck` checks it, the command CI runs. Each
 * `@ts-expect-error` asserts the line under it does NOT compile; if a member ever grew such a field, the
 * directive would go unused and the typecheck would fail.
 */
import type {
  CashTender,
  ManualCardTender,
  PaymentPort,
  TenderContext,
  TenderRequest,
} from '../../src/checkout/payment';

export const ok: readonly TenderRequest[] = [
  { method: 'cash' },
  { method: 'cash', givenMinor: 5000n },
  { method: 'card-manual', confirmation: 'approved' },
  { method: 'card-manual', confirmation: 'declined' },
];

// ---- the manual-card path: no card data, no reference ----
// @ts-expect-error -- no PAN
export const pan: ManualCardTender = { method: 'card-manual', confirmation: 'approved', pan: '4111111111111111' };
// @ts-expect-error -- no card number
export const cardNumber: ManualCardTender = { method: 'card-manual', confirmation: 'approved', cardNumber: '4111' };
// @ts-expect-error -- no expiry
export const expiry: ManualCardTender = { method: 'card-manual', confirmation: 'approved', expiry: '12/30' };
// @ts-expect-error -- no CVV
export const cvv: ManualCardTender = { method: 'card-manual', confirmation: 'approved', cvv: '123' };
// @ts-expect-error -- no free-text reference
export const reference: ManualCardTender = { method: 'card-manual', confirmation: 'approved', reference: 'x' };
// @ts-expect-error -- the manual path cannot set the external reference (only item 10's terminal may)
export const ref: ManualCardTender = { method: 'card-manual', confirmation: 'approved', digitalPaymentRef: 'x' };
// @ts-expect-error -- confirmation is required
export const unconfirmed: ManualCardTender = { method: 'card-manual' };
// @ts-expect-error -- confirmation is a closed set, not free text
export const freeText: ManualCardTender = { method: 'card-manual', confirmation: 'ok' };

// ---- the union and the cash member: the same keys are refused there too ----
// @ts-expect-error -- no PAN on any member
export const panU: TenderRequest = { method: 'cash', pan: '4111111111111111' };
// @ts-expect-error -- no card number on any member
export const cardNumberU: TenderRequest = { method: 'cash', cardNumber: '4111' };
// @ts-expect-error -- no expiry on any member
export const expiryU: TenderRequest = { method: 'cash', expiry: '12/30' };
// @ts-expect-error -- no CVV on any member
export const cvvU: TenderRequest = { method: 'cash', cvv: '123' };
// @ts-expect-error -- no reference on any member
export const referenceU: CashTender = { method: 'cash', reference: 'x' };
// @ts-expect-error -- O-19: money is bigint, never a number
export const floatGiven: CashTender = { method: 'cash', givenMinor: 50 };

// ---- the port is narrowed to its own tender ----
declare const cashOnly: PaymentPort<CashTender>;
declare const context: TenderContext;
// @ts-expect-error -- a card tender cannot be handed to the cash port
void cashOnly.tender({ method: 'card-manual', confirmation: 'approved' }, context);

// ---- item 6 U-T0 (D-643, D-712): TenderContext.legId is OPTIONAL — the existing call compiles unchanged ----
import type { EventId } from '../../src/contract/types';
declare const saleEvent: EventId;
export const ctxNoLeg: TenderContext = { dueInclMinor: 100n, currency: 'DKK', saleEventId: saleEvent };
export const ctxLeg: TenderContext = { dueInclMinor: 100n, currency: 'DKK', saleEventId: saleEvent, legId: '018f7b00-0004-7000-8000-0000000000c1' };
export const ctxLegNull: TenderContext = { dueInclMinor: 100n, currency: 'DKK', saleEventId: saleEvent, legId: null };
// @ts-expect-error -- legId is a UUID text, never a number
export const ctxLegNumber: TenderContext = { dueInclMinor: 100n, currency: 'DKK', saleEventId: saleEvent, legId: 7 };
// @ts-expect-error -- legId cannot hold card data or a free-text reference: it is a plain string id, and no other member grows one
export const ctxCard: TenderContext = { dueInclMinor: 100n, currency: 'DKK', saleEventId: saleEvent, pan: '4111' };
