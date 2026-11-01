# PLAN-AUTH-UNITS — the units that put PIN sign-in on HTTP (item 5: U-A2c, U-A6, U-A7)

**Written:** 2026-10-31 by tech-lead, branch `plan/staff-auth-units` · **Status:** plan, no code ·
**Builds from:** `.planning/staff-authority/AUTH-DESIGN.md` §2–§6, §8 (human-approved S-1, D-229 / D-467) ·
**Decisions:** D-575…D-584 (this branch's `.planning/DECISIONS.md`).
**Read before this file:** AUTH-DESIGN §2.2, §3, §7, §8; D-168, D-388, D-421, D-499, D-500…D-516.

**Inputs read, as they are on `main` (`d800c61`):** `src/staff/{pin,pin-attempts,session,bootstrap,pepper,employees,index}.ts`,
`apps/till/server/{boot,server,routes,headers,static,main}.ts`, `apps/till/web/{src/api/http.ts,e2e/*,playwright.config.ts}`,
`apps/catalogue-admin/{boot,main,server,guard,headers,routes}.ts`, `src/checkout/service.ts`, `docs/CONTRACT.md`
(lines 375, 459). Not on `main`, read only for its interface: `lane/staff-ua5b:src/staff/authority.ts` (U-A4a,
in review) — it calls `verifyEmployeePinAt` with `registerId: cashRegisterId`, so a throttle inside that function covers it.

---

## §0 · What is S-1 here and what is not

**Not new stops.** U-A2c, U-A6 and U-A7a–c implement the approved design: §2.2 (throttle), §3 (sessions), §8
(U-A6 admin behind manager sign-in; U-A7 PIN pad and tiles). The "PIN entry over HTTP rides on checkout's S-1
transport answer" condition (§7) is met by D-229/D-421: loopback-only, origin guard, strict headers, in-memory
data, never deployed or tunnelled. These units **keep every one of those conditions**. Changing any of them
(bind address, LAN, tunnel, stored DB, CORS) is still a new S-1 question.

**One real S-1 item, deferred, not asked now.** D-421's yes excludes correction, refund and void routes on the
till server, and AUTH-DESIGN §7 says `recordCorrection` stays unreachable "until U-A4 merges **and** a route's own
exposure is approved". So the **approval dialog's write path (U-A7d)** needs a new S-1 answer for the route
itself. `security-architect` prepares that question when U-A7d is next. It is not asked now, because U-A4a and
U-A4b are not on `main` and no refund/void flow is specified (D-581).

**Design gaps.** These are questions for `security-architect`, not the human. Each has a default this plan
builds to, logged so the default ships if no answer comes. None widens the approved surface.
<!-- SA: answered by security-architect 2026-10-31 — G-1/G-4/G-7 D-595 (kept, with SA-1/SA-2); G-2 D-596 (kept, conditional, SA-4); G-3/G-6 D-597 (Origin guard kept; cookie binding + 8 h admin cap + non-password PIN field, SA-3); G-5 D-598 (role removed from tiles, SA-5). §8 is binding over this table. -->

| # | Gap the design does not cover | Default built (decision) |
|---|---|---|
| G-1 | The catalogue admin has no cash register, but `verifyEmployeePin` needs one for the throttle and for lock events. | `registerId: string \| null`; `null` means the company's single "back-office" throttle bucket, and lock events carry a null register and location, as `clearLock` and bootstrap events already do (D-577). |
| G-2 | Should an admin sign-in be journalled? 13003/13004 are register log-in/out codes, and the `staff.signed_in` payload is `{ cashRegisterId }`. | Not journalled in U-A6. No contract change and no migration. Per-employee locks caused through the admin **are** journalled (D-578). |
| G-3 | Cookies ignore ports. Every service on `127.0.0.1` gets the admin cookie, and `SameSite=Strict` does not separate `127.0.0.1:9999` from `:4317` (same site). | CSRF still rests on the existing exact-Origin guard (D-168), and a test pins that. The till server never logs or echoes request headers. The cookie name is distinctive. The cookie has no `Secure` flag (plain loopback HTTP) and no `Domain` (D-578). |
| G-4 | §1.1 says a throttled attempt "is refused before scrypt"; §2.2 says it "adds a 2 s delay". Should failures the core refuses (locked) count? | The throttle refuses with `retryAfterMs`. It never sleeps server-side. Every non-ok outcome counts; `throttled` refusals do not (D-576). |
| G-5 | `GET /api/staff/tiles` lists employee names to anything that reaches the loopback port, before anyone signs in. | Active employees only: first name plus surname initial, role and uuid. No `empId` and no "has a PIN" flag. Only test data exists until S-3 (D-583). |
| G-6 | Admin session lifetime: §8 sets 15 min idle and no absolute cap (the same shape as D-516 for the till). | 15 min idle only, as designed. Adding an absolute cap later is a one-line tightening. |
| G-7 | A lost sign-in response, when retried, is a second PIN attempt. | Accepted. Session routes bypass the idempotency reply cache, so a token is never stored in it (D-580). |

---

## §1 · Sequence, concurrency, sizes

```
U-A2c (throttle) ──► U-A6 (admin sign-in)          — parallel with U-A7a
                 └─► U-A7a (checkout attribution) ──► U-A7b (till session routes) ──► U-A7c (till web UI)
U-A4a + U-A4b on main  +  new S-1 answer (route exposure)  +  refund/void flow SPEC ──► U-A7d (approval dialog)  [BLOCKED]
```

| Unit | One line | Size (changed lines, incl. tests) | Depends on |
|---|---|---|---|
| **U-A2c** | §2.2 per-register throttle inside `verifyEmployeePinAt`, before any transaction or scrypt | ≈ 350 | `main` as is |
| **U-A6** | Catalogue admin behind manager sign-in: cookie session, 15 min idle, 401 on unauthenticated writes | ≈ 600 | U-A2c on `main` |
| **U-A7a** | Checkout service takes the signed-in operator per call. `TillContext` loses `employeeId`/`empId`. | ≈ 450 | U-A2c; U-A5b on `main` (D-516 F-1) or the fallback in §4.1 |
| **U-A7b** | Till server: tiles, sign-in/out, bearer-token middleware on every `/api/*`, sweep timer, dev staff seeding | ≈ 550 | U-A7a |
| **U-A7c** | Till web: tiles → PIN pad → till, lock/switch, idle return, e2e incl. existing specs signing in | ≈ 600 | U-A7b |
| U-A7d | Manager-approval dialog plus the combined-request route | — not planned here | §4.4 preconditions |

U-A7 exceeds 600 lines, so it is split into a/b/c (D-579). Concurrency: at most **2** test-running units at once
(D-551). U-A6 and U-A7a may run together. Every other unit runs alone.

**No unit has a migration.** U-A2c and U-A7a change the contract (marked **UNNUMBERED, PENDING R-2**; the
integrator numbers them on the then-current `main`). U-A6, U-A7b and U-A7c change apps only.

**Unit 0 / contract stub.** The shared contract is `src/staff` (on `main`) and the till's `apps/till/shared/api.ts`.
U-A2c is itself the stub for the PIN path (a type-level union member). U-A7b lands the `api.ts` DTOs for the
session routes **as its first commit**, before U-A7c starts (U-A7c is sequenced after U-A7b anyway).

---

## §2 · U-A2c — the §2.2 per-register throttle

**spec-ref:** AUTH-DESIGN §2.2, §1.1 ("refused **before** scrypt runs"), §8 U-A2 row; D-499 (h).
**Owned paths:** `src/staff/register-throttle.ts` (new), `src/staff/pin-attempts.ts`, `src/staff/session.ts`
(comment only), `src/staff/pin.ts` (comments only: lines 36 and 440), `src/staff/index.ts` (constants plus comment),
`tests/staff/register-throttle.test.ts` (new), `tests/staff/pin-attempts.test.ts` (additions), `docs/CONTRACT.md`
(the U-A2c paragraph plus lines 375/459). **If U-A4a is on `main` first:** also `src/staff/authority.ts` (one union member).

### 2.1 Where it hooks, and how a register is known before a session (D-575)
- **Hook: inside `verifyEmployeePinAt`.** That is the one function all three PIN paths reach: `signIn` → `verifyEmployeePin`,
  U-A4a's `authoriseActionAt` → `verifyEmployeePinAt`, and U-A6's admin sign-in → `verifyEmployeePin`. Hooking in
  `signIn` would leave manager approvals unthrottled.
- **State: module-private and process-wide** (in-memory, not journalled, gone on restart, per §2.2). A caller cannot
  forget to pass a throttle, so no caller can bypass it. Tests reset it through `@internal resetRegisterThrottleForTests()`.
  That function is not in the barrel, and a source scan (like D-508) keeps it out of `src/` and `apps/` importers.
- **The register is the server's own `cash_register.id`, never the request's.** Before any session exists, the till
  server knows its register from its boot context (`TillInstance.ctx.cashRegisterId`). No HTTP route accepts a
  register id from the client (U-A7b AC). The core keeps its rule: it validates the id against `cash_register`
  **before** touching the throttle, so the map can only ever hold real registers (bounded memory: registers plus
  one back-office bucket per company).
- **Key:** `companyId + ':' + (registerId ?? 'back-office')`, lower-cased.

### 2.2 The rule (D-576)
<!-- SA: the exact reserve/settle state machine is SA-1 in §8; it replaces this prose where they differ (AC 1, 2, 5 amended; AC 13 added; PIN-shape check and null-register company check added to the step order). -->
- **Count:** every attempt that reaches the transaction and does not return `ok: true` counts: `rejected` (wrong PIN
  or unusable credential), `locked`, and the attempt that sets a lock. `throttled` refusals do **not** count. An attempt
  that **throws** (pepper version missing D-482, corrupt credential D-484) does not count, so a server fault never
  throttles a register. Success removes only its own count. It does not clear the throttle.
- **In-flight attempts count pessimistically.** The count is reserved **synchronously** when the attempt passes the check
  (no `await` between check and reserve), then settled. N parallel requests therefore cannot all pass before any failure
  is recorded.
- **Trigger:** when a failure leaves ≥ **20** failures within the last **10 min** for the key,
  `throttledUntil = now + 10 min`. Every later qualifying failure moves it forward.
- **While `now < throttledUntil`:** an attempt is allowed only if `now ≥ nextAllowedAt`. An allowed attempt sets
  `nextAllowedAt = now + 2 s`. Otherwise the result is `{ ok: false, reason: 'throttled', retryAfterMs }`. Refused
  attempts do not move `nextAllowedAt`, so a spammer cannot push a real user out indefinitely: the effective cap is
  one attempt per 2 s.
- **Clock:** the same `now` the attempt uses (server-owned in `verifyEmployeePin`, injected only in the test `…At`
  variant, D-499 g).
- **Pruning:** on access, failures older than 10 min are dropped. An entry with none and no active throttle is deleted.

### 2.3 Frozen contract
```ts
// src/staff/register-throttle.ts
export const REGISTER_THROTTLE_FAILURES = 20;
export const REGISTER_THROTTLE_WINDOW_MS = 600_000;
export const REGISTER_THROTTLE_DELAY_MS = 2_000;
export const REGISTER_THROTTLE_DURATION_MS = 600_000;
/** @internal used only by pin-attempts.ts */
export function reserveAttempt(key: string, now: Date): { readonly ok: true; readonly ticket: object } | { readonly ok: false; readonly retryAfterMs: number };
/** @internal outcome 'failed' counts; 'succeeded' and 'faulted' remove the reservation. */
export function settleAttempt(ticket: object, outcome: 'failed' | 'succeeded' | 'faulted', now: Date): void;
/** @internal TESTS ONLY */
export function resetRegisterThrottleForTests(): void;

// src/staff/pin-attempts.ts — changed
export type EmployeePinResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'rejected' }
  | { readonly ok: false; readonly reason: 'locked'; readonly lockedUntil: Date }
  | { readonly ok: false; readonly reason: 'throttled'; readonly retryAfterMs: number };   // NEW
export interface VerifyEmployeePinInput {
  readonly companyId: string; readonly employeeId: string; readonly pin: string;
  readonly registerId: string | null;   // CHANGED: null = back-office surface (U-A6), D-577
  readonly pepper: PepperPort;
}
```
`SignInResult` inherits the new member through its `Exclude<…>`. `signIn` still refuses a null register (`invalid-input`).
**Order inside `verifyEmployeePinAt`** (it replaces the file-header list): 1. validate ids (a register id may be `null`);
2. a non-null register must exist in the company, else throw `unknown-register` (before the throttle); 3. `reserveAttempt`,
which returns `throttled` with **no transaction, no row lock, no scrypt**; 4. the unchanged U-A2b transaction; 5. `settleAttempt`
in a `finally` (failed / succeeded / faulted). A null register writes the `locked` event with `cashRegisterId` and `locationId` null.
**If U-A4a is on `main` first:** add `| { ok: false; reason: 'throttled'; retryAfterMs: number }` to `AuthoriseActionResult`.
Typecheck forces whichever unit lands second to do it.

**CONTRACT.md text, UNNUMBERED, PENDING R-2** (a new "Changed in 1.x.0" section):
> **U-A2c — per-register PIN throttle (AUTH-DESIGN §2.2).** Every PIN attempt (`verifyEmployeePin`, hence `signIn` and
> `authoriseAction`) is throttled per register: once a register has ≥ 20 non-successful attempts in 10 minutes, for the
> next 10 minutes at most one attempt per 2 s is checked. Others get `{ ok: false, reason: 'throttled', retryAfterMs }`
> before any transaction or scrypt, and are not counted. The state is in-memory, not journalled and reset on restart.
> `VerifyEmployeePinInput.registerId` may be `null` for a back-office surface with no register (one bucket per company;
> lock events then carry no register or location). This replaces "Per-register throttle (§2.2): not built" (§ U-A2b), and
> D-499 (h)'s "signIn stays unexposed" clause (§ U-A3), with: "exposure only through a reviewed route unit meeting
> PLAN-AUTH-UNITS §5".

### 2.4 Acceptance criteria
<!-- SA: AC 1, 2, 3, 5, 9 amended and AC 13 added by §8 SA-1. -->
1. 19 failures on a register in 10 min, then attempts at 1 ms intervals: none is `throttled`. The 20th failure starts the throttle.
2. With the throttle active: an attempt sooner than 2 s after the last allowed one returns `throttled` with `retryAfterMs` ∈ (0, 2000].
   An attempt at ≥ 2 s is checked.
3. **Ordering (the D-499 h test):** a `throttled` attempt makes **zero** counting-pepper calls (the `pepper.calls` proxy of
   `pin-attempts.test.ts`), leaves `employee_credential.failed_count` and `locked_until` unchanged, and writes no journal row.
   This holds even with the right PIN.
4. A `locked` employee's attempt still runs no scrypt (U-A2b test kept), and it counts toward the register's 20.
5. Burst: 40 parallel attempts with wrong PINs across 40 employees on a fresh register. At most 20 reach scrypt before the
   throttle; the rest return `throttled` (the reservation proof).
6. A thrown attempt (pepper version unavailable) does not count toward the 20.
7. The throttle ends 10 min after the last qualifying failure. Register B is unaffected by register A's throttle.
   Company X's back-office bucket is unaffected by company Y's.
8. `registerId: null` works end to end. Its lock event has null register and location and still carries `saft_event_type`.
   `signIn` with a null register throws `invalid-input`.
9. An unknown register throws `unknown-register` and creates no throttle entry (map size unchanged).
10. Resetting through `resetRegisterThrottleForTests` is imported by no file under `src/` or `apps/` (source scan).
    `REGISTER_THROTTLE_*` constants are in the barrel. The functions are not.
11. No PIN in any thrown message or result (the U-A1 grep test is extended to the new result).
12. The "NOT HERE" comments are replaced as §2.6 says, and the CONTRACT text lands in the same diff.

### 2.5 Verifier smoke (no browser — in-process, real PGlite)
On a migrated in-memory PGlite with one company, two registers, 25 employees with PINs and a counting pepper: make 20 wrong
attempts across employees on register A. The 21st (right PIN) at +100 ms returns `throttled` and the pepper count is unchanged.
At +2.1 s the right PIN returns `ok`. Register B returns `ok` throughout. Restart (new module instance via a fresh process)
clears the throttle. Dump every journal and credential column and grep for the PINs: no hit.

### 2.6 What this retires (D-582)
**D-499 (h)** retires at the merge of U-A2c to `main`, under one exact condition: **ACs 3, 5 and 9 are green on the
integrated head under the local gate (R-4a, PG17-unproven noted), and the same diff rewrites the comments below.**
Rewrite them; do not delete them. Each becomes: "Throttled per register before any transaction or scrypt
(`register-throttle.ts`, U-A2c). Exposure only through a reviewed route unit meeting PLAN-AUTH-UNITS §5."
- `src/staff/pin-attempts.ts:27` (the "NOT HERE: the per-register throttle" clause; sessions and U-A5 parts stay as they are)
- `src/staff/session.ts:33`
- `src/staff/index.ts:72`
- `src/staff/pin.ts:36` and `:440` (the "U-A2's caller must refuse … throttled" wording now names where)
- `docs/CONTRACT.md:375` and `:459`

After the merge, exposing `signIn` or `verifyEmployeePin` is permitted **only** by U-A6/U-A7b (or a later unit) under §5.
D-107 is untouched. `clearLock`, the employee setters and the bootstrap cores stay unexposed.

### 2.7 Security notes for the reviewer
Check that nothing awaits between the throttle check and the reservation. Check that `settleAttempt` runs in a
`finally`. Check that a null register cannot be reached from `signIn` or `authoriseAction`. Check that the map key
cannot be grown by unknown registers. Check that `throttled` is returned before `db.transaction`. The residual is
stated, not fixed: an attacker on the till can keep the register at 1 attempt per 2 s, which slows staff mid-rush
(§2.2 accepts this). A per-process throttle means two server processes have two buckets. That is fine in M1
(one server per store, C3).

### 2.8 Definition of Ready
- [x] spec-ref and testable ACs (above); out of scope stated (no route, no UI, no persistence).
- [x] No spike needed: a pure in-process state machine. The `pepper.calls` proxy for "no scrypt" is proven in U-A2b.
- [x] Contract stub = the type change itself; no migration.
- [ ] Branch off `main` that includes U-A3 (`1.21.0`) — true at `d800c61`.
- Review: security rubric (it is the gate on the first HTTP exposure).

---

## §3 · U-A6 — catalogue admin behind manager sign-in

**spec-ref:** AUTH-DESIGN §8 U-A6, §7 ("still 127.0.0.1"), §1.1 (no PIN in logs), §2 (via U-A2c); D-168 (expiry), D-388.
**Owned paths:** `apps/catalogue-admin/{auth.ts (new), pages/sign-in.ts (new), server.ts, routes.ts, guard.ts (comment),
headers.ts, boot.ts, main.ts, text-da.ts, html.ts (sign-out button + operator name in the banner)}`,
`apps/catalogue-admin/e2e-main.ts` (new, test-only entry), `tests/catalogue/admin/{auth.test.ts (new), server.test.ts,
routes.test.ts}`. No `src/` change.

### 3.1 Boot (D-578)
- `bootAdmin(port, opts)` creates, in the admin's own in-memory PGlite, **one synthetic manager** (`createEmployee`,
  role `manager`, `empId 'ADMIN-DEV'`, name "Leder – dev"). It also creates a dev pepper in memory
  (`createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 })`, which refuses
  `NODE_ENV=production`) and sets the PIN through U-A5a's `bootstrapManagerPin` (imported by path, which is allowed:
  this is host-side boot, §6.3).
- **Where the PIN comes from:** `main.ts` reads it **from the TTY with no echo, twice**, and re-prompts on a policy
  refusal. With no TTY it refuses to start. **Never from argv, env, a file or a default.** `e2e-main.ts` refuses
  unless `NODE_ENV === 'test'` and passes a fixed synthetic test PIN in code (the same status as the test pepper key).
- The admin's DB stays separate from the till's (it already is). Its manager and locks are its own.

### 3.2 Frozen contract — routes (all still behind `guard()` first)
<!-- SA: §8 SA-2 (PIN shape → 400 before the core), SA-3 (duplicate-cookie fail-closed, rotation on sign-in, ADMIN_ABSOLUTE_MS 8 h, expiry pruning, auth before body, PIN input is type=text + CSS mask — NOT type=password), SA-4 (no journalling only while the DB is throwaway in-memory). -->
| Method + path | Auth | Request | Response |
|---|---|---|---|
| `GET /log-ind` | none | — | 200 page: one radio tile per **active manager** (display name only), a `<input type="password" inputmode="numeric" autocomplete="off" maxlength="6" name="pin">`, `<form method="post" action="/log-ind">`. A query string is ignored entirely. |
| `POST /log-ind` | none | urlencoded `employeeId`, `pin` (exactly these keys) | **303** to `/` + `Set-Cookie`, or **401** page "Forkert PIN, eller ingen adgang." (wrong PIN, unknown, non-manager, deactivated — one text), or **423** page with the lock end time (`locked`), or **429** page + `Retry-After: <ceil s>` (`throttled`). Bad body → 400. |
| `POST /log-ud` | session | empty | 303 to `/log-ind`. The session is deleted, and `Set-Cookie` sets the cookie expired. Without a session: 303 too. |
| every existing `read` route (GET/HEAD) | session | — | No session → **303** to `/log-ind` (no `next=` parameter: no open redirect to test). |
| every existing `write` route (POST) | session | — | No session → **401** page "Du er ikke logget ind." Nothing is written and the handler is not called. |
| static allow-list | none | — | unchanged (the CSS must render the sign-in page) |

**Sign-in order:** strict body parse → the employee must be an active manager of the company. If not, it gets the
generic 401 **without a PIN check** (no scrypt and no count; the tile list already names the managers, so role is not
secret). Then `verifyEmployeePin(db, { companyId, employeeId, pin, registerId: null, pepper })`. Then re-read active plus
manager (a role race gets the same 401). Then mint the session.

**Session (`auth.ts`):** a token from `randomBytes(32)` in base64url, stored as a `Map` keyed by **SHA-256(token)** (the D-500
pattern). The value is `{ companyId, employeeId, displayName, lastActivityAt }`. **Idle is 15 min**, sliding on every
authenticated request, checked lazily on the server clock. There is no absolute cap (G-6). A restart clears it. A new
sign-in by the same manager does not end their other sessions (an admin is not register-bound).

**Cookie:** `pos_catalogue_admin=<token>; HttpOnly; SameSite=Strict; Path=/`. No `Max-Age` or `Expires` (a browser-session
cookie; the server enforces the 15 min), no `Domain`, no `Secure` (plain HTTP on loopback; G-3). Sign-out sends the
same name with `Max-Age=0`. A malformed or unknown cookie is treated as no session, and the response never says which.

```ts
// apps/catalogue-admin/auth.ts — frozen
export const ADMIN_SESSION_COOKIE = 'pos_catalogue_admin';
export const ADMIN_IDLE_MS = 15 * 60_000;
export interface AdminSessions { /* opaque */ }
export function createAdminSessions(now?: () => Date /* tests only via a separate factory, not exported to main */): AdminSessions;
export function startAdminSession(s: AdminSessions, who: { companyId: string; employeeId: string; displayName: string }): string; // returns the token
export function resolveAdminSession(s: AdminSessions, cookieHeader: string | undefined): { companyId: string; employeeId: string; displayName: string } | undefined; // refreshes activity
export function endAdminSession(s: AdminSessions, cookieHeader: string | undefined): void;
```
`AdminDeps` gains `sessions: AdminSessions` and `pepper: PepperPort`. `HandlerContext` gains `operator: { employeeId; displayName }`
for authenticated routes.

**Headers:** `SECURITY_HEADERS` gains `Cache-Control: no-store` (every response, including the sign-in page and redirects).
**Logging:** `server.ts:176` changes from logging the whole error object to the **class name only** (as the till does, D-436),
because a sign-in route now sits behind the same handler.

### 3.3 Acceptance criteria
1. **Unauthenticated write → 401** for **every** `kind: 'write'` route in `ROUTES` (table-driven over the whole table). The
   handler spy is never called and the DB is unchanged.
2. Unauthenticated GET of every `read` route → 303 to `/log-ind`. HEAD is the same, with no body.
3. Correct manager PIN → 303 `/`, with a `Set-Cookie` that has exactly `HttpOnly`, `SameSite=Strict` and `Path=/`, no
   `Domain`, no `Max-Age`. The cookie then authorises a write (303 PRG as today).
4. Wrong PIN, unknown employee, staff-role employee, deactivated manager: the same 401 body byte for byte. The staff-role
   and unknown cases make zero pepper calls.
5. The 5th wrong PIN → 423 with the lock end. A `staff.account_changed` `locked` event is written with null register and location.
6. The throttle is reachable: after 20 failures, the next attempt within 2 s → 429 with `Retry-After`, and zero pepper calls.
7. Idle: 15 min + 1 ms after the last request, the cookie gets 303/401. Activity at 14 min extends it.
8. `POST /log-ud` ends the session server-side: replaying the old cookie afterwards → 401 on a write.
9. **CSRF stays Origin-based:** a POST with a valid cookie and `Origin: http://127.0.0.1:<other port>` → 403. A missing
   Origin → 403 (the guard runs before auth).
10. No PIN in a URL: `GET /log-ind?pin=…&employeeId=…` verifies nothing (zero pepper calls). The sign-in form's method is POST.
11. No PIN, token or cookie value in any log line, page, or `Location` header (spy on `console.*` across the whole auth
    test file; grep the bodies).
12. `Cache-Control: no-store` and the existing four headers are on every response, including the 401/423/429 pages.
13. The bind is still the literal `127.0.0.1`. `guard.ts` logic is unchanged (diff shows comment-only).
14. `main.ts` with stdin not a TTY exits non-zero before listening. No env var or argv is read for a PIN (source scan).

### 3.4 Verifier smoke — real browser (D-388), required before READY
Start `npx tsx apps/catalogue-admin/e2e-main.ts` (NODE_ENV=test, fixture PIN) on 127.0.0.1. Use Chromium from
`apps/till/web`'s Playwright install, or a real Chrome; **not curl**.
1. Open `http://127.0.0.1:<port>/kategori`. The browser lands on `/log-ind` and shows the manager tile and a masked PIN field.
2. Type a wrong PIN. "Forkert PIN, eller ingen adgang." shows, and the URL has no PIN in it (check the address bar and history).
3. Type the right PIN. The overview shows with the manager's name and "Log ud" in the banner. DevTools → Application →
   Cookies shows `pos_catalogue_admin` with HttpOnly ✓, SameSite Strict, no Expires (Session).
   `document.cookie` in the console does not contain it.
4. Edit a product name and save. The save succeeds (303 → page shows the new name). **This is the D-388 check: a real
   browser form POST passes the Origin guard with the session.**
5. Press "Log ud". You are back on `/log-ind`. Browser Back plus re-submitting the edit form → the 401 page, and the name
   is unchanged on re-login.
6. From a page served on another loopback port (e.g. `python3 -m http.server` hosting a form that auto-posts to the admin),
   submit while signed in. Expect 403. Record whether the browser attached the cookie (it will: G-3 evidence).
7. Five wrong PINs → the lock message with a time. The server's stderr has no PIN and no token.
Record screenshots of steps 1, 3, 4 and 6 in the verify report.

### 3.5 What this retires
**D-168's expiry clause** ("until item 5 adds auth") is met at the merge of U-A6 with the step-4 smoke passed. The loopback,
guard and no-CORS conditions **stay** as defence in depth, and any change to bind, deployment or tunnelling still reopens S-1.
Rewrite the unauthenticated wording in `server.ts:3-7` and `guard.ts:4-16` ("no cookie or token exists to protect"). The
`CLAUDE.md` / RUN.md line "admin localhost-only and unauthenticated until item 5" is the driver's to update at integration.

### 3.6 Security notes for the reviewer
§5's transport rules all apply. U-A6-specific: confirm that auth runs **after** `guard()` and **before** static-or-route
dispatch for everything except the sign-in page, sign-in POST and CSS. Confirm the role pre-check happens before
`verifyEmployeePin`. Confirm the 401 body is identical across refusal causes. Confirm the cookie parser takes only the
exact cookie name (no prefix match) and caps its length at 43 characters (base64url of 32 bytes). Confirm no `next=`
redirect exists. Confirm `bootstrapManagerPin` is imported only by `boot.ts`. Confirm the e2e entry refuses outside
`NODE_ENV=test`. A §1 tripwire finding is due if any diff line changes `LISTEN_HOST`, `guard()` logic, or adds an
`Access-Control-*` header.

### 3.7 Definition of Ready
- [x] spec-ref, testable ACs, out of scope stated (no employee management UI, no PIN-set UI, no journalling of admin
  sign-in — G-2).
- [x] Spike: none needed. Cookie plus Origin behaviour on `http://127.0.0.1` in Chromium is the D-388-proven path. The
  verifier's step 4 is the end-to-end proof.
- [ ] U-A2c on `main` (it gives the `registerId: null` contract).
- [x] U-A5a cores on `main` (`bootstrapManagerPin`).
- Review: security rubric plus a `security-architect` read of G-1…G-3 before the coder starts. If it answers differently,
  the default is changed before the coder starts.

---

## §4 · U-A7 — the till: PIN pad, tiles, switch, timeout (split a/b/c; d blocked)

### 4.1 U-A7a — checkout attribution from the operator (src)
**spec-ref:** AUTH-DESIGN §3 ("Attribution: the till-facing services take an `OperatorContext` and derive `employeeId`/`empId`
from it — the till cannot send an employee id as a string"); D-477; retires D-405, supersedes D-438.
**Owned paths:** `src/checkout/service.ts`, `tests/checkout/**` (fixture: a real `signIn` helper in `tests/support/operator.ts`,
new), `apps/till/server/boot.ts` (signature fallout only), `docs/CONTRACT.md` (paragraph). This file belongs to lane checkout.
The precedent for a staff unit editing it is D-510. The driver is told at integration.

**Frozen contract:**
```ts
export interface TillContext { readonly companyId: string; readonly locationId: string; readonly cashRegisterId: string } // employeeId, empId REMOVED
export interface CheckoutDeps { /* as today */ readonly sessions: OperatorSessionRegistry }                              // NEW
export interface CheckoutService {
  view(): Promise<TillView>;
  current(): OrderState;
  addLine(req: AddLineRequest, operator: OperatorContext): Promise<OrderState>;
  updateLine(orderLineId: string, change: LineChange, operator: OperatorContext): Promise<OrderState>;
  removeLine(orderLineId: string, operator: OperatorContext): Promise<OrderState>;
  clear(operator: OperatorContext): Promise<OrderState>;
  finalise(tender: TenderRequest, operator: OperatorContext): Promise<FinaliseOutcome>;
  next(operator: OperatorContext): Promise<OrderState>;
  receipt(transactionId: string): Promise<string | undefined>;
}
```
Every method that takes `operator` first calls `attributionFrom(deps.sessions, operator, { companyId, cashRegisterId })`
(so it throws `OperatorSessionError` for an ended, idle, foreign or look-alike context). It then uses that
`employeeId` for the journal event and that `empId` for finalise and payments. `updateLine`/`removeLine` journal nothing
but still require a live operator (authorisation, not attribution). Mid-sale switch (§3): `sale.started` carries the
first operator, and `finaliseSale` the finalising one. No new error code: the service maps `OperatorSessionError` to
`CheckoutError('NOT_SIGNED_IN')`, a **new `CheckoutErrorCode` member** (contract text below; `src/checkout/errors.ts:8-14` and the till server status map gain it). `FINALISE_REFUSED`'s
"no attributed employee" branch is deleted (it is unreachable now).

<!-- SA: §8 SA-7 — the fallback re-check covers addLine, clear, finalise and next; one new CheckoutErrorCode, no new error class. -->
**D-516 F-1 gate:** U-A7a is the first consumer of `attributionFrom` on a write path. It merges **only after U-A5b is on
`main`** (deactivation and role change end sessions). **Fallback, if U-A5b slips:** `finalise` re-reads `employee.deactivated_at`
for the attributed id inside its transaction and refuses with `NOT_SIGNED_IN` when it is set. The coder builds the fallback
only if told to at assignment.

**CONTRACT.md, UNNUMBERED, PENDING R-2:**
> **U-A7a — checkout takes the signed-in operator.** `TillContext` no longer carries `employeeId`/`empId`. Every mutating
> `CheckoutService` method takes an `OperatorContext` (U-A3), and attribution comes only from `attributionFrom`. A dead or
> foreign context is `CheckoutError('NOT_SIGNED_IN')` and nothing is journalled. D-405's process-config `empId` is retired.

**ACs:** (1) No call path in `src/checkout` reads an employee id or `empId` from anything but `attributionFrom` (source scan
for `empId:` assignments). (2) Operator A adds a line and B finalises: `sale.started.employee_id = A`, the transaction's
signed `empId = B.emp_id`. (3) An ended (switched), idle or look-alike context → `NOT_SIGNED_IN`, with no journal row and no
payment-port call (spy). (4) An idle context during `finalise` is refused **before** the tender (the port is not called).
(5) A deactivated operator (after U-A5b: session ended; under the fallback: re-read) → refused. (6) The existing checkout
suite is green with the new fixture, and no test constructs a context by hand (D-508 scan extended). Size ≈ 450.
**Smoke (verifier, in-process):** sign in two dev employees, ring a two-line sale across a switch, dump the journal and check
attribution as in AC 2.

### 4.2 U-A7b — till server session routes
**spec-ref:** AUTH-DESIGN §3, §2 (via U-A2c), §8 U-A7; D-421 conditions; D-502 (sweep timer).
**Owned paths:** `apps/till/server/{routes.ts, server.ts, boot.ts, main.ts, auth.ts (new), dev-staff.ts (new), e2e-main.ts (new)}`,
`apps/till/shared/api.ts` (DTOs, **first commit**), `apps/till/web/playwright.config.ts` (webServer command → `e2e-main.ts`),
`tests/till/server/**`.

**Boot (dev only, D-578 pattern).** `bootTill` builds a dev pepper in memory and an `OperatorSessionRegistry`, and passes
`sessions` into the checkout service. `dev-staff.ts` seeds **one manager and two staff**, all synthetic. The manager's PIN
goes through `bootstrapManagerPin`. Staff PINs are enrolled with `hashNewPin` plus a direct `employee_credential` insert:
**dev seeding only**, NODE_ENV-gated, inside `apps/till/server`, never importable from `src/`. U-A5b's real flow replaces it.
PIN source: `main.ts` reads them from the TTY with no echo (as U-A6) and refuses without a TTY. `e2e-main.ts` refuses unless
`NODE_ENV === 'test'` and uses fixed fixture PINs in code. The D-438 single dev employee and `empId: 'TEST-FIXTURE'` go away.

**Frozen routes** (added to `ROUTES`; the route-table test is updated entry for entry):
<!-- SA: §8 SA-5 — check order frozen (bearer before body and cache); session routes take no Idempotency-Key; AC 9 corrected to 409; tiles lose `role`; AC 13 (foreign Host → 403, no Cookie/header reads or logs); SA-2 PIN shape. -->
| Route | Auth | Body (strict) | 200 | Errors |
|---|---|---|---|---|
| `GET /api/staff/tiles` | none | — | `{ tiles: { employeeId, displayName, role }[] }`: active employees, `displayName` = first name plus surname initial, ordered by display name (G-5) | — |
| `POST /api/session/sign-in` | none | `{ employeeId: uuid, pin: string ≤ 64 }` | `{ token, operator: { employeeId, displayName, role }, idleSeconds }` | 401 `PIN_REJECTED` · 423 `EMPLOYEE_LOCKED` `{ lockedUntil }` · 429 `REGISTER_THROTTLED` `{ retryAfterMs }` + `Retry-After` · 400 `BAD_REQUEST` |
| `GET /api/session` | bearer | — | `{ operator, idleSeconds }` (refreshes activity via `resolveOperator`) | 401 `NOT_SIGNED_IN` |
| `POST /api/session/sign-out` | bearer | `{}` | `{}` (`signOut`, reason `locked`) | 401 `NOT_SIGNED_IN` |
| **every existing** `/api/view`, `/api/order*`, `/api/receipts/:id` | bearer | unchanged | unchanged | 401 `NOT_SIGNED_IN` before the body is read or the service is called |

- **Register:** always `till.ctx.cashRegisterId`. No request field names a register, and `employeeId` is the only id the
  client sends on sign-in (the tapped tile, D-468).
- **Token transport (D-580):** `Authorization: Bearer <43-char base64url>`, from page memory. It is never a cookie, query
  parameter or body field. A malformed header is treated as absent. The route resolves it with
  `resolveOperator(registry, { token, cashRegisterId: till.ctx.cashRegisterId })` and passes the context to the service.
  `idle`, `unknown-token` and `wrong-register` all become one 401 `NOT_SIGNED_IN`.
- **Idempotency:** `/api/session/*` routes **bypass the reply cache** (a token is never cached). For other POSTs, the cache
  fingerprint **adds SHA-256(token)**, so one operator's key replayed by another is a miss.
- **Sweep timer:** `setInterval(sweepOperatorSessions, 5_000).unref()`, cleared in `close()` (the D-502 gate). Errors log by
  class name only.
- **Error mapping:** `OperatorSessionError`/`NOT_SIGNED_IN` → 401. `StaffAuthError`/`PinInputError` from a malformed PIN →
  400 `BAD_REQUEST` with the generic text. Everything else → the existing 500 `INTERNAL`. Danish texts go in `DA`.

**ACs:** (1) Every pre-existing `/api/*` route without a bearer → 401, and the service spy is not called (table-driven).
(2) Sign-in success returns a 43-char token. The token never appears in a log, a `Location` or another response
(`console.*` spy plus a grep). (3) Wrong PIN → 401 `PIN_REJECTED`, with the same body for an unknown employee.
(4) 5th wrong → 423. (5) Twenty failures → the 21st within 2 s gets 429 with `Retry-After`, and zero pepper calls (counting
pepper injected through the test boot). (6) Sign-in by B ends A's token (A's next call → 401). (7) Idle 60 s → 401, and a
`staff.signed_out` `idle` event is written by the sweep within 5 s (fake timers). (8) A body or query naming `cashRegisterId`
→ 400 (strict parse). (9) Session-route responses are not served from the idempotency cache. The same key with another
token → executed separately. (10) `ROUTE_TABLE` equals the frozen list, and still has no correction, void, refund or
discount route. (11) `LISTEN_HOST`, `guard()` import and `SECURITY_HEADERS` are unchanged. (12) `main.ts` without a TTY
exits before listening, and no PIN comes from env or argv (source scan).
**Smoke (verifier):** with `e2e-main.ts`, use a real browser's DevTools console on the till origin (same-origin fetch, so
Origin is real): sign in → token; `fetch('/api/order')` without the header → 401; with it → 200; sign in a second employee
→ the first token gets 401; wait 61 s → 401; stderr has no PIN or token.

### 4.3 U-A7c — till web UI
**spec-ref:** AUTH-DESIGN §0 points 1, 4 and §3; §8 U-A7 ("real-browser smoke of sign-in, switch, timeout").
**Owned paths:** `apps/till/web/src/{api/http.ts, api/session.ts (new), ui/SignIn.tsx (new), ui/PinPad.tsx (new), ui/Till.tsx,
copy.ts, styles.css}`, `apps/till/web/e2e/{sign-in.spec.ts (new), support.ts}`, `apps/till/web/tests/**`.
**Behaviour (frozen):**
<!-- SA: §8 SA-6 — no timer-driven bearer request; no automatic sign-in retry; token dropped on Lås/Skift/401/idle; tiles use employeeId + displayName only. -->
- On load: the tile screen (`GET /api/staff/tiles`). Tap a tile → PIN pad: on-screen digits 0–9, ⌫, OK; masked dots;
  no `<input>` holds the PIN (no autofill, no IME); 4–6 digits; OK is enabled at 4.
- The token lives in a module-scoped variable in `api/session.ts`. **Never** in React state that is serialised,
  `localStorage`, `sessionStorage`, IndexedDB, a cookie or a URL. A reload means signing in again (by design, §3).
- The PIN digit buffer is cleared on submit, on cancel, and on every refusal.
- Header: the operator's display name, plus **"Lås"** (sign-out → tiles) and **"Skift medarbejder"** (→ tiles; the server
  ends the old session on the next sign-in).
- Any 401 `NOT_SIGNED_IN` from any call → back to tiles with "Du er logget ud." The open order is untouched on the server and
  shows again after the next sign-in.
- Client idle mirror: after `idleSeconds` without a touch, go to tiles proactively (the server is still the authority).
- 423 → "Låst til HH:MM", with the PIN pad disabled for that tile until then. 429 → "Vent et øjeblik" and the pad disabled for
  `retryAfterMs`. 401 → "Forkert PIN".
- Accessibility: the tiles and pad pass the existing axe check. The pad buttons are ≥ 48 px.
**ACs:** (1) e2e: sign in → sell → finalise; the receipt's operator is the signed-in employee (journal via the receipt text
or `/api/order`). (2) e2e: switch mid-order → the order persists; finalise as B. (3) e2e: idle (the server idle setting is
lowered to 15 s by `e2e-main.ts`) → back to tiles, then sign in → the order is still there. (4) e2e: wrong PIN → message;
5 wrong → lock message. (5) No PIN or token in `localStorage`/`sessionStorage`/`document.cookie`/URL after sign-in (e2e
evaluates all four). (6) Every pre-existing e2e spec passes with `support.ts` signing in first. (7) No CSP violation, console
error or off-origin request (`watch()`). (8) Unit tests: the digit buffer is cleared on each path; `http.ts` attaches the
bearer only to same-origin `/api/` paths.
**Verifier smoke — real browser (D-388), required:** Chromium (Playwright's, headed) or a real Chrome at 1180×820 with touch
emulation, against `e2e-main.ts`. Tiles show → tap "Leder – dev" → type a wrong PIN → "Forkert PIN" → right PIN → the till
shows "Leder – dev · Lås · Skift medarbejder". Add two items → "Skift medarbejder" → a staff tile plus PIN → the same basket
shows → pay cash → ~~the receipt names the staff member~~ the receipt's "Ekspedient" line shows **the staff member's employee number** (`empId`), not the manager's *(amended 2026-11-01, D-915: the paper receipt prints the number, `src/receipt/render.ts:1326`, and does not print a display name)*. Leave it untouched past the idle time → the tile screen with
"Du er logget ud." DevTools → Application: no storage entries and no cookies. Network: the bearer appears only on `/api/`
requests, and the PIN appears only in the sign-in request body. Screenshots: tiles, PIN pad, till header, idle return.

### 4.4 U-A7d — manager-approval dialog (BLOCKED, not planned in detail)
**Hard preconditions, all four:**
1. **U-A4a on `main`** (grant plus core gate; D-107 closes in code). **No refund or void UI may call `recordCorrection`
   before that** (D-107). If U-A4a is not on `main` when U-A7 starts, U-A7 ships as a/b/c only (sign-in, tiles,
   switch, timeout). That is this plan.
2. **U-A4b on `main`** (the combined-request service path, `findRecordedTransaction`, the correction-has-approval
   cross-check; D-509). U-A4a alone gives no service path a route could call safely.
3. **A new S-1 answer** for exposing a correction/void route on the till server (D-421 excludes it; AUTH-DESIGN §7).
   `security-architect` prepares the question, and the human answers.
4. **A SPEC for the refund/void flow** (which receipt, which lines, which tender back): that is item 4/6 scope. Nothing
   on `main` specifies it.
Until all four hold, no dialog component, route or service method for corrections exists in `apps/till`. A test in U-A7b
(AC 10) pins the absence.

**2026-10-31 (integrator, docs-6, D-773):** See item 6 PLAN D-713/D-745 (`.planning/open-tabs-split-bills/PLAN.md` U-T8c): U-T8c (**NOT READY**) can satisfy conditions 1–4 for the `order.line_void` route and dialog only, **once its DoR holds** (6-A answered A, B or C; U-A4a + U-A4b + U-A7c, U-T8a and U-T9 on `main`; security-architect's written confirmation of the route and of U-T8c's amendment to the AC 10 pin, which then allows exactly that route). Condition 4 is item 6 AC-26 as amended by D-716/D-717. Until then §4.4 blocks as written; corrections and refunds stay blocked.

---

## §5 · Transport security rules for every unit here (the reviewer's checklist)

These units put PIN verification on HTTP for the first time. Each condition is a review item. <!-- SA: items 13–16 added in §8 SA-8. --> A missing one is a
blocking finding.
1. **Loopback only.** `LISTEN_HOST = '127.0.0.1'` literal, asserted after `listen`. `guard()` runs first (loopback `Host`,
   exact same-origin `Origin` on every non-GET). No CORS header ever. No bind, LAN, tunnel or deploy change (each is a
   new S-1 question).
2. **Throttle before scrypt.** Every PIN check goes through `verifyEmployeePin` (and so through U-A2c). No app calls
   `verifyPin`/`hashNewPin` for sign-in directly. A locked or throttled attempt returns before any transaction.
3. **No PIN or token in logs, URLs, `Location`, error bodies, journal or DB text columns.** PINs only in POST bodies.
   Tokens only in `Set-Cookie`/`Cookie` (admin) or `Authorization` (till). Errors are logged by class name only. Bodies
   are never stringified for logs. Each unit has a `console.*` spy test plus a grep.
4. **Cookies (admin):** `HttpOnly; SameSite=Strict; Path=/`, no `Domain`, server-enforced 15 min idle, server-side
   deletion on sign-out. **Tokens (till):** page memory only, `Authorization: Bearer`, never persisted.
5. **CSRF:** the Origin guard is the defence on both surfaces (SameSite does not separate loopback ports, G-3). A
   test sends a valid credential with a foreign-port Origin → 403.
6. **Timing and enumeration:** unknown, deactivated, no-PIN and wrong-PIN give the same status and body, at equal
   cost (U-A2b's dummy verify). Locked and throttled answers are fast and distinct **by design** (D-499 d accepted the
   residual). The admin's role pre-check is fast and generic (role is not secret).
7. **Tokens:** 256-bit `randomBytes`, stored by SHA-256 digest only (D-500), exact length checked before lookup.
8. **Server-owned clock and register:** no request supplies a time, a register id or an attributed employee id.
9. **Strict bodies:** exactly the documented keys and types; PIN ≤ 64 characters before the core sees it; existing
   size caps.
10. **`Cache-Control: no-store`** on every response of both servers.
11. **Still unreachable:** `recordCorrection`, `clearLock`, `updateEmployee`/`deactivateEmployee`, the bootstrap cores
    (boot only), the `…At` variants. Route-table tests pin this.
12. **Dev-only boot paths** (`e2e-main.ts`, `dev-staff.ts`, dev pepper) refuse anything but `NODE_ENV` test or
    development, and no production entry may import them (D-437 (10) pattern).

---

## §6 · Phase verification and what these units retire

**Phase done when:** U-A2c, U-A6, U-A7a, U-A7b and U-A7c are on `main`, each with security-rubric review PASS, a
verifier PASS (the real-browser smoke for U-A6 and U-A7c), and the local gate green (PG17-unproven while D-224 lasts).

| Retired / changed | By | Condition |
|---|---|---|
| D-499 (h): "no route, IPC, UI or CLI may expose `signIn`/`verifyEmployeePin`" | U-A2c | §2.6 |
| "NOT HERE" comments `pin-attempts.ts:27`, `session.ts:33`, `index.ts:72`, `pin.ts:36,440`; CONTRACT.md:375, :459 | U-A2c | rewritten in the same diff |
| D-168's "until item 5" expiry (unauthenticated admin) | U-A6 | real-browser step 4 PASS; the loopback and guard conditions remain |
| D-502 gate "U-A7 must run a sweep timer" | U-A7b | AC 7 |
| D-405 (process-config `empId`) and D-438 (one synthetic dev employee) | U-A7a / U-A7b | attribution only via `attributionFrom` |
| D-421's "until item 5 adds authentication": sale writes now need a signed-in operator | U-A7b | the S-1-A conditions stay in force; correction routes are still excluded |
| D-107 tripwire | **not** retired here | U-A4a + U-A5b; route exposure needs U-A7d's preconditions |

---

## §7 · On `main` today: where the code differs from AUTH-DESIGN (for the record, not for these units to fix unless named)

1. `src/staff/employees.ts:194` `deactivateEmployee` neither deletes the verifier (§6.1) nor ends sessions (§3). Its file
   comment says it is ungated until U-A5. This is the D-516 F-1 gate, and the reason for U-A7a's precondition.
2. `src/staff/employees.ts:106` `createEmployee` is ungated. §6.1 requires `staff.manage`. Pending U-A5b, documented in code.
3. `src/checkout/service.ts:64-65, 233-250` and `apps/till/server/boot.ts:59, 72-75`: attribution comes from process
   config (`empId: 'TEST-FIXTURE'`, one dev employee). §3 says the till-facing service derives it from an `OperatorContext`.
   This is the documented interim of D-405/D-438. U-A7a fixes it.
4. AUTH-DESIGN itself: §1.1 ("refused before scrypt") vs §2.2 ("adds a 2 s delay"). Reconciled by D-576.
5. `src/staff/session.ts:56`: `SignedOutReason` includes `role_changed`, which is not in AUTH-DESIGN §5's payload table.
   Logged as D-504. The design table was never amended.
6. `src/staff/pin-attempts.ts` / `0010`: one encoded `pin_credential` column, not §1.3's separate `verifier/salt/kdf/...`
   columns. Logged as D-496.
7. `apps/catalogue-admin/server.ts:176` logs the whole error object. §1.1 forbids PIN material in logs. That is safe today
   (no PIN path), and U-A6 changes it to the class name only.
8. `apps/catalogue-admin/guard.ts:16` "no cookie or token exists to protect": true today, false after U-A6, which rewrites it.

---

## §8 · Security review amendments (2026-10-31, security-architect) — BINDING over the text above

Reviewed as the Definition-of-Ready reviewer at `2870757`. Where an amendment and the text above disagree, **the
amendment wins**; coders and reviewers read §8 together with the unit's own section. Decisions: D-595…D-599.
All eight §7 claims were checked against the code at `d800c61` and hold at the cited lines (employees.ts:106/194,
checkout/service.ts:64-65/233-250, till/server/boot.ts:59/72-75, session.ts:56, catalogue-admin/server.ts:176,
guard.ts:16, `0010` `pin_credential`, D-496/D-504). §0's claim of no new S-1 is confirmed (D-599): every unit
implements AUTH-DESIGN §8 under the D-168/D-421 transport conditions, and U-A7d is correctly deferred.

### SA-1 · U-A2c — the throttle state machine, exactly (replaces §2.2's prose where they differ; D-595)
As §2.2 was written, AC 5 ("at most 20 reach scrypt") and the §2.5 smoke ("the 21st at +100 ms is `throttled`") could
not both pass: nothing set `nextAllowedAt` before the throttle started, so the 21st attempt was always admitted. This
is the rule:

```
state per key: failures: number[] (ms, attempt `now`s), inFlight: number, throttledUntil: number (0), nextAllowedAt: number (0)
reserveAttempt(key, now):                       // synchronous, no await anywhere inside
  drop failures < now - WINDOW
  gated = now < throttledUntil || failures.length + inFlight >= FAILURES
  if gated && now < nextAllowedAt → { ok:false, retryAfterMs: nextAllowedAt - now }   // integer ms in [1, DELAY]
  inFlight += 1
  if now < throttledUntil || failures.length + inFlight >= FAILURES → nextAllowedAt = now + DELAY
  return { ok:true, ticket }
settleAttempt(ticket, outcome, now):            // idempotent: a second settle of one ticket, or an unknown ticket, is a no-op
  inFlight -= 1
  if outcome === 'failed': failures.push(now); if failures.length >= FAILURES → throttledUntil = now + DURATION
  delete the entry if failures is empty, inFlight is 0 and now >= throttledUntil
```
- Consequences (each is an AC): 19 sequential failures, then the 20th attempt is **admitted** and the 21st within 2 s is
  `throttled` (amends AC 1; the 20th failure starts `throttledUntil`). 40 parallel wrong attempts on a fresh key: **exactly 20**
  reach scrypt (AC 5 tightened from "at most"). `retryAfterMs` is an integer, 1 ≤ ms ≤ 2000 (AC 2).
- **AC 13 (new):** `settleAttempt` called twice with one ticket counts once; a hand-made `{}` ticket changes nothing.
- **Step order inside `verifyEmployeePinAt` gains one check at step 1:** the PIN must be a string of ≤ `MAX_PIN_INPUT_LENGTH`
  (the existing `PinInputError`, thrown **before** the throttle), so a malformed request never consumes a 2 s slot.
- **Null register (G-1, D-595):** for `registerId: null` step 2 checks `SELECT 1 FROM company WHERE id = $1`; no row →
  `StaffAuthError('unknown-company')` (a **new `StaffAuthErrorCode` member**, added to the CONTRACT paragraph) and **no
  throttle entry**. AC 9 covers both an unknown register and, with a null register, an unknown company. This makes §2.1's
  "bounded memory" claim true for the back-office bucket too.
- The `throttled` result carries nothing but `ok`, `reason`, `retryAfterMs`, and is the same whether the selected employee
  exists, is locked, or has a PIN (AC 3 adds an unknown-employee case).

### SA-2 · Both route units — PIN shape at the edge (D-595)
`POST /log-ind` (U-A6) and `POST /api/session/sign-in` (U-A7b) refuse a `pin` that is not `^[0-9]{4,6}$` with their 400
(`BAD_REQUEST` / the admin's generic 400 page) **before** calling the core: no scrypt, no count, no throttle slot. The
policy is public, so a 400 for a wrong shape leaks nothing. Tests: `"12a4"`, `"123"`, `"1234567"`, a 65-char string and a
number-typed `pin` each → 400 with zero pepper calls.

### SA-3 · U-A6 — cookie binding, session lifetime, the PIN field (G-3, G-6; D-597)
1. **Cookie parsing fails closed.** If the `Cookie` header holds **more than one** `pos_catalogue_admin` pair (a cookie a page
   on another loopback port can plant with a longer `Path`), the request has **no session**, and the response sets the
   cookie expired. The value must be exactly 43 base64url characters, else no session. (AC 15, new.)
2. **Sign-in rotates.** `POST /log-ind` ends any session the request's cookie names before minting a new token, and the
   server never adopts a client-chosen value (AC 16: a planted cookie is not a session before or after sign-in).
3. **Absolute lifetime 8 h** (`export const ADMIN_ABSOLUTE_MS = 8 * 60 * 60_000`), alongside the 15 min sliding idle: the
   session ends at `createdAt + 8 h` whatever the activity. AC 7 gains: activity every 10 min still ends at 8 h + 1 ms.
   The till stays on D-516 (no absolute cap; see D-597 for why the two differ).
4. **Housekeeping:** `startAdminSession` drops every expired session (idle or absolute) before inserting, so the map cannot
   grow without bound.
5. **Auth before body.** For a `write` route without a session the 401 is sent **before the request body is read**.
6. **The PIN field is not a password field.** Chrome ignores `autocomplete="off"` on `type="password"` and offers to save
   it, and a saved manager PIN on a shared back-office browser is a manager sign-in for anyone at that browser. The frozen
   markup becomes `<input type="text" name="pin" inputmode="numeric" pattern="[0-9]{4,6}" maxlength="6" autocomplete="off"
   autocapitalize="off" spellcheck="false" class="pin">`, with `.pin { -webkit-text-security: disc; }` in the static
   stylesheet (no inline style, the CSP stays). **Verifier step 3a (new):** after a successful sign-in Chrome shows **no**
   save-password prompt; back on `/log-ind`, focusing the PIN field offers **no** suggestion; the typed digits render as dots.
   A failure here is a finding against this unit.
7. **CSRF stays on the exact-Origin guard (G-3 answer).** No `__Host-` prefix (it needs `Secure`, and on an IP host it adds no
   port isolation anyway) and no per-form CSRF token: for a write that comes from a browser, the exact-Origin check is a
   complete defence, and a process that is not a browser forges any header. AC 9 stays. The cookie also reaches every other
   service on `127.0.0.1` (cookies ignore ports), which is a disclosure residual, accepted under D-168's local-process
   boundary and bounded by points 1-4. U-A7b AC 13 (SA-5) keeps the till from reading it.

### SA-4 · U-A6 — admin sign-ins are not journalled, under a condition (G-2; D-596)
Default kept: no `staff.signed_in`/`signed_out` from the admin in U-A6. **Binding condition:** this holds **only while the
admin runs on its own throwaway in-memory database** (as now: nothing in it outlives the process, so a journal row there
would be thrown away at the next restart). Any unit that points the admin at a shared or persistent database (already a
new S-1 under D-168) must journal admin sign-in/out, and must also give register-less events a SAF-T home first, or say in
writing why it does not. The `NO_REGISTER` gap in `src/export/assemble.ts:392` is what such events produce today. Whether
bogføringsloven or the SAF-T rules require back-office log-in events is added to AUTH-DESIGN §9 Q3 as an **S-5** question
for the advisor. Until it is answered, the conservative default for any database that is real is **journal**.

### SA-5 · U-A7b — order of checks, the idempotency cache, tiles (D-598, D-599)
1. **Order per request, frozen:** guard (403) → static or route (404/405) → **bearer resolve** (401 `NOT_SIGNED_IN`, for every
   route except tiles and sign-in) → content type (415) → `Idempotency-Key` (400) → body (413/400) → idempotency cache →
   handler. An ended token's retry therefore gets 401 and **never** a cached reply.
2. **Session routes** (`/api/session/*`) neither require nor read `Idempotency-Key`, and never touch the cache.
3. **AC 9 corrected.** The cache refuses a key it has already seen with another fingerprint (`IDEMPOTENCY_KEY_REUSED`, 409;
   `server.ts:134`). So "the same key with another token → executed separately" was wrong. The AC is now: the same key
   with B's token after A's request → **409**, the service is **not** called, and A's reply is **not** returned. The
   fingerprint includes SHA-256(token), as §4.2 says. The cache key stays the bare `Idempotency-Key`.
4. **Tiles (G-5):** the response is `{ tiles: { employeeId, displayName }[] }`. **`role` is removed**: the till does not need
   it before sign-in, and it tells someone at an unattended till which tile to target for approvals. The role comes back
   in the sign-in response, as frozen. Every active employee is listed whether or not they have a usable PIN, so the list
   leaks no "has a PIN" information.
5. **AC 13 (new):** `GET /api/staff/tiles` with `Host: evil.example:<port>` → 403 (a DNS-rebinding read of staff names),
   and the response carries `Cache-Control: no-store`. A source scan finds no read of `req.headers.cookie` or
   `req.headers.authorization` outside the one bearer parser in `apps/till/server`, and no request header is ever logged.
6. **Sign-in 401 parity:** an unknown employee, another company's employee, a deactivated employee, an employee with no
   PIN or `must_set`, and a wrong PIN all get the same status and body byte for byte (AC 3 extended to all five).
7. **Dev entry:** `main.ts` sets nothing. `dev-staff.ts` refuses unless `NODE_ENV` is `development` or `test`, so
   `main.ts` documents `NODE_ENV=development` as required. AC 12 adds: `NODE_ENV` unset or `production` → exits before
   seeding.

### SA-6 · U-A7c — idle must stay real (D-599)
1. **No request that carries the bearer is fired by a timer.** Every `/api/*` call is a direct result of a touch or key
   press, plus the single receipt fetch after a finalise. `resolveOperator` refreshes `lastActivityAt`, so a poll would
   keep a session alive forever and quietly undo §3's 60 s rule. AC 3 is extended: during the idle wait the e2e network log
   shows **zero** requests.
2. **Sign-in is never retried automatically** (G-7: a retry is a second PIN attempt). A network failure shows a message and
   clears the digit buffer.
3. **The token is dropped from page memory** on "Lås" (after the sign-out call, whatever its result), on "Skift
   medarbejder" (before the tile screen shows), on any 401, and on the client idle mirror firing. AC 8 adds a unit test
   for each of the four.
4. The tile screen uses only `employeeId` and `displayName` (SA-5 point 4).

### SA-7 · U-A7a — the fallback covers every journalling method (D-599)
If the coder is told to build the D-516 F-1 fallback, the in-transaction `employee.deactivated_at` re-check runs in **every
method that journals or moves money**: `addLine` (it can write `sale.started`), `clear`, `finalise` and `next`. It is not
limited to `finalise`, because F-1 requires that a consumer never attribute to a deactivated employee. Wording fix in
§4.1: the unit adds **no new error class**, but **one new `CheckoutErrorCode`, `NOT_SIGNED_IN`**.

### SA-8 · §5 additions (the reviewer's checklist)
13. **Auth before cache and before body** on both servers (SA-3 point 5, SA-5 point 1).
14. **PIN shape checked at the edge** (SA-2), and no PIN field the browser can save (SA-3 point 6).
15. **Duplicate or malformed session cookie = no session** (SA-3 point 1); the till never reads `Cookie` (SA-5 point 5).
16. **No timer-driven authenticated request** from the till page (SA-6 point 1).

### SA-9 · Verdicts
| Unit | Verdict | Blocking items |
|---|---|---|
| U-A2c | **READY-WITH-AMENDMENTS**: start now on `main` | SA-1, SA-2 (core part) |
| U-A6 | **READY-WITH-AMENDMENTS**: after U-A2c merges | SA-2, SA-3, SA-4 |
| U-A7a | **READY-WITH-AMENDMENTS**: after U-A2c and U-A5b (or the fallback, per SA-7) | SA-7 |
| U-A7b | **READY-WITH-AMENDMENTS**: after U-A7a | SA-2, SA-5 |
| U-A7c | **READY-WITH-AMENDMENTS**: after U-A7b | SA-6 |
| U-A7d | **NOT READY**: blocked, correctly | §4.4's four preconditions, including a new S-1 answer |
