/**
 * The security headers of AC-20 (the four, plus `Cache-Control: no-store` since U-A6) — item 3, build unit U-C5.
 *
 * CSP: same-origin by default; no script at all (`script-src 'none'` — the admin is server-rendered
 * and needs none), no plugins, no `<base>` rewriting, never framed, forms post only to itself.
 *
 * Sent on EVERY response the admin writes: pages, redirects, static files, and every error page
 * (403, 404, 405, 413, 415, 500). `server.ts` has one `send` function and it always applies these.
 *
 * REFERRER POLICY is `same-origin`, NOT `no-referrer` (D-388). Under `no-referrer` the Fetch spec
 * ("append a request `Origin` header") makes a browser send `Origin: null` on every form POST, even a
 * same-origin one, and `guard()` rightly refuses `null`: every write in a real browser was a 403.
 * `same-origin` still sends no referrer to any other origin, and lets the browser send the real origin.
 *
 * Deliberately absent, and asserted absent by `tests/catalogue/admin/server.test.ts`: every
 * `Access-Control-*` header. The admin is same-origin only; no other origin may read it (D-163).
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; script-src 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  // U-A6: pages now depend on a session cookie, and the sign-in page holds a PIN form; nothing is cached.
  'Cache-Control': 'no-store',
});
