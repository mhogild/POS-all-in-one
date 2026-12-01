# PLAN-U-A4B — the manager-approved correction route (U-A4b), PLAN section required by D-509

**Written:** 2026-12-01 by tech-lead, lane `item6` (D-1180) · **Status:** plan for build unit U-A4b ·
**Builds from:** AUTH-DESIGN §4.2–§4.3, §5, §7; PLAN-AUTH-UNITS §4.4, §5, §8; D-509 (U-A4 split); **D-1128 — the
human's answer 2026-12-01 (Telegram msg 40, "U-A4b = YES")**; D-421/D-168 (transport envelope), D-388 (real-HTTP
smoke), D-787 (refund payment type from checkout's list, never a caller string), D-107 (tripwire scope),
D-1129 (standing delegation for any further §1 trigger).
**Reads on `main` @ `bf87b8f`:** `src/core/authority.ts` (U-A4a grant brand + closed action set),
`src/staff/authority.ts` (`authoriseAction`, bind shapes for `correction.*` already accepted),
`src/core/correction.ts` (`recordCorrection`, `RecordCorrectionInput`, `CorrectionError`; the U-A4a gate:
`authority-required` without a grant, ingress bind checks, step A-1 journals `authority.approved` with
`event_id = grantId`), `src/core/finalise.ts` (`FinaliseDeps`, `FinalisationResult`, `TRANS_TYPE`),
`src/checkout/{service,payment}.ts`, `apps/till/server/{routes,server,auth,boot}.ts`,
`apps/till/shared/api.ts`, `tests/checkout/till-server/{helpers,server}.test.ts`,
`tests/checkout/boundary.test.ts` (the D-107 scan), `tests/till/server/{scan,session-routes}.test.ts`.

---

## §1 · What U-A4b is, and what it is not

D-1128 approved, verbatim from the brief: *"manager-approved correction route: loopback-only on the till
server, manager AuthorityGrant checked in core, correction attributed to the approving manager + journalled,
idempotency key replay-safe, no widening of D-421's transport conditions."*

**Is:** the combined-request service path (D-509; AUTH-DESIGN §4.2 shape 1 — the default for corrections), the
read-only `findRecordedTransaction`, the one reviewed route `POST /api/corrections`, the
correction-has-approval cross-check as a journal test, and the amendment of the D-107 pins to allow exactly
that route.

**Is not:**
- **No approval-token registry (shape 2).** Shape 2 exists only where approval must precede a later write
  (a discount on an open order). No such flow is built here; ROUTE-CONFIRMATIONS condition P ("no approval
  token is issued") holds. Deferred to the first discount unit; logged in D-1180.
- **No void route, no discount route, no `sale.void` exposure, no UI dialog.** `sale.discount` stays reserved;
  `sale.void` stays core-only (U-A7d's own preconditions). The route table gains exactly one entry.
- **No widening of D-421's transport conditions:** `LISTEN_HOST` stays the literal `127.0.0.1`, `guard()` runs
  first, `SECURITY_HEADERS` on every response, in-memory DB, throwaway dev key, never deployed or tunnelled.
  Any change is a new S-1.
- **No payment-type widening (D-787):** the refund tender's `paymentType` is derived from checkout's
  `PAYMENT_TYPE` list (`CASH`, `CARD_MANUAL`), never from a caller string; `CASH_ROUNDING` is not a refund
  tender. The request carries a method enum (`'cash' | 'card-manual'`), and anything else is a 400 before the
  core sees it.

**Attribution reading (logged D-1180).** D-1128 says "correction attributed to the approving manager +
journalled". Core's ingress (U-A4a) requires `grant.requestedByEmployeeId === input.employeeId`, and
`authoriseAction` mints `requestedBy` from the live operator context — so the correction's
`journal_event.employee_id` and signed `empId` are necessarily the **recording operator's**, and the approving
manager is carried by the **`authority.approved` event journalled in the same transaction** (step A-1,
`employee_id` = the manager, AUTH-DESIGN §5). The correction is thereby attributed to the approving manager
in the journal — the only reading core's frozen gate admits — and the cross-check test (§5) ties every
correction to its approval. No core change is needed or made for attribution.

---

## §2 · Frozen contract

### 2.1 The route (the ONLY route-table addition)

| Method + path | Auth | Session-route | Idempotency-Key |
|---|---|---|---|
| `POST /api/corrections` | bearer | no | required; reply cached, fingerprint includes SHA-256(token) (SA-5 (3)) |

Request (strict: exactly these keys, anything else 400 before the core; PIN shape `^[0-9]{4,6}$` → 400 before
any scrypt, SA-2; ids lower-case UUID → 400; amounts base-10 øre **text**; `qnt` `^\d+\.\d{6}$`):

```ts
export interface CorrectionRequestDto {
  readonly eventId: string;                 // client-minted UUID v7 — THE dedup key
  readonly correctsTransactionId: string;   // journal_transaction.id of the original sale (uuid)
  readonly kind: 'full_cancellation' | 'partial_refund';
  readonly lines?: readonly {                // required for partial_refund, forbidden for full_cancellation
    readonly correctsLineId: string;         // the ORIGINAL line's lineId
    readonly lineAmntInMinor: Ore;           // unsigned magnitude to reverse
    readonly lineAmntExMinor: Ore;
    readonly qnt?: string;                   // Amount6decimals text
  }[];
  readonly payments: readonly {             // the money back; Σ must equal Σ lines exactly (§7 R-8, core-enforced)
    readonly type: 'cash' | 'card-manual';   // mapped through PAYMENT_TYPE — never a caller payment-type string (D-787)
    readonly amountMinor: Ore;
  }[];
  readonly approver: { readonly employeeId: string; readonly pin: string };  // the tapped manager tile + PIN, same request (shape 1)
}
export interface CorrectionResponseDto {
  readonly status: 'recorded' | 'replayed';
  readonly transactionId: string;
  readonly nr: string;
  readonly receiptText: string;
}
```

Response 200 = the DTO. Refusals, one status+body each (Danish text in the server's `DA`):

| Refusal | Status | Code | Extra |
|---|---|---|---|
| no/ended bearer | 401 | `NOT_SIGNED_IN` | — (SA-5 (1): before content type, key, body, cache) |
| foreign/missing Origin, non-loopback Host | 403 | `FORBIDDEN` | — (guard first) |
| malformed body / unknown key / bad shape / non-uuid id / bad amount text | 400 | `BAD_REQUEST` | — (zero pepper calls) |
| missing/invalid `Idempotency-Key`; same key different body | 400 / 409 | `BAD_REQUEST` / `IDEMPOTENCY_KEY_REUSED` | — |
| `correctsTransactionId` not a recorded transaction of this company | 404 | `NOT_FOUND` | — |
| original is not a correctable sale / kind-line mismatches / Σ rules | 409 | `CORRECTION_REFUSED` | `{ code: <CorrectionError.code> }` |
| grant refused: wrong PIN / unknown / deactivated / no PIN | 401 | `PIN_REJECTED` | — one body (SA-5 (6) parity) |
| approver not a manager | 403 | `NOT_A_MANAGER` | — |
| approver locked | 423 | `EMPLOYEE_LOCKED` | `{ lockedUntil }` |
| register throttled | 429 | `REGISTER_THROTTLED` | `{ retryAfterMs }` + `Retry-After` |
| grant unusable at spend time (expired, reused, demoted approver) | 409 | `CORRECTION_REFUSED` | `{ code }` — nothing is journalled, the approval rolls back with the correction |
| anything else (DB, signing, bug) | 500 | `INTERNAL` | — log by class name only (D-436 (3)) |

### 2.2 The service — `src/checkout/correction.ts` (new; the U-A4b "service layer" D-509 named)

```ts
export interface CorrectionDeps {
  readonly db: DbDriver;               // root driver — recordCorrection owns its transaction (F-6)
  readonly finalise: FinaliseDeps;    // allocator + signerFor + now (the same ones the checkout service uses)
  readonly clock: () => Date;
  readonly sessions: OperatorSessionRegistry;
  readonly pepper: PepperPort;
  readonly serial?: SerialRunner;     // D-699: the same shared runner as checkout, so a correction cannot interleave a finalise
  readonly newId?: () => string;       // default uuidv7
}
export interface RecordedTransaction {   // findRecordedTransaction's row
  readonly id: string; readonly nr: string; readonly transType: string;
  readonly currency: string; readonly trainingId: boolean; readonly voidTransaction: boolean;
  readonly cashRegisterId: string; readonly empId: string; readonly eventId: string;
}
export function findRecordedTransaction(db: Db, companyId: string, eventId: string): Promise<RecordedTransaction | undefined>;  // READ-ONLY
export type CorrectionOutcome =
  | { readonly status: 'recorded' | 'replayed'; readonly transactionId: string; readonly nr: string; readonly receiptText: string };
export interface CorrectionService {
  correct(req: CorrectionRequest, operator: OperatorContext): Promise<CorrectionOutcome>;
}
export function createCorrectionService(deps: CorrectionDeps, ctx: TillContext): CorrectionService;
// CorrectionRequest = the parsed/validated domain shape (the route's strict parser produces it)
export class CorrectionRefusal extends Error { constructor(readonly status: number, readonly code: string, readonly extra: Readonly<Record<string, unknown>> = {}) }
```

**`correct` flow, in order (frozen):**
1. `attributionFrom(sessions, operator, { companyId, cashRegisterId })` → requester (throws → 401 `NOT_SIGNED_IN`).
   Register tenancy as in `service.ts` (`cash_register` belongs to `ctx`).
2. **Replay first, before any PIN (D-509 / AUTH-DESIGN §4.3 S6):** `findRecordedTransaction(db, companyId, req.eventId)`
   — if a row exists, return `{ status: 'replayed', transactionId, nr, receiptText }` (receipt read stored, as
   `storedReceipt` does) with **no grant and no pepper call**.
3. Load the original: `findRecordedTransaction(db, companyId, req.correctsTransactionId)` — missing → 404
   `NOT_FOUND`; `transType !== 'SALE'` or `voidTransaction` → 409 `CORRECTION_REFUSED` (`not-a-sale`).
4. `authoriseAction(db, { pepper, sessions }, { companyId, cashRegisterId, approverEmployeeId: req.approver.employeeId,
   pin: req.approver.pin, action: kind === 'full_cancellation' ? 'correction.full_cancellation' : 'correction.partial_refund',
   forEventId: req.eventId, requestedBy: operator, bind: { correctsTransactionId: req.correctsTransactionId } })`.
   Map `!ok` per the table above. The grant lives only on the stack (shape 1); **no token is minted**.
5. Build `RecordCorrectionInput`: `eventId = asEventId(req.eventId)` (dedup key), `transId = asTransId(req.eventId)`
   (the fixture precedent: a canonical UUID is a valid `transID`); `companyId`, `cashRegisterId = ctx.cashRegisterId`
   (never from the request); `employeeId`/`empId` = the **operator's** (from `attributionFrom` + the `employee` row —
   the §1 reading); `occurredAt = clock()`; `currency`/`trainingId` = **the original's** (core requires the match);
   `voidTransaction: false`; `correctsTransactionId`; `correctionKind = req.kind`; `lines` for partial (mapped 1:1,
   `nr` re-numbered `'1'…'n'` server-side); for partial, `transAmntInMinor/ExMinor` = **Σ of the requested lines,
   computed server-side** — never a caller header; `payments` mapped through `PAYMENT_TYPE`:
   `{ nr: '1'…, paymentType: asPaymentType(PAYMENT_TYPE.cash|cardManual.paymentType), amountMinor, empId, label, digitalPaymentRef: null, saftPredefinedBasicId: null }`.
6. `recordCorrection(deps.db, deps.finalise, input)` — the U-A4a gate runs in core (ingress + step A-1: approval
   journalled with `event_id = grantId` in the same transaction; reused/expired/demoted → named refusal, all rolled
   back). `CorrectionError` → 409 `CORRECTION_REFUSED` with its `code`; `FinaliseError`/`MoneyError` → 409 as well.
7. Return `{ status: result.replayed ? 'replayed' : 'recorded', transactionId, nr, receiptText: receiptText(result.receipt.bytes) }`.

All inside `serial(...)` when a runner is given (D-699).

### 2.3 Wiring (owned files)

- `apps/till/server/routes/correction.ts` (NEW — item6's own route file; lane `dayend2` owns the drawer/X/Z/download
  route files): the strict parser (`parseCorrectionRequest`), the DTOs, the refusal mapping, and
  `export const CORRECTION_ROUTES: readonly Route[]` with the single `POST /api/corrections` entry. Imports the
  service type from `src/checkout/correction.ts` — **never** `src/core/correction` (the boundary scan's allow-list
  stays exactly one file, §7).
- `apps/till/server/routes.ts`: `...CORRECTION_ROUTES` in `ROUTES`; `BaseInput` gains `correction: CorrectionService`;
  header comment amended (the "no route to recordCorrection" sentence now names U-A4b's one route).
- `apps/till/server/server.ts`: `run()` passes `till.correction`; `toErrorReply` gains a `CorrectionRefusal` branch.
- `apps/till/server/boot.ts`: `TillInstance` gains `correction: CorrectionService`; `bootTill` wires
  `createCorrectionService({ db, finalise, clock, sessions, pepper, serial }, ctx)`. (dayend2 also edits `boot.ts` —
  merge `main` before gates; coordination via STATUS.)
- `docs/CONTRACT.md`: one **UNNUMBERED, PENDING R-2** block (next free minor **1.33.0**, coordinated with dayend2;
  the integrator numbers at merge): the route, the DTOs, the replay rule, the payment-type rule (D-787), and the
  D-107 tripwire text replaced by "exposed only through the reviewed U-A4b route".

### 2.4 Tests

- `tests/checkout/till-server/correction-route.test.ts` (NEW): real `bootTill()` + real server (the `helpers.ts`
  harness). ACs in §4.
- `tests/core/correction-approval-crosscheck.test.ts` (NEW; runs alone, quiet machine, D-435): every
  `journal_transaction` with `trans_type IN ('FULL_CANCELLATION','PARTIAL_REFUND')` has exactly one
  `authority.approved` event with `payload->>'forEventId' = id::text` (AUTH-DESIGN §5 cross-check).
- Amended pins (each amended to an **exact allow-list**, per ROUTE-CONFIRMATIONS §4 — never a looser pattern):
  - `tests/checkout/boundary.test.ts`: allow exactly `src/checkout/correction.ts` to import `src/core/correction`
    and name `recordCorrection`; a planted second file, or `apps/till/**` importing it directly, stays RED.
  - `tests/checkout/till-server/server.test.ts`: `PLAN_ROUTES` += `'POST /api/corrections'`; the denylist regex
    applies to every route **except** that one entry; `POSTS` += `'/api/corrections'` (guard matrix); the
    "post-sale paths are not answered" list drops `/api/corrections` and keeps the rest.
  - `tests/till/server/session-routes.test.ts`: same `ROUTE_TABLE` pin amendment; `protectedRoutes` += the new
    route (401 without bearer, no service call). *(This file is lane staff's — amended here because the tripwire
    lifts only for this reviewed route; flagged to the driver in STATUS.)*
  - `tests/till/server/scan.test.ts`: the file-set pin gains `routes/correction.ts`; the header-reading scan covers
    it (it reads no request header). *(Same ownership note.)*
- No migration, no contract-number change in the diff (UNNUMBERED block only), no `src/core` change, no
  `src/staff` change (acceptBind already takes the `correction.*` shapes).

---

## §3 · Acceptance criteria

1. Route table: `ROUTE_TABLE` = today's 15 entries + `POST /api/corrections`, and the denylist holds for every
   other entry (exact allow-list, amended pins above).
2. Without a bearer: 401 `NOT_SIGNED_IN` before content type / key / body; the correction service spy is not called.
3. Guard: hand-set `Origin: http://evil.example` (or missing, or other-port) → 403 on `POST /api/corrections`, nothing written (in the server.test guard matrix).
4. End-to-end happy path over HTTP: sign in (staff), add a line, finalise cash → sale `nr`; then
   `POST /api/corrections` (staff bearer, manager tile + correct PIN, `full_cancellation`) → 200
   `{ status: 'recorded', transactionId, nr, receiptText }`; the journal holds a `FULL_CANCELLATION`
   `journal_transaction`, a `correction.recorded` event, and an `authority.approved` event with
   `employee_id` = the **manager** and `payload.forEventId` = the correction's event id; the correction event's
   `employee_id` = the staff operator. The receipt text contains `FULD ANNULLERING`.
5. **Replay (idempotency key replay-safe, D-1128):** the same body + same `Idempotency-Key` → 200 with the same
   `transactionId`, zero new journal rows, and the service/core not re-run (spy). The same body with a **different**
   `Idempotency-Key` (cache miss) → still `replayed`, via `findRecordedTransaction` **before any PIN check**
   (counting-pepper count unchanged), same `transactionId`, zero new rows. A restart of the service over the same
   DB (drop the service instance, rebuild) replays the same way.
6. Wrong manager PIN → 401 `PIN_REJECTED`, byte-identical body to an unknown approver; nothing journalled.
   Approver tile = a **staff** employee with the right PIN → 403 `NOT_A_MANAGER`, nothing journalled.
   Locked approver → 423 with `lockedUntil`. 20 failed approvals on the register → the 21st within 2 s → 429
   `REGISTER_THROTTLED` + `Retry-After`, **zero pepper calls** on the throttled attempt (counting pepper).
7. Strict body: an extra key, a non-uuid id, `pin: '12a4'` / `'123'` / 7 digits / a number, `type: '101'` (a caller
   payment-type string — D-787), `kind: 'void'`, `lines` on a full cancellation, a bad `qnt` → each 400 with zero
   pepper calls and nothing written. Missing `Idempotency-Key` → 400; same key + different body → 409.
8. `correctsTransactionId` of another company / unknown → 404 `NOT_FOUND`; a correction targeting a
   `FULL_CANCELLATION` row → 409 `CORRECTION_REFUSED` (`not-a-sale`); a partial refund whose Σ lines ≠ Σ payments
   → 409 from core (§7 R-8), and **no `authority.approved` row is left behind** (the approval rolls back with the
   correction — step A-1's rule; assert the journal is byte-identical before/after).
9. Partial refund happy path: two-line sale, refund line 1 by its original `lineId` → 200 `recorded`; the
   correction's lines carry the original's `lineId` as the join key; receipt contains `DELVIS RETURNERING` and
   `RETUR`; header = Σ lines computed server-side (the request carries no header fields).
10. Boundary scan: exactly `src/checkout/correction.ts` may import `src/core/correction`; `apps/till/**` never does;
    planted violations RED. The till server file set pins include `routes/correction.ts`.
11. No PIN, token or request body in any log line (console spy across the route test file); errors logged by class
    name only.
12. `LISTEN_HOST`, `guard()` import, `SECURITY_HEADERS`, `Cache-Control: no-store` unchanged (scan pins hold);
    no `Access-Control-*` header ever.
13. Cross-check test: after AC 4/9, the cross-check query in `tests/core/correction-approval-crosscheck.test.ts`
    finds exactly one approval per correction; a fixture that appends a correction event by hand (test-only cast)
    with no approval is reported by the query (detection, O-4 qualifiers).
14. No route, IPC, UI or CLI exposes `sale.void`, `sale.discount`, a discount, or any other correction path;
    `verifyEmployeePin` is reached only through `authoriseAction` (the reviewed path); no approval token exists.

## §4 · Verifier smoke (real HTTP against the loopback server — D-388/D-421)

Script (run with `tsx`, recorded in STATUS): `NODE_ENV=test` boot via `e2e-main.ts` (fixed test PINs) on
127.0.0.1:4318, then with a raw client that controls every header:
1. `curl`-equivalent POST `/api/corrections` with `Origin: http://evil.example` → **403** (D-388: a hand-set
   Origin must not pass), and with no Origin → 403; nothing written.
2. Sign in staff-1 (PIN 4827) → bearer; add a line; finalise cash; read the sale's `transactionId`/`nr`.
3. `POST /api/corrections` full cancellation with the manager tile + PIN 830516, a fresh `eventId` and an
   `Idempotency-Key` → 200 `recorded`; print `transactionId`, `nr`, first line of `receiptText`.
4. Repeat 3 with the same `Idempotency-Key` → 200 `replayed`, same `transactionId`; journal row count unchanged.
5. Repeat 3 with the same `eventId` but a new `Idempotency-Key` → 200 `replayed` (the `findRecordedTransaction`
   path), journal unchanged.
6. Wrong manager PIN → 401 `PIN_REJECTED`; nothing written.
7. Query the booted DB (via a second process? no — via the test harness instead): the journal assertions of AC 4/8
   are covered by `correction-route.test.ts`; the smoke asserts the HTTP surface only, and prints the
   `authority.approved` + correction event count via a tiny test-side query (the smoke script may use the in-process
   `till.db` handle, like the tests do).

## §5 · Security notes for the reviewer (PLAN-AUTH-UNITS §5 checklist applies in full)

Loopback literal asserted after listen; guard first; bearer before content type/key/body/cache (SA-5 (1));
strict bodies; PIN shape at the edge (SA-2) before any scrypt/throttle slot; every PIN check through
`verifyEmployeePin` via `authoriseAction` (throttle + lock); no PIN/token/body in logs or errors (class name
only); server-owned clock and register (no request field names a register, an employee id of the operator, or a
time); the request's `approver.employeeId` names only the tapped tile, and the PIN decides; the grant never
leaves the process and no token is minted; replay lookup is read-only and runs before the PIN; money-out
payment types only from `PAYMENT_TYPE`; the correction owns its transaction (root driver, F-6); the approval
rolls back with a refused correction; the D-107 pins are amended to an exact allow-list in the same diff;
`src/core` and `src/staff` are untouched by this unit. §1 tripwire: any diff line changing `LISTEN_HOST`,
`guard()` logic, adding an `Access-Control-*` header, or adding a second route is a finding.

## §6 · Definition of Ready / size / branch

- DoR: U-A4a + U-A5b + U-A7b on `main` (true @ `bf87b8f`, row 42/57); D-1128's U-A4b=YES logged; this PLAN +
  the SPEC amendment (`.planning/open-tabs-split-bills/SPEC.md` §4.8) reviewed; security-architect's written
  confirmation recorded as a STATUS line (D-1181) — the route sits inside the D-1128 envelope.
- Branch `lane/item6-ua4b` off the latest local `main` (merge `main` again before gates). Size ≈ 550 changed
  lines incl. tests. One coder. Gates R-4a: independent code review (security rubric), verifier smoke (§4),
  local PGlite gate (one test process at a time, `timeout 600` on long runs), READY line says
  **"local-only mode, PG17-unproven"**.
- Retires: D-107 as a merge-queue tripwire **for this route only** — the pins above are amended in the same diff;
  `sale.void`/`sale.discount`/U-A7d stay blocked (PLAN-AUTH-UNITS §4.4).
