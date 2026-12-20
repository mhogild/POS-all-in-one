/**
 * The `AuthorityGrant` brand — AUTH-DESIGN §4.1, §4.2, §4.3; build unit U-A4a (D-467 human-approved S-1
 * design; D-473, D-474, D-477, D-478).
 *
 * WHY IT LIVES IN `src/core`. The gate that spends a grant is the frozen finalisation order
 * (`src/core/finalise.ts`, step A-1), and `src/core` must not import `src/staff` (D-477; the boundary is
 * held by `tests/core/authority-gate.test.ts`). So the brand registry is here, and the ONE function that
 * may issue grants is handed out exactly once, to `src/staff/authority.ts`, which claims it at module load
 * after checking the approver's PIN, role and the requester's live operator context — the same one-shot
 * issuer pattern as U-4d's F-2 (`claimCorrectionKindIssuer`).
 *
 * WHAT CORE TRUSTS. Never the grant object's own fields: they are read from a private snapshot taken at
 * issue time (`snapshotOf`). A frozen object still holds mutable `Date`s; the snapshot holds numbers.
 *
 * Stated limit (as D-107 #8): this guards against a second well-meaning caller, not hostile code in the
 * same process — nothing in TypeScript does.
 */

/** The gated actions (§4.1), a closed set. Items 6 and 7 extend it. */
export const AUTHORITY_ACTIONS = Object.freeze([
  'correction.full_cancellation',
  'correction.partial_refund',
  'sale.void',
  /** Reserved: the value exists; no write consumes it until a discount concept exists (item 4/6). */
  'sale.discount',
  'staff.manage',
  /**
   * 6-A = A (D-1128, 2026-12-01): a manager grant on any value-lowering change to a FOREIGN line
   * (foreign = another adder, or rung before the order's last park), and on "Ryd ordre" when the order
   * holds one. Spent by the order session (`src/checkout/service.ts`, U-T8a) through `authority-spend.ts`, in
   * one transaction with the change; bind `{ orderId, orderLineId }`, or `{ orderId }` for a clear. No route
   * hands the service an approval until U-T8c.
   */
  'order.line_void',
  /**
   * 6-B = A (D-1128, 2026-12-01): the stuck-order exit — a manager-gated close with the rest recorded
   * unpaid, no money out (fallback C, never reversal B). Reserved until U-T8b's service path lands on the
   * item-6 foundation — bind `{ orderId }` (D-591 sequencing, D-1183).
   */
  'order.close_unpaid',
] as const);

export type AuthorityAction = (typeof AUTHORITY_ACTIONS)[number];

/** A grant lives 60 s from issue, on the server clock (§4.2). */
export const AUTHORITY_GRANT_TTL_MS = 60_000;

/** What a grant is bound to, beyond its event (§4.2): `{ correctsTransactionId }`, `{}` for a void, … */
export type AuthorityBind = Readonly<Record<string, string>>;

declare const authorityGrantBrand: unique symbol;

export interface AuthorityGrant {
  /** UUID v7; also the `event_id` of the `authority.approved` event that spends it (single use). */
  readonly grantId: string;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly action: AuthorityAction;
  /** The client-minted `eventId` of the one write this grant authorises. */
  readonly forEventId: string;
  readonly bind: AuthorityBind;
  readonly approverEmployeeId: string;
  readonly requestedByEmployeeId: string;
  /** Approver = requester (§4.4, D-474): allowed, and flagged in the approval payload. */
  readonly selfApproved: boolean;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
  readonly [authorityGrantBrand]: true;
}

/** What the issuer is given. `selfApproved` and `expiresAt` are derived here, never taken. */
export interface AuthorityGrantFields {
  readonly grantId: string;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly action: AuthorityAction;
  readonly forEventId: string;
  readonly bind: AuthorityBind;
  readonly approverEmployeeId: string;
  readonly requestedByEmployeeId: string;
  readonly issuedAt: Date;
}

/** The issue-time copy core checks against. Numbers and strings only; never handed out. */
export interface AuthorityGrantSnapshot {
  readonly grantId: string;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly action: AuthorityAction;
  readonly forEventId: string;
  readonly bind: AuthorityBind;
  readonly approverEmployeeId: string;
  readonly requestedByEmployeeId: string;
  readonly selfApproved: boolean;
  readonly issuedAtMs: number;
  readonly expiresAtMs: number;
}

const snapshots = new WeakMap<object, AuthorityGrantSnapshot>();
let issuerClaimed = false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new TypeError(`authority grant: ${field} is not a uuid`);
  return value.toLowerCase();
}

/** True for a value of the closed {@link AUTHORITY_ACTIONS} set. */
export function isAuthorityAction(value: unknown): value is AuthorityAction {
  return typeof value === 'string' && (AUTHORITY_ACTIONS as readonly string[]).includes(value);
}

/**
 * Hands out the ONE function that issues grants, exactly once per process. `src/staff/authority.ts` claims
 * it at module load; a second claim from anywhere throws, and a source scan holds that it is the only
 * caller in `src/`.
 */
export function claimAuthorityGrantIssuer(): (fields: AuthorityGrantFields) => AuthorityGrant {
  if (issuerClaimed) {
    throw new Error('authority grant issuer already claimed by src/staff/authority.ts [authority-issuer-already-claimed]');
  }
  issuerClaimed = true;
  return (fields) => {
    if (!isAuthorityAction(fields.action)) throw new TypeError('authority grant: action is not an AuthorityAction');
    const issuedAtMs = fields.issuedAt instanceof Date ? fields.issuedAt.getTime() : Number.NaN;
    if (!Number.isFinite(issuedAtMs)) throw new TypeError('authority grant: issuedAt is not a valid Date');
    const bind: Record<string, string> = {};
    for (const [key, value] of Object.entries(fields.bind)) {
      if (typeof value !== 'string') throw new TypeError(`authority grant: bind.${key} is not a string`);
      bind[key] = value;
    }
    const approver = id(fields.approverEmployeeId, 'approverEmployeeId');
    const requester = id(fields.requestedByEmployeeId, 'requestedByEmployeeId');
    const snapshot: AuthorityGrantSnapshot = Object.freeze({
      grantId: id(fields.grantId, 'grantId'),
      companyId: id(fields.companyId, 'companyId'),
      cashRegisterId: id(fields.cashRegisterId, 'cashRegisterId'),
      action: fields.action,
      forEventId: id(fields.forEventId, 'forEventId'),
      bind: Object.freeze(bind),
      approverEmployeeId: approver,
      requestedByEmployeeId: requester,
      selfApproved: approver === requester,
      issuedAtMs,
      expiresAtMs: issuedAtMs + AUTHORITY_GRANT_TTL_MS,
    });
    const { issuedAtMs: _i, expiresAtMs: _e, ...rest } = snapshot;
    const grant = Object.freeze({
      ...rest,
      issuedAt: new Date(snapshot.issuedAtMs),
      expiresAt: new Date(snapshot.expiresAtMs),
    }) as AuthorityGrant;
    snapshots.set(grant, snapshot);
    return grant;
  };
}

/** True only for a grant this process issued. */
export function isIssuedAuthorityGrant(value: unknown): value is AuthorityGrant {
  return typeof value === 'object' && value !== null && snapshots.has(value);
}

/** The issue-time snapshot of a genuine grant, or `undefined` for anything else. Core-internal. */
export function snapshotOf(value: unknown): AuthorityGrantSnapshot | undefined {
  return typeof value === 'object' && value !== null ? snapshots.get(value) : undefined;
}
