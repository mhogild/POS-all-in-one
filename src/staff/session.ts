/**
 * Operator session on a shared tablet — AUTH-DESIGN §3, §5; build unit U-A3 (D-467 human-approved S-1 design;
 * D-468, D-472, D-475, D-477, D-499).
 *
 * WHAT IT IS. A signed-in operator is an `OperatorContext`, minted ONLY here (WeakSet brand, the F-2 pattern of
 * `src/core/finalise.ts`) and reached from the till by an opaque 256-bit token (`randomBytes(32)`, base64url) that
 * the page holds in memory. Till-facing services take the context and derive attribution with `attributionFrom`;
 * the till never sends an employee id as a string (§3). `src/core` keeps plain ids (D-477).
 *
 * THE RULES (§3, D-472):
 *   - bound to one register: a token presented with another `cashRegisterId` is refused;
 *   - ends on idle (default 60 s; per-company 15–300 s), another employee signing in on that register
 *     (`switched`), the lock button (`locked`), deactivation (`endSessionsForEmployee`), or server restart;
 *   - every start and end is journalled: `staff.signed_in` `{ cashRegisterId }` and `staff.signed_out` `{ reason }`
 *     (§5), `employee_id` = the operator, `saft_event_type` = the type name (the pointer, D-498), UUID v7.
 *
 * TOKENS NEVER LEAVE THIS MODULE EXCEPT TO THE CALLER OF `signIn`. The registry stores only SHA-256(token) and is
 * a `Map` keyed by that digest, so a lookup never compares the secret byte by byte (the digest of a guess is
 * unrelated to the digest of the real token, so lookup timing reveals nothing usable). No token, digest or PIN is
 * placed in any event, error or log.
 *
 * THE CLOCK IS SERVER-OWNED (D-499 g): the registry reads `new Date()` itself; nothing exported takes a time.
 * `createOperatorSessionRegistryWithClock` is for tests only and is not in the barrel.
 *
 * SERVER RESTART = EMPTY REGISTRY. Sessions live in process memory only: a restart signs everyone out with no
 * `staff.signed_out` event (and any not-yet-written idle sign-outs are lost). That is the design (§3), not a bug;
 * the next `staff.signed_in` on that register is the proof the old session was gone.
 *
 * IDLE IS LAZY. A session is ended the moment it is found idle (by `resolveOperator` or a sweep); its
 * `staff.signed_out` (`idle`) is written at the next `signIn`/`signOut`/`endSessionsForEmployee`/
 * `sweepOperatorSessions`, with `occurred_at` = the instant it went idle, not the instant it was noticed.
 *
 * Throttled per register before any transaction or scrypt (`register-throttle.ts`, U-A2c).
 * Exposure only through a reviewed route unit meeting PLAN-AUTH-UNITS §5. D-499 (h) retired 2026-10-31 at
 * integration (merge-queue row 35, D-582): throttle ACs 3, 5 and 9 green on the integrated head; D-499 (a)–(g) stay in force.
 * NOT HERE: grants/approvals (U-A4); any transport.
 */
import { createHash, randomBytes } from 'node:crypto';
import { asEventId } from '../contract/types';
import { uuidv7 } from '../checkout/ids';
import type { Db } from '../db/port';
import { append } from '../journal/repository';
import type { PepperPort } from './pepper';
import { verifyEmployeePin, type EmployeePinResult } from './pin-attempts';

/** Schema version of the `staff.signed_in` / `staff.signed_out` payloads (§5, "Payload v1"). */
export const SESSION_EVENT_SCHEMA_VERSION = 1;
export const DEFAULT_IDLE_SECONDS = 60;
export const MIN_IDLE_SECONDS = 15;
export const MAX_IDLE_SECONDS = 300;

const TOKEN_BYTES = 32;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OperatorRole = 'staff' | 'manager';
/** §5 payload v1 — a closed set. `role_changed` added by U-A3 (coordinator decision; 1.17.0 unmerged). */
export type SignedOutReason = 'idle' | 'switched' | 'locked' | 'deactivated' | 'role_changed';
/** The reasons `endSessionsForEmployee` accepts. */
export type EmployeeSessionEndReason = Extract<SignedOutReason, 'deactivated' | 'role_changed'>;

declare const operatorContextBrand: unique symbol;

/** A signed-in operator. Only `signIn` creates one; `isOperatorContext` tells a real one from a look-alike. */
export interface OperatorContext {
  readonly companyId: string;
  readonly cashRegisterId: string;
  readonly employeeId: string;
  /** From the `employee` row at sign-in, never from the client. */
  readonly empId: string;
  /** Snapshot at sign-in; a role change ends the session (U-A5 calls `endSessionsForEmployee`). */
  readonly role: OperatorRole;
  readonly [operatorContextBrand]: true;
}

export type OperatorSessionErrorCode =
  | 'invalid-input'
  | 'not-an-operator-context'
  | 'session-ended'
  | 'context-mismatch'
  | 'journal-not-written';

/** A refusal of the CALL. Messages name codes and ids only — never a token, digest or PIN. */
export class OperatorSessionError extends Error {
  constructor(readonly code: OperatorSessionErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'OperatorSessionError';
  }
}

/** Opaque handle. Its state lives in a module-private WeakMap, so a look-alike object has none. */
export interface OperatorSessionRegistry {
  /** The company setting of §3: whole seconds, 15–300. Throws `invalid-input` otherwise. */
  setIdleTimeoutSeconds(companyId: string, seconds: number): void;
  idleTimeoutSeconds(companyId: string): number;
}

interface Session {
  readonly key: string;
  readonly context: OperatorContext;
  readonly locationId: string;
  lastActivityAt: number;
}

interface PendingSignOut {
  readonly context: OperatorContext;
  readonly locationId: string;
  readonly reason: SignedOutReason;
  readonly occurredAt: Date;
}

interface RegistryState {
  readonly now: () => Date;
  readonly idleSeconds: Map<string, number>;
  readonly byKey: Map<string, Session>;
  readonly byRegister: Map<string, string>;
  pending: PendingSignOut[];
  /** employeeId → count of `endSessionsForEmployee` calls; a sign-in that straddles one never registers. */
  readonly revocations: Map<string, { epoch: number; reason: SignedOutReason }>;
  readonly registerQueues: Map<string, Promise<void>>;
}

const minted = new WeakSet<object>();
const ended = new WeakSet<object>();
/** context → its session; `attributionFrom` re-checks liveness and idle through it. */
const sessionOf = new WeakMap<object, { readonly state: RegistryState; readonly session: Session }>();
const states = new WeakMap<object, RegistryState>();

/** A new, empty registry on the server clock. One per process; a restart starts empty. */
export function createOperatorSessionRegistry(): OperatorSessionRegistry {
  return createOperatorSessionRegistryWithClock(() => new Date());
}

/** @internal TESTS ONLY — a registry on an explicit clock. Not in the barrel (D-499 g). */
export function createOperatorSessionRegistryWithClock(now: () => Date): OperatorSessionRegistry {
  const state: RegistryState = {
    now,
    idleSeconds: new Map(),
    byKey: new Map(),
    byRegister: new Map(),
    pending: [],
    revocations: new Map(),
    registerQueues: new Map(),
  };
  const registry: OperatorSessionRegistry = Object.freeze({
    setIdleTimeoutSeconds(companyId: string, seconds: number): void {
      const id = uuid(companyId, 'companyId');
      if (!Number.isInteger(seconds) || seconds < MIN_IDLE_SECONDS || seconds > MAX_IDLE_SECONDS) {
        throw new OperatorSessionError('invalid-input', `idle timeout must be whole seconds ${MIN_IDLE_SECONDS}–${MAX_IDLE_SECONDS}`);
      }
      state.idleSeconds.set(id, seconds);
    },
    idleTimeoutSeconds(companyId: string): number {
      return state.idleSeconds.get(uuid(companyId, 'companyId')) ?? DEFAULT_IDLE_SECONDS;
    },
  });
  states.set(registry, state);
  return registry;
}

/**
 * @internal Throws `OperatorSessionError('invalid-input')` unless `registry` was made by `createOperatorSessionRegistry`.
 * Lets `manage.ts` refuse a mis-wired `deps.sessions` BEFORE it commits (D-738). Not in the barrel.
 */
export function assertOperatorSessionRegistry(registry: unknown): asserts registry is OperatorSessionRegistry {
  stateOf(registry as OperatorSessionRegistry);
}

function stateOf(registry: OperatorSessionRegistry): RegistryState {
  const state = states.get(registry);
  if (state === undefined) throw new OperatorSessionError('invalid-input', 'not an OperatorSessionRegistry');
  return state;
}

/** Validates and lower-cases a uuid, so a register id compares the same whatever its case. */
function uuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID.test(value)) throw new OperatorSessionError('invalid-input', `${field} is not a uuid`);
  return value.toLowerCase();
}

function digest(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function deadlineOf(state: RegistryState, session: Session): number {
  return session.lastActivityAt + (state.idleSeconds.get(session.context.companyId) ?? DEFAULT_IDLE_SECONDS) * 1000;
}

/** Ends a session in memory NOW (fail-closed) and queues its event; the event is written by `flush`. */
function endSession(state: RegistryState, session: Session, reason: SignedOutReason, occurredAt: Date): void {
  state.byKey.delete(session.key);
  if (state.byRegister.get(session.context.cashRegisterId) === session.key) state.byRegister.delete(session.context.cashRegisterId);
  ended.add(session.context);
  state.pending.push({ context: session.context, locationId: session.locationId, reason, occurredAt });
}

function expireIdle(state: RegistryState): void {
  const now = state.now().getTime();
  for (const session of [...state.byKey.values()]) {
    const deadline = deadlineOf(state, session);
    if (now >= deadline) endSession(state, session, 'idle', new Date(deadline));
  }
}

async function appendSessionEvent(
  tx: Db,
  e: { context: OperatorContext; locationId: string; type: 'staff.signed_in' | 'staff.signed_out'; occurredAt: Date; payload: object },
): Promise<void> {
  const { inserted } = await append(tx, {
    eventId: asEventId(uuidv7()),
    companyId: e.context.companyId,
    locationId: e.locationId,
    cashRegisterId: e.context.cashRegisterId,
    employeeId: e.context.employeeId,
    eventType: e.type,
    occurredAt: e.occurredAt,
    payload: e.payload,
    schemaVersion: SESSION_EVENT_SCHEMA_VERSION,
    // The pointer (the type name), never the 13003/13004 code — that lives on its `basics` row (D-498).
    saftEventType: e.type,
    saftPredefinedBasicId: null,
  });
  if (!inserted) throw new OperatorSessionError('journal-not-written', `${e.type} event was not inserted`);
}

const writeSignedOut = (tx: Db, p: PendingSignOut) =>
  appendSessionEvent(tx, { context: p.context, locationId: p.locationId, type: 'staff.signed_out', occurredAt: p.occurredAt, payload: { reason: p.reason } });

/**
 * Runs `write` in one transaction together with every queued sign-out. The batch is claimed synchronously
 * (so two concurrent flushes never write the same event) and put back if the transaction fails.
 */
async function flush(db: Db, state: RegistryState, write?: (tx: Db) => Promise<void>): Promise<void> {
  const batch = state.pending;
  state.pending = [];
  if (batch.length === 0 && write === undefined) return;
  try {
    await db.transaction(async (tx) => {
      for (const p of batch) await writeSignedOut(tx, p);
      if (write !== undefined) await write(tx);
    });
  } catch (error) {
    state.pending = batch.concat(state.pending);
    throw error;
  }
}

/** Serialises sign-ins per register, so two of them cannot both find the register empty. */
async function serialise<T>(state: RegistryState, registerId: string, fn: () => Promise<T>): Promise<T> {
  const previous = state.registerQueues.get(registerId) ?? Promise.resolve();
  let release!: () => void;
  const tail = previous.then(() => new Promise<void>((resolve) => (release = resolve)));
  state.registerQueues.set(registerId, tail);
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (state.registerQueues.get(registerId) === tail) state.registerQueues.delete(registerId);
  }
}

export interface SignInInput {
  readonly companyId: string;
  readonly cashRegisterId: string;
  /** The employee whose tile was tapped (D-468). */
  readonly employeeId: string;
  readonly pin: string;
  readonly pepper: PepperPort;
}

export type SignInResult =
  | { readonly ok: true; readonly token: string; readonly context: OperatorContext }
  | Exclude<EmployeePinResult, { readonly ok: true }>;

/**
 * Tile + PIN → a session (§3). Order:
 *   1. `verifyEmployeePin` (its own transaction: count, lock, lock event — U-A2b). Not ok → that answer, no event.
 *   2. Per register, serialised: re-read the employee (still active? `emp_id`, `role`) and the register's location.
 *   3. End the register's current session (`switched`) and any idle ones, in memory, now.
 *   4. ONE transaction: every queued `staff.signed_out`, then `staff.signed_in`. On failure: no session; the
 *      ended sessions stay ended and their events stay queued.
 *   5. Only after commit: mint the context and token and register the session — unless
 *      `endSessionsForEmployee` ran for this employee meanwhile, in which case the session is ended at once
 *      (queued `staff.signed_out` with that reason) and the answer is `rejected`.
 */
export async function signIn(db: Db, registry: OperatorSessionRegistry, input: SignInInput): Promise<SignInResult> {
  const state = stateOf(registry);
  const companyId = uuid(input.companyId, 'companyId');
  const cashRegisterId = uuid(input.cashRegisterId, 'cashRegisterId');
  const employeeId = uuid(input.employeeId, 'employeeId');
  const epoch = state.revocations.get(employeeId)?.epoch ?? 0;

  const verdict = await verifyEmployeePin(db, { companyId, employeeId, pin: input.pin, registerId: cashRegisterId, pepper: input.pepper });
  if (!verdict.ok) return verdict;

  return serialise(state, cashRegisterId, async () => {
    const rows = await db.query<{ emp_id: string; role: OperatorRole; deactivated_at: unknown; location_id: string }>(
      `SELECT e.emp_id, e.role, e.deactivated_at, r.location_id
         FROM employee e JOIN cash_register r ON r.company_id = e.company_id AND r.id = $3
        WHERE e.id = $1 AND e.company_id = $2`,
      [employeeId, companyId, cashRegisterId],
    );
    const row = rows[0];
    if (row === undefined || row.deactivated_at !== null) return { ok: false, reason: 'rejected' } as const;

    const at = state.now();
    expireIdle(state);
    const previousKey = state.byRegister.get(cashRegisterId);
    const previous = previousKey === undefined ? undefined : state.byKey.get(previousKey);
    if (previous !== undefined) endSession(state, previous, 'switched', at);

    const context = Object.freeze({ companyId, cashRegisterId, employeeId, empId: row.emp_id, role: row.role }) as OperatorContext;
    await flush(db, state, (tx) =>
      appendSessionEvent(tx, { context, locationId: row.location_id, type: 'staff.signed_in', occurredAt: at, payload: { cashRegisterId } }),
    );
    minted.add(context);

    const token = randomBytes(TOKEN_BYTES).toString('base64url');
    const session: Session = { key: digest(token), context, locationId: row.location_id, lastActivityAt: at.getTime() };
    const revoked = state.revocations.get(employeeId);
    if (revoked !== undefined && revoked.epoch !== epoch) {
      ended.add(context);
      state.pending.push({ context, locationId: row.location_id, reason: revoked.reason, occurredAt: state.now() });
      await flush(db, state);
      return { ok: false, reason: 'rejected' } as const;
    }
    sessionOf.set(context, { state, session });
    state.byKey.set(session.key, session);
    state.byRegister.set(cashRegisterId, session.key);
    return { ok: true, token, context } as const;
  });
}

export interface ResolveOperatorInput {
  readonly token: unknown;
  readonly cashRegisterId: unknown;
}

export type OperatorRefusal = 'unknown-token' | 'wrong-register' | 'idle';

export type OperatorResolution =
  | { readonly ok: true; readonly context: OperatorContext }
  | { readonly ok: false; readonly reason: OperatorRefusal };

function find(state: RegistryState, input: ResolveOperatorInput): Session | { readonly ok: false; readonly reason: OperatorRefusal } {
  if (typeof input.token !== 'string' || !TOKEN_SHAPE.test(input.token)) return { ok: false, reason: 'unknown-token' };
  const session = state.byKey.get(digest(input.token));
  if (session === undefined) return { ok: false, reason: 'unknown-token' };
  const deadline = deadlineOf(state, session);
  if (state.now().getTime() >= deadline) {
    endSession(state, session, 'idle', new Date(deadline));
    return { ok: false, reason: 'idle' };
  }
  const register = typeof input.cashRegisterId === 'string' ? input.cashRegisterId.toLowerCase() : undefined;
  if (register !== session.context.cashRegisterId) {
    // A token seen at another register has left its page: treat it as compromised and end the session.
    // Journalled as `locked` (the closed §5 set has no better fit; review fix, U-A3).
    endSession(state, session, 'locked', state.now());
    return { ok: false, reason: 'wrong-register' };
  }
  return session;
}

/**
 * The till's token + its register → the operator, or a refusal. Checks, in order: token shape and lookup
 * (`unknown-token`), idle on the server clock (`idle` — the session ends here), register (`wrong-register` —
 * the session ENDS too, journalled `locked`). Success refreshes `lastActivityAt`. Writes nothing; an idle end is journalled
 * by the next flush (see the file header).
 */
export function resolveOperator(registry: OperatorSessionRegistry, input: ResolveOperatorInput): OperatorResolution {
  const state = stateOf(registry);
  const found = find(state, input);
  if (!('key' in found)) return found;
  found.lastActivityAt = state.now().getTime();
  return { ok: true, context: found.context };
}

/**
 * D-1466: the validate-only bearer resolve — `resolveOperator`'s exact checks (token shape and lookup,
 * idle on the server clock, register; an idle end and a wrong-register end still end the session) but
 * WITHOUT refreshing `lastActivityAt`. For poll routes whose only job is "may this screen still look",
 * so an open screen does not keep the operator signed in. Restrictive direction only: nothing here
 * lives longer, one refresh is removed.
 */
export function validateOperator(registry: OperatorSessionRegistry, input: ResolveOperatorInput): OperatorResolution {
  const state = stateOf(registry);
  const found = find(state, input);
  if (!('key' in found)) return found;
  return { ok: true, context: found.context };
}

/** The "lock" button: ends the session (`locked`) and journals it. A refused token is answered like `resolveOperator`. */
export async function signOut(db: Db, registry: OperatorSessionRegistry, input: ResolveOperatorInput): Promise<OperatorResolution> {
  const state = stateOf(registry);
  const found = find(state, input);
  if (!('key' in found)) {
    await flush(db, state);
    return found;
  }
  endSession(state, found, 'locked', state.now());
  await flush(db, state);
  return { ok: true, context: found.context };
}

/**
 * Ends every session of `employeeId` on every register and journals each with `reason` (§3: deactivation and
 * role change end sessions). U-A5 calls this after its own commit. A sign-in of this employee still in flight is
 * refused at its step 5.
 */
export async function endSessionsForEmployee(
  db: Db,
  registry: OperatorSessionRegistry,
  input: { readonly employeeId: string; readonly reason: EmployeeSessionEndReason },
): Promise<{ readonly ended: number }> {
  const state = stateOf(registry);
  const employeeId = uuid(input.employeeId, 'employeeId');
  if (input.reason !== 'deactivated' && input.reason !== 'role_changed') {
    throw new OperatorSessionError('invalid-input', 'reason must be deactivated or role_changed');
  }
  state.revocations.set(employeeId, { epoch: (state.revocations.get(employeeId)?.epoch ?? 0) + 1, reason: input.reason });
  expireIdle(state);
  const at = state.now();
  const mine = [...state.byKey.values()].filter((s) => s.context.employeeId === employeeId);
  for (const session of mine) endSession(state, session, input.reason, at);
  await flush(db, state);
  return { ended: mine.length };
}

/** Expires idle sessions and writes every queued `staff.signed_out`. Safe to call on a timer. */
export async function sweepOperatorSessions(db: Db, registry: OperatorSessionRegistry): Promise<void> {
  const state = stateOf(registry);
  expireIdle(state);
  await flush(db, state);
}

/** True only for a context minted by `signIn` in this process. */
export function isOperatorContext(value: unknown): value is OperatorContext {
  return typeof value === 'object' && value !== null && minted.has(value);
}

/**
 * The checkout lane's hook (§3, D-477): the attribution a till-facing service passes to `src/core`. Safe to call
 * on a context held across awaits. Refuses, by throwing `OperatorSessionError`:
 *   - `not-an-operator-context`: a look-alike, or a context minted by another registry;
 *   - `session-ended`: the session has ended (switch, lock, deactivation, role change), or its idle deadline
 *     has passed on the registry clock — then it is ended here and its `idle` sign-out queued;
 *   - `context-mismatch`: its company or register is not the `expected` one.
 * Does not refresh `lastActivityAt` (only `resolveOperator` does). `empId` is the employee row's, read at
 * sign-in — never a value the client sent.
 */
export function attributionFrom(
  registry: OperatorSessionRegistry,
  context: OperatorContext,
  expected: { readonly companyId: string; readonly cashRegisterId: string },
): { readonly employeeId: string; readonly empId: string } {
  const state = stateOf(registry);
  const owned = isOperatorContext(context) ? sessionOf.get(context) : undefined;
  if (owned === undefined || owned.state !== state) {
    throw new OperatorSessionError('not-an-operator-context', 'attribution needs a context minted by signIn on this registry');
  }
  const { session } = owned;
  if (ended.has(context) || state.byKey.get(session.key) !== session) throw new OperatorSessionError('session-ended', `operator session of ${context.employeeId} has ended`);
  const deadline = deadlineOf(state, session);
  if (state.now().getTime() >= deadline) {
    endSession(state, session, 'idle', new Date(deadline));
    throw new OperatorSessionError('session-ended', `operator session of ${context.employeeId} has gone idle`);
  }
  if (uuid(expected.companyId, 'companyId') !== context.companyId || uuid(expected.cashRegisterId, 'cashRegisterId') !== context.cashRegisterId) {
    throw new OperatorSessionError('context-mismatch', 'operator context is for another company or register');
  }
  return { employeeId: context.employeeId, empId: context.empId };
}
