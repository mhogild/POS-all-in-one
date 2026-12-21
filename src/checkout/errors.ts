/**
 * The checkout's one error type — item 4, build unit U-K1. FROZEN (PLAN §3, U-K1).
 *
 * `messageDa` is what the cashier sees: Danish, plain, no codes and no ids. `detail` is for the
 * developer and goes into `Error.message` only; it is never shown at the till.
 */

export type CheckoutErrorCode =
  | 'UNKNOWN_PRODUCT' | 'PRODUCT_UNAVAILABLE' | 'UNKNOWN_VARIANT'
  | 'UNKNOWN_OPTION' | 'OPTION_UNAVAILABLE' | 'INVALID_SELECTION'
  | 'INVALID_QUANTITY' | 'TOO_MANY_LINES' | 'UNKNOWN_ORDER_LINE'
  | 'EMPTY_ORDER' | 'ORDER_LOCKED' | 'CHECK_PAYMENT' | 'ORDER_NOT_FINALISED'
  | 'INVALID_TENDER' | 'CASH_GIVEN_TOO_LITTLE'
  | 'TENANT_MISMATCH' | 'RECEIPT_MISSING' | 'FINALISE_REFUSED'
  | 'NOT_SIGNED_IN'
  | 'DRAWER_NOT_OPEN'   // item 7 U-D8 (AC-Z.31, D-651): a cash tender while no drawer session is open (or its state is unreadable)
  // item 6 U-T0 (PLAN §4): open orders, legs and parts. The till DTO maps AUTHORITY_REQUIRED to the
  // SPEC §4.6 'authority-required' code string; the Danish strings are SPEC §4.6's.
  | 'OPEN_ORDERS_FULL' | 'UNKNOWN_LABEL' | 'ORDER_NOT_ON_REGISTER' | 'UNKNOWN_ORDER' | 'LABEL_IN_USE'
  | 'ORDER_NOT_PARKED' | 'PART_LOCKED' | 'ORDER_TENDERING' | 'TENDER_TAKEN'
  | 'ORDER_CHANGED'   // D-1421: another writer moved the order on; no port was called, but a manual card may already be charged
  | 'LEG_ID_REUSED'   // D-1421: the leg id is recorded with another amount or payment type
  | 'CASH_LEG_NOT_50' | 'LEG_EXCEEDS_DUE' | 'INVALID_PARTITION' | 'AUTHORITY_REQUIRED'
  | 'ORDER_NOT_STUCK'   // item 6 U-T8b (6-B = A): the close-unpaid exit is only for an order with a taken leg
  // item 6 U-T8a (SECURITY-REVIEW-U-T8A condition 13): the manager's approval of a change to a colleague's line.
  | 'PIN_REJECTED' | 'NOT_A_MANAGER' | 'EMPLOYEE_LOCKED' | 'REGISTER_THROTTLED' | 'INVALID_APPROVAL' | 'APPROVAL_NOT_VALID';

export class CheckoutError extends Error {
  constructor(readonly code: CheckoutErrorCode, readonly messageDa: string, detail: string, options?: { cause?: unknown }) {
    super(`${code}: ${detail}`, options);
    this.name = 'CheckoutError';
  }
}

/** Why a grant could not be spent (`APPROVAL_NOT_VALID`). */
export type ApprovalNotValidReason = 'expired' | 'future-dated' | 'revoked' | 'spent';

/**
 * A refusal of the manager's approval (U-T8a). The extras are typed and carry no PIN, no grant and no `cause`:
 * nothing about the PIN attempt can leave through an error. The route (U-T8c) maps `code` to a status.
 */
export class ApprovalRefusal extends CheckoutError {
  constructor(
    code: 'PIN_REJECTED' | 'NOT_A_MANAGER' | 'EMPLOYEE_LOCKED' | 'REGISTER_THROTTLED' | 'INVALID_APPROVAL' | 'APPROVAL_NOT_VALID',
    messageDa: string,
    detail: string,
    readonly extra: {
      readonly lockedUntil?: Date;
      readonly retryAfterMs?: number;
      readonly reason?: ApprovalNotValidReason;
    } = {},
  ) {
    super(code, messageDa, detail);
    this.name = 'ApprovalRefusal';
  }
}
