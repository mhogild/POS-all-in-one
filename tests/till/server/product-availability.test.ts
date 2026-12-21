// U-T14 (market-critic PLAN P1 item 6, REVIEW S1 "86-item"): POST /api/products/:productId/availability —
// a signed-in staff member marks a product sold out / back in stock. Catalogue master data only: no journal
// write, no post-sale action, no approval (D-107 untouched). The next GET /api/view reflects the flag and
// addLine refuses the product with PRODUCT_UNAVAILABLE (a 400 refusal: not in CHECKOUT_STATUS).
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { bearerOf, get, own, post, raw, signInAs, startTestTill, useToken, type Res, type TestTill } from '../../checkout/till-server/helpers';

let t: TestTill;

beforeAll(async () => {
  t = await startTestTill();
});

const viewProducts = async (): Promise<{ productId: string; available: boolean; defaultVariantId: string }[]> => {
  const view = (await get(t.port, '/api/view', bearerOf(t.port))).json as { categories: { products: { productId: string; available: boolean; defaultVariantId: string }[] }[] };
  return view.categories.flatMap((c) => c.products);
};

const toggle = (productId: string, available: unknown, extra: Record<string, string | undefined> = {}): Promise<Res> =>
  post(t.port, `/api/products/${productId}/availability`, { available }, { ...bearerOf(t.port), ...extra });

describe('U-T14: POST /api/products/:productId/availability', () => {
  it('requires a bearer: no token is 401 before any parsing', async () => {
    const row = await t.till.db.query<{ id: string }>('SELECT id::text AS id FROM catalogue_product LIMIT 1');
    const res = await raw(t.port, {
      method: 'POST',
      path: `/api/products/${row[0]!.id}/availability`,
      body: JSON.stringify({ available: false }),
      headers: { ...own(t.port), 'content-type': 'application/json' },
    });
    expect(res.status).toBe(401);
  });

  it('a staff member (not only a manager) can mark a product sold out; the view and addLine follow', async () => {
    const { token } = await signInAs(t.port, t.till, 'staff-1');
    useToken(t.port, token);
    const before = await viewProducts();
    const p = before.find((x) => x.available)!;

    const res = await toggle(p.productId, false);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ productId: p.productId, available: false });

    const after = await viewProducts();
    expect(after.find((x) => x.productId === p.productId)!.available).toBe(false);

    // The service refuses to sell it now (PRODUCT_UNAVAILABLE is not in CHECKOUT_STATUS, so a 400 refusal).
    const lineRes = await post(t.port, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 });
    expect(lineRes.status).toBe(400);
    expect((lineRes.json as { code: string }).code).toBe('PRODUCT_UNAVAILABLE');

    // And back in stock.
    const back = await toggle(p.productId, true);
    expect(back.status).toBe(200);
    expect((await viewProducts()).find((x) => x.productId === p.productId)!.available).toBe(true);
    const ok = await post(t.port, '/api/order/lines', { productId: p.productId, variantId: p.defaultVariantId, optionIds: [], quantity: 1 });
    expect(ok.status).toBe(200);
    await post(t.port, '/api/order/clear', { orderId: (ok.json as { orderId: string }).orderId });
  });

  it('writes no journal event — catalogue master data, not a sale correction', async () => {
    const { token } = await signInAs(t.port, t.till, 'manager');
    useToken(t.port, token);
    const p = (await viewProducts())[0]!;
    const before = await t.till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    await toggle(p.productId, false);
    await toggle(p.productId, true);
    const after = await t.till.db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_event');
    expect(Number(after[0]!.n)).toBe(Number(before[0]!.n));
  });

  it('strict body: an extra key or a non-boolean available is a 400 before any write', async () => {
    const { token } = await signInAs(t.port, t.till, 'staff-1');
    useToken(t.port, token);
    const p = (await viewProducts())[0]!;
    for (const body of [{ available: false, extra: 1 }, { available: 'no' }, {}, { available: 0 }]) {
      const res = await raw(t.port, {
        method: 'POST',
        path: `/api/products/${p.productId}/availability`,
        body: JSON.stringify(body),
        headers: { ...own(t.port), ...bearerOf(t.port), 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      });
      expect(res.status).toBe(400);
    }
    expect((await viewProducts()).find((x) => x.productId === p.productId)!.available).toBe(true);
  });

  it('an unknown or malformed product id is 404, same bytes for both', async () => {
    useToken(t.port, (await signInAs(t.port, t.till, 'staff-1')).token);
    const unknown = await toggle(randomUUID(), false);
    expect(unknown.status).toBe(404);
    const malformed = await raw(t.port, {
      method: 'POST',
      path: '/api/products/not-a-uuid/availability',
      body: JSON.stringify({ available: false }),
      headers: { ...own(t.port), ...bearerOf(t.port), 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    });
    expect(malformed.status).toBe(404);
    expect(malformed.text).toEqual(unknown.text);
  });

  it('idempotent: the same Idempotency-Key replays the stored reply and toggles once', async () => {
    useToken(t.port, (await signInAs(t.port, t.till, 'staff-2')).token);
    const p = (await viewProducts()).find((x) => x.available)!;
    const key = randomUUID();
    const headers = { ...own(t.port), ...bearerOf(t.port), 'content-type': 'application/json', 'idempotency-key': key };
    const first = await raw(t.port, { method: 'POST', path: `/api/products/${p.productId}/availability`, body: JSON.stringify({ available: false }), headers });
    const retry = await raw(t.port, { method: 'POST', path: `/api/products/${p.productId}/availability`, body: JSON.stringify({ available: false }), headers });
    expect(first.status).toBe(200);
    expect(retry.status).toBe(200);
    expect(retry.text).toEqual(first.text);
    expect((await viewProducts()).find((x) => x.productId === p.productId)!.available).toBe(false);
    // A different body under the same key is refused.
    const reused = await raw(t.port, { method: 'POST', path: `/api/products/${p.productId}/availability`, body: JSON.stringify({ available: true }), headers });
    expect(reused.status).toBe(409);
    await toggle(p.productId, true); // leave the seed as found
  });
});
