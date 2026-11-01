/**
 * The request guard — item 3, build unit U-C5 (AC-20, D-163, D-168).
 *
 * Pure. `server.ts` calls it FIRST on every request, before static files and before routing.
 *
 * The admin binds to 127.0.0.1 (`server.ts`) and sits behind a manager sign-in (U-A6); this guard stays
 * as defence in depth, and it is the CSRF defence (cookies ignore ports, so SameSite does not separate
 * loopback ports):
 *
 *   * HOST: the `Host` header must be exactly `127.0.0.1:<port>` or `localhost:<port>`, where
 *     `<port>` is the port the connection actually arrived on. Anything else is 403: a missing Host,
 *     a wrong port, and above all a DNS-rebinding name such as `evil.example:<port>` (a hostile page
 *     whose name resolves to 127.0.0.1 still sends its own name as Host).
 *   * ORIGIN ON WRITES: any method other than GET/HEAD must carry an `Origin` that is the SAME origin
 *     as the Host it came with (`http://` + Host). A missing Origin, `null`, a foreign site, or the
 *     other loopback spelling (127.0.0.1 vs localhost are different origins to a browser) is 403.
 *     This is the CSRF defence, with or without a session cookie.
 *
 * Method names are compared exactly as received (Node upper-cases nothing for us): a lowercase
 * `get` is not GET, so it is treated as a write and needs an Origin. That is the stricter reading.
 */
export type GuardInput = { method: string; host: string | undefined; origin: string | undefined; port: number };
export type GuardResult = { ok: true } | { ok: false; status: 403 };

const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD']);
const DENY: GuardResult = Object.freeze({ ok: false, status: 403 });
const ALLOW: GuardResult = Object.freeze({ ok: true });

export function guard(input: GuardInput): GuardResult {
  const { port } = input;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return DENY;
  const host = input.host?.toLowerCase();
  if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return DENY;
  if (SAFE_METHODS.has(input.method)) return ALLOW;
  if (input.origin !== `http://${host}`) return DENY;
  return ALLOW;
}
