/**
 * U-A4b — the ONE reviewed correction route (D-1128, U-A4b = YES, 2026-12-01; plan
 * `.planning/staff-authority/PLAN-U-A4B.md`; SPEC §4.8 AC-35…AC-39). ⛔ S-1 surface: this file is the only
 * place in `apps/till/**` that may touch the correction path, and it reaches core ONLY through
 * `src/checkout/correction.ts` (the boundary scan allows exactly that one file, D-107 lifted for this route).
 *
 * `POST /api/corrections` carries the correction AND the approving manager's tile + PIN in the same request
 * (AUTH-DESIGN §4.2 shape 1): the grant is minted on the service's stack and spent in core; no approval token
 * is issued, and none is accepted. The envelope is D-421's, unchanged and unwidened: the literal
 * `LISTEN_HOST`, `guard()` first (server.ts), `SECURITY_HEADERS`, the in-memory DB, never deployed or
 * tunnelled. Bearer resolve, content type, `Idempotency-Key`, body and cache all run in `server.ts`'s frozen
 * order (SA-5 (1)) before this handler; the `Idempotency-Key` reply cache plus the service's
 * `findRecordedTransaction` make retries replay-safe at both layers (D-1128).
 *
 * The body is STRICT: exactly the documented keys; unknown key → 400; ids lower-case UUIDs → 400; the PIN's
 * shape `^[0-9]{4,6}$` → 400 BEFORE the core (SA-2: no scrypt, no count, no throttle slot); amounts canonical
 * base-10 øre text; the tender is a method enum `'cash' | 'card-manual'` mapped through `PAYMENT_TYPE` — the
 * wire never carries a payment-type string (D-787), so `'101'` is a 400 here. Bodies are never logged.
 */
import type { Ore } from '../../shared/api';
import type { CorrectionRequest } from '../../../../src/checkout/correction';
import { CorrectionRefusal, oreFromText } from '../../../../src/checkout/correction';
import type { Route } from '../routes';

export interface CorrectionLineDto {
  correctsLineId: string;
  lineAmntInMinor: Ore;
  lineAmntExMinor: Ore;
  qnt?: string;
}
export interface CorrectionPaymentDto { type: 'cash' | 'card-manual'; amountMinor: Ore }
export interface CorrectionRequestDto {
  eventId: string;
  correctsTransactionId: string;
  kind: 'full_cancellation' | 'partial_refund';
  lines?: CorrectionLineDto[];
  payments: CorrectionPaymentDto[];
  approver: { employeeId: string; pin: string };
}
export interface CorrectionResponseDto {
  status: 'recorded' | 'replayed';
  transactionId: string;
  nr: string;
  receiptText: string;
}

const bad = (): CorrectionRefusal => new CorrectionRefusal(400, 'BAD_REQUEST');
const LOWER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PIN_SHAPE = /^[0-9]{4,6}$/;
const QNT = /^\d+\.\d{6}$/;
const TEXT_MAX = 64;
const PAYMENTS_MAX = 99;

function object(body: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw bad();
  const o = body as Record<string, unknown>;
  if (Object.keys(o).some((k) => !allowed.includes(k))) throw bad();
  return o;
}
function uuid(v: unknown): string {
  if (typeof v !== 'string' || !LOWER_UUID.test(v)) throw bad();
  return v;
}
function text(v: unknown): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > TEXT_MAX) throw bad();
  return v;
}
function asTenderType(v: unknown): 'cash' | 'card-manual' {
  if (v === 'cash' || v === 'card-manual') return v;
  throw bad();   // includes any caller payment-type string such as '101' (D-787)
}
/** Canonical base-10 øre text via the service module ('101' as an AMOUNT is fine; as a TYPE it is a 400, D-787). */
function ore(v: unknown, field: string): bigint {
  return oreFromText(v, field);
}

/** Strict parse of `POST /api/corrections`'s body into the service's domain request. Every refusal is a 400 with zero pepper calls. */
export function parseCorrectionRequest(body: unknown): CorrectionRequest {
  const o = object(body, ['eventId', 'correctsTransactionId', 'kind', 'lines', 'payments', 'approver']);
  const eventId = uuid(o['eventId']);
  const correctsTransactionId = uuid(o['correctsTransactionId']);
  const kind = o['kind'];
  if (kind !== 'full_cancellation' && kind !== 'partial_refund') throw bad();

  let lines: CorrectionRequest['lines'] = [];
  if (o['lines'] !== undefined) {
    if (kind === 'full_cancellation') throw bad();   // a full cancellation's lines are the original's
    if (!Array.isArray(o['lines']) || o['lines'].length === 0 || o['lines'].length > PAYMENTS_MAX) throw bad();
    lines = o['lines'].map((raw) => {
      const l = object(raw, ['correctsLineId', 'lineAmntInMinor', 'lineAmntExMinor', 'qnt']);
      const qnt = l['qnt'];
      if (qnt !== undefined && (typeof qnt !== 'string' || !QNT.test(qnt))) throw bad();
      return {
        correctsLineId: text(l['correctsLineId']),
        lineAmntInMinor: ore(l['lineAmntInMinor'], 'lineAmntInMinor'),
        lineAmntExMinor: ore(l['lineAmntExMinor'], 'lineAmntExMinor'),
        qnt: qnt ?? null,
      };
    });
  } else if (kind === 'partial_refund') {
    throw bad();   // a partial refund names its lines; the header is computed server-side as their Σ
  }

  if (!Array.isArray(o['payments']) || o['payments'].length === 0 || o['payments'].length > PAYMENTS_MAX) throw bad();
  const payments = o['payments'].map((raw) => {
    // Exactly { type, amountMinor }: a caller payment-type STRING (e.g. '101') is an unknown key → 400 (D-787).
    const p = object(raw, ['type', 'amountMinor']);
    return { type: asTenderType(p['type']), amountMinor: ore(p['amountMinor'], 'amountMinor') };
  });

  const approver = object(o['approver'], ['employeeId', 'pin']);
  const employeeId = uuid(approver['employeeId']);
  const pin = approver['pin'];
  if (typeof pin !== 'string' || !PIN_SHAPE.test(pin)) throw bad();   // SA-2: before any scrypt, count or throttle slot

  return { eventId, correctsTransactionId, kind, lines, payments, approver: { employeeId, pin } };
}

function toDto(outcome: { status: 'recorded' | 'replayed'; transactionId: string; nr: string; receiptText: string }): CorrectionResponseDto {
  return outcome;
}

/** The single U-A4b route. Wired into `ROUTES` by `routes.ts`; the route-table pins allow exactly this entry. */
export const CORRECTION_ROUTES: readonly Route[] = Object.freeze([
  {
    method: 'POST',
    path: '/api/corrections',
    auth: 'bearer',
    handler: async ({ correction, operator, body }): Promise<CorrectionResponseDto> =>
      toDto(await correction.correct(parseCorrectionRequest(body), operator)),
  },
] satisfies Route[]);
