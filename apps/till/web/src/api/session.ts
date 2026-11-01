// U-A7c: the till's session client (PLAN-AUTH-UNITS §4.3, SA-6). The bearer token lives in THIS module's variable
// and nowhere else: not React state, not localStorage/sessionStorage/IndexedDB, not a cookie, not a URL (a reload
// means signing in again, D-884). The PIN is a function argument that is never stored, logged or retried: a sign-in
// failure is shown, never re-sent (a retry would be a second PIN attempt, SA-6 (2)). Nothing here is fired by a timer.
import type { OperatorDto, SignInRequestDto, SignInResponseDto, StaffTileDto } from '../../../shared/api';

let token: string | null = null;
const listeners = new Set<() => void>();

/** True while a token is held (the UI only asks; it never reads the token). */
export const hasToken = (): boolean => token !== null;
/** SA-6 (3): drop the token (Lås, Skift, any 401, the idle mirror). */
export function dropToken(): void {
  token = null;
}
/** Test seam only: the unit tests assert the token is attached and dropped; production code never calls this. */
export function setTokenForTest(t: string | null): void {
  token = t;
}

/** The token is attached ONLY to same-origin `/api/` paths (AC 8): never to an absolute URL, `//host` or anything else. */
export function isSameOriginApiPath(path: string): boolean {
  if (!path.startsWith('/api/')) return false;
  try {
    const base = typeof location === 'undefined' ? 'http://localhost' : location.origin;
    return new URL(path, base).origin === new URL(base).origin;
  } catch {
    return false;
  }
}
/** `{ Authorization }` for an `/api/` path while signed in; otherwise nothing. */
export function bearerHeaders(path: string): Record<string, string> {
  return token !== null && isSameOriginApiPath(path) ? { Authorization: `Bearer ${token}` } : {};
}

/** The http client calls this on a 401 `NOT_SIGNED_IN`: drop the token, tell the app (it shows the tile screen). */
export function signedOutByServer(): void {
  dropToken();
  for (const l of [...listeners]) l();
}
export function onSignedOutByServer(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export async function fetchTiles(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<StaffTileDto[]> {
  const res = await fetchImpl('/api/staff/tiles', { method: 'GET', credentials: 'same-origin', cache: 'no-store' });
  const body: unknown = await res.json().catch(() => undefined);
  const tiles = (body as { tiles?: unknown } | undefined)?.tiles;
  if (!res.ok || !Array.isArray(tiles)) throw new Error('tiles');
  // SA-6 (4): only employeeId and displayName are ever read.
  return tiles.flatMap((t) => {
    const o = t as Partial<StaffTileDto>;
    return typeof o.employeeId === 'string' && typeof o.displayName === 'string' ? [{ employeeId: o.employeeId, displayName: o.displayName }] : [];
  });
}

export type SignInResult =
  | { kind: 'ok'; operator: OperatorDto; idleSeconds: number }
  | { kind: 'rejected' }
  | { kind: 'locked'; lockedUntil: number }
  | { kind: 'throttled'; retryAfterMs: number }
  | { kind: 'error' };

/** ONE attempt, never retried. On success the token is held here; the caller gets the operator and the idle rule only. */
export async function signIn(employeeId: string, pin: string, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<SignInResult> {
  const req: SignInRequestDto = { employeeId, pin };
  let res: Response;
  try {
    res = await fetchImpl('/api/session/sign-in', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(req), credentials: 'same-origin', cache: 'no-store' });
  } catch {
    return { kind: 'error' };
  }
  const body = (await res.json().catch(() => undefined)) as Partial<SignInResponseDto> & { code?: string; lockedUntil?: string; retryAfterMs?: number } | undefined;
  if (res.ok) {
    if (!body || typeof body.token !== 'string' || !body.operator || typeof body.operator.displayName !== 'string' || typeof body.idleSeconds !== 'number') return { kind: 'error' };
    token = body.token;
    return { kind: 'ok', operator: body.operator, idleSeconds: body.idleSeconds };
  }
  if (res.status === 401 && body?.code === 'PIN_REJECTED') return { kind: 'rejected' };
  if (res.status === 423 && body?.code === 'EMPLOYEE_LOCKED' && typeof body.lockedUntil === 'string') {
    const t = Date.parse(body.lockedUntil);
    if (Number.isFinite(t)) return { kind: 'locked', lockedUntil: t };
  }
  if (res.status === 429 && body?.code === 'REGISTER_THROTTLED' && typeof body.retryAfterMs === 'number') return { kind: 'throttled', retryAfterMs: body.retryAfterMs };
  return { kind: 'error' };
}

/** "Lås": end the session on the server, then drop the token whatever the result (SA-6 (3)). */
export async function signOut(fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<void> {
  const path = '/api/session/sign-out';
  try {
    await fetchImpl(path, { method: 'POST', headers: { ...JSON_HEADERS, ...bearerHeaders(path) }, body: '{}', credentials: 'same-origin', cache: 'no-store' });
  } catch {
    /* the token goes either way */
  } finally {
    dropToken();
  }
}
