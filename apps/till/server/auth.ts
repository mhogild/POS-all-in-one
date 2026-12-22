/**
 * The till server's ONE door to PIN sign-in and operator sessions — build unit U-A7b (PLAN-AUTH-UNITS §4.2, §5, §8 SA-2/SA-5;
 * AUTH-DESIGN §3). ⛔ S-1 surface: this file puts PIN verification on HTTP for the first time. It is inside the human's
 * approved design (D-229) and transport answer (D-421) ONLY while all of these stay true:
 *
 *   * loopback `127.0.0.1`, the imported `guard()`, `SECURITY_HEADERS`, the in-memory dev DB (all in `server.ts` / `boot.ts`);
 *   * the register is ALWAYS `ctx.cashRegisterId`: no function here takes a register id from a request;
 *   * every PIN check is `signIn` -> `verifyEmployeePin` (the U-A2c throttle, then the U-A2b lock rules); nothing here
 *     calls `verifyPin`/`hashNewPin` and nothing here is a second path to a PIN check;
 *   * the token leaves this file only in `signIn`'s result; it is read only by `bearerToken` below, from `Authorization`;
 *   * no PIN, token or header is ever logged, thrown or put in a message.
 *
 * `tests/staff/n1-guard.test.ts` lists this file in `ALLOWED_IN_FILE` for exactly `signIn`, `resolveOperator`, `signOut`
 * (D-796 pattern, replaces the D-691 `boot.ts` exception). It may export none of them, and uses each ONLY as a direct call.
 * What it exports is a narrow object (`TillAuth`) whose methods cannot take a register, a time or an employee id the client chose
 * other than the tapped tile's.
 */
import type { IncomingHttpHeaders } from 'node:http';

import type { Db } from '../../../src/db/port';
import type { SessionDto, StaffTileDto } from '../shared/api';
import {
  getEmployee, listEmployees, resolveOperator, signIn, signOut, validateOperator,
  type Employee, type OperatorContext, type OperatorSessionRegistry, type PepperPort,
} from '../../../src/staff';

/** 43 base64url characters = 256 bits (U-A3). Anything else is "no token". */
const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

/**
 * THE one reader of the `Authorization` header in `apps/till/server` (SA-5 (5): a source scan pins that). A missing, duplicated,
 * differently-cased or malformed header is "absent". The `Cookie` header is never read anywhere in the till server.
 */
export function bearerToken(headers: IncomingHttpHeaders): string | undefined {
  const value = headers.authorization;
  if (typeof value !== 'string') return undefined;
  return BEARER.exec(value)?.[1];
}

/** First name plus the surname's first letter and a dot (G-5): "Anna D.". Never the surname, never an `empId`. */
export function displayNameOf(e: Pick<Employee, 'firstName' | 'surName'>): string {
  const initial = Array.from(e.surName.trim())[0];
  return initial === undefined ? e.firstName : `${e.firstName} ${initial.toLocaleUpperCase('da')}.`;
}

export type SignInOutcome =
  | { readonly kind: 'ok'; readonly token: string; readonly session: SessionDto }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'locked'; readonly lockedUntil: Date }
  | { readonly kind: 'throttled'; readonly retryAfterMs: number };

export interface TillAuth {
  /** Active employees, first name + surname initial, ordered by display name. No role, no `empId`, no PIN flag (SA-5 (4)). */
  tiles(): Promise<StaffTileDto[]>;
  /** The tapped tile + the typed PIN. The caller has already checked the PIN's SHAPE (SA-2). */
  startSession(employeeId: string, pin: string): Promise<SignInOutcome>;
  /** Bearer token -> the live operator (refreshing idle), or `undefined` (unknown, idle, other register: all one answer). */
  resolve(token: string): OperatorContext | undefined;
  /** D-1466: the validate-only resolve — same checks, but does NOT refresh idle (the kitchen poll route). */
  resolveNoRefresh(token: string): OperatorContext | undefined;
  session(operator: OperatorContext): Promise<SessionDto>;
  /** The tile name of one of the company's employees, active or not (who parked an order); null if unknown. */
  displayName(employeeId: string): Promise<string | null>;
  /** The lock button: ends the session (`locked`) and journals it. */
  endSession(token: string): Promise<void>;
}

export interface TillAuthDeps {
  readonly db: Db;
  readonly sessions: OperatorSessionRegistry;
  readonly pepper: PepperPort;
  readonly companyId: string;
  readonly cashRegisterId: string;
}

export function createTillAuth(deps: TillAuthDeps): TillAuth {
  const { db, sessions, pepper, companyId, cashRegisterId } = deps;
  const sessionOf = async (operator: OperatorContext): Promise<SessionDto> => {
    const employee = await getEmployee(db, companyId, operator.employeeId);
    return {
      operator: { employeeId: operator.employeeId, displayName: employee === null ? '' : displayNameOf(employee), role: operator.role },
      idleSeconds: sessions.idleTimeoutSeconds(companyId),
    };
  };
  return {
    async tiles() {
      const all = await listEmployees(db, companyId); // active only
      return all
        .map((e) => ({ employeeId: e.id, displayName: displayNameOf(e) }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'da') || (a.employeeId < b.employeeId ? -1 : 1));
    },
    async startSession(employeeId, pin) {
      const result = await signIn(db, sessions, { companyId, cashRegisterId, employeeId, pin, pepper });
      if (result.ok) return { kind: 'ok', token: result.token, session: await sessionOf(result.context) };
      if (result.reason === 'locked') return { kind: 'locked', lockedUntil: result.lockedUntil };
      if (result.reason === 'throttled') return { kind: 'throttled', retryAfterMs: result.retryAfterMs };
      return { kind: 'rejected' }; // 'rejected': a wrong PIN, an unknown/other-company/deactivated employee, no usable PIN — one answer (SA-5 (6))
    },
    resolve(token) {
      const resolved = resolveOperator(sessions, { token, cashRegisterId });
      return resolved.ok ? resolved.context : undefined;
    },
    resolveNoRefresh(token) {
      const resolved = validateOperator(sessions, { token, cashRegisterId });
      return resolved.ok ? resolved.context : undefined;
    },
    session: sessionOf,
    async displayName(employeeId) {
      const employee = await getEmployee(db, companyId, employeeId);
      return employee === null ? null : displayNameOf(employee);
    },
    async endSession(token) {
      await signOut(db, sessions, { token, cashRegisterId });
    },
  };
}
