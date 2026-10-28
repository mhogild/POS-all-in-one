/**
 * U-K3b — finalise: tender -> `finaliseSale`, idempotency and the locked state (PLAN §3 U-K3b; SPEC AC-1,
 * AC-3, AC-5, AC-6, AC-7; D-403, D-405, D-412, F3). Real migrated DB, real `finaliseSale`, test signer.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createCategory } from '../../src/catalogue/categories';
import { createProduct } from '../../src/catalogue/products';
import { assertSaleStartedV1 } from '../../src/checkout/events';
import { uuidv7 } from '../../src/checkout/ids';
import { FinaliseError } from '../../src/core/finalise';
import type { Db, DbDriver } from '../../src/db/port';
import { closeAll, deps, ID, LEG } from '../core/finalise-fixture';
import { count, countingPorts, CTX, harness, refusal, type Harness } from './checkout-fixture';

let h: Harness;
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;

beforeAll(async () => {
  h = await harness();
  const category = await createCategory(h.db, ID.company, { name: 'Testvarer' });
  await createProduct(h.db, ID.company, { categoryId: category.id, name: 'Ti-kroner', priceInclMinor: 999n });
  await createProduct(h.db, ID.company, { categoryId: category.id, name: 'Skæv pris', priceInclMinor: 4725n });
  h.view = await h.service().view();
}, 120_000);

afterAll(closeAll);

describe(`U-K3b · finalise [${LEG}]`, () => {
  it('AC-1: one SALE, lines = variants + options, Σ tenders = header; D-405 empId; sale.started names the sale', async () => {
    const s = h.service();
    await s.addLine(h.line('Cappuccino', ['Havre'], 2));
    await s.addLine(h.line('Croissant'));
    const out = await s.finalise(CARD);
    expect(out.status).toBe('finalised');
    const sale = out.order.sale!;
    expect(out.order.status).toBe('finalised');
    expect(sale).toMatchObject({ totalInclMinor: 3800n * 2n + 1000n + 2800n, replayed: false, changeMinor: null, cashRoundingMinor: null });

    const [tx] = await h.db.query<{ trans_type: string; trans_amnt_in_minor: bigint; emp_id: string; started_at: Date | null; id: string }>(
      'SELECT id, trans_type, trans_amnt_in_minor, emp_id, started_at FROM journal_transaction WHERE id = $1', [sale.transactionId]);
    expect(tx).toMatchObject({ trans_type: 'SALE', trans_amnt_in_minor: sale.totalInclMinor, emp_id: CTX.empId });
    expect(tx!.started_at).toEqual(out.order.startedAt);
    const lines = await h.db.query<{ description: string }>(
      'SELECT description FROM transaction_line WHERE transaction_id = $1 ORDER BY nr::integer', [sale.transactionId]);
    expect(lines.map((l) => l.description)).toEqual(['Cappuccino', 'Havre', 'Croissant']);
    const [paid] = await h.db.query<{ total: bigint; n: bigint; refs: bigint }>(
      `SELECT sum(amount_minor)::bigint AS total, count(*) AS n, count(digital_payment_ref) AS refs
         FROM transaction_payment WHERE transaction_id = $1`, [sale.transactionId]);
    expect([paid!.total, paid!.n, paid!.refs]).toEqual([sale.totalInclMinor, 1n, 0n]);

    // Review nit (U-K3a): sale.started's saleEventId is the finalised sale's event id (D-412, D-427).
    const [started] = await h.db.query<{ payload: unknown }>(
      `SELECT payload FROM journal_event WHERE event_type = 'sale.started' AND payload->>'orderId' = $1`, [out.order.orderId]);
    expect(assertSaleStartedV1(started!.payload).saleEventId).toBe(String(sale.eventId));
    expect(String(sale.transId)).toBe(String(sale.eventId));
  });

  it('AC-3 end to end: 50 × 9,99 passes finalise ingress', async () => {
    const s = h.service();
    await s.addLine(h.line('Ti-kroner', [], 50));
    const out = await s.finalise(CARD);
    expect(out.order.sale!.totalInclMinor).toBe(49_950n);
    const [line] = await h.db.query<{ qnt: string; line_amnt_in_minor: bigint }>(
      'SELECT qnt::text AS qnt, line_amnt_in_minor FROM transaction_line WHERE transaction_id = $1', [out.order.sale!.transactionId]);
    expect(line!.line_amnt_in_minor).toBe(49_950n);
    expect(Number(line!.qnt)).toBe(50);
  });

  it('AC-5: 47,25 in cash -> cash 47,00 + rounding 0,25; the given amount and the change are nowhere in the journal', async () => {
    const s = h.service();
    await s.addLine(h.line('Skæv pris'));
    const out = await s.finalise({ method: 'cash', givenMinor: 123_457n });
    const sale = out.order.sale!;
    expect([sale.totalInclMinor, sale.cashRoundingMinor, sale.changeMinor]).toEqual([4725n, 25n, 118_757n]);
    const legs = await h.db.query<{ payment_type: string; amount_minor: bigint }>(
      'SELECT payment_type, amount_minor FROM transaction_payment WHERE transaction_id = $1 ORDER BY nr::integer', [sale.transactionId]);
    expect(legs).toEqual([{ payment_type: 'CASH', amount_minor: 4700n }, { payment_type: 'CASH_ROUNDING', amount_minor: 25n }]);
    const everything = await h.snapshot();
    const receipts = (await h.db.query<{ bytes: Uint8Array }>('SELECT bytes FROM rendered_receipt'))
      .map((r) => Buffer.from(r.bytes).toString('utf8')).join('\n');
    for (const needle of ['123457', '118757', '1234,57', '1.234,57', '1187,57', '1.187,57']) {
      expect(everything).not.toContain(needle);
      expect(receipts).not.toContain(needle);
    }
  });

  it('AC-6: a declined card writes nothing, draws no number, and leaves the order open with its ids', async () => {
    const s = h.service();
    await s.addLine(h.line('Croissant'));
    const before = await h.snapshot();
    const out = await s.finalise({ method: 'card-manual', confirmation: 'declined' });
    expect(out).toMatchObject({ status: 'declined', reasonDa: 'Kortbetalingen blev afvist.' });
    expect(out.order.status).toBe('open');
    expect(await h.snapshot()).toBe(before);
    const retry = await s.finalise(CARD);
    const [started] = await h.db.query<{ payload: unknown }>(
      `SELECT payload FROM journal_event WHERE event_type = 'sale.started' AND payload->>'orderId' = $1`, [out.order.orderId]);
    expect(String(retry.order.sale!.eventId)).toBe(assertSaleStartedV1(started!.payload).saleEventId);
  });

  it('EMPTY_ORDER: nothing to finalise; INVALID_TENDER: a malformed tender writes nothing', async () => {
    const s = h.service();
    await refusal(s.finalise(CARD), 'EMPTY_ORDER');
    await s.addLine(h.line('Croissant'));
    const before = await h.snapshot();
    await refusal(s.finalise({ method: 'card-manual', confirmation: 'approved', pan: '4111' } as never), 'INVALID_TENDER');
    await refusal(s.finalise({ method: 'cash', givenMinor: 100n }), 'CASH_GIVEN_TOO_LITTLE');
    expect(await h.snapshot()).toBe(before);
    expect(s.current().status).toBe('open');
  });

  it('S-U2: a till with no attributed employee is FINALISE_REFUSED before tender: no port call, nothing journalled, no number', async () => {
    const ports = countingPorts();
    const s = h.service({ payments: ports.payments }, { ...CTX, employeeId: null });
    await s.addLine(h.line('Croissant'));
    const before = await h.snapshot();
    const transactions = await count(h.db, 'journal_transaction');
    const counter = await h.db.query('SELECT * FROM consecutive_number_counter ORDER BY 1');
    for (const tender of [CARD, { method: 'cash', givenMinor: 5000n }] as const) {
      const e = await refusal(s.finalise(tender), 'FINALISE_REFUSED');
      expect(e.messageDa).toBe('Der er ingen medarbejder på kassen. Kontakt ejeren.'); // B-S-U2 F2: its own text, not the tenant one
    }
    expect(ports.calls).toEqual([]);
    expect(await count(h.db, 'journal_transaction')).toBe(transactions);
    expect(await h.db.query('SELECT * FROM consecutive_number_counter ORDER BY 1')).toEqual(counter);
    expect(await h.snapshot()).toBe(before);
    expect(s.current().status).toBe('open');
  });
});

describe(`U-K3b · AC-7 idempotent finalise and the locked state (F3) [${LEG}]`, () => {
  const sales = (orderId: string): Promise<number> => count(h.db,
    `journal_transaction t JOIN journal_event e ON e.event_id = t.event_id
      WHERE t.id::text = (SELECT payload->>'saleEventId' FROM journal_event WHERE event_type = 'sale.started' AND payload->>'orderId' = $1)`,
    [orderId]);

  it('two calls in a row: one sale, one nr; the second equals the first apart from replayed: true', async () => {
    const s = h.service();
    await s.addLine(h.line('Croissant'));
    const first = await s.finalise(CARD);
    const second = await s.finalise(CARD);
    expect(second).toEqual({ ...first, order: { ...first.order, sale: { ...first.order.sale!, replayed: true } } });
    expect(await sales(first.order.orderId)).toBe(1);
  });

  it('two concurrent calls (Promise.all): one sale', async () => {
    const before = await count(h.db, 'journal_transaction');
    const s = h.service();
    await s.addLine(h.line('Cappuccino', ['Soja']));
    const [a, b] = await Promise.all([s.finalise(CARD), s.finalise({ method: 'cash' })]);
    expect(await count(h.db, 'journal_transaction')).toBe(before + 1);
    expect(b.order.sale!.nr).toBe(a.order.sale!.nr);
    expect([a.order.sale!.replayed, b.order.sale!.replayed]).toEqual([false, true]);
  });

  it('cash first, then card: the stored cash outcome comes back; the ports were called once in total', async () => {
    const ports = countingPorts();
    const s = h.service({ payments: ports.payments });
    await s.addLine(h.line('Skæv pris'));
    const cash = await s.finalise({ method: 'cash', givenMinor: 5000n });
    const card = await s.finalise(CARD);
    expect(card.order.sale).toEqual({ ...cash.order.sale!, replayed: true });
    expect(card.order.sale!.cashRoundingMinor).toBe(25n);
    expect(ports.calls).toEqual(['cash']);
  });

  it('after a forced FINALISE_REFUSED nothing is written; the retry reuses the eventId', async () => {
    let fail = true;
    const base = deps();
    const s = h.service({
      finalise: {
        ...base,
        signerFor: (tx) => {
          if (fail) { fail = false; throw new FinaliseError('forced', 'signer', 'test refusal'); }
          return base.signerFor(tx);
        },
      },
    });
    const opened = await s.addLine(h.line('Croissant'));
    const before = await h.snapshot();
    const e = await refusal(s.finalise(CARD), 'FINALISE_REFUSED');
    expect(e.cause).toBeInstanceOf(FinaliseError);
    expect(await h.snapshot()).toBe(before);
    expect(s.current()).toEqual(opened);
    const retry = await s.finalise(CARD);
    expect(retry.order.sale!.replayed).toBe(false);
    const [started] = await h.db.query<{ payload: unknown }>(
      `SELECT payload FROM journal_event WHERE event_type = 'sale.started' AND payload->>'orderId' = $1`, [opened.orderId]);
    expect(String(retry.order.sale!.eventId)).toBe(assertSaleStartedV1(started!.payload).saleEventId);
    expect(await sales(opened.orderId)).toBe(1);
  });

  it('locked: the mutators throw ORDER_LOCKED; view, current and receipt work; next leaves with fresh ids', async () => {
    const s = h.service();
    const open = await s.addLine(h.line('Croissant'));
    const lineId = open.lines[0]!.orderLineId;
    const done = await s.finalise(CARD);
    await refusal(s.addLine(h.line('Croissant')), 'ORDER_LOCKED');
    await refusal(s.updateLine(lineId, { quantity: 2 }), 'ORDER_LOCKED');
    await refusal(s.removeLine(lineId), 'ORDER_LOCKED');
    await refusal(s.clear(), 'ORDER_LOCKED');
    expect((await s.view()).companyId).toBe(ID.company);
    expect(s.current()).toEqual(done.order);
    expect(await s.receipt(done.order.sale!.transactionId)).toBe(done.order.sale!.receiptText);

    const fresh = await s.next();
    expect(fresh).toMatchObject({ status: 'open', lines: [], startedAt: null, sale: null });
    expect(fresh.orderId).not.toBe(done.order.orderId);
    await refusal(s.next(), 'ORDER_NOT_FINALISED');
    await s.addLine(h.line('Croissant'));
    const again = await s.finalise(CARD);
    expect(again.order.sale!.eventId).not.toBe(done.order.sale!.eventId);
    expect(BigInt(again.order.sale!.nr)).toBeGreaterThan(BigInt(done.order.sale!.nr));
  });
});

/** `newId` whose first id (the sale id of the first order) is `saleId`; every later id is fresh. */
const mintingSale = (saleId: string): (() => string) => {
  let first = true;
  return () => { if (first) { first = false; return saleId; } return uuidv7(); };
};

/** The driver with every `rendered_receipt` read answering empty — the D-86 'missing-issued-receipt' state. */
function hidingReceipts(db: DbDriver): DbDriver {
  const wrap = (d: Db): Db => ({
    query<T>(sql: string, params?: unknown[]): Promise<T[]> {
      return /FROM\s+rendered_receipt/i.test(sql) ? Promise.resolve([]) : d.query<T>(sql, params);
    },
    transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> { return d.transaction((tx) => fn(wrap(tx))); },
  });
  return { ...wrap(db), close: () => db.close() };
}

describe(`U-K3b · a sale the journal holds but the service cannot report locks the order (D-431 (4)) [${LEG}]`, () => {
  const discontinued = (orderId: string): Promise<number> => count(h.db,
    `journal_event WHERE event_type = 'sale.discontinued' AND payload->>'orderId' = $1`, [orderId]);

  it('RECEIPT_MISSING: the order is locked — clear/addLine/finalise refuse ORDER_LOCKED, no sale.discontinued; next leaves it', async () => {
    const saleId = uuidv7();
    const first = h.service({ newId: mintingSale(saleId) });
    await first.addLine(h.line('Croissant'));
    const recorded = await first.finalise(CARD);
    expect(String(recorded.order.sale!.eventId)).toBe(saleId);

    const ports = countingPorts();
    const second = h.service({ newId: mintingSale(saleId), db: hidingReceipts(h.db), payments: ports.payments });
    const open = await second.addLine(h.line('Croissant'));
    const transactions = await count(h.db, 'journal_transaction');
    await refusal(second.finalise(CARD), 'RECEIPT_MISSING');
    expect(await count(h.db, 'journal_transaction')).toBe(transactions);

    await refusal(second.clear(), 'ORDER_LOCKED');
    await refusal(second.addLine(h.line('Croissant')), 'ORDER_LOCKED');
    await refusal(second.updateLine(open.lines[0]!.orderLineId, { quantity: 2 }), 'ORDER_LOCKED');
    await refusal(second.removeLine(open.lines[0]!.orderLineId), 'ORDER_LOCKED');
    await refusal(second.finalise(CARD), 'ORDER_LOCKED');
    expect(ports.calls).toEqual(['card-manual']);        // the locked order is never tendered again
    expect(await discontinued(open.orderId)).toBe(0);
    expect(second.current().lines).toEqual(open.lines);

    const fresh = await second.next();
    expect(fresh).toMatchObject({ status: 'open', lines: [], startedAt: null, sale: null });
    expect(fresh.orderId).not.toBe(open.orderId);
    expect(await discontinued(open.orderId)).toBe(0);
  });

  it('a replay on the first attempt whose stored payload is not this order: FINALISE_REFUSED and locked', async () => {
    const saleId = uuidv7();
    const first = h.service({ newId: mintingSale(saleId) });
    await first.addLine(h.line('Croissant'));
    const recorded = await first.finalise(CARD);

    const second = h.service({ newId: mintingSale(saleId) });
    const open = await second.addLine(h.line('Cappuccino', ['Havre'], 2));
    expect(open.totals.inclMinor).not.toBe(recorded.order.sale!.totalInclMinor);
    const transactions = await count(h.db, 'journal_transaction');
    const e = await refusal(second.finalise(CARD), 'FINALISE_REFUSED');
    expect(e.message).toContain(recorded.order.sale!.transactionId);
    expect(await count(h.db, 'journal_transaction')).toBe(transactions);
    expect(second.current().sale).toBeNull();

    await refusal(second.clear(), 'ORDER_LOCKED');
    await refusal(second.addLine(h.line('Croissant')), 'ORDER_LOCKED');
    await refusal(second.finalise(CARD), 'ORDER_LOCKED');
    expect(await discontinued(open.orderId)).toBe(0);
  });

  it('a replay on the first attempt that matches: the sale is reported with the stored total, replayed: true', async () => {
    const saleId = uuidv7();
    const first = h.service({ newId: mintingSale(saleId) });
    await first.addLine(h.line('Croissant'));
    const recorded = await first.finalise(CARD);

    const second = h.service({ newId: mintingSale(saleId) });
    await second.addLine(h.line('Croissant'));
    const replay = await second.finalise(CARD);
    expect(replay.order.sale).toMatchObject({
      transactionId: recorded.order.sale!.transactionId,
      nr: recorded.order.sale!.nr,
      totalInclMinor: recorded.order.sale!.totalInclMinor,
      receiptDigest: recorded.order.sale!.receiptDigest,
      replayed: true,
    });
  });
});
