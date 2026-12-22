// @vitest-environment node
// The fake prices with U-K1's real functions, rejects with { code, messageDa } only, and serves the
// real seed.
import { describe, expect, it } from 'vitest';
import { orderTotals, snapshotLine } from '../../../../src/checkout/pricing';
import { SEED_COMPANY } from '../../../../src/catalogue/seed';
import { createFakeTillApi } from '../src/api/fake';
import { SEED_SELLER, SEED_VIEW } from '../src/api/fixture';
import { TEST_VIEW } from './view';

describe('fake TillApi', () => {
  it('prices a line exactly as pricing.ts does, with Σ lineTotalIncl = totalIncl', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    const req = { productId: 'p-latte', variantId: 'v-latte', optionIds: ['o-havre', 'o-shot'], quantity: 3 };
    const o = await api.addLine(req);
    const expected = orderTotals([snapshotLine(TEST_VIEW, req, 'x')]).inclMinor;
    expect(o.totalIncl).toBe(expected.toString());
    expect(o.totalIncl).toBe('15300'); // (40 + 5 + 6) × 3 kr
    expect(o.lines[0]).toMatchObject({ quantity: 3, unitPriceIncl: '4000', lineTotalIncl: '15300', optionIds: ['o-havre', 'o-shot'] });
    expect(o.lines[0]!.options.map((x) => x.lineTotalIncl)).toEqual(['1500', '1800']);
  });

  it('updates, removes and clears; an edit keeps the line id', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    let o = await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 });
    const id = o.lines[0]!.orderLineId;
    o = await api.updateLine(id, { quantity: 2 });
    expect(o.lines[0]).toMatchObject({ orderLineId: id, quantity: 2, lineTotalIncl: '5600' });
    o = await api.removeLine(id);
    expect(o.lines).toEqual([]);
    await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 });
    expect((await api.clear((await api.order()).orderId)).totalIncl).toBe('0');
  });

  it('a refusal carries only code and the Danish message, and changes nothing', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    const err = await api.addLine({ productId: 'p-latte', variantId: 'v-latte', optionIds: [], quantity: 1 }).catch((e: unknown) => e);
    expect(err).toEqual({ code: 'INVALID_SELECTION', messageDa: 'Vælg præcis ét tilvalg.' });
    const bad = await api.addLine({ productId: 'p-iste', variantId: 'nope', optionIds: [], quantity: 1 }).catch((e: unknown) => e);
    expect(Object.keys(bad as object).sort()).toEqual(['code', 'messageDa']);
    expect((await api.order()).lines).toEqual([]);
  });

  it('the view is JSON-safe: money as text, the tax rule reduced to its label', async () => {
    const dto = await createFakeTillApi(SEED_VIEW).view();
    const v = dto.categories[0]!.products[0]!.variants[0]!;
    expect(typeof v.unitPriceInclMinor).toBe('string');
    expect(v.taxRule).toEqual({ label: 'Moms 25%' });
    expect(JSON.parse(JSON.stringify(dto))).toEqual(dto);
  });

  it('serves the real Café Prøve seed', () => {
    expect(SEED_VIEW.categories.map((c) => c.name)).toEqual(['Varme drikke', 'Kolde drikke', 'Kage', 'Frokost']);
    const latte = SEED_VIEW.categories[0]!.products.find((p) => p.name === 'Caffè latte')!;
    expect(latte.variants.map((v) => v.unitPriceInclMinor)).toEqual([4000n, 4800n]);
    expect(latte.modifierGroups.map((g) => g.name)).toEqual(['Mælk', 'Ekstra']);
  });

  it('the receipt seller is the seed company', () => {
    expect(SEED_SELLER).toEqual(SEED_COMPANY);
  });

  it('D-429: the fake receipt names a test clerk, keeps Kasse 1, and claims no OCES3 signature', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 });
    const text = (await api.finalise((await api.order()).orderId, { method: 'cash' })).order.sale!.receiptText;
    const lines = text.split('\n');
    expect(lines).toContain(`${'Ekspedient'.padEnd(12)}TEST-FIXTURE`);
    expect(lines).toContain(`${'Kasse'.padEnd(12)}1`);
    expect(lines).toContain('SIGNATUR');
    expect(text).not.toMatch(/OCES3|Trans-id|Trans-type/);
    expect(Math.max(...lines.map((l) => [...l].length))).toBeLessThanOrEqual(40);
  });

  it('AC-7: concurrent finalise calls make one sale; a later call replays it, whatever its tender', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await api.addLine({ productId: 'p-kage', variantId: 'v-kage', optionIds: [], quantity: 1 });
    const { orderId } = await api.order();
    const [a, b] = await Promise.all([api.finalise(orderId, { method: 'cash' }), api.finalise(orderId, { method: 'cash' })]);
    expect(a).toEqual(b);
    const again = await api.finalise((await api.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
    expect(again.status).toBe('finalised');
    expect(again.order.sale).toEqual({ ...a.order.sale, replayed: true });
    expect(a.order.sale).toMatchObject({ nr: '1', totalIncl: '2725', cashRounding: '25', change: '0', replayed: false });
  });

  it('locked until next: every mutator refuses ORDER_LOCKED; next before a sale is refused', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    expect(await api.next().catch((e: { code: string }) => e.code)).toBe('ORDER_NOT_FINALISED');
    const o = await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 });
    await api.finalise((await api.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
    const line = o.lines[0]!.orderLineId;
    for (const attempt of [
      api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 }),
      api.updateLine(line, { quantity: 2 }),
      api.removeLine(line),
      api.clear((await api.order()).orderId),
    ]) expect(await attempt.catch((e: { code: string }) => e.code)).toBe('ORDER_LOCKED');
    const next = await api.next();
    expect(next).toMatchObject({ status: 'open', lines: [], sale: null });
    expect(next.orderId).not.toBe(o.orderId);
  });

  it('a declined card writes nothing and leaves the order open (AC-6)', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 });
    const r = await api.finalise((await api.order()).orderId, { method: 'card-manual', confirmation: 'declined' });
    expect(r).toMatchObject({ status: 'declined', reasonDa: 'Kortbetalingen blev afvist.', order: { status: 'open', sale: null } });
    const ok = await api.finalise((await api.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
    expect(ok.order.sale?.nr).toBe('1'); // the decline used no number
  });

  it('U-H1 fake lookup: a scan of a variant artId hits, any other code 404s (review nit fix)', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    const hit = await api.lookup('A-v-cola');
    expect(hit).toMatchObject({ variantId: 'v-cola', productId: 'p-cola', priceMinor: '2800', available: true });
    const miss = await api.lookup('NO-SUCH-CODE').catch((e: { code: string }) => e);
    expect(miss).toEqual({ code: 'NOT_FOUND', messageDa: 'Varen med den angivne kode findes ikke.' });
    const empty = (await api.lookup('   ').catch((e: unknown) => e)) as { code: string };
    expect(empty.code).toBe('BAD_REQUEST');
  });

  it('refuses card data and malformed cash with code + Danish text only', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 });
    const pan = await api.finalise((await api.order()).orderId, { method: 'card-manual', confirmation: 'approved', pan: '4111111111111111' } as never).catch((e: unknown) => e);
    expect(pan).toEqual({ code: 'INVALID_TENDER', messageDa: 'Betalingen kunne ikke gennemføres.' });
    const bad = await api.finalise((await api.order()).orderId, { method: 'cash', given: '12.50' }).catch((e: unknown) => e);
    expect(bad).toEqual({ code: 'INVALID_TENDER', messageDa: 'Betalingen kunne ikke gennemføres.' });
    expect(await api.finalise((await api.order()).orderId, { method: 'card-manual' } as never).catch((e: { code: string }) => e.code)).toBe('INVALID_TENDER');
  });
});
