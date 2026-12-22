/**
 * U-A4b — `POST /api/corrections`, the one reviewed correction route (D-1128 U-A4b = YES; PLAN-U-A4B;
 * SPEC §4.8 AC-35…AC-39). Real `bootTill()` behind the real server on 127.0.0.1, port 0 (the `helpers.ts`
 * harness), a raw client that controls every header, and a counting pepper for "zero scrypt" assertions.
 *
 * Covered: happy path (full cancellation) with journal assertions (correction transaction + `correction.recorded`
 * event by the operator + `authority.approved` by the MANAGER with `forEventId` = the correction's event id),
 * replay via the same `Idempotency-Key` (cache) and via the same `eventId` with a new key
 * (`findRecordedTransaction` before any PIN — zero pepper calls), 409 on same-key/different-body, all refusals
 * (401/403/404/423/429/400), strict-body cases incl. a caller payment-type string (D-787), partial refund with
 * server-computed header, Σ-mismatch rolls the approval back, guard (hand-set Origin → 403), no bearer → 401,
 * and the register throttle driven through this route.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createDevTestPepperPort, createEmployee, generateDevTestPepperKey, type PepperPort } from '../../../src/staff';
import { bearerOf, events, get, journalRows, own, post, raw, simpleLine, staffId, startTestTill, TEST_PINS, type Res, type TestTill, finalise } from './helpers';

function countingPepper(): { port: PepperPort; calls(): number; reset(): void } {
  const inner = createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 });
  let n = 0;
  return {
    port: { current: () => (n += 1, inner.current()), byVersion: (v) => (n += 1, inner.byVersion(v)) },
    calls: () => n,
    reset: () => { n = 0; },
  };
}

const CORRECTIONS = '/api/corrections';
const postCorrection = (t: TestTill, body: unknown, extra: Record<string, string | undefined> = {}): Promise<Res> =>
  raw(t.port, {
    method: 'POST', path: CORRECTIONS, body: JSON.stringify(body),
    headers: { ...own(t.port), 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...bearerOf(t.port), ...extra },
  });
const postCorrectionWithKey = (t: TestTill, key: string, body: unknown, extra: Record<string, string | undefined> = {}): Promise<Res> =>
  raw(t.port, {
    method: 'POST', path: CORRECTIONS, body: JSON.stringify(body),
    headers: { ...own(t.port), 'content-type': 'application/json', 'idempotency-key': key, ...bearerOf(t.port), ...extra },
  });

interface Sale { transactionId: string; nr: string; totalIncl: string; lines: { orderLineId: string; lineTotalIncl: string }[] }

/** Ring one line and pay cash; returns the sale's ids and the order's lines. */
async function makeSale(t: TestTill): Promise<Sale> {
  // AC-Z.31 is live since U-D12 (row 77): cash finalise needs an open drawer — open one if closed.
  const drawerState = await get(t.port, '/api/drawer');
  if ((drawerState.json as { open: boolean }).open === false) {
    expect((await post(t.port, '/api/drawer/open', { floatMinor: '100000' })).status).toBe(200);
  }
  const line = await simpleLine(t.port);
  const added = await post(t.port, '/api/order/lines', line);
  expect(added.status).toBe(200);
  const fin = await finalise(t.port, { method: 'cash' });
  expect(fin.status).toBe(200);
  const order = (fin.json as { order: { lines: Sale['lines']; sale: { transactionId: string; nr: string; totalIncl: string } } }).order;
  await post(t.port, '/api/order/next');   // leave the register on a fresh empty order for the next sale
  return { transactionId: order.sale.transactionId, nr: order.sale.nr, totalIncl: order.sale.totalIncl, lines: order.lines };
}

const manager = (t: TestTill): { employeeId: string; pin: string } => ({ employeeId: staffId(t.till, 'manager'), pin: TEST_PINS.manager });
/** The sale's first journal line as recorded (line_id 'L1'…; the correction's `correctsLineId` is THIS id). */
async function originalLine(t: TestTill, sale: Sale): Promise<{ lineId: string; inMinor: string; exMinor: string }> {
  const row = await t.till.db.query<{ line_id: string; line_amnt_in_minor: bigint; line_amnt_ex_minor: bigint }>(
    "SELECT line_id, line_amnt_in_minor, line_amnt_ex_minor FROM transaction_line WHERE transaction_id::text = $1 ORDER BY nr LIMIT 1",
    [sale.transactionId]);
  return { lineId: row[0]!.line_id, inMinor: String(row[0]!.line_amnt_in_minor), exMinor: String(row[0]!.line_amnt_ex_minor) };
}
const fullCancellation = (t: TestTill, sale: Sale, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  eventId: randomUUID(),
  correctsTransactionId: sale.transactionId,
  kind: 'full_cancellation',
  payments: [{ type: 'cash', amountMinor: sale.totalIncl }],
  approver: manager(t),
  ...over,
});

let t: TestTill;
const pepper = countingPepper();
beforeAll(async () => { t = await startTestTill({ pepper: pepper.port }); });
afterAll(async () => { await t.close(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('U-A4b AC-4 · happy path: a manager-approved full cancellation over HTTP, journalled with both people', () => {
  it('records the correction, attributes it to the operator, journals the approval with the manager, and returns the receipt', async () => {
    const sale = await makeSale(t);
    const before = await journalRows(t.till);
    const body = fullCancellation(t, sale);
    const r = await postCorrection(t, body);
    expect(r.status).toBe(200);
    const dto = r.json as { status: string; transactionId: string; nr: string; receiptText: string };
    expect(dto.status).toBe('recorded');
    expect(dto.transactionId).toBe((body as { eventId: string }).eventId);   // the dedup key is the transaction id
    expect(dto.transactionId).not.toBe(sale.transactionId);
    expect(dto.nr).not.toBe(sale.nr);
    expect(dto.receiptText).toContain('FULD ANNULLERING');

    // the correction transaction + event, attributed to the signed-in OPERATOR (staff-1), D-1180's reading
    const tx = await t.till.db.query<{ trans_type: string; emp_id: string }>(
      'SELECT trans_type, emp_id FROM journal_transaction WHERE id::text = $1', [dto.transactionId]);
    expect(tx[0]?.trans_type).toBe('FULL_CANCELLATION');
    expect(tx[0]?.emp_id).toBe('DEV-S1');
    const corrEvents = await t.till.db.query<{ employee_id: string; event_id: string }>(
      "SELECT employee_id, event_id::text FROM journal_event WHERE event_type = 'correction.recorded'");
    expect(corrEvents).toHaveLength(1);
    expect(corrEvents[0]?.employee_id).toBe(staffId(t.till, 'staff-1'));
    // the approval event: employee_id = the approving MANAGER, forEventId = the correction's event id (step A-1)
    const approvals = await t.till.db.query<{ employee_id: string; forEventId: string; action: string; selfApproved: boolean }>(
      "SELECT employee_id, payload->>'forEventId' AS \"forEventId\", payload->>'action' AS action, (payload->>'selfApproved')::boolean AS \"selfApproved\" FROM journal_event WHERE event_type = 'authority.approved'");
    expect(approvals).toHaveLength(1);
    expect(approvals[0]?.employee_id).toBe(staffId(t.till, 'manager'));
    expect(approvals[0]?.forEventId).toBe(dto.transactionId);
    expect(approvals[0]?.action).toBe('correction.full_cancellation');
    expect(approvals[0]?.selfApproved).toBe(false);
    // the correction's own journal rows: one transaction row, the correction event and the approval event
    expect(await events(t.till, 'correction.recorded')).toBe(1);
    expect(Number((await t.till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction'))[0]!.n))
      .toBe(Number((await t.till.db.query<{ n: bigint }>(`SELECT count(*) AS n FROM journal_transaction WHERE trans_type = 'SALE'`))[0]!.n) + 1);
    // the refund payment row carries the checkout list's pointer, never a caller string (D-787)
    const pay = await t.till.db.query<{ payment_type: string }>(
      'SELECT payment_type FROM transaction_payment WHERE transaction_id::text = $1', [dto.transactionId]);
    expect(pay.map((p) => p.payment_type).sort()).toEqual(['CASH']);
  });

  it('a partial refund names the original line, computes the header server-side, and prints DELVIS RETURNERING', async () => {
    const sale = await makeSale(t);   // one line
    const line = sale.lines[0]!;
    const orig = await originalLine(t, sale);
    const body = {
      eventId: randomUUID(),
      correctsTransactionId: sale.transactionId,
      kind: 'partial_refund',
      lines: [{ correctsLineId: orig.lineId, lineAmntInMinor: orig.inMinor, lineAmntExMinor: orig.exMinor, qnt: '1.000000' }],
      payments: [{ type: 'card-manual', amountMinor: orig.inMinor }],
      approver: manager(t),
    };
    const r = await postCorrection(t, body);
    expect(r.status).toBe(200);
    const dto = r.json as { status: string; transactionId: string; receiptText: string };
    expect(dto.status).toBe('recorded');
    expect(dto.receiptText).toContain('DELVIS RETURNERING');
    const tx = await t.till.db.query<{ trans_type: string; trans_amnt_in_minor: bigint }>(
      'SELECT trans_type, trans_amnt_in_minor FROM journal_transaction WHERE id::text = $1', [dto.transactionId]);
    expect(tx[0]?.trans_type).toBe('PARTIAL_REFUND');
    expect(tx[0]?.trans_amnt_in_minor).toBe(BigInt(orig.inMinor));   // the header = Σ lines, computed server-side
    const pay = await t.till.db.query<{ payment_type: string }>(
      'SELECT payment_type FROM transaction_payment WHERE transaction_id::text = $1', [dto.transactionId]);
    expect(pay.map((p) => p.payment_type)).toEqual(['CARD_MANUAL']);
    const corrLine = await t.till.db.query<{ line_id: string }>(
      'SELECT line_id FROM transaction_line WHERE transaction_id::text = $1', [dto.transactionId]);
    expect(corrLine[0]?.line_id).toBe(orig.lineId);   // the join key is the ORIGINAL's lineId
  });

  it('U-T16: the loop the till web drives — GET /api/receipts/:id/lines feeds correctsLineId of a partial refund', async () => {
    const sale = await makeSale(t);   // one line
    // The new read route is exactly where the UI's line picker gets its lineIds from.
    const linesRes = await get(t.port, `/api/receipts/${sale.transactionId}/lines`);
    expect(linesRes.status).toBe(200);
    const linesDto = linesRes.json as { transactionId: string; lines: { lineId: string; lineAmntInMinor: string; lineAmntExMinor: string; qnt: string | null }[] };
    expect(linesDto.lines.length).toBe(1);
    const picked = linesDto.lines[0]!;
    const body = {
      eventId: randomUUID(),
      correctsTransactionId: sale.transactionId,
      kind: 'partial_refund',
      lines: [{ correctsLineId: picked.lineId, lineAmntInMinor: picked.lineAmntInMinor, lineAmntExMinor: picked.lineAmntExMinor, qnt: picked.qnt }],
      payments: [{ type: 'cash', amountMinor: picked.lineAmntInMinor }],
      approver: manager(t),
    };
    const r = await postCorrection(t, body);
    expect(r.status).toBe(200);
    const dto = r.json as { status: string; receiptText: string };
    expect(dto.status).toBe('recorded');
    expect(dto.receiptText).toContain('DELVIS RETURNERING');
    // And the picker's route refuses what it must: unknown id 404, no bearer 401 (pinned in session-routes).
    expect((await get(t.port, `/api/receipts/${randomUUID()}/lines`)).status).toBe(404);
  });
});

describe('U-A4b AC-5 · replay-safe: the Idempotency-Key cache AND findRecordedTransaction (before any PIN)', () => {
  it('same body + same Idempotency-Key → the cached reply, the service is not called again', async () => {
    const sale = await makeSale(t);
    const body = fullCancellation(t, sale);
    const key = randomUUID();
    const first = await postCorrectionWithKey(t, key, body);
    expect(first.status).toBe(200);
    const spy = vi.spyOn(t.till.correction, 'correct');
    const before = await journalRows(t.till);
    const second = await postCorrectionWithKey(t, key, body);
    expect(second.status).toBe(200);
    expect(second.json).toEqual(first.json);
    expect(spy).not.toHaveBeenCalled();
    expect(await journalRows(t.till)).toBe(before);
  });

  it('same eventId + a NEW Idempotency-Key → replayed via findRecordedTransaction, ZERO pepper calls, no new rows', async () => {
    const sale = await makeSale(t);
    const body = fullCancellation(t, sale);
    const first = await postCorrection(t, body);
    expect(first.status).toBe(200);
    const before = await journalRows(t.till);
    pepper.reset();
    const replay = await postCorrection(t, body);   // new random key: cache miss, service runs
    expect(replay.status).toBe(200);
    const dto = replay.json as { status: string; transactionId: string };
    expect(dto.status).toBe('replayed');
    expect(dto.transactionId).toBe((first.json as { transactionId: string }).transactionId);
    expect(pepper.calls()).toBe(0);                  // the lookup ran before any PIN check
    expect(await journalRows(t.till)).toBe(before);
  });

  it('same Idempotency-Key + a different body → 409 IDEMPOTENCY_KEY_REUSED, nothing written', async () => {
    const sale = await makeSale(t);
    const body = fullCancellation(t, sale);
    const key = randomUUID();
    expect((await postCorrectionWithKey(t, key, body)).status).toBe(200);
    const before = await journalRows(t.till);
    const other = fullCancellation(t, sale, { eventId: randomUUID() });
    const r = await postCorrectionWithKey(t, key, other);
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ code: 'IDEMPOTENCY_KEY_REUSED', messageDa: 'Forespørgslen kunne ikke gentages. Prøv igen.' });
    expect(await journalRows(t.till)).toBe(before);
  });
});

describe('U-A4b AC-2/AC-3 · auth and guard: 401 without a bearer (before the body), 403 on a hand-set Origin', () => {
  it('no bearer → 401 NOT_SIGNED_IN, the correction service is not called', async () => {
    const sale = await makeSale(t);
    const spy = vi.spyOn(t.till.correction, 'correct');
    const r = await raw(t.port, {
      method: 'POST', path: CORRECTIONS, body: JSON.stringify(fullCancellation(t, sale)),
      headers: { ...own(t.port), 'content-type': 'application/json', 'idempotency-key': randomUUID(), authorization: undefined },
    });
    expect(r.status).toBe(401);
    expect(r.json).toEqual({ code: 'NOT_SIGNED_IN', messageDa: 'Du er ikke logget ind. Log ind igen.' });
    expect(spy).not.toHaveBeenCalled();
  });

  it.each([
    ['foreign origin', (port: number) => ({ origin: 'http://evil.example' })],
    ['no origin', () => ({ origin: undefined })],
    ['other loopback port', (port: number) => ({ origin: `http://127.0.0.1:${port + 1}` })],
    ['foreign host', (port: number) => ({ host: `evil.example:${port}`, origin: `http://evil.example:${port}` })],
  ])('hand-set %s → 403 FORBIDDEN, nothing written', async (_label, overOf) => {
    const sale = await makeSale(t);
    const before = await journalRows(t.till);
    const over = overOf(t.port) as Record<string, string | undefined>;
    const base = { host: `127.0.0.1:${t.port}`, origin: `http://127.0.0.1:${t.port}`, 'content-type': 'application/json', 'idempotency-key': randomUUID(), ...bearerOf(t.port) };
    const r = await raw(t.port, {
      method: 'POST', path: CORRECTIONS, body: JSON.stringify(fullCancellation(t, sale)),
      headers: { ...base, ...over },
    });
    expect(r.status).toBe(403);
    expect(r.json).toEqual({ code: 'FORBIDDEN', messageDa: 'Adgang nægtet.' });
    expect(await journalRows(t.till)).toBe(before);
  });
});

describe('U-A4b AC-6 · approval refusals: one body each, nothing journalled', () => {
  it('wrong manager PIN → 401 PIN_REJECTED; unknown approver → the same bytes; staff approver → 403 NOT_A_MANAGER', async () => {
    const sale = await makeSale(t);
    const before = await journalRows(t.till);
    const approvalsBefore = await events(t.till, 'authority.approved');
    const wrong = await postCorrection(t, fullCancellation(t, sale, { approver: { employeeId: staffId(t.till, 'manager'), pin: '000000' } }));
    expect(wrong.status).toBe(401);
    expect(wrong.json).toEqual({ code: 'PIN_REJECTED', messageDa: 'Forkert PIN.' });
    const unknown = await postCorrection(t, fullCancellation(t, sale, { approver: { employeeId: randomUUID(), pin: TEST_PINS.manager } }));
    expect(unknown.status).toBe(401);
    expect(unknown.json).toEqual(wrong.json);
    const staffApprover = await postCorrection(t, fullCancellation(t, sale, { approver: { employeeId: staffId(t.till, 'staff-2'), pin: TEST_PINS['staff-2'] } }));
    expect(staffApprover.status).toBe(403);
    expect(staffApprover.json).toEqual({ code: 'NOT_A_MANAGER', messageDa: 'Kun en leder kan godkende handlingen.' });
    expect(await journalRows(t.till)).toBe(before);
    expect(await events(t.till, 'authority.approved')).toBe(approvalsBefore);   // refusals add no approval row
  });

  it('unknown correctsTransactionId → 404 NOT_FOUND with zero pepper calls (the target is read before the PIN)', async () => {
    const before = await journalRows(t.till);
    pepper.reset();
    const r = await postCorrection(t, fullCancellation(t, { transactionId: randomUUID(), nr: 'x', totalIncl: '100', lines: [] }));
    expect(r.status).toBe(404);
    expect(r.json).toEqual({ code: 'NOT_FOUND', messageDa: 'Findes ikke.' });
    expect(pepper.calls()).toBe(0);
    expect(await journalRows(t.till)).toBe(before);
  });

  it('correcting a correction (not a sale) → 409 CORRECTION_REFUSED code not-a-sale', async () => {
    const sale = await makeSale(t);
    const first = await postCorrection(t, fullCancellation(t, sale));
    const correctionId = (first.json as { transactionId: string }).transactionId;
    const r = await postCorrection(t, fullCancellation(t, { transactionId: correctionId, nr: 'x', totalIncl: '100', lines: [] }));
    expect(r.status).toBe(409);
    expect((r.json as { code: string }).code).toBe('CORRECTION_REFUSED');
    expect((r.json as { reason?: string }).reason).toBe('not-a-sale');
  });
});

describe('U-A4b AC-7 · strict body: every malformed shape is 400 with zero pepper calls and nothing written', () => {
  it.each([
    ['an extra key', (b: Record<string, unknown>) => ({ ...b, grant: 'x' })],
    ['kind void', (b) => ({ ...b, kind: 'void' })],
    ['caller payment-type string (D-787)', (b) => ({ ...b, payments: [{ type: '101', amountMinor: '100' }] })],
    ['paymentType key', (b) => ({ ...b, payments: [{ paymentType: 'CASH', amountMinor: '100' }] })],
    ['empty payments', (b) => ({ ...b, payments: [] })],
    ['missing payments', (b) => { const { payments: _p, ...rest } = b; return rest; }],
    ['bad pin shape', (b) => ({ ...b, approver: { employeeId: (b.approver as { employeeId: string }).employeeId, pin: '12a4' } })],
    ['number pin', (b) => ({ ...b, approver: { employeeId: (b.approver as { employeeId: string }).employeeId, pin: 1234 } })],
    ['non-uuid eventId', (b) => ({ ...b, eventId: 'xyz' })],
    ['non-uuid correctsTransactionId', (b) => ({ ...b, correctsTransactionId: 'nope' })],
    ['lines on a full cancellation', (b) => ({ ...b, lines: [] })],
    ['missing lines on a partial refund', () => ({ eventId: randomUUID(), correctsTransactionId: randomUUID(), kind: 'partial_refund', payments: [{ type: 'cash', amountMinor: '100' }], approver: { employeeId: randomUUID(), pin: '123456' } })],
    ['bad amount text', (b) => ({ ...b, payments: [{ type: 'cash', amountMinor: '1.5' }] })],
    ['negative amount text', (b) => ({ ...b, payments: [{ type: 'cash', amountMinor: '-100' }] })],
    ['bad qnt', (b) => ({ ...b, kind: 'partial_refund', lines: [{ correctsLineId: 'L1', lineAmntInMinor: '100', lineAmntExMinor: '100', qnt: '1' }], payments: [{ type: 'cash', amountMinor: '100' }] })],
    ['not an object', () => 'nope'],
  ])('%s → 400 BAD_REQUEST, zero pepper calls', async (_label, mutate) => {
    const sale = await makeSale(t);
    const body = mutate(fullCancellation(t, sale)) as unknown;
    const before = await journalRows(t.till);
    pepper.reset();
    const r = await postCorrection(t, body);
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ code: 'BAD_REQUEST', messageDa: 'Forespørgslen kunne ikke læses.' });
    expect(pepper.calls()).toBe(0);
    expect(await journalRows(t.till)).toBe(before);
  });

  it('missing Idempotency-Key → 400', async () => {
    const sale = await makeSale(t);
    const r = await raw(t.port, {
      method: 'POST', path: CORRECTIONS, body: JSON.stringify(fullCancellation(t, sale)),
      headers: { ...own(t.port), 'content-type': 'application/json', ...bearerOf(t.port) },
    });
    expect(r.status).toBe(400);
  });
});

describe('U-A4b AC-8 · a refused correction leaves no approval row (the approval rolls back with it)', () => {
  it('Σ payments ≠ Σ lines → 409 from core, journal byte-identical, zero authority.approved added', async () => {
    const sale = await makeSale(t);
    const line = sale.lines[0]!;
    const orig = await originalLine(t, sale);
    const body = {
      eventId: randomUUID(),
      correctsTransactionId: sale.transactionId,
      kind: 'partial_refund',
      lines: [{ correctsLineId: orig.lineId, lineAmntInMinor: orig.inMinor, lineAmntExMinor: orig.exMinor }],
      payments: [{ type: 'cash', amountMinor: '1' }],   // 1 øre against the full line: §7 R-8 refuses
      approver: manager(t),
    };
    const before = await journalRows(t.till);
    const approvalsBefore = await events(t.till, 'authority.approved');
    const r = await postCorrection(t, body);
    expect(r.status).toBe(409);
    expect((r.json as { code: string }).code).toBe('CORRECTION_REFUSED');
    expect(await journalRows(t.till)).toBe(before);
    expect(await events(t.till, 'authority.approved')).toBe(approvalsBefore);
  });
});

describe('U-A4b AC-6b · the register throttle is reachable through the correction route (own till)', () => {
  it('twenty failed approvals at this register → the 21st is 429 + Retry-After with ZERO pepper calls', async () => {
    const counting = countingPepper();
    const own2 = await startTestTill({ pepper: counting.port });
    try {
      const sale = await makeSale(own2);
      const { companyId } = own2.till.ctx;
      const ids: string[] = [];
      for (let i = 0; i < 6; i++) ids.push((await createEmployee(own2.till.db, { companyId, empId: `THR-${i}`, firstName: 'T', surName: 'T' })).id);
      // fresh people, so no per-employee lock interferes: rotate approvers, wrong PIN each time
      let throttledAt = -1;
      for (let i = 0; i < 40 && throttledAt < 0; i++) {
        const r = await postCorrection(own2, fullCancellation(own2, sale, { approver: { employeeId: ids[i % 6]!, pin: '135790' } }));
        if (r.status === 429) throttledAt = i;
      }
      expect(throttledAt).toBe(20);
      counting.reset();
      const r = await postCorrection(own2, fullCancellation(own2, sale));
      expect(r.status).toBe(429);
      const b = r.json as { code: string; retryAfterMs: number };
      expect(b.code).toBe('REGISTER_THROTTLED');
      expect(Number.isInteger(b.retryAfterMs) && b.retryAfterMs >= 1 && b.retryAfterMs <= 2000).toBe(true);
      expect(r.headers['retry-after']).toBe(String(Math.ceil(b.retryAfterMs / 1000)));
      expect(counting.calls()).toBe(0);
    } finally {
      await own2.close();
    }
  }, 120_000);
});

describe('U-A4b AC-11 · no PIN, token or body in any log line', () => {
  it('console output during a correction attempt never names pin/token/body', async () => {
    const sale = await makeSale(t);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await postCorrection(t, fullCancellation(t, sale, { approver: { employeeId: staffId(t.till, 'manager'), pin: '000000' } }));
    await postCorrection(t, fullCancellation(t, sale));
    for (const call of spy.mock.calls) {
      for (const arg of call) {
        if (typeof arg === 'string') {
          expect(arg).not.toMatch(/830516|000000|Bearer|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
        }
      }
    }
  });
});
