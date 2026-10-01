/**
 * U-C3 · AC-8 (options) — option delta history is append-only, APPLICATION-LAYER ONLY.
 *
 * Every change appends one row holding the NEW amount; row 1 is the creation delta; an unchanged
 * delta appends nothing; the current delta is the highest-`seq` row; history survives archiving.
 * Nothing in the database stops a raw driver rewriting these rows — these tests prove the service's
 * behaviour, not a DB guarantee.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CatalogueError } from '../../src/catalogue/errors';
import {
  addModifierOption,
  archiveModifierGroup,
  archiveModifierOption,
  createModifierGroup,
  getOptionPriceHistory,
  listModifierGroups,
  setOptionDelta,
} from '../../src/catalogue/modifiers';
import type { DbDriver } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A } from './support/db';

const A = COMPANY_A.id;
let db: DbDriver;

beforeEach(async () => {
  db = await catalogueDb();
});
afterEach(closeAll);

async function havre(): Promise<string> {
  const group = await createModifierGroup(db, A, { name: 'Mælk', rule: { min: 0, max: null } });
  return (await addModifierOption(db, A, group.id, { name: 'Havre', deltaInclMinor: 500n })).id;
}

async function currentListed(optionId: string): Promise<bigint> {
  for (const g of await listModifierGroups(db, A, { includeArchived: true })) {
    const o = g.options.find((x) => x.id === optionId);
    if (o !== undefined) return o.deltaInclMinor;
  }
  throw new Error('option not listed');
}

describe('AC-8 · option delta history', () => {
  it('row 1 is the creation delta', async () => {
    const id = await havre();
    const history = await getOptionPriceHistory(db, A, id);
    expect(history).toHaveLength(1);
    expect(history[0]!.amountInclMinor).toBe(500n);
    expect(typeof history[0]!.seq).toBe('bigint');
    expect(history[0]!.recordedAt).toBeInstanceOf(Date);
  });

  it('groups created with options also write row 1 per option', async () => {
    const group = await createModifierGroup(db, A, {
      name: 'Mælk', rule: { min: 1, max: 1 },
      options: [{ name: 'Sødmælk', deltaInclMinor: 0n }, { name: 'Soja', deltaInclMinor: 500n }],
    });
    for (const [i, o] of group.options.entries()) {
      expect((await getOptionPriceHistory(db, A, o.id)).map((r) => r.amountInclMinor)).toEqual([[0n], [500n]][i]);
    }
  });

  it('each change appends one row with the NEW amount, in seq order; the latest is current', async () => {
    const id = await havre();
    expect(await setOptionDelta(db, A, id, 600n)).toEqual({ changed: true });
    expect(await setOptionDelta(db, A, id, 0n)).toEqual({ changed: true });
    expect(await setOptionDelta(db, A, id, 550n)).toEqual({ changed: true });
    const history = await getOptionPriceHistory(db, A, id);
    expect(history.map((r) => r.amountInclMinor)).toEqual([500n, 600n, 0n, 550n]);
    const seqs = history.map((r) => r.seq);
    expect([...seqs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))).toEqual(seqs);
    expect(new Set(seqs).size).toBe(seqs.length);
    expect(await currentListed(id)).toBe(550n);
  });

  it('an unchanged delta appends nothing', async () => {
    const id = await havre();
    expect(await setOptionDelta(db, A, id, 500n)).toEqual({ changed: false });
    expect(await getOptionPriceHistory(db, A, id)).toHaveLength(1);
  });

  it('a negative delta is INVALID_PRICE and appends nothing', async () => {
    const id = await havre();
    await expect(setOptionDelta(db, A, id, -1n)).rejects.toMatchObject({ code: 'INVALID_PRICE' });
    await expect(setOptionDelta(db, A, id, -1n)).rejects.toBeInstanceOf(CatalogueError);
    expect(await getOptionPriceHistory(db, A, id)).toHaveLength(1);
  });

  it('history survives archiving the option and its group, and an archived option can be repriced', async () => {
    const group = await createModifierGroup(db, A, { name: 'Sirup', rule: { min: 0, max: null } });
    const id = (await addModifierOption(db, A, group.id, { name: 'Vanilje', deltaInclMinor: 300n })).id;
    await setOptionDelta(db, A, id, 400n);
    await archiveModifierOption(db, A, id);
    await archiveModifierGroup(db, A, group.id);
    expect((await getOptionPriceHistory(db, A, id)).map((r) => r.amountInclMinor)).toEqual([300n, 400n]);
    await setOptionDelta(db, A, id, 450n);
    expect((await getOptionPriceHistory(db, A, id)).map((r) => r.amountInclMinor)).toEqual([300n, 400n, 450n]);
  });

  it('concurrent changes serialise: every one lands, seq order matches the final current delta', async () => {
    const id = await havre();
    const amounts = [600n, 700n, 800n, 900n];
    await Promise.all(amounts.map((a) => setOptionDelta(db, A, id, a)));
    const history = await getOptionPriceHistory(db, A, id);
    expect(history).toHaveLength(1 + amounts.length);
    expect(new Set(history.slice(1).map((r) => r.amountInclMinor))).toEqual(new Set(amounts));
    expect(await currentListed(id)).toBe(history[history.length - 1]!.amountInclMinor);
  });

  it('service code never rewrites history rows (only INSERT touches catalogue_option_price)', async () => {
    const { readFile } = await import('node:fs/promises');
    const source = await readFile(new URL('../../src/catalogue/modifiers.ts', import.meta.url), 'utf8');
    const statements = source.match(/\b(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+catalogue_option_price\b/gi) ?? [];
    expect(statements.length).toBeGreaterThan(0);
    for (const s of statements) expect(s).toMatch(/^INSERT\s+INTO/i);
  });
});
