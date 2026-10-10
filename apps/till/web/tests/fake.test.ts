// @vitest-environment node
// The fake prices with U-K1's real functions, rejects with { code, messageDa } only, and serves the
// real seed.
import { describe, expect, it } from 'vitest';
import { orderTotals, snapshotLine } from '../../../../src/checkout/pricing';
import { createFakeTillApi } from '../src/api/fake';
import { SEED_VIEW } from '../src/api/fixture';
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
    expect((await api.clear()).totalIncl).toBe('0');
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
});
