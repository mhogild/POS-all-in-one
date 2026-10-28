/**
 * The till's API routes — item 4, U-K5b. ⛔ S-1 surface: sale writes over HTTP (D-421 under S-1-A).
 *
 * The table below is the WHOLE API, and it is exactly PLAN §3 U-K5b's list (tests assert it, entry for
 * entry). There is no route to `recordCorrection`, and no void, refund or discount route (D-107): the
 * checkout service has no method for any of them either. Adding a route here is a review event; adding
 * a post-sale route before item 5's manager PIN is an S-1 stop.
 *
 * Every POST body is parsed STRICTLY before the service sees it: exactly the documented keys, of the
 * documented types; anything else is a 400. Bodies are never logged (they are never even stringified).
 */
import type { AddLineRequest, LineChange } from '../../../src/checkout/types';
import type { CheckoutService } from '../../../src/checkout/service';
import type { FinaliseDto, OrderDto, TillViewDto } from '../shared/api';
import { toOrderDto, toTenderRequest, toViewDto } from '../shared/dto';

/** A request the API refuses before the service sees it. `server.ts` maps it to a Danish ApiErrorDto. */
export class RequestError extends Error {
  constructor(readonly status: 400 | 404, readonly code: 'BAD_REQUEST' | 'NOT_FOUND') {
    super(code);
    this.name = 'RequestError';
  }
}
const bad = (): RequestError => new RequestError(400, 'BAD_REQUEST');

export interface RouteInput {
  readonly service: CheckoutService;
  readonly params: Readonly<Record<string, string>>;
  readonly body: unknown; // the parsed JSON of a POST; undefined for a GET
}
export interface Route {
  readonly method: 'GET' | 'POST';
  readonly path: string; // `:name` segments match one id
  handler(input: RouteInput): Promise<unknown>;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TEXT_MAX = 64;
const OPTIONS_MAX = 64;

function object(body: unknown, allowed: readonly string[]): Record<string, unknown> {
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
function empty(body: unknown): void {
  object(body, []);
}
function id(params: Readonly<Record<string, string>>, name: string): string {
  const v = params[name];
  if (v === undefined || !ID.test(v)) throw new RequestError(404, 'NOT_FOUND');
  return v.toLowerCase(); // ids are stored and compared as lower-case uuid text
}

/** PLAN §3 U-K5b, verbatim. `GET /` and `GET /assets/*` are the static site (`static.ts`). */
export const ROUTES: readonly Route[] = Object.freeze([
  { method: 'GET', path: '/api/view', handler: async ({ service }): Promise<TillViewDto> => toViewDto(await service.view()) },
  { method: 'GET', path: '/api/order', handler: async ({ service }): Promise<OrderDto> => toOrderDto(service.current()) },
  { method: 'POST', path: '/api/order/lines', handler: async ({ service, body }): Promise<OrderDto> => toOrderDto(await service.addLine(parseAddLine(body))) },
  {
    method: 'POST', path: '/api/order/lines/:id/update',
    handler: async ({ service, params, body }): Promise<OrderDto> => toOrderDto(await service.updateLine(id(params, 'id'), parseLineChange(body))),
  },
  {
    method: 'POST', path: '/api/order/lines/:id/remove',
    handler: async ({ service, params, body }): Promise<OrderDto> => (empty(body), toOrderDto(await service.removeLine(id(params, 'id')))),
  },
  { method: 'POST', path: '/api/order/clear', handler: async ({ service, body }): Promise<OrderDto> => (empty(body), toOrderDto(await service.clear())) },
  {
    method: 'POST', path: '/api/order/finalise',
    handler: async ({ service, body }): Promise<FinaliseDto> => {
      const outcome = await service.finalise(toTenderRequest(body)); // strict: a `pan` (or any unknown key) is INVALID_TENDER
      return outcome.status === 'finalised'
        ? { status: 'finalised', order: toOrderDto(outcome.order) }
        : { status: 'declined', reasonDa: outcome.reasonDa, order: toOrderDto(outcome.order) };
    },
  },
  { method: 'POST', path: '/api/order/next', handler: async ({ service, body }): Promise<OrderDto> => (empty(body), toOrderDto(await service.next())) },
  {
    method: 'GET', path: '/api/receipts/:transactionId',
    handler: async ({ service, params }): Promise<{ transactionId: string; receiptText: string }> => {
      const transactionId = id(params, 'transactionId');
      const receiptText = await service.receipt(transactionId);
      if (receiptText === undefined) throw new RequestError(404, 'NOT_FOUND');
      return { transactionId, receiptText };
    },
  },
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
