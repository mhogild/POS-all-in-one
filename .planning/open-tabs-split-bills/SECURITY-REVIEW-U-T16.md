# Security review: U-T16 (`GET /api/receipts/:transactionId/lines`, read-only line picker feed)

**Date:** 2026-12-22 · **By:** security-architect · **Code read at:** `ba7647e` (diff vs `2289d2c`) · D-1449 follow-up review of exactly this one addition.

**Verdict: PROCEED.** The new route is a read-only GET inside the existing loopback bearer boundary, scoped to this company + this register + non-void sales, and adds no write, no approval and no new post-sale route. All 183 pin/scan/API tests pass (`npx vitest run tests/till/server tests/checkout/till-server`, 11 files, EXIT=0).

## 1. Trust boundary / exposure vs `GET /api/receipts/:transactionId`

**No widening.** The server still binds the literal `127.0.0.1` (`apps/till/server/server.ts:51`, `LISTEN_HOST`), and every route except tiles and sign-in resolves the bearer BEFORE content type, key, body or service (`server.ts:231`; pinned in `session-routes.test.ts` AC 1, which now includes the new route in `protectedRoutes` — no bearer → 401 `NOT_SIGNED_IN`, no service method runs). The new route is `auth: 'bearer'` exactly like the existing receipt route. What it returns — lineId, nr, description, amounts, qnt — is a decomposition of the same sale the existing `GET /api/receipts/:transactionId` already renders as receipt text to the same signed-in operator on the same register; `storedReceipt` is scoped to this company and the new route is scoped to this company AND this register (strictly narrower). The line-level detail is what the partial-refund picker needs to name `correctsLineId`; it goes only to the existing approved `POST /api/corrections` (U-A4b, manager PIN). No new principal, no new data class, no new sink.

## 2. Tenancy / register scoping

**Holds.** `receiptLines` (`src/checkout/service.ts`) first loads the owner row and returns `undefined` (→ 404) unless `company_id = ctx.companyId` AND `cash_register_id = ctx.cashRegisterId` AND `amnt_tp = 'C'` AND NOT `void_transaction`. Lines are then selected with `transaction_id = $1 AND amnt_tp = 'C'`. Another company's or another register's sale — and any void or correction row — 404s. This is the same scope as `recentReceipts` (the reprint list), so the picker can only offer lines of a sale the list already shows. Test evidence: `server.test.ts` "U-T16: GET …/lines returns the sale's own lines" (unknown id 404, upper-case id resolves via lower-case compare, line Σ = sale total) and `correction-route.test.ts` U-T16 loop test (unknown id 404, no bearer 401).

## 3. Pin amendment

**Exact, denylist intact.** `session-routes.test.ts` AC 10/13 now lists exactly `GET /api/receipts/:transactionId/lines` added to the frozen allow-list (one entry, named with its U-T16 purpose), and `server.test.ts` PLAN_ROUTES likewise. The denylist regex `/correct|void|refund|discount|lock|pin|employee|bootstrap|recover|role|manage|grant|authori|annul|retur|rabat/i` is unchanged; the new GET route contains none of those tokens, and the only exemptions remain exactly `POST /api/corrections` and `POST /api/drawer/recover`. The probed 404 paths (`/api/receipts/<uuid>/void`, `/api/corrections/extra`, …) still bite.

## 4. Injection / abuse surface

**None new.** Path param goes through the existing `id()` validator (`routes.ts:149`): `ID = /^[0-9a-f]{8}-…-[0-9a-f]{12}$/i` else 404, then lower-cased — no path traversal or wildcard possible; the web client also `encodeURIComponent`s. Both SQL statements are parameterized (`$1`), no string interpolation of user input; `nr` ordering uses `char_length(nr), nr COLLATE "C"` (the D-1448 numeric-order rule), never `nr DESC`. Read-only: `server.test.ts` "GET never writes" now includes the new route and asserts the journal row count is unchanged. Rate/abuse: a GET of a random uuid costs one indexed lookup and 404s; same as the existing receipt route.

## 5. D-107 untouched

**Confirmed.** Still exactly one correction route (`POST /api/corrections`); the new route is a GET, so the "no other post-sale route" boundary scan is unchanged and passing. No void, refund-by-other-means or discount route exists; the header comment in `routes.ts` was updated to name the addition as read-only and D-107-preserving.

## Required changes

None.

team-note: the line picker's data flow (read lines → POST /api/corrections kind 'partial_refund' with manager PIN) stays inside the U-A4b approval boundary; no additional gate needed.
