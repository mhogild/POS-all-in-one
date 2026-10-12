/**
 * The till server's security headers — item 4, U-K5b (PLAN §3 U-K5b, D-421 under S-1-A, D-388).
 *
 * Sent on EVERY response `server.ts` writes: the page, static assets, every `/api/*` answer, every error,
 * and the raw answer to a request Node's parser refused.
 *
 * CSP, verbatim from PLAN §3 U-K5b: only this origin's scripts, styles, images and fetches; no plugins,
 * no `<base>` rewriting, never framed, no form posts at all (the UI posts JSON through `fetch`).
 * REFERRER POLICY is `same-origin`, not `no-referrer` (D-388): under `no-referrer` a browser sends
 * `Origin: null` on same-origin writes and `guard()` rightly refuses `null`.
 *
 * Deliberately absent, and asserted absent by the tests: every `Access-Control-*` header (no CORS, ever).
 */
export const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; "
  + "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'";

export const SECURITY_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Content-Security-Policy': CSP,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Cache-Control': 'no-store',
});
