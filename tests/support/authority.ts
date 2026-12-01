/**
 * TEST SUPPORT ONLY (U-A4a) — mints a GENUINE `AuthorityGrant` through the real path: a signed-in requester
 * (`signIn`, U-A3) and a manager's PIN (`authoriseActionAt`, U-A2b counters). There is no forging seam in
 * `src/`; fixtures that record corrections or voids pay one PIN verify per grant.
 *
 * Lazily, per database handle: the requester's PIN credential, a synthetic manager employee with one, and one
 * operator session per (register, requester). The credential INSERTs are test support only — setting a PIN
 * is U-A5's. Every value is synthetic.
 */
import type { AuthorityAction, AuthorityBind, AuthorityGrant } from '../../src/core/authority';
import type { Db } from '../../src/db/port';
import { createDevTestPepperPort, encodePinCredential, hashNewPin, signIn, type OperatorContext, type PepperPort } from '../../src/staff';
import { authoriseActionAt } from '../../src/staff/authority';
import { createOperatorSessionRegistryWithClock, type OperatorSessionRegistry } from '../../src/staff/session';

export const AUTHORITY_PIN = '830516';
/** The synthetic approving manager every fixture grant names unless told otherwise. */
export const FIXTURE_MANAGER = { id: '018f7b00-0004-7000-8000-0000000000aa', empId: '9001' } as const;

export const fixturePepper: PepperPort = createDevTestPepperPort({
  keys: new Map([[1, Buffer.alloc(32, 0x3c)]]),
  currentVersion: 1,
  env: {},
});

interface PerDb {
  readonly sessions: OperatorSessionRegistry;
  readonly contexts: Map<string, OperatorContext>;
  readonly credentials: Set<string>;
}
const perDb = new WeakMap<Db, PerDb>();
const encoded = new Map<string, string>();

function stateFor(db: Db): PerDb {
  let state = perDb.get(db);
  if (state === undefined) {
    state = {
      sessions: createOperatorSessionRegistryWithClock(() => new Date('2026-06-01T09:00:00.000Z')),
      contexts: new Map(),
      credentials: new Set(),
    };
    perDb.set(db, state);
  }
  return state;
}

/** Gives `employeeId` a usable PIN credential (idempotent). */
export async function ensureCredential(db: Db, companyId: string, employeeId: string, role: 'staff' | 'manager'): Promise<void> {
  const state = stateFor(db);
  const key = `${companyId}/${employeeId}`;
  if (state.credentials.has(key)) return;
  let credential = encoded.get(`${key}/${role}`);
  if (credential === undefined) {
    const made = await hashNewPin({ pin: AUTHORITY_PIN, confirmation: AUTHORITY_PIN, role, companyId, employeeId }, fixturePepper);
    if (!made.ok) throw new Error('fixture PIN refused by policy');
    credential = encodePinCredential(made.credential);
    encoded.set(`${key}/${role}`, credential);
  }
  // B-fix-export L-1: the PK is `employee_id` alone, so `ON CONFLICT (employee_id) DO NOTHING` would
  // silently skip when the id is already credentialed under ANOTHER company — the fixture would then
  // have no credential here and the grant refused for a misleading reason. Throw on that conflict.
  const [existing] = await db.query<{ company_id: string }>(
    'SELECT company_id FROM employee_credential WHERE employee_id = $1', [employeeId]);
  if (existing !== undefined && existing.company_id !== companyId) {
    throw new Error(`fixture credential conflict: employee ${employeeId} already has a credential in company ${existing.company_id}, not ${companyId} (B-fix-export L-1)`);
  }
  await db.query(
    `INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set)
     VALUES ($1, $2, $3, '2026-05-01T08:00:00Z', false) ON CONFLICT (employee_id) DO NOTHING`,
    [employeeId, companyId, credential],
  );
  state.credentials.add(key);
}

/** The synthetic manager (idempotent). Created only in databases that need an approval. */
export async function ensureManager(db: Db, companyId: string, manager: { readonly id: string; readonly empId: string } = FIXTURE_MANAGER): Promise<void> {
  // B-fix-export L-1: keyed on (company, id) — the unique index `employee_company_id_id_key` — so a
  // second company reusing the fixture manager's id gets a loud PK violation instead of a silently
  // skipped insert (which left no manager here and a misleadingly refused grant).
  await db.query(
    `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at)
     VALUES ($1, $2, $3, 'Test', 'Leder', 'manager', '2026-05-01T08:00:00Z') ON CONFLICT (company_id, id) DO NOTHING`,
    [manager.id, companyId, manager.empId],
  );
  await ensureCredential(db, companyId, manager.id, 'manager');
}

/** A live operator context for `employeeId` at the register (signs in once per db). */
export async function operatorFor(db: Db, companyId: string, cashRegisterId: string, employeeId: string): Promise<{ context: OperatorContext; sessions: OperatorSessionRegistry }> {
  const state = stateFor(db);
  const key = `${cashRegisterId}/${employeeId}`;
  let context = state.contexts.get(key);
  if (context === undefined) {
    const [row] = await db.query<{ role: 'staff' | 'manager' }>('SELECT role FROM employee WHERE id = $1', [employeeId]);
    await ensureCredential(db, companyId, employeeId, row?.role ?? 'staff');
    const signed = await signIn(db, state.sessions, { companyId, cashRegisterId, employeeId, pin: AUTHORITY_PIN, pepper: fixturePepper });
    if (!signed.ok) throw new Error(`fixture sign-in refused: ${signed.reason}`);
    context = signed.context;
    state.contexts.set(key, context);
  }
  return { context, sessions: state.sessions };
}

export interface GrantRequest {
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly requesterEmployeeId: string;
  readonly action: AuthorityAction;
  readonly forEventId: string;
  readonly bind: AuthorityBind;
  /** Issue instant; defaults to the finalise fixture's `FIXED_NOW` so `deps().now` sees it as fresh. */
  readonly now?: Date;
  readonly approverEmployeeId?: string;
}

/** A genuine grant through `signIn` + `authoriseActionAt`. Throws if the fixture's PIN is refused. */
export async function grantFor(db: Db, request: GrantRequest): Promise<AuthorityGrant> {
  const approver = request.approverEmployeeId ?? FIXTURE_MANAGER.id;
  if (approver === FIXTURE_MANAGER.id) await ensureManager(db, request.companyId);
  const { context, sessions } = await operatorFor(db, request.companyId, request.cashRegisterId, request.requesterEmployeeId);
  const result = await authoriseActionAt(db, { pepper: fixturePepper, sessions }, {
    companyId: request.companyId,
    cashRegisterId: request.cashRegisterId,
    approverEmployeeId: approver,
    pin: AUTHORITY_PIN,
    action: request.action,
    forEventId: request.forEventId,
    requestedBy: context,
    bind: request.bind,
    now: request.now ?? new Date('2026-06-01T12:00:00.000Z'),
  });
  if (!result.ok) throw new Error(`fixture authorisation refused: ${result.reason}`);
  return result.grant;
}
