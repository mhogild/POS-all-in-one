/**
 * Matching and spending an `AuthorityGrant` — moved out of `finalise.ts` (U-A4a, A-1) so that the order
 * session (item 6, U-T8a) calls the SAME code and there is no third copy (SECURITY-REVIEW-U-T8A condition 11).
 *
 * `matchAndSpend` is the one call a caller makes: it matches the grant against what the caller expects
 * and then spends it, so matching cannot be skipped. Matching reads only the issue-time snapshot
 * (`snapshotOf`), never the grant object's own fields. Spending is inside the caller's transaction:
 * not expired on the server clock, not dated in the future, the approver re-read `FOR SHARE` and still an
 * active manager, then single use — the approval is appended with `event_id = grantId`, and an existing row
 * means the grant was spent. Payload v1 per AUTH-DESIGN §5; `employee_id` = approver.
 *
 * Refusals are `AuthoritySpendError`s with the codes `finalise.ts` has always thrown (`finalise.ts` turns
 * them into `FinaliseError`, same code, field and text). They name codes, fields and ids only; a grant
 * carries no PIN, so none can be echoed.
 *
 * `src/staff/manage.ts` keeps its own copy on purpose (different locking, and `src/staff` may import only
 * `src/core/authority.ts`); it is logged in BACKLOG.md.
 */
import type { EventId, EventType } from '../contract/types';
import type { Db } from '../db/port';
import { append } from '../journal/repository';
import { snapshotOf, type AuthorityGrantSnapshot } from './authority';

const AUTHORITY_APPROVED = 'authority.approved' satisfies EventType;

/** A grant `issuedAt` more than this ahead of the server clock is refused (D-507, D-736). */
export const AUTHORITY_CLOCK_SKEW_MS = 5_000;

export type AuthoritySpendReason =
  | 'not-issued' | 'mismatch' | 'expired' | 'future-dated' | 'approver-revoked' | 'already-spent';

export class AuthoritySpendError extends Error {
  constructor(
    readonly code: string,
    readonly field: string,
    readonly detail: string,
    readonly reason: AuthoritySpendReason,
  ) {
    super(`authority: ${field}: ${detail} [${code}]`);
    this.name = 'AuthoritySpendError';
  }
}

/** What the write being authorised is: every field must equal the grant's. */
export interface GrantExpectation {
  readonly action: string;
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly forEventId: string;
  readonly bind: Readonly<Record<string, string>>;
  /** `null` never matches (a write with no employee has no requester). */
  readonly requestedByEmployeeId: string | null;
}

const mismatch = (field: string): AuthoritySpendError =>
  new AuthoritySpendError('authority-mismatch', `authority.${field}`, 'the grant does not authorise this write.', 'mismatch');

/**
 * No DB. A genuine grant (issued in this process) that is exactly the write described: action, company,
 * register, event, bind keys and values, and requester. `expected === undefined` is a write no grant can
 * authorise (the action then fails after the genuineness check). Expiry is NOT checked here.
 */
export function matchGrant(raw: unknown, expected: GrantExpectation | undefined): AuthorityGrantSnapshot {
  const grant = snapshotOf(raw);
  if (grant === undefined) {
    throw new AuthoritySpendError('authority-grant-not-issued', 'authority', 'is not a grant issued by authoriseAction in this process.', 'not-issued');
  }
  if (expected === undefined || grant.action !== expected.action) throw mismatch('action');
  if (grant.companyId !== expected.companyId) throw mismatch('companyId');
  if (grant.cashRegisterId !== expected.cashRegisterId) throw mismatch('cashRegisterId');
  if (grant.forEventId !== expected.forEventId) throw mismatch('forEventId');
  const keys = Object.keys(grant.bind);
  if (keys.length !== Object.keys(expected.bind).length || keys.some((key) => grant.bind[key] !== expected.bind[key])) {
    throw mismatch('bind');
  }
  if (expected.requestedByEmployeeId === null || grant.requestedByEmployeeId !== expected.requestedByEmployeeId) {
    throw mismatch('requestedByEmployeeId');
  }
  return grant;
}

/**
 * **A-1, inside the transaction.** Not expired on the server clock (`deps.now()`); the approver re-read
 * `FOR SHARE` and still an active manager (revocation between approve and use wins, and a concurrent
 * demotion waits for this commit); then single use.
 */
export async function spendAuthority(
  tx: Db,
  deps: { readonly now: () => Date },
  grant: AuthorityGrantSnapshot,
  locationId: string | null,
): Promise<void> {
  const now = deps.now().getTime();
  if (!Number.isFinite(now) || now >= grant.expiresAtMs) {
    throw new AuthoritySpendError('authority-grant-expired', 'authority', 'the grant has expired; the manager must approve again.', 'expired');
  }
  // D-507 / D-736: a grant dated more than 5 s ahead of this server's clock was not issued by it.
  if (grant.issuedAtMs > now + AUTHORITY_CLOCK_SKEW_MS) {
    throw new AuthoritySpendError('authority-grant-not-issued', 'authority', 'the grant is dated in the future; the manager must approve again.', 'future-dated');
  }
  const [approver] = await tx.query<{ role: string; deactivated_at: unknown }>(
    'SELECT role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2 FOR SHARE',
    [grant.approverEmployeeId, grant.companyId],
  );
  if (approver === undefined || approver.deactivated_at !== null || approver.role !== 'manager') {
    throw new AuthoritySpendError(
      'authority-approver-revoked',
      'authority',
      `approver ${grant.approverEmployeeId} is no longer an active manager.`,
      'approver-revoked',
    );
  }
  const approval = await append(tx, {
    eventId: grant.grantId as EventId,
    companyId: grant.companyId,
    locationId,
    cashRegisterId: grant.cashRegisterId,
    employeeId: grant.approverEmployeeId,
    eventType: AUTHORITY_APPROVED,
    occurredAt: new Date(grant.issuedAtMs),
    payload: {
      action: grant.action,
      forEventId: grant.forEventId,
      requestedByEmployeeId: grant.requestedByEmployeeId,
      selfApproved: grant.selfApproved,
      bind: grant.bind,
    },
    schemaVersion: 1,
    // The pointer (the type name), never the 13999 code — that lives on its `basics` row (D-498).
    saftEventType: AUTHORITY_APPROVED,
    saftPredefinedBasicId: null,
  });
  if (!approval.inserted) {
    throw new AuthoritySpendError('authority-grant-already-used', 'authority', `grant ${grant.grantId} has already been spent.`, 'already-spent');
  }
}

/** Match, then spend: the one call a caller outside `finalise.ts` makes. */
export async function matchAndSpend(
  tx: Db,
  deps: { readonly now: () => Date },
  raw: unknown,
  expected: GrantExpectation,
  locationId: string | null,
): Promise<AuthorityGrantSnapshot> {
  const grant = matchGrant(raw, expected);
  await spendAuthority(tx, deps, grant, locationId);
  return grant;
}
