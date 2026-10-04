/**
 * U-C7 — presentation fields through the services (RECONCILE-PROTO §5 AC-27…AC-31, §6.3; D-381).
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, real Postgres 17 in CI (as `pos_app`,
 * so every new UPDATE is also proven to sit inside the presentation migration's column-level grants).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { listArticles } from '../../src/catalogue/articles';
import { createCategory, listCategories, setCategoryShortLabel } from '../../src/catalogue/categories';
import { CatalogueError, type CatalogueErrorCode } from '../../src/catalogue/errors';
import {
  addModifierOption,
  archiveModifierGroup,
  archiveModifierOption,
  attachModifierGroup,
  createModifierGroup,
  getOptionPriceHistory,
  listModifierGroups,
  restoreModifierOption,
  setDefaultModifierOption,
  setOptionAvailable,
  setOptionDelta,
  setOptionShortLabel,
  updateModifierGroup,
  type GroupDetail,
} from '../../src/catalogue/modifiers';
import {
  addAxis,
  archiveAxisValue,
  createProduct,
  getProduct,
  getVariantPriceHistory,
  restoreAxisValue,
  setAxisValueShortLabel,
  setDefaultAxisValue,
  setProductAvailable,
  setProductShortLabel,
} from '../../src/catalogue/products';
import { getTillView } from '../../src/catalogue/till-view';
import type { ModifierRule, TillModifierGroup, TillProduct } from '../../src/catalogue/types';
import type { Db } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A } from './support/db';

afterEach(closeAll);

const A = COMPANY_A.id;
let db: Db;
let categoryId: string;

beforeEach(async () => {
  db = await catalogueDb();
  categoryId = (await createCategory(db, A, { name: 'Varme drikke' })).id;
});

async function errorOf(promise: Promise<unknown>): Promise<CatalogueErrorCode | string> {
  const error = await promise.then(() => undefined, (e: unknown) => e);
  if (error instanceof CatalogueError) return error.code;
  return `not a CatalogueError: ${String(error)}`;
}

async function sizedLatte(): Promise<{ productId: string; axisId: string; lille: string; mellem: string; stor: string }> {
  const { productId } = await createProduct(db, A, { categoryId, name: 'Caffè latte', priceInclMinor: 4000n });
  const axis = await addAxis(db, A, productId, { name: 'Størrelse', values: ['Lille', 'Mellem', 'Stor'] });
  const [lille, mellem, stor] = axis.values.map((v) => v.id) as [string, string, string];
  return { productId, axisId: axis.id, lille, mellem, stor };
}

async function group(rule: ModifierRule, presentation?: 'standard' | 'removal', deltas: bigint[] = [0n, 500n, 500n]): Promise<GroupDetail> {
  const names = ['Sødmælk', 'Havre', 'Soja', 'Mandel'];
  return createModifierGroup(db, A, {
    name: presentation === 'removal' ? 'Uden' : 'Mælk',
    rule,
    ...(presentation === undefined ? {} : { presentation }),
    options: deltas.map((d, i) => ({ name: names[i] as string, deltaInclMinor: d })),
  });
}

async function groupDetail(id: string): Promise<GroupDetail> {
  const found = (await listModifierGroups(db, A, { includeArchived: true })).find((g) => g.id === id);
  if (found === undefined) throw new Error(`group ${id} not listed`);
  return found;
}

async function flaggedOptions(groupId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    'SELECT id FROM catalogue_modifier_option WHERE company_id = $1 AND group_id = $2 AND is_default ORDER BY id',
    [A, groupId],
  );
  return rows.map((r) => r.id);
}

async function flaggedValues(axisId: string): Promise<string[]> {
  const rows = await db.query<{ id: string }>(
    'SELECT id FROM catalogue_axis_value WHERE company_id = $1 AND axis_id = $2 AND is_default ORDER BY id',
    [A, axisId],
  );
  return rows.map((r) => r.id);
}

async function tillProduct(name: string): Promise<TillProduct> {
  const p = (await getTillView(db, A)).categories.flatMap((c) => c.products).find((x) => x.name === name);
  if (p === undefined) throw new Error(`${name} not in till view`);
  return p;
}

async function tillGroup(productName: string, groupId: string): Promise<TillModifierGroup> {
  const g = (await tillProduct(productName)).modifierGroups.find((x) => x.groupId === groupId);
  if (g === undefined) throw new Error(`group ${groupId} not on ${productName}`);
  return g;
}

/** A product with the group attached, for till-view reads. */
async function onProduct(groupId: string, name = 'Cappuccino'): Promise<string> {
  const { productId } = await createProduct(db, A, { categoryId, name, priceInclMinor: 3800n });
  await attachModifierGroup(db, A, productId, groupId);
  return productId;
}

// ── AC-27 · short labels ──────────────────────────────────────────────────────────────────────────

describe('AC-27 · short labels', () => {
  it('set, read back on the admin and in the till view, and cleared with null — on all four kinds', async () => {
    const latte = await sizedLatte();
    const milk = await group({ min: 1, max: 1 });
    await attachModifierGroup(db, A, latte.productId, milk.id);
    const havre = milk.options[1]!.id;

    await setCategoryShortLabel(db, A, categoryId, ' Varmt ');
    await setProductShortLabel(db, A, latte.productId, 'Latte');
    await setAxisValueShortLabel(db, A, latte.lille, 'L');
    await setOptionShortLabel(db, A, havre, 'Havre ø');

    expect((await listCategories(db, A))[0]?.shortLabel).toBe('Varmt');
    const detail = await getProduct(db, A, latte.productId);
    expect(detail.shortLabel).toBe('Latte');
    expect(detail.axes[0]?.values.find((v) => v.id === latte.lille)?.shortLabel).toBe('L');
    expect((await groupDetail(milk.id)).options.find((o) => o.id === havre)?.shortLabel).toBe('Havre ø');

    const view = await getTillView(db, A);
    expect(view.categories[0]?.shortLabel).toBe('Varmt');
    const p = await tillProduct('Caffè latte');
    expect(p.shortLabel).toBe('Latte');
    expect(p.axes[0]?.values.find((v) => v.valueId === latte.lille)?.shortLabel).toBe('L');
    expect(p.modifierGroups[0]?.options.find((o) => o.optionId === havre)?.shortLabel).toBe('Havre ø');

    await setCategoryShortLabel(db, A, categoryId, null);
    await setProductShortLabel(db, A, latte.productId, null);
    await setAxisValueShortLabel(db, A, latte.lille, null);
    await setOptionShortLabel(db, A, havre, null);
    const cleared = await tillProduct('Caffè latte');
    expect((await getTillView(db, A)).categories[0]?.shortLabel).toBeNull();
    expect(cleared.shortLabel).toBeNull();
    expect(cleared.axes[0]?.values.every((v) => v.shortLabel === null)).toBe(true);
    expect(cleared.modifierGroups[0]?.options.every((o) => o.shortLabel === null)).toBe(true);
  });

  it('bounds: product 14, category / axis value / option 12 code points; one more is INVALID_NAME', async () => {
    const latte = await sizedLatte();
    const milk = await group({ min: 0, max: null });
    const option = milk.options[0]!.id;
    await setProductShortLabel(db, A, latte.productId, 'ø'.repeat(14));
    await setCategoryShortLabel(db, A, categoryId, 'ø'.repeat(12));
    await setAxisValueShortLabel(db, A, latte.lille, 'ø'.repeat(12));
    await setOptionShortLabel(db, A, option, 'ø'.repeat(12));
    expect(await errorOf(setProductShortLabel(db, A, latte.productId, 'x'.repeat(15)))).toBe('INVALID_NAME');
    expect(await errorOf(setCategoryShortLabel(db, A, categoryId, 'x'.repeat(13)))).toBe('INVALID_NAME');
    expect(await errorOf(setAxisValueShortLabel(db, A, latte.lille, 'x'.repeat(13)))).toBe('INVALID_NAME');
    expect(await errorOf(setOptionShortLabel(db, A, option, 'x'.repeat(13)))).toBe('INVALID_NAME');
    // Empty after trim is refused too (null is how a label is cleared).
    expect(await errorOf(setProductShortLabel(db, A, latte.productId, '   '))).toBe('INVALID_NAME');
    // The refused writes changed nothing.
    expect((await getProduct(db, A, latte.productId)).shortLabel).toBe('ø'.repeat(14));
  });

  it('U+00AD (soft hyphen) and other receipt-forbidden characters are refused (D-378)', async () => {
    const latte = await sizedLatte();
    for (const bad of ['Kage­snacks', 'Tab\tbed', 'Zero​width']) {
      expect(await errorOf(setProductShortLabel(db, A, latte.productId, bad)), JSON.stringify(bad)).toBe('INVALID_NAME');
      expect(await errorOf(setCategoryShortLabel(db, A, categoryId, bad)), JSON.stringify(bad)).toBe('INVALID_NAME');
    }
  });

  it('never changes TillVariant.description, TillOption.receiptName or listArticles (D-378, C7)', async () => {
    const latte = await sizedLatte();
    const milk = await group({ min: 1, max: 1 });
    const uden = await group({ min: 0, max: null }, 'removal', [0n]);
    await attachModifierGroup(db, A, latte.productId, milk.id);
    await attachModifierGroup(db, A, latte.productId, uden.id);
    const before = await tillProduct('Caffè latte');
    const articlesBefore = await listArticles(db, A);

    await setCategoryShortLabel(db, A, categoryId, 'Varmt');
    await setProductShortLabel(db, A, latte.productId, 'Latte');
    for (const v of [latte.lille, latte.mellem, latte.stor]) await setAxisValueShortLabel(db, A, v, 'S');
    for (const o of [...milk.options, ...uden.options]) await setOptionShortLabel(db, A, o.id, 'K');

    const after = await tillProduct('Caffè latte');
    expect(after.variants.map((v) => v.description)).toEqual(before.variants.map((v) => v.description));
    expect(after.variants.map((v) => v.description)).toEqual(['Caffè latte, Lille', 'Caffè latte, Mellem', 'Caffè latte, Stor']);
    expect(after.modifierGroups.flatMap((g) => g.options.map((o) => o.receiptName))).toEqual(
      before.modifierGroups.flatMap((g) => g.options.map((o) => o.receiptName)),
    );
    expect((await listArticles(db, A)).map((a) => a.description)).toEqual(articlesBefore.map((a) => a.description));
  });

  it('setting the same value again is a no-op', async () => {
    const latte = await sizedLatte();
    await setProductShortLabel(db, A, latte.productId, 'Latte');
    await setProductShortLabel(db, A, latte.productId, ' Latte ');
    expect((await getProduct(db, A, latte.productId)).shortLabel).toBe('Latte');
  });
});

// ── AC-28 · axis default ──────────────────────────────────────────────────────────────────────────

describe('AC-28 · axis default', () => {
  it('flag, re-flag (the old flag is cleared), archive clears it; fallback is the first listed value', async () => {
    const latte = await sizedLatte();
    // No flag: the till view falls back to the first value.
    let p = await tillProduct('Caffè latte');
    expect(p.axes[0]?.values.map((v) => [v.name, v.isDefault])).toEqual([['Lille', true], ['Mellem', false], ['Stor', false]]);
    expect(await flaggedValues(latte.axisId)).toEqual([]);

    await setDefaultAxisValue(db, A, latte.mellem);
    expect(await flaggedValues(latte.axisId)).toEqual([latte.mellem]);
    p = await tillProduct('Caffè latte');
    expect(p.axes[0]?.values.filter((v) => v.isDefault).map((v) => v.name)).toEqual(['Mellem']);
    expect((await getProduct(db, A, latte.productId)).axes[0]?.values.filter((v) => v.isDefault).map((v) => v.id)).toEqual([latte.mellem]);

    await setDefaultAxisValue(db, A, latte.stor);
    expect(await flaggedValues(latte.axisId)).toEqual([latte.stor]);

    await archiveAxisValue(db, A, latte.stor);
    expect(await flaggedValues(latte.axisId)).toEqual([]);
    p = await tillProduct('Caffè latte');
    expect(p.axes[0]?.values.map((v) => [v.name, v.isDefault])).toEqual([['Lille', true], ['Mellem', false]]);

    // Restoring does not bring the flag back.
    await restoreAxisValue(db, A, latte.stor);
    expect(await flaggedValues(latte.axisId)).toEqual([]);
  });

  it('an archived value is refused with DEFAULT_NOT_ALLOWED; an unknown value is NOT_FOUND', async () => {
    const latte = await sizedLatte();
    await archiveAxisValue(db, A, latte.stor);
    expect(await errorOf(setDefaultAxisValue(db, A, latte.stor))).toBe('DEFAULT_NOT_ALLOWED');
    expect(await errorOf(setDefaultAxisValue(db, A, '018f7b00-0000-7000-8000-000000000999'))).toBe('NOT_FOUND');
    expect(await flaggedValues(latte.axisId)).toEqual([]);
  });

  it('the frozen swap: A → B → A leaves exactly one flag, on A, and the DB index accepted every step', async () => {
    const latte = await sizedLatte();
    await setDefaultAxisValue(db, A, latte.lille);
    expect(await flaggedValues(latte.axisId)).toEqual([latte.lille]);
    await setDefaultAxisValue(db, A, latte.stor);
    expect(await flaggedValues(latte.axisId)).toEqual([latte.stor]);
    await setDefaultAxisValue(db, A, latte.lille);
    expect(await flaggedValues(latte.axisId)).toEqual([latte.lille]);
    // Re-flagging the default is a no-op.
    await setDefaultAxisValue(db, A, latte.lille);
    expect(await flaggedValues(latte.axisId)).toEqual([latte.lille]);
  });
});

// ── AC-29 · modifier default ──────────────────────────────────────────────────────────────────────

describe('AC-29 · modifier default', () => {
  it('a 1/1 standard group takes a default; the till view and the admin read show it', async () => {
    const milk = await group({ min: 1, max: 1 });
    await onProduct(milk.id);
    const havre = milk.options[1]!.id;
    await setDefaultModifierOption(db, A, milk.id, havre);
    expect(await flaggedOptions(milk.id)).toEqual([havre]);
    expect((await groupDetail(milk.id)).defaultOptionId).toBe(havre);
    expect((await groupDetail(milk.id)).options.find((o) => o.id === havre)?.isDefault).toBe(true);
    expect((await tillGroup('Cappuccino', milk.id)).defaultOptionIds).toEqual([havre]);
    // null clears it.
    await setDefaultModifierOption(db, A, milk.id, null);
    expect(await flaggedOptions(milk.id)).toEqual([]);
    expect((await groupDetail(milk.id)).defaultOptionId).toBeNull();
  });

  it('0/1, 0/N, 2/2, a removal group and an archived group are DEFAULT_NOT_ALLOWED', async () => {
    const ineligible: GroupDetail[] = [
      await group({ min: 0, max: 1 }),
      await group({ min: 0, max: null }),
      await group({ min: 2, max: 2 }),
      await group({ min: 0, max: null }, 'removal', [0n, 0n]),
    ];
    const archived = await group({ min: 1, max: 1 });
    await archiveModifierGroup(db, A, archived.id);
    for (const g of [...ineligible, archived]) {
      expect(await errorOf(setDefaultModifierOption(db, A, g.id, g.options[0]!.id)), `${g.rule.min}/${String(g.rule.max)}`).toBe(
        'DEFAULT_NOT_ALLOWED',
      );
      expect(await flaggedOptions(g.id)).toEqual([]);
    }
  });

  it('an option of ANOTHER group of the same company is NOT_FOUND; an archived option is DEFAULT_NOT_ALLOWED', async () => {
    const milk = await group({ min: 1, max: 1 });
    const other = await group({ min: 1, max: 1 });
    expect(await errorOf(setDefaultModifierOption(db, A, milk.id, other.options[0]!.id))).toBe('NOT_FOUND');
    await archiveModifierOption(db, A, milk.options[2]!.id);
    expect(await errorOf(setDefaultModifierOption(db, A, milk.id, milk.options[2]!.id))).toBe('DEFAULT_NOT_ALLOWED');
    expect(await flaggedOptions(milk.id)).toEqual([]);
    expect(await flaggedOptions(other.id)).toEqual([]);
  });

  it('changing the rule away from 1/1 clears the default; a 1/1 → 1/1 rename keeps it', async () => {
    const milk = await group({ min: 1, max: 1 });
    await setDefaultModifierOption(db, A, milk.id, milk.options[0]!.id);
    await updateModifierGroup(db, A, milk.id, { name: 'Mælketype', rule: { min: 1, max: 1 } });
    expect(await flaggedOptions(milk.id)).toEqual([milk.options[0]!.id]);
    await updateModifierGroup(db, A, milk.id, { rule: { min: 0, max: null } });
    expect(await flaggedOptions(milk.id)).toEqual([]);
  });

  it('archiving the default option clears its flag', async () => {
    const milk = await group({ min: 1, max: 1 });
    await setDefaultModifierOption(db, A, milk.id, milk.options[1]!.id);
    await archiveModifierOption(db, A, milk.options[1]!.id);
    expect(await flaggedOptions(milk.id)).toEqual([]);
    await restoreModifierOption(db, A, milk.options[1]!.id);
    expect(await flaggedOptions(milk.id)).toEqual([]);
  });

  it('the frozen swap: A → B → A leaves exactly one flag, on A', async () => {
    const milk = await group({ min: 1, max: 1 });
    const [a, b] = [milk.options[0]!.id, milk.options[1]!.id];
    await setDefaultModifierOption(db, A, milk.id, a);
    expect(await flaggedOptions(milk.id)).toEqual([a]);
    await setDefaultModifierOption(db, A, milk.id, b);
    expect(await flaggedOptions(milk.id)).toEqual([b]);
    await setDefaultModifierOption(db, A, milk.id, a);
    expect(await flaggedOptions(milk.id)).toEqual([a]);
    await setDefaultModifierOption(db, A, milk.id, a);
    expect(await flaggedOptions(milk.id)).toEqual([a]);
  });

  describe('till-view fallback (D-381)', () => {
    it('a 1/1 group with no flag defaults to its first active, available option', async () => {
      const milk = await group({ min: 1, max: 1 });
      await onProduct(milk.id);
      await setOptionAvailable(db, A, milk.options[0]!.id, false);
      const g = await tillGroup('Cappuccino', milk.id);
      expect(g.defaultOptionIds).toEqual([milk.options[1]!.id]);
      expect(g).toMatchObject({ kind: 'modifier', select: 'single', required: true, presentation: 'standard' });
    });

    it('a flagged-but-unavailable option may be set, and the till view skips it to the next available', async () => {
      const milk = await group({ min: 1, max: 1 });
      await onProduct(milk.id);
      const soja = milk.options[2]!.id;
      await setOptionAvailable(db, A, soja, false);
      await setDefaultModifierOption(db, A, milk.id, soja); // allowed
      expect(await flaggedOptions(milk.id)).toEqual([soja]);
      expect((await tillGroup('Cappuccino', milk.id)).defaultOptionIds).toEqual([milk.options[0]!.id]);
      await setOptionAvailable(db, A, soja, true);
      expect((await tillGroup('Cappuccino', milk.id)).defaultOptionIds).toEqual([soja]);
    });

    it('with every option unavailable, defaultOptionIds is [] and required stays true', async () => {
      const milk = await group({ min: 1, max: 1 });
      await onProduct(milk.id);
      await setDefaultModifierOption(db, A, milk.id, milk.options[0]!.id);
      for (const o of milk.options) await setOptionAvailable(db, A, o.id, false);
      const g = await tillGroup('Cappuccino', milk.id);
      expect(g.defaultOptionIds).toEqual([]);
      expect(g.required).toBe(true);
      expect(g.options.every((o) => o.available === false)).toBe(true);
    });

    it('a non-1/1 group always has []', async () => {
      const extra = await group({ min: 0, max: null });
      await onProduct(extra.id);
      expect(await tillGroup('Cappuccino', extra.id)).toMatchObject({ defaultOptionIds: [], select: 'multi', required: false });
    });
  });
});

// ── AC-30 · removal presentation ──────────────────────────────────────────────────────────────────

describe('AC-30 · removal presentation', () => {
  it('is set at create; the default is standard', async () => {
    expect((await group({ min: 0, max: null })).presentation).toBe('standard');
    const uden = await group({ min: 0, max: null }, 'removal', [0n, 0n]);
    expect(uden.presentation).toBe('removal');
    expect((await groupDetail(uden.id)).presentation).toBe('removal');
  });

  it('create with a priced option is REMOVAL_PRICED and writes nothing', async () => {
    expect(await errorOf(group({ min: 0, max: null }, 'removal', [0n, 500n]))).toBe('REMOVAL_PRICED');
    expect(await listModifierGroups(db, A, { includeArchived: true })).toEqual([]);
  });

  it('min 1 is INVALID_RULE at create and through updateModifierGroup', async () => {
    expect(await errorOf(group({ min: 1, max: 1 }, 'removal', [0n]))).toBe('INVALID_RULE');
    const uden = await group({ min: 0, max: null }, 'removal', [0n, 0n]);
    expect(await errorOf(updateModifierGroup(db, A, uden.id, { rule: { min: 1, max: null } }))).toBe('INVALID_RULE');
    expect((await groupDetail(uden.id)).rule).toEqual({ min: 0, max: null });
    await updateModifierGroup(db, A, uden.id, { rule: { min: 0, max: 1 } }); // min 0 is fine
  });

  it('an unknown presentation is refused (INVALID_RULE)', async () => {
    const input = { name: 'X', rule: { min: 0, max: null }, presentation: 'size' as unknown as 'standard' };
    expect(await errorOf(createModifierGroup(db, A, input))).toBe('INVALID_RULE');
  });

  it('addModifierOption above 0 is REMOVAL_PRICED; 0 is fine', async () => {
    const uden = await group({ min: 0, max: null }, 'removal', [0n]);
    expect(await errorOf(addModifierOption(db, A, uden.id, { name: 'Tomat', deltaInclMinor: 500n }))).toBe('REMOVAL_PRICED');
    await addModifierOption(db, A, uden.id, { name: 'Tomat', deltaInclMinor: 0n });
  });

  it('setOptionDelta 500 is REMOVAL_PRICED on an active AND on an archived option (D-381)', async () => {
    const uden = await group({ min: 0, max: null }, 'removal', [0n, 0n]);
    const [active, archived] = [uden.options[0]!.id, uden.options[1]!.id];
    await archiveModifierOption(db, A, archived);
    expect(await errorOf(setOptionDelta(db, A, active, 500n))).toBe('REMOVAL_PRICED');
    expect(await errorOf(setOptionDelta(db, A, archived, 500n))).toBe('REMOVAL_PRICED');
    expect((await getOptionPriceHistory(db, A, active)).map((r) => r.amountInclMinor)).toEqual([0n]);
    expect((await getOptionPriceHistory(db, A, archived)).map((r) => r.amountInclMinor)).toEqual([0n]);
    // 0 is still accepted (and unchanged: a no-op).
    expect(await setOptionDelta(db, A, active, 0n)).toEqual({ changed: false });
  });

  it('restore belt: a priced row planted by raw SQL keeps the option archived (REMOVAL_PRICED)', async () => {
    const uden = await group({ min: 0, max: null }, 'removal', [0n, 0n]);
    const option = uden.options[1]!.id;
    await archiveModifierOption(db, A, option);
    // Raw SQL: the service can no longer produce this state (data from before the presentation migration, or a raw driver, could).
    await db.query('INSERT INTO catalogue_option_price (company_id, option_id, amount_incl_minor) VALUES ($1, $2, 500)', [A, option]);
    expect(await errorOf(restoreModifierOption(db, A, option))).toBe('REMOVAL_PRICED');
    expect((await groupDetail(uden.id)).options.find((o) => o.id === option)?.archivedAt).not.toBeNull();
  });

  it('a removal group never has a default', async () => {
    const uden = await group({ min: 0, max: null }, 'removal', [0n]);
    expect(await errorOf(setDefaultModifierOption(db, A, uden.id, uden.options[0]!.id))).toBe('DEFAULT_NOT_ALLOWED');
  });

  it('the till view reads "Uden Løg" as receiptName, and listArticles carries the same text', async () => {
    const uden = await createModifierGroup(db, A, {
      name: 'Uden',
      rule: { min: 0, max: null },
      presentation: 'removal',
      options: [{ name: 'Løg', deltaInclMinor: 0n }],
    });
    const milk = await group({ min: 1, max: 1 });
    const productId = await onProduct(uden.id, 'Sandwich med kylling');
    await attachModifierGroup(db, A, productId, milk.id);
    const p = await tillProduct('Sandwich med kylling');
    const g = p.modifierGroups.find((x) => x.groupId === uden.id)!;
    expect(g).toMatchObject({ presentation: 'removal', kind: 'modifier', required: false, defaultOptionIds: [] });
    expect(g.options[0]).toMatchObject({ name: 'Løg', receiptName: 'Uden Løg', deltaInclMinor: 0n });
    // A standard group's receiptName is the plain name.
    expect(p.modifierGroups.find((x) => x.groupId === milk.id)?.options.map((o) => o.receiptName)).toEqual(['Sødmælk', 'Havre', 'Soja']);
    const article = (await listArticles(db, A)).find((a) => a.artId === uden.options[0]!.artId);
    expect(article?.description).toBe('Uden Løg');
  });
});

// ── AC-31 · availability ──────────────────────────────────────────────────────────────────────────

describe('AC-31 · availability', () => {
  async function counts(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const table of ['catalogue_variant_price', 'catalogue_option_price', 'journal_event', 'journal_transaction', 'transaction_line']) {
      const [row] = await db.query<{ n: number }>(`SELECT count(*)::integer AS n FROM ${table}`);
      out[table] = row?.n ?? -1;
    }
    return out;
  }

  it('round-trips on product and option; unavailable rows are still emitted; no history or journal row is written', async () => {
    const latte = await sizedLatte();
    const milk = await group({ min: 1, max: 1 });
    await attachModifierGroup(db, A, latte.productId, milk.id);
    const havre = milk.options[1]!.id;
    const before = await counts();
    const variantHistory = await getVariantPriceHistory(db, A, (await getProduct(db, A, latte.productId)).variants.find((v) => v.archivedAt === null)!.id);

    await setProductAvailable(db, A, latte.productId, false);
    await setOptionAvailable(db, A, havre, false);
    let p = await tillProduct('Caffè latte');
    expect(p.available).toBe(false);
    expect(p.variants).toHaveLength(3);
    expect(p.modifierGroups[0]?.options.map((o) => [o.optionId, o.available])).toEqual([
      [milk.options[0]!.id, true],
      [havre, false],
      [milk.options[2]!.id, true],
    ]);
    expect((await getProduct(db, A, latte.productId)).available).toBe(false);
    expect((await groupDetail(milk.id)).options.find((o) => o.id === havre)?.available).toBe(false);

    // Idempotent, then back.
    await setProductAvailable(db, A, latte.productId, false);
    await setProductAvailable(db, A, latte.productId, true);
    await setOptionAvailable(db, A, havre, true);
    p = await tillProduct('Caffè latte');
    expect(p.available).toBe(true);
    expect(p.modifierGroups[0]?.options.every((o) => o.available)).toBe(true);

    expect(await counts()).toEqual(before);
    expect(
      await getVariantPriceHistory(db, A, (await getProduct(db, A, latte.productId)).variants.find((v) => v.archivedAt === null)!.id),
    ).toEqual(variantHistory);
  });

  it('a non-boolean is a developer error, not a write', async () => {
    const latte = await sizedLatte();
    await expect(setProductAvailable(db, A, latte.productId, 'nej' as unknown as boolean)).rejects.toThrow(TypeError);
    expect((await getProduct(db, A, latte.productId)).available).toBe(true);
  });
});
