/**
 * U-H1 — read-only catalogue lookup route (PLAN .planning/desktop-shell/PLAN.md; SPEC AC-D.1, AC-D.2).
 * Tests: 400 empty / 400 bad charset / 404 unknown / 404 foreign-tenant / 200 hit with correct fields /
 * 404 archived variant / 200 with available:false for an Udsolgt product / GET-only.
 */
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { bearerOf, get, own, startTestTill, type TestTill } from './helpers';
import { uuidv7 } from '../../../src/checkout/ids';

/** The till server's Danish error map (apps/till/server/server.ts DA). */
const DA = {
  BAD_REQUEST: 'Forespørgslen kunne ikke læses.',
  NOT_FOUND: 'Findes ikke.',
} as const;

let t: TestTill;
beforeAll(async () => {
  t = await startTestTill();
});
afterAll(async () => {
  if (t) await t.close().catch(() => null);
});

/** Sets a known SKU on the first seeded variant; returns { variantId, productId }. */
async function seedKnownSku(sku: string): Promise<{ variantId: string; productId: string }> {
  const view = await get(t.port, '/api/view', { ...own(t.port), ...bearerOf(t.port) });
  expect(view.status).toBe(200);
  const viewData = view.json as { categories: Array<{ products: Array<{ productId: string; variants: Array<{ variantId: string }> }> }> };
  let variantId: string | null = null;
  let productId: string | null = null;
  outer: for (const cat of viewData.categories) {
    for (const prod of cat.products) {
      for (const varn of prod.variants) {
        variantId = varn.variantId;
        productId = prod.productId;
        break outer;
      }
    }
  }
  if (variantId === null || productId === null) throw new Error('test fixture has no variants');
  await t.till.db.query('UPDATE catalogue_variant SET sku = $2 WHERE id = $1 AND company_id = $3', [variantId, sku, t.till.ctx.companyId]);
  return { variantId, productId };
}

describe('GET /api/catalogue/lookup?code=', () => {
  it('400 for missing code parameter', async () => {
    const r = await get(t.port, '/api/catalogue/lookup', { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(400);
  });

  it('400 for empty code parameter', async () => {
    const r = await get(t.port, '/api/catalogue/lookup?code=', { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ code: 'BAD_REQUEST', messageDa: DA.BAD_REQUEST });
  });

  it('400 for code with space (INVALID_SKU)', async () => {
    const code = 'CODE WITH SPACE';
    const r = await get(t.port, `/api/catalogue/lookup?code=${encodeURIComponent(code)}`, { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ code: 'BAD_REQUEST', messageDa: DA.BAD_REQUEST });
  });

  it('400 for invalid charset - disallowed character', async () => {
    const code = 'BAD!CODE';
    const r = await get(t.port, `/api/catalogue/lookup?code=${encodeURIComponent(code)}`, { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(400);
    expect(r.json).toEqual({ code: 'BAD_REQUEST', messageDa: DA.BAD_REQUEST });
  });

  it('404 for unknown code', async () => {
    const code = 'XX-NONEXISTENT-XX';
    const r = await get(t.port, `/api/catalogue/lookup?code=${encodeURIComponent(code)}`, { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(404);
    expect(r.json).toEqual({ code: 'NOT_FOUND', messageDa: DA.NOT_FOUND });
  });

  it('404 for a code that exists only in a foreign company', async () => {
    const foreignCompany = uuidv7();
    const foreignCategory = uuidv7();
    const foreignProduct = uuidv7();
    const foreignVariant = uuidv7();
    const artId = 'V' + 'a'.repeat(32);
    await t.till.db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [foreignCompany, '87654321', 'U-H1 Foreign ApS']);
    await t.till.db.query(
      "INSERT INTO catalogue_category (id, company_id, art_group_id, name, sort_order) VALUES ($1, $2, $3, 'Foreign', 0)",
      [foreignCategory, foreignCompany, 'G' + 'b'.repeat(32)],
    );
    await t.till.db.query(
      "INSERT INTO catalogue_product (id, company_id, category_id, name, vat_code, sort_order) VALUES ($1, $2, $3, 'Foreign vare', '1', 0)",
      [foreignProduct, foreignCompany, foreignCategory],
    );
    await t.till.db.query(
      "INSERT INTO catalogue_variant (id, company_id, product_id, art_id, vat_code, sort_order, sku) VALUES ($1, $2, $3, $4, '1', 0, 'H1FOREIGN1')",
      [foreignVariant, foreignCompany, foreignProduct, artId],
    );
    const r = await get(t.port, `/api/catalogue/lookup?code=${encodeURIComponent('H1FOREIGN1')}`, { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(404);
    expect(r.json).toEqual({ code: 'NOT_FOUND', messageDa: DA.NOT_FOUND });
  });

  it('200 hit with correct fields', async () => {
    const { variantId, productId } = await seedKnownSku('H1TEST1');
    const r = await get(t.port, `/api/catalogue/lookup?code=${encodeURIComponent('h1test1')}`, { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(200);
    const data = r.json as {
      variantId: string; productId: string; description: string; priceMinor: string;
      vatCode: string; available: boolean; optionGroups: unknown[];
    };
    expect(data.variantId).toBe(variantId);
    expect(data.productId).toBe(productId);
    expect(typeof data.description).toBe('string');
    expect(typeof data.priceMinor).toBe('string');
    expect(typeof data.vatCode).toBe('string');
    expect(data.available).toBe(true);
    expect(Array.isArray(data.optionGroups)).toBe(true);
  });

  it('404 for archived variant', async () => {
    const { variantId } = await seedKnownSku('H1ARCH1');
    await t.till.db.query('UPDATE catalogue_variant SET archived_at = now() WHERE id = $1', [variantId]);
    const r = await get(t.port, `/api/catalogue/lookup?code=${encodeURIComponent('H1ARCH1')}`, { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(404);
    expect(r.json).toEqual({ code: 'NOT_FOUND', messageDa: DA.NOT_FOUND });
    await t.till.db.query('UPDATE catalogue_variant SET archived_at = NULL, sku = NULL WHERE id = $1', [variantId]);
  });

  it('200 with available:false for an Udsolgt product', async () => {
    const { variantId, productId } = await seedKnownSku('H1SOLD1');
    await t.till.db.query('UPDATE catalogue_product SET available = false WHERE id = $1', [productId]);
    const r = await get(t.port, `/api/catalogue/lookup?code=${encodeURIComponent('H1SOLD1')}`, { ...own(t.port), ...bearerOf(t.port) });
    expect(r.status).toBe(200);
    expect((r.json as { available: boolean }).available).toBe(false);
    expect((r.json as { variantId: string }).variantId).toBe(variantId);
    await t.till.db.query('UPDATE catalogue_product SET available = true WHERE id = $1', [productId]);
    await t.till.db.query('UPDATE catalogue_variant SET sku = NULL WHERE id = $1', [variantId]);
  });

  it('route only accepts GET method', async () => {
    const r = await fetch(`http://127.0.0.1:${t.port}/api/catalogue/lookup?code=test`, {
      method: 'POST',
      headers: { ...own(t.port), ...bearerOf(t.port) },
    });
    expect([404, 405]).toContain(r.status);
  });
});
