/**
 * Admin sessions — item 5, build unit U-A6 (PLAN-AUTH-UNITS §3.2, §8 SA-3; D-500 pattern).
 *
 * A server-side `Map` keyed by SHA-256(token): the token itself is never stored, so a heap or log
 * dump does not hold a usable credential. The token is 32 random bytes, base64url (43 characters),
 * minted here and never chosen by a client. Idle expiry is 15 minutes, sliding; the absolute cap is
 * 8 hours from creation. Both are checked lazily on the server clock. A restart clears everything.
 *
 * COOKIE PARSING FAILS CLOSED (SA-3.1). Cookies ignore ports, so a page on another loopback port can
 * plant a second `pos_catalogue_admin` with a longer `Path`. Only the exact name counts (no prefix
 * match); two pairs of that name, or a value that is not exactly 43 base64url characters, is NO session.
 */
import { createHash, randomBytes } from 'node:crypto';

export const ADMIN_SESSION_COOKIE = 'pos_catalogue_admin';
export const ADMIN_IDLE_MS = 15 * 60_000;
export const ADMIN_ABSOLUTE_MS = 8 * 60 * 60_000;

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface AdminOperator {
  readonly companyId: string;
  readonly employeeId: string;
  readonly displayName: string;
}

interface Entry {
  readonly who: AdminOperator;
  readonly createdAt: number;
  lastActivityAt: number;
}

declare const brand: unique symbol;
/** Opaque: only this module can make or read one. */
export interface AdminSessions {
  readonly [brand]: true;
}

class Registry implements AdminSessions {
  declare readonly [brand]: true;
  readonly entries = new Map<string, Entry>();
  constructor(readonly now: () => Date) {}
}

const digest = (token: string): string => createHash('sha256').update(token).digest('hex');

function registry(s: AdminSessions): Registry {
  if (!(s instanceof Registry)) throw new TypeError('not an AdminSessions');
  return s;
}

export function createAdminSessions(): AdminSessions {
  return new Registry(() => new Date());
}

/** TESTS ONLY: sessions on a caller's clock. `main.ts` never imports this (source-scan test). */
export function createAdminSessionsWithClock(now: () => Date): AdminSessions {
  return new Registry(now);
}

function expired(entry: Entry, at: number): boolean {
  return at - entry.lastActivityAt > ADMIN_IDLE_MS || at - entry.createdAt > ADMIN_ABSOLUTE_MS;
}

export type CookieRead =
  | { readonly kind: 'absent' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'token'; readonly token: string };

/** The admin cookie in a `Cookie` header: absent, invalid (duplicate or malformed), or one well-formed token. */
export function readAdminCookie(cookieHeader: string | undefined): CookieRead {
  if (cookieHeader === undefined) return { kind: 'absent' };
  const values: string[] = [];
  for (const pair of cookieHeader.split(';')) {
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    if (pair.slice(0, eq).trim() === ADMIN_SESSION_COOKIE) values.push(pair.slice(eq + 1).trim());
  }
  if (values.length === 0) return { kind: 'absent' };
  const only = values[0]!;
  if (values.length > 1 || !TOKEN_PATTERN.test(only)) return { kind: 'invalid' };
  return { kind: 'token', token: only };
}

/** Mints a session and returns the token. Drops every expired session first, so the map stays bounded. */
export function startAdminSession(s: AdminSessions, who: AdminOperator): string {
  const r = registry(s);
  const at = r.now().getTime();
  for (const [key, entry] of r.entries) if (expired(entry, at)) r.entries.delete(key);
  const token = randomBytes(32).toString('base64url');
  r.entries.set(digest(token), { who: { ...who }, createdAt: at, lastActivityAt: at });
  return token;
}

/** The signed-in operator for this `Cookie` header, refreshing the idle clock; `undefined` = no session. */
export function resolveAdminSession(s: AdminSessions, cookieHeader: string | undefined): AdminOperator | undefined {
  const r = registry(s);
  const cookie = readAdminCookie(cookieHeader);
  if (cookie.kind !== 'token') return undefined;
  const key = digest(cookie.token);
  const entry = r.entries.get(key);
  if (entry === undefined) return undefined;
  const at = r.now().getTime();
  if (expired(entry, at)) {
    r.entries.delete(key);
    return undefined;
  }
  entry.lastActivityAt = at;
  return entry.who;
}

/** Deletes the session the header names (if any). */
export function endAdminSession(s: AdminSessions, cookieHeader: string | undefined): void {
  const cookie = readAdminCookie(cookieHeader);
  if (cookie.kind === 'token') registry(s).entries.delete(digest(cookie.token));
}

/** Sessions held (tests: housekeeping). */
export function adminSessionCount(s: AdminSessions): number {
  return registry(s).entries.size;
}

/** `Set-Cookie` value that issues the session. No `Max-Age`/`Expires`, `Domain` or `Secure` (G-3). */
export const sessionCookie = (token: string): string => `${ADMIN_SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`;

/** `Set-Cookie` value that expires it. */
export const expiredSessionCookie = (): string => `${ADMIN_SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`;
