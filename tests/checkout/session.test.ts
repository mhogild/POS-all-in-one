/**
 * U-K3a — the order session and pre-finalisation journalling (PLAN §3; SPEC AC-8, D-406; D-411, D-415,
 * D-422). A real migrated DB with the café catalogue (`seedCafeProve`), the real `append` path.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { attachModifierGroup, createModifierGroup } from '../../src/catalogue/modifiers';
import { createCategory } from '../../src/catalogue/categories';
import { createProduct } from '../../src/catalogue/products';
import { seedCafeProve } from '../../src/catalogue/seed';
import type { TillProduct, TillView } from '../../src/catalogue/types';
import { CheckoutError, type CheckoutErrorCode } from '../../src/checkout/errors';
import {
  assertSaleDiscontinuedV1,
  assertSaleLineAddedV1,
  assertSaleLineAddedV2,
  assertSaleStartedV1,
  saleLineAddedV1,
} from '../../src/checkout/events';
import { saleLineAddedV2Payload } from '../../src/checkout/order-session';
import { cashPort, manualCardPort } from '../../src/checkout/payment';
import { JOURNAL_LINES_MAX } from '../../src/checkout/pricing';
import { createCheckoutService, type TillContext } from '../../src/checkout/service';
import { ORDER_LINES_MAX, type AddLineRequest } from '../../src/checkout/types';
import type { DbDriver } from '../../src/db/port';
import type { OperatorContext } from '../../src/staff';
import { closeAll, deps, ID, LEG, migratedDb, uuid } from '../core/finalise-fixture';
import { createOperatorKit, type OperatorKit } from '../support/operator';
import { bindOperator, endLeftoverOrders, type BoundService } from './checkout-fixture';

const CTX: TillContext = {
  companyId: ID.company,
  locationId: ID.location,
  cashRegisterId: ID.register,
};

let db: DbDriver;
let view: TillView;
let tick = Date.parse('2026-06-01T09:00:00.000Z');
const clock = (): Date => new Date((tick += 1000));

let kit: OperatorKit;
let op: OperatorContext;

/** Bound to the signed-in default operator (employee 1002); the raw service is `createCheckoutService`. */
function service(ctx: TillContext = CTX): BoundService {
  return bindOperator(createCheckoutService(
    { db, finalise: deps(), clock, payments: { cash: cashPort(), 'card-manual': manualCardPort() }, sessions: kit.registry, pepper: kit.pepper },
    ctx,
  ), op);
}

const product = (name: string): TillProduct => {
  const p = view.categories.flatMap((c) => c.products).find((x) => x.name === name);
  if (p === undefined) throw new Error(`no product ${name}`);
  return p;
};
const optionId = (p: TillProduct, name: string): string =>
  p.modifierGroups.flatMap((g) => g.options).find((o) => o.name === name)!.optionId;

function cappuccino(milk = 'Havre', quantity = 1): AddLineRequest {
  const p = product('Cappuccino');
  return { productId: p.productId, variantId: p.variants[0]!.variantId, optionIds: [optionId(p, milk)], quantity };
}
function croissant(quantity = 1): AddLineRequest {
  const p = product('Croissant');
  return { productId: p.productId, variantId: p.variants[0]!.variantId, optionIds: [], quantity };
}

interface EventRow { event_type: string; payload: Record<string, unknown>; occurred_at: Date; employee_id: string | null; saft_event_type: string; saft_predefined_basic_id: string | null; schema_version: number }
const eventsOf = (orderId: string): Promise<EventRow[]> => db.query<EventRow>(
  `SELECT event_type, payload, occurred_at, employee_id, saft_event_type, saft_predefined_basic_id, schema_version
     FROM journal_event WHERE payload->>'orderId' = $1 ORDER BY event_id`, [orderId]);
const count = async (table: string): Promise<number> =>
  Number((await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${table}`))[0]!.n);

async function refusal(p: Promise<unknown>, code: CheckoutErrorCode): Promise<void> {
  const e: unknown = await p.then(() => undefined, (x: unknown) => x);
  expect(e).toBeInstanceOf(CheckoutError);
  expect((e as CheckoutError).code).toBe(code);
}

beforeAll(async () => {
  db = await migratedDb();
  kit = createOperatorKit(db);
  await kit.enrol({ companyId: ID.company, employeeId: ID.employee });
  op = await kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.employee });
  expect(await seedCafeProve(db, ID.company)).toEqual({ loaded: true });
  // A product with 20 optional options, for the journal-line cap (D-422).
  const category = await createCategory(db, ID.company, { name: 'Cap test' });
  const wide = await createProduct(db, ID.company, { categoryId: category.id, name: 'Bred', priceInclMinor: 1000n });
  const group = await createModifierGroup(db, ID.company, {
    name: 'Tyve', rule: { min: 0, max: null },
    options: Array.from({ length: 20 }, (_, i) => ({ name: `Valg ${String(i + 1)}`, deltaInclMinor: 0n })),
  });
  await attachModifierGroup(db, ID.company, wide.productId, group.id);
  view = await service().view();
}, 120_000);

beforeEach(() => endLeftoverOrders(db));
afterAll(closeAll);

describe(`U-K3a · AC-8 journalling (D-406) [${LEG}]`, () => {
  it('the first add writes sale.started then sale.line_added; the payload is the full snapshot; later adds write only line_added', async () => {
    const s = service();
    const first = await s.addLine(cappuccino('Havre', 2));
    const second = await s.addLine(croissant());
    const events = await eventsOf(first.orderId);
    expect(events.map((e) => e.event_type)).toEqual(['sale.started', 'sale.line_added', 'sale.line_added']);
    for (const e of events) {
      expect([e.saft_event_type, e.saft_predefined_basic_id, e.schema_version, e.employee_id]).toEqual([e.event_type, null, 1, ID.employee]);
    }
    // D-427: the start names the sale it will become (eventId = transId, minted with the order).
    const started = assertSaleStartedV1(events[0]!.payload);
    expect(started).toEqual({ orderId: first.orderId, saleEventId: started.saleEventId });
    expect(started.saleEventId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(second.startedAt).toEqual(events[0]!.occurred_at);
    expect(first.startedAt).toEqual(second.startedAt);

    const line = first.lines[0]!;
    // U-T3a (D-641): the writer is v2 — the payload carries orderId AND orderSeq (1, 2, ...)
    const payload = assertSaleLineAddedV2(events[1]!.payload);
    expect(payload).toEqual(saleLineAddedV2Payload(first.orderId, 1, line));
    expect(assertSaleLineAddedV2(events[2]!.payload).orderSeq).toBe(2);
    // Cappuccino 38,00 × 2 with Havre 5,00 × 2, at 25 %: amounts as text, never numbers.
    expect(payload).toMatchObject({
      orderLineId: line.orderLineId, artId: line.artId, description: 'Cappuccino', qnt: '2.000000',
      unitPriceInclMinor: '3800', lineAmntInMinor: '7600', lineAmntExMinor: '6080', taxRule: line.taxRule,
    });
    expect(payload.options).toEqual([{
      optionId: line.options[0]!.optionId, groupId: line.options[0]!.groupId, artId: line.options[0]!.artId, description: 'Havre',
      deltaInclMinor: '500', lineAmntInMinor: '1000', lineAmntExMinor: '800',
    }]);
    expect(second.totals).toEqual({ inclMinor: 7600n + 1000n + 2800n, exMinor: 6080n + 800n + 2240n });
  });

  it('update and remove journal sale.line_changed / sale.line_removed (U-T3a); totals follow; an unknown line is UNKNOWN_ORDER_LINE', async () => {
    const s = service();
    const a = await s.addLine(cappuccino());
    await s.addLine(croissant());
    const lineId = a.lines[0]!.orderLineId;
    const updated = await s.updateLine(lineId, { quantity: 3, optionIds: [optionId(product('Cappuccino'), 'Sødmælk')] });
    expect(updated.lines[0]).toMatchObject({ orderLineId: lineId, quantity: 3 });
    expect(updated.totals.inclMinor).toBe(3n * 3800n + 2800n);
    const removed = await s.removeLine(lineId);
    expect(removed.lines.map((l) => l.description)).toEqual(['Croissant']);
    expect(removed.totals.inclMinor).toBe(2800n);
    // U-T3a: both edits are journalled, one event each, orderSeq 3 and 4, operator attributed
    const events = await eventsOf(a.orderId);
    expect(events.map((e) => e.event_type)).toEqual(
      ['sale.started', 'sale.line_added', 'sale.line_added', 'sale.line_changed', 'sale.line_removed']);
    expect(events[3]!.payload['orderSeq']).toBe(3);
    expect(events[3]!.payload['qntBefore']).toBe('1.000000');
    expect(events[4]!.payload['orderSeq']).toBe(4);
    expect(events[4]!.payload['orderLineId']).toBe(lineId);
    expect(events.slice(3).every((e) => e.employee_id === ID.employee)).toBe(true);
    await refusal(s.updateLine(lineId, { quantity: 1 }), 'UNKNOWN_ORDER_LINE');
    await refusal(s.removeLine(lineId), 'UNKNOWN_ORDER_LINE');
    expect(await eventsOf(a.orderId)).toHaveLength(5);   // the refusals wrote nothing
  });

  it('clear with lines writes sale.discontinued and no transaction, then a new order; clear on an empty order writes nothing', async () => {
    const s = service();
    const transactions = await count('journal_transaction');
    const empty = await s.clear();
    const emptyAgain = await s.clear();
    expect(emptyAgain.orderId).toBe(empty.orderId);
    expect(await eventsOf(empty.orderId)).toEqual([]);

    const o = await s.addLine(cappuccino());
    await s.addLine(croissant(2));
    const cleared = await s.clear();
    expect(cleared).toMatchObject({ status: 'open', lines: [], startedAt: null, totals: { inclMinor: 0n, exMinor: 0n } });
    expect(cleared.orderId).not.toBe(o.orderId);
    const events = await eventsOf(o.orderId);
    expect(events.map((e) => e.event_type)).toEqual(['sale.started', 'sale.line_added', 'sale.line_added', 'sale.discontinued']);
    expect(assertSaleDiscontinuedV1(events[3]!.payload)).toEqual({ orderId: o.orderId, orderLineCount: 2, totalInclMinor: String(4300n + 5600n) });
    expect(await count('journal_transaction')).toBe(transactions);
  });

  it('a started order whose lines were all removed is still discontinued on clear (its events are in the journal)', async () => {
    const s = service();
    const o = await s.addLine(croissant());
    await s.removeLine(o.lines[0]!.orderLineId);
    await s.clear();
    const events = await eventsOf(o.orderId);
    // U-T3a: the removal is journalled too — the discontinued is seq 4, not 3
    expect(events.map((e) => e.event_type)).toEqual(['sale.started', 'sale.line_added', 'sale.line_removed', 'sale.discontinued']);
    expect(events[3]!.payload).toEqual({ orderId: o.orderId, orderLineCount: 0, totalInclMinor: '0' });
  });

  it('a refused add writes nothing, not even sale.started', async () => {
    const s = service();
    const id = s.current().orderId;
    await refusal(s.addLine({ ...croissant(), productId: uuid() }), 'UNKNOWN_PRODUCT');
    await refusal(s.addLine(croissant(0)), 'INVALID_QUANTITY');
    expect(await eventsOf(id)).toEqual([]);
    expect(s.current()).toMatchObject({ orderId: id, lines: [], startedAt: null });
  });

  it('a failed line_added after sale.started leaves the order unchanged; the retry writes no second sale.started', async () => {
    let calls = 0;
    let failSecond = true;
    const flaky: DbDriver = {
      query: (sql, params) => db.query(sql, params),
      transaction: (fn) => {
        calls += 1;
        if (failSecond && calls === 2) return Promise.reject(new Error('injected: 2nd transaction'));
        return db.transaction(fn);
      },
      close: () => Promise.resolve(),
    };
    const s = bindOperator(createCheckoutService(
      { db: flaky, finalise: deps(), clock, payments: { cash: cashPort(), 'card-manual': manualCardPort() }, sessions: kit.registry, pepper: kit.pepper }, CTX), op);
    const id = s.current().orderId;
    await expect(s.addLine(croissant())).rejects.toThrow(/injected/);
    const after = s.current();
    expect(after).toMatchObject({ orderId: id, lines: [], totals: { inclMinor: 0n, exMinor: 0n } });
    expect(after.startedAt).not.toBeNull();
    expect((await eventsOf(id)).map((e) => e.event_type)).toEqual(['sale.started']);

    failSecond = false;
    const retried = await s.addLine(croissant());
    expect(retried.lines).toHaveLength(1);
    expect(retried.startedAt).toEqual(after.startedAt);
    expect((await eventsOf(id)).map((e) => e.event_type)).toEqual(['sale.started', 'sale.line_added']);
  });

  it('two concurrent adds are serialised: ordered lines and one sale.started', async () => {
    const s = service();
    const [a, b] = await Promise.all([s.addLine(cappuccino()), s.addLine(croissant())]);
    expect(a.lines).toHaveLength(1);
    expect(b.lines.map((l) => l.description)).toEqual(['Cappuccino', 'Croissant']);
    const events = await eventsOf(b.orderId);
    expect(events.map((e) => e.event_type)).toEqual(['sale.started', 'sale.line_added', 'sale.line_added']);
    expect(events.slice(1).map((e) => e.payload['description'])).toEqual(['Cappuccino', 'Croissant']);
  });
});

describe(`U-K3a · caps on the candidate order (D-422) [${LEG}]`, () => {
  it(`the ${String(ORDER_LINES_MAX + 1)}th order line is TOO_MANY_LINES and writes nothing`, async () => {
    const s = service();
    for (let i = 0; i < ORDER_LINES_MAX; i += 1) await s.addLine(croissant());
    const id = s.current().orderId;
    const before = (await eventsOf(id)).length;
    await refusal(s.addLine(croissant()), 'TOO_MANY_LINES');
    expect(await eventsOf(id)).toHaveLength(before);
    expect(s.current().lines).toHaveLength(ORDER_LINES_MAX);
  }, 120_000);

  it(`journal lines over ${String(JOURNAL_LINES_MAX)} are refused on add and on change, before any write`, async () => {
    const wide = product('Bred');
    const all = wide.modifierGroups[0]!.options.map((o) => o.optionId);
    const req: AddLineRequest = { productId: wide.productId, variantId: wide.variants[0]!.variantId, optionIds: all, quantity: 1 };
    const s = service();
    const perLine = 1 + all.length;                       // 21
    const fit = Math.floor(JOURNAL_LINES_MAX / perLine);  // 47 lines, 987 journal lines
    for (let i = 0; i < fit; i += 1) await s.addLine(req);
    const id = s.current().orderId;
    const before = (await eventsOf(id)).length;
    await refusal(s.addLine(req), 'TOO_MANY_LINES');
    // A change that grows a line past the cap: a plain line (1) on top of 987, widened to 21.
    await s.addLine({ ...req, optionIds: [] });
    const plain = s.current().lines.at(-1)!;
    await refusal(s.updateLine(plain.orderLineId, { optionIds: all }), 'TOO_MANY_LINES');
    expect(s.current().lines.at(-1)).toEqual(plain);
    expect(await eventsOf(id)).toHaveLength(before + 1);  // only the plain line's line_added
  }, 120_000);
});

describe(`U-K3a · tenancy [${LEG}]`, () => {
  it('a till of another company is TENANT_MISMATCH on view and add, and writes nothing', async () => {
    const events = await count('journal_event');
    const s = service({ ...CTX, companyId: uuid() });
    await refusal(s.view(), 'TENANT_MISMATCH');
    await refusal(s.addLine(croissant()), 'TENANT_MISMATCH');
    await refusal(service({ ...CTX, locationId: uuid() }).view(), 'TENANT_MISMATCH');
    expect(await count('journal_event')).toBe(events);
  });

  it('the signed-in operator lands on journal_event.employee_id', async () => {
    const s = service();
    const o = await s.addLine(croissant());
    expect((await eventsOf(o.orderId)).map((e) => e.employee_id)).toEqual([ID.employee, ID.employee]);
  });
});

describe('U-K3a · payload asserts are strict (D-415)', () => {
  const SALE_ID = '018f7b00-0004-7000-8000-0000000000a1';
  const line = (): Record<string, unknown> => ({
    orderId: 'o', orderLineId: 'l', productId: 'p', variantId: 'v', artId: 'V1', description: 'Kaffe', qnt: '1.000000',
    unitPriceInclMinor: '3800', lineAmntInMinor: '3800', lineAmntExMinor: '3040',
    taxRule: { schemaVersion: 1, label: 'Moms 25%', rateBasisPoints: '2500' },
    options: [{ optionId: 'x', artId: 'M1', description: 'Havre', deltaInclMinor: '500', lineAmntInMinor: '500', lineAmntExMinor: '400' }],
  });

  it('accepts the pinned shapes', () => {
    expect(() => assertSaleLineAddedV1(line())).not.toThrow();
    expect(() => assertSaleStartedV1({ orderId: 'o', saleEventId: SALE_ID })).not.toThrow();
    expect(() => assertSaleDiscontinuedV1({ orderId: 'o', orderLineCount: 0, totalInclMinor: '0' })).not.toThrow();
  });

  it.each([
    ['an unknown key', { ...line(), extra: 1 }],
    ['a missing key', (({ qnt: _q, ...rest }) => rest)(line())],
    ['a number for an amount', { ...line(), lineAmntInMinor: 3800 }],
    ['a non-canonical amount', { ...line(), lineAmntExMinor: '03040' }],
    ['a negative amount', { ...line(), unitPriceInclMinor: '-1' }],
    ['a bad qnt', { ...line(), qnt: '1' }],
    ['an unknown option key', { ...line(), options: [{ ...(line()['options'] as object[])[0], ppu: '1' }] }],
    ['a number for an option amount', { ...line(), options: [{ ...(line()['options'] as object[])[0], deltaInclMinor: 500 }] }],
    ['a class instance', Object.assign(new (class Payload {})(), line())],
    ['a null-prototype object', Object.assign(Object.create(null) as object, line())],
    ['an array', [line()]],
    ['a bad tax rule', { ...line(), taxRule: { schemaVersion: 1, label: 'x', rateBasisPoints: 2500 } }],
  ])('sale.line_added refuses %s', (_, value) => {
    expect(() => assertSaleLineAddedV1(value)).toThrow();
  });

  it('sale.started and sale.discontinued refuse unknown keys and wrong types', () => {
    expect(() => assertSaleStartedV1({ orderId: 'o', saleEventId: SALE_ID, at: 'x' })).toThrow(TypeError);
    expect(() => assertSaleStartedV1({ orderId: 1, saleEventId: SALE_ID })).toThrow(TypeError);
    expect(() => assertSaleStartedV1({ orderId: 'o' })).toThrow(TypeError);
    expect(() => assertSaleStartedV1({ orderId: 'o', saleEventId: 'not-a-uuid' })).toThrow(TypeError);
    expect(() => assertSaleDiscontinuedV1({ orderId: 'o', orderLineCount: 1, totalInclMinor: 100 })).toThrow(TypeError);
    expect(() => assertSaleDiscontinuedV1({ orderId: 'o', orderLineCount: '1', totalInclMinor: '100' })).toThrow(TypeError);
    expect(() => assertSaleDiscontinuedV1({ orderId: 'o', orderLineCount: 1, totalInclMinor: '1', x: 1 })).toThrow(TypeError);
  });
});
// U-K3b filled finalise, next and receipt: tests/checkout/finalise.test.ts and receipt.test.ts.
