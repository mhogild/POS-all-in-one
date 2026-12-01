/**
 * Manager authorisation — minting the `AuthorityGrant`. AUTH-DESIGN §4.1, §4.2, §4.4; build unit U-A4a
 * (D-467 human-approved S-1 design; D-473, D-474, D-477, D-478, D-499).
 *
 * `authoriseAction` is the ONLY issuer of grants: it claims `src/core/authority.ts`'s one-shot issuer at
 * module load. Order, each step refusing before the next:
 *   1. shape: ids are uuids, `action` is in the closed set, `bind` matches the action;
 *   2. `requestedBy` is a genuine, live operator context of this registry, at this company and register
 *      (`attributionFrom`, U-A3) — checked BEFORE the PIN, so a dead context costs no attempt;
 *   3. the approver's PIN through `verifyEmployeePin` (U-A2b: counters, escalating locks, equal cost);
 *   4. the approver re-read: active, role `manager`.
 * Then a frozen, branded grant: UUID v7 `grantId`, `issuedAt` on the server clock, `expiresAt` + 60 s,
 * `selfApproved` when approver = requester (§4.4, D-474).
 *
 * The grant is not yet spent: `src/core` spends it at step A-1 of the frozen order (§4.3), re-checking
 * expiry and the approver under the transaction. Nothing here journals; the approval event is A-1's.
 *
 * NO PIN in any result, error or event. The clock is server-owned (D-499 g): `authoriseActionAt` takes
 * one and is for tests only — not in the barrel. NOT HERE (U-A4b): the service layer, the approval-token
 * registry, `findRecordedTransaction`. **Exposing a correction or void through any route, IPC, UI or CLI needs its own S-1
 * exposure approval (AUTH-DESIGN §7, U-A7d)**; `authoriseAction` is exposed only through a reviewed route unit meeting
 * PLAN-AUTH-UNITS §5 (D-499 (h) is retired, D-582).
 */
import { uuidv7 } from '../checkout/ids';
import {
  claimAuthorityGrantIssuer,
  isAuthorityAction,
  type AuthorityAction,
  type AuthorityBind,
  type AuthorityGrant,
} from '../core/authority';
import type { Db } from '../db/port';
import type { PepperPort } from './pepper';
import { StaffAuthError, verifyEmployeePinAt } from './pin-attempts';
import { attributionFrom, type OperatorContext, type OperatorSessionRegistry } from './session';

const issueGrant = claimAuthorityGrantIssuer();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuthoriseActionDeps {
  readonly pepper: PepperPort;
  /** The registry `requestedBy` was minted by (U-A3). */
  readonly sessions: OperatorSessionRegistry;
}

export interface AuthoriseActionInput {
  readonly companyId: string;
  readonly cashRegisterId: string;
  /** The manager whose tile was tapped (D-468). Never derived from the PIN. */
  readonly approverEmployeeId: string;
  readonly pin: string;
  readonly action: AuthorityAction;
  /** The client-minted `eventId` of the one write this grant authorises. */
  readonly forEventId: string;
  readonly requestedBy: OperatorContext;
  /** `{ correctsTransactionId }` for a correction, `{}` for a void, string values only otherwise. */
  readonly bind: AuthorityBind;
}

export type AuthoriseActionResult =
  | { readonly ok: true; readonly grant: AuthorityGrant }
  | { readonly ok: false; readonly reason: 'rejected' }
  | { readonly ok: false; readonly reason: 'locked'; readonly lockedUntil: Date }
  | { readonly ok: false; readonly reason: 'not-a-manager' }
  | { readonly ok: false; readonly reason: 'throttled'; readonly retryAfterMs: number };

function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new StaffAuthError('invalid-input', `${field} is not a uuid`);
  return value.toLowerCase();
}

/** The bind each action takes. Core re-derives the expected bind for the actions it spends (§4.3). */
function acceptBind(action: AuthorityAction, bind: unknown): AuthorityBind {
  if (typeof bind !== 'object' || bind === null || Array.isArray(bind)) throw new StaffAuthError('invalid-input', 'bind is not an object');
  const entries = Object.entries(bind);
  if (entries.some(([, value]) => typeof value !== 'string')) throw new StaffAuthError('invalid-input', 'bind values must be strings');
  const keys = entries.map(([key]) => key).sort().join(',');
  if (action === 'correction.full_cancellation' || action === 'correction.partial_refund') {
    if (keys !== 'correctsTransactionId') throw new StaffAuthError('invalid-input', `bind for ${action} is { correctsTransactionId }`);
    return { correctsTransactionId: uuid((bind as { correctsTransactionId: unknown }).correctsTransactionId, 'bind.correctsTransactionId') };
  }
  if (action === 'sale.void' && keys !== '') throw new StaffAuthError('invalid-input', 'bind for sale.void is {}');
  // U-T8a (6-A/6-B = A, D-1128): order.line_void binds { orderId, orderLineId } or { orderId } (a clear);
  // order.close_unpaid binds { orderId }. All values uuids, validated here before any PIN attempt.
  if (action === 'order.line_void' || action === 'order.close_unpaid') {
    const expected = action === 'order.line_void' ? ['orderId', 'orderId,orderLineId'] : ['orderId'];
    if (!expected.includes(keys)) throw new StaffAuthError('invalid-input', `bind for ${action} is ${expected.join(' or ')}`);
    const bind: Record<string, string> = {};
    for (const [k, v] of entries) bind[k] = uuid(v, `bind.${k}`);
    return bind as AuthorityBind;
  }
  return Object.fromEntries(entries) as AuthorityBind;
}

/** Approver PIN + role → a grant for one write (§4.2). Server clock. See the file header for the order. */
export async function authoriseAction(db: Db, deps: AuthoriseActionDeps, input: AuthoriseActionInput): Promise<AuthoriseActionResult> {
  return authoriseActionAt(db, deps, { ...input, now: new Date() });
}

/** @internal TESTS ONLY — `authoriseAction` on an explicit clock. Not in the barrel (D-499 g). */
export async function authoriseActionAt(
  db: Db,
  deps: AuthoriseActionDeps,
  input: AuthoriseActionInput & { readonly now: Date },
): Promise<AuthoriseActionResult> {
  if (typeof input !== 'object' || input === null) throw new StaffAuthError('invalid-input', 'input is not an object');
  const companyId = uuid(input.companyId, 'companyId');
  const cashRegisterId = uuid(input.cashRegisterId, 'cashRegisterId');
  const approverEmployeeId = uuid(input.approverEmployeeId, 'approverEmployeeId');
  const forEventId = uuid(input.forEventId, 'forEventId');
  if (!isAuthorityAction(input.action)) throw new StaffAuthError('invalid-input', 'action is not an AuthorityAction');
  const bind = acceptBind(input.action, input.bind);
  if (!(input.now instanceof Date) || Number.isNaN(input.now.getTime())) throw new StaffAuthError('invalid-input', 'now is not a valid Date');

  // Throws OperatorSessionError: look-alike / other registry, ended or idle, other company or register.
  const requester = attributionFrom(deps.sessions, input.requestedBy, { companyId, cashRegisterId });

  const verdict = await verifyEmployeePinAt(db, {
    companyId,
    employeeId: approverEmployeeId,
    pin: input.pin,
    registerId: cashRegisterId,
    pepper: deps.pepper,
    now: input.now,
  });
  if (!verdict.ok) return verdict;

  const [approver] = await db.query<{ role: string; deactivated_at: unknown }>(
    'SELECT role, deactivated_at FROM employee WHERE id = $1 AND company_id = $2',
    [approverEmployeeId, companyId],
  );
  if (approver === undefined || approver.deactivated_at !== null) return { ok: false, reason: 'rejected' };
  if (approver.role !== 'manager') return { ok: false, reason: 'not-a-manager' };

  const grant = issueGrant({
    grantId: uuidv7(),
    companyId,
    cashRegisterId,
    action: input.action,
    forEventId,
    bind,
    approverEmployeeId,
    requestedByEmployeeId: requester.employeeId,
    issuedAt: input.now,
  });
  return { ok: true, grant };
}
