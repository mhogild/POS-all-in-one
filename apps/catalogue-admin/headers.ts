/**
 * The four security headers of AC-20 — item 3, build unit U-C5.
 *
 * CSP: same-origin by default; no script at all (`script-src 'none'` — the admin is server-rendered
 * and needs none), no plugins, no `<base>` rewriting, never framed, forms post only to itself.
 *
 * Sent on EVERY response the admin writes: pages, redirects, static files, and every error page
 * (403, 404, 405, 413, 415, 500). `server.ts` has one `send` function and it always applies these.
 *
 * Deliberately absent, and asserted absent by `tests/catalogue/admin/server.test.ts`: every
 * `Access-Control-*` header. The admin is same-origin only; no other origin may read it (D-163).
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Content-Security-Policy': "default-src 'self'; base-uri 'none'; script-src 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
});
