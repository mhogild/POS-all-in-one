/**
 * The till's API routes — item 4, U-K5b. ⛔ S-1 surface: sale writes over HTTP (D-421 under S-1-A).
 *
 * The table below is the WHOLE API: PLAN §3 U-K5b's list, the four session routes of U-A7b (PLAN-AUTH-UNITS
 * §4.2; tests assert it, entry for entry), plus the day-end routes of U-D11/U-D13/U-D14 (7-A = A + U-D14 YES, D-1128;
 * `routes/day-end.ts`, `routes/z-download.ts`) and, since U-A4b (D-1128), the ONE reviewed correction route
 * `POST /api/corrections` from `./routes/correction` — loopback-only, combined request with the manager PIN, no
 * approval token (PLAN-U-A4B). Since U-T9 (6-A = A, D-1128; ROUTE-CONFIRMATIONS rows 1–5) also the five open-order routes:
 * list, new, park, resume and a payment leg. `finalise`, `clear` and `legs` name the order the screen shows (D-1420). U-T13 adds the
 * read-only reprint pair `GET /api/receipts` (this register's own sales, newest first) + `GET /api/receipts/:transactionId` (U-K5b);
 * U-T16 adds the read-only `GET /api/receipts/:transactionId/lines` (the sale's lines for the partial-refund picker).
 * U-T14 adds `POST /api/products/:productId/availability` — the 86-item toggle, catalogue master data, not a
 * post-sale route (REVIEW S1). U-K3 (item 8) adds the kitchen screen's two routes, `GET /api/kitchen/tickets` and
 * `POST /api/kitchen/tickets/done` (`routes/kitchen.ts`): no money, no correction. U-H1 (item 12) adds the read-only
 * catalogue lookup `GET /api/catalogue/lookup?code=` (`routes/catalogue-lookup.ts`) for the scanner. Still no void, refund-by-other-means or discount route (D-107 as narrowed).
 * No route creates, changes or deactivates an employee, clears a lock, sets a PIN or reaches a bootstrap core
 * (D-499, D-737). Adding a route here is a review event; adding another post-sale route is an S-1 stop.
 *
 * AUTH. A route is `auth: 'none'` (tiles, sign-in) or `auth: 'bearer'`. `server.ts` resolves the bearer token BEFORE the
 * content type, the idempotency key or the body (SA-5 (1)) and hands a bearer route the live `OperatorContext`; a
 * handler never sees a token except `sign-out` (to end that very session) and never reads a header.
 *
 * Every POST body is parsed STRICTLY before the service sees it: exactly the documented keys, of the
 * documented types; anything else is a 400. Bodies are never logged (they are never even stringified).
 */
import type { CheckoutService } from '../../../src/checkout/service';
import type { CorrectionService } from '../../../src/checkout/correction';
import type { AddLineRequest, LineChange } from '../../../src/checkout/types';
import type { OperatorContext } from '../../../src/staff';
import { CatalogueError, setProductAvailable } from '../../../src/catalogue';
import type { DbDriver } from '../../../src/db/port';
import type { KitchenService } from '../../../src/kitchen';
import type { FinaliseDto, OrderDto, ProductAvailabilityDto, ReceiptDto, ReceiptLinesDto, ReceiptsDto, SessionDto, SignInResponseDto, StaffTilesDto, TillViewDto } from '../shared/api';
import { toOrderDto, toViewDto } from '../shared/dto';
import type { OpenOrderDto, OpenOrdersDto } from '../shared/open-orders-api';
import { parseCloseUnpaid, parseFinalise, parseLineChangeWithApproval, parseTakeLeg, toLegOutcomeDto, toOpenOrderDto, toOpenOrdersDto } from '../shared/open-orders-dto';
import type { SignInOutcome, TillAuth } from './auth';
import { catalogueLookupRoutes } from './routes/catalogue-lookup';
import { CORRECTION_ROUTES } from './routes/correction';
import { dayEndRoutes, type DayEndInput } from './routes/day-end';
import { kitchenRoutes } from './routes/kitchen';
import { zDownloadRoute } from './routes/z-download';

/**
 * U-D13: a handler's non-JSON answer (the manager download's CSV). `server.ts` sends it with its own
 * content type and headers, the security headers still applied on top.
 */
export class RawReply extends Error {
  constructor(readonly status: number, readonly contentType: string, readonly body: string, readonly headers: Readonly<Record<string, string>> = {}) {
    super('RawReply');
    this.name = 'RawReply';
  }
}

/** A JSON answer with a 2xx status other than 200. */
export class StatusReply {
  constructor(readonly status: 202, readonly body: unknown) {}
}
/**
 * D-744: the payment was approved and is on no record. Its own status, so it is never read as taken (200) or as a refusal
 * before any money moved (4xx); 2xx because the body is an outcome the screen must show, not an error.
 */
export const APPROVED_NOT_RECORDED_STATUS = 202;

/** A request the API refuses before the service sees it. `server.ts` maps it to a Danish ApiErrorDto. */
export class RequestError extends Error {
  constructor(readonly status: 400 | 404, readonly code: 'BAD_REQUEST' | 'NOT_FOUND') {
    super(code);
    this.name = 'RequestError';
  }
}
export const bad = (): RequestError => new RequestError(400, 'BAD_REQUEST');

interface BaseInput {
  readonly checkout: CheckoutService;
  /** U-A4b: the correction service (PLAN-U-A4B); only `routes/correction.ts` uses it. */
  readonly correction: CorrectionService;
  readonly auth: TillAuth;
  /** U-D11: the drawer + report services and the till's own register, wired at boot (D-699's shared `serial` inside both). */
  readonly dayEnd: DayEndInput;
  /** U-K3: the kitchen screen's service, for the till's own register; only `routes/kitchen.ts` uses it. */
  readonly kitchen: KitchenService;
  /** U-T14: catalogue master-data writes (86-item); wired at boot with the till's own db and company. */
  readonly catalogue: { readonly db: DbDriver; readonly companyId: string };
  readonly params: Readonly<Record<string, string>>;
  readonly query: URLSearchParams; // U-D13: only the download route reads it; session routes refuse a query string outright
  readonly body: unknown; // the parsed JSON of a POST; undefined for a GET
}
export type PublicInput = BaseInput;
export interface BearerInput extends BaseInput {
  /** The operator the bearer token resolved to (refreshing idle — except on a `validateOnly` route, D-1466). */
  readonly operator: OperatorContext;
  /** The caller's own token; only `sign-out` uses it. */
  readonly token: string;
}
interface RouteBase {
  readonly method: 'GET' | 'POST';
  readonly path: string; // `:name` segments match one id
  /** `/api/session/*`: no `Idempotency-Key` is required or read and the reply cache is never touched (SA-5 (2), D-580). */
  readonly session?: true;
  /** D-1466: the bearer is resolved validate-only — the session's idle clock is NOT refreshed (the kitchen poll). */
  readonly validateOnly?: true;
}
export type Route =
  | (RouteBase & { readonly auth: 'none'; handler(input: PublicInput): Promise<unknown> })
  | (RouteBase & { readonly auth: 'bearer'; handler(input: BearerInput): Promise<unknown> });

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEXT_MAX = 64;
const OPTIONS_MAX = 64;

export function object(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw bad();
  const o = body as Record<string, unknown>;
  if (Object.keys(o).some((k) => !allowed.includes(k))) throw bad();
  return o;
}
function text(v: unknown): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > TEXT_MAX) throw bad();
  return v;
}
function ids(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > OPTIONS_MAX) throw bad();
  return v.map(text);
}
function int(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v)) throw bad();
  return v; // the range (1..QUANTITY_MAX) is the service's to refuse, in Danish
}

export function parseAddLine(body: unknown): AddLineRequest {
  const o = object(body, ['productId', 'variantId', 'optionIds', 'quantity']);
  return { productId: text(o['productId']), variantId: text(o['variantId']), optionIds: ids(o['optionIds']), quantity: int(o['quantity']) };
}
export function parseLineChange(body: unknown): LineChange {
  const o = object(body, ['quantity', 'variantId', 'optionIds']);
  const change: { quantity?: number; variantId?: string; optionIds?: string[] } = {};
  if (o['quantity'] !== undefined) change.quantity = int(o['quantity']);
  if (o['variantId'] !== undefined) change.variantId = text(o['variantId']);
  if (o['optionIds'] !== undefined) change.optionIds = ids(o['optionIds']);
  if (Object.keys(change).length === 0) throw bad(); // D-422 (2): an empty change never reaches the service
  return change;
}
/** `POST /api/order/clear`: exactly `{ orderId }`, the order the screen shows. */
function parseClear(body: unknown): string {
  const orderId = object(body, ['orderId'])['orderId'];
  if (typeof orderId !== 'string' || !LOWER_UUID.test(orderId)) throw bad();
  return orderId;
}
/** `POST /api/orders/park`: `{ label? }`; the service takes only a preset label (D-614). */
function parsePark(body: unknown): string | undefined {
  const { label } = object(body, ['label']);
  return label === undefined ? undefined : text(label);
}
export function empty(body: unknown): void {
  object(body, []);
}
export function id(params: Readonly<Record<string, string>>, name: string): string {
  const v = params[name];
  if (v === undefined || !ID.test(v)) throw new RequestError(404, 'NOT_FOUND');
  return v.toLowerCase(); // ids are stored and compared as lower-case uuid text
}
/** `POST /api/products/:productId/availability` (U-T14): exactly `{ available: boolean }`. */
function parseAvailability(body: unknown): boolean {
  const o = object(body, ['available']);
  const available = o['available'];
  if (typeof available !== 'boolean') throw bad();
  return available;
}

export const LOWER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PIN_SHAPE = /^[0-9]{4,6}$/;

/**
 * `POST /api/session/sign-in` (SA-2, D-689 pattern): exactly `employeeId` (lower-case uuid, as minted) and `pin`
 * (`^[0-9]{4,6}$`, a string). Anything else — an extra key such as `cashRegisterId`, a number-typed or malformed PIN —
 * is a 400 BEFORE the core: no scrypt, no throttle slot, no count. The shape policy is public, so the 400 leaks nothing.
 */
export function parseSignIn(body: unknown): [employeeId: string, pin: string] {
  const o = object(body, ['employeeId', 'pin']);
  const employeeId = o['employeeId'];
  const pin = o['pin'];
  if (typeof employeeId !== 'string' || !LOWER_UUID.test(employeeId)) throw bad();
  if (typeof pin !== 'string' || !PIN_SHAPE.test(pin)) throw bad();
  return [employeeId, pin];
}

/** The refusals are one status+body each; a wrong PIN, an unknown employee, a deactivated one and one without a PIN are the SAME bytes (SA-5 (6)). */
export class SessionRefusal extends Error {
  constructor(readonly status: 401 | 423 | 429, readonly code: 'PIN_REJECTED' | 'EMPLOYEE_LOCKED' | 'REGISTER_THROTTLED', readonly extra: Readonly<Record<string, unknown>> = {}) {
    super(code);
    this.name = 'SessionRefusal';
  }
}
function signInReply(outcome: SignInOutcome): SignInResponseDto {
  switch (outcome.kind) {
    case 'ok': return { token: outcome.token, ...outcome.session };
    case 'rejected': throw new SessionRefusal(401, 'PIN_REJECTED');
    case 'locked': throw new SessionRefusal(423, 'EMPLOYEE_LOCKED', { lockedUntil: outcome.lockedUntil.toISOString() });
    case 'throttled': throw new SessionRefusal(429, 'REGISTER_THROTTLED', { retryAfterMs: outcome.retryAfterMs });
  }
}

/** PLAN §3 U-K5b plus PLAN-AUTH-UNITS §4.2. `GET /` and `GET /assets/*` are the static site (`static.ts`). */
export const ROUTES: readonly Route[] = Object.freeze([
  { method: 'GET', path: '/api/staff/tiles', auth: 'none', handler: async ({ auth }): Promise<StaffTilesDto> => ({ tiles: await auth.tiles() }) },
  { method: 'POST', path: '/api/session/sign-in', auth: 'none', session: true, handler: async ({ auth, body }) => signInReply(await auth.startSession(...parseSignIn(body))) },
  { method: 'GET', path: '/api/session', auth: 'bearer', session: true, handler: async ({ auth, operator }): Promise<SessionDto> => auth.session(operator) },
  {
    method: 'POST', path: '/api/session/sign-out', auth: 'bearer', session: true,
    handler: async ({ auth, token, body }): Promise<Record<string, never>> => (empty(body), await auth.endSession(token), {}),
  },
  { method: 'GET', path: '/api/view', auth: 'bearer', handler: async ({ checkout }): Promise<TillViewDto> => toViewDto(await checkout.view()) },
  { method: 'GET', path: '/api/order', auth: 'bearer', handler: async ({ checkout }): Promise<OrderDto> => (await checkout.ready(), toOrderDto(checkout.current())) },
  {
    method: 'POST', path: '/api/order/lines', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<OrderDto> => toOrderDto(await checkout.addLine(parseAddLine(body), operator)),
  },
  {
    method: 'POST', path: '/api/order/lines/:id/update', auth: 'bearer',
    handler: async ({ checkout, operator, params, body }): Promise<OrderDto> => toOrderDto(await checkout.updateLine(id(params, 'id'), parseLineChange(body), operator)),
  },
  {
    method: 'POST', path: '/api/order/lines/:id/remove', auth: 'bearer',
    handler: async ({ checkout, operator, params, body }): Promise<OrderDto> => (empty(body), toOrderDto(await checkout.removeLine(id(params, 'id'), operator))),
  },
  {
    method: 'POST', path: '/api/order/clear', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<OrderDto> => toOrderDto(await checkout.clear(operator, undefined, parseClear(body))),
  },
  {
    method: 'POST', path: '/api/order/finalise', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<FinaliseDto> => {
      const { orderId, tender } = parseFinalise(body); // strict: a `pan` (or any unknown key) is INVALID_TENDER
      const outcome = await checkout.finalise(tender, operator, orderId);
      return outcome.status === 'finalised'
        ? { status: 'finalised', order: toOrderDto(outcome.order) }
        : { status: 'declined', reasonDa: outcome.reasonDa, order: toOrderDto(outcome.order) };
    },
  },
  {
    method: 'POST', path: '/api/order/next', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<OrderDto> => (empty(body), toOrderDto(await checkout.next(operator))),
  },
  // U-T9: open orders and payment legs (6-A = A; ROUTE-CONFIRMATIONS rows 1–5).
  {
    method: 'GET', path: '/api/orders', auth: 'bearer',
    handler: async ({ checkout, auth }): Promise<OpenOrdersDto> => {
      await checkout.ready();
      const read = checkout.openOrders();
      const names = new Map<string, string | null>();
      for (const { parkedBy } of read.orders) if (parkedBy !== null && !names.has(parkedBy)) names.set(parkedBy, await auth.displayName(parkedBy));
      return toOpenOrdersDto(read, (employeeId) => names.get(employeeId) ?? null);
    },
  },
  {
    method: 'POST', path: '/api/orders/new', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<OpenOrderDto> => (empty(body), toOpenOrderDto(await checkout.newOrder(operator))),
  },
  {
    method: 'POST', path: '/api/orders/park', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<OpenOrderDto> => toOpenOrderDto(await checkout.park(operator, parsePark(body))),
  },
  {
    method: 'POST', path: '/api/orders/:orderId/resume', auth: 'bearer',
    handler: async ({ checkout, operator, params, body }): Promise<OpenOrderDto> => (empty(body), toOpenOrderDto(await checkout.resume(id(params, 'orderId'), operator))),
  },
  {
    method: 'POST', path: '/api/order/legs', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<unknown> => {
      const { orderId, request } = parseTakeLeg(body);
      const outcome = toLegOutcomeDto(await checkout.takeLeg(request, operator, orderId));
      return outcome.status === 'approved-not-recorded' ? new StatusReply(APPROVED_NOT_RECORDED_STATUS, outcome) : outcome;
    },
  },
  // U-T8c: manager-PIN line change route (6-A = A, D-717; combined-request shape 1)
  {
    method: 'POST', path: '/api/order/lines/:id/change-with-approval', auth: 'bearer',
    handler: async ({ checkout, operator, params, body }): Promise<unknown> => {
      const orderLineId = id(params, 'id');
      const { quantity, priceVatId, changeKind, managerEmployeeId, managerPin } = parseLineChangeWithApproval({ ...(body as Record<string, unknown>), orderLineId });
      // Call the service with the manager's tile + PIN inline (combined-request shape 1, 6-A = A): the AC-1 scan
      // forbids an approval token under apps/till/server; raw credentials in the same body are the approved shape.
      const activeOrder = checkout.current();
      if (changeKind === 'remove') {
        const outcome = await checkout.removeLine(orderLineId, operator, { orderId: activeOrder.orderId, approver: { employeeId: managerEmployeeId, pin: managerPin } });
        return { status: 'applied', orderId: outcome.orderId };
      }
      const outcome = await checkout.updateLine(orderLineId, { quantity: quantity === undefined ? undefined : Number(quantity) }, operator, { orderId: activeOrder.orderId, approver: { employeeId: managerEmployeeId, pin: managerPin } });
      return { status: 'applied', orderId: outcome.orderId };
    },
  },
  // U-T8c: clear variant with approval
  {
    method: 'POST', path: '/api/order/clear-with-approval', auth: 'bearer',
    handler: async ({ checkout, operator, body }): Promise<unknown> => {
      const { managerEmployeeId, managerPin } = parseCloseUnpaid(body); // same body shape: manager tile + PIN
      const activeOrder = checkout.current();
      const outcome = await checkout.clear(operator, {
        orderId: activeOrder.orderId,
        approver: { employeeId: managerEmployeeId, pin: managerPin },
      }, activeOrder.orderId);
      return { status: 'cleared', orderId: outcome.orderId };
    },
  },
  // U-T8b: stuck-order exit, manager-gated close-unpaid (6-B = A, D-1128)
  {
    method: 'POST', path: '/api/orders/:orderId/close-unpaid', auth: 'bearer',
    handler: async ({ checkout, operator, params, body }): Promise<unknown> => {
      const orderId = id(params, 'orderId');
      const { managerEmployeeId, managerPin } = parseCloseUnpaid(body);
      const outcome = await checkout.closeUnpaid(orderId, operator, {
        orderId,
        approver: { employeeId: managerEmployeeId, pin: managerPin },
      });
      return { status: 'closed', journalEventId: outcome.journalEventId };
    },
  },
  // U-D13 (7-A = A included the manager download): the bookkeeper-summary download, managers only. BEFORE the
  // parameterised /api/reports/:eventId, so the literal 'summary' segment is not captured as an event id.
  zDownloadRoute(),
  // U-D11 (7-A = A, D-1128): the day-end routes live in their own module (disjoint from lane item6's correction route).
  ...dayEndRoutes(),
  ...kitchenRoutes(),   // U-K3 (item 8)
  // U-T13: the reprint list — this register's own sales, newest first (read-only; not a post-sale route).
  {
    method: 'GET', path: '/api/receipts', auth: 'bearer',
    handler: async ({ checkout }): Promise<ReceiptsDto> => ({
      receipts: (await checkout.recentReceipts()).map((r) => ({
        transactionId: r.transactionId, nr: r.nr, date: r.date, time: r.time, totalIncl: r.totalInclMinor,
      })),
    }),
  },
  {
    method: 'GET', path: '/api/receipts/:transactionId', auth: 'bearer',
    handler: async ({ checkout, params }): Promise<ReceiptDto> => {
      const transactionId = id(params, 'transactionId');
      const receiptText = await checkout.receipt(transactionId);
      if (receiptText === undefined) throw new RequestError(404, 'NOT_FOUND');
      return { transactionId, receiptText };
    },
  },
  // U-T16: the original sale's lines for the partial-refund picker. Read-only like the reprint pair above —
  // NOT a post-sale route (no write, no approval, D-107 untouched); 404 unless it is this register's own
  // non-void sale (the service enforces the scope).
  {
    method: 'GET', path: '/api/receipts/:transactionId/lines', auth: 'bearer',
    handler: async ({ checkout, params }): Promise<ReceiptLinesDto> => {
      const transactionId = id(params, 'transactionId');
      const lines = await checkout.receiptLines(transactionId);
      if (lines === undefined) throw new RequestError(404, 'NOT_FOUND');
      return { transactionId: lines.transactionId, lines: [...lines.lines] };
    },
  },
  // U-T14 (market-critic PLAN P1 item 6, REVIEW S1 "86-item"): any signed-in staff member marks a product
  // sold out / back in stock. Catalogue master data only — NOT a journal write and NOT a post-sale route,
  // so D-107's S-1 stop does not apply; no manager PIN, no money. The next GET /api/view reflects it and
  // addLine refuses the product with PRODUCT_UNAVAILABLE (pricing.ts). A missing or foreign product is 404.
  {
    method: 'POST', path: '/api/products/:productId/availability', auth: 'bearer',
    handler: async ({ catalogue, params, body }): Promise<ProductAvailabilityDto> => {
      const productId = id(params, 'productId');
      const available = parseAvailability(body);
      try {
        await setProductAvailable(catalogue.db, catalogue.companyId, productId, available);
      } catch (e) {
        if (e instanceof CatalogueError && e.code === 'NOT_FOUND') throw new RequestError(404, 'NOT_FOUND');
        throw e;
      }
      return { productId, available };
    },
  },
  // U-H1 (item 12): catalogue lookup by scanner code.
  ...catalogueLookupRoutes(),
  // U-A4b (D-1128): the one reviewed correction route; its own file owns the parser and the DTOs.
  ...CORRECTION_ROUTES,
] satisfies Route[]);

/** Exact segment match; a `:name` segment captures one non-empty segment (validated by its handler). */
export function matchRoutes(path: string): { route: Route; params: Record<string, string> }[] {
  const segs = path.split('/');
  const out: { route: Route; params: Record<string, string> }[] = [];
  for (const route of ROUTES) {
    const pat = route.path.split('/');
    if (pat.length !== segs.length) continue;
    const params: Record<string, string> = {};
    const ok = pat.every((p, i) => {
      const s = segs[i]!;
      if (p.startsWith(':')) {
        if (s === '') return false;
        params[p.slice(1)] = s;
        return true;
      }
      return p === s;
    });
    if (ok) out.push({ route, params });
  }
  return out;
}
