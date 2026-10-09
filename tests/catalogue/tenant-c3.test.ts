/**
 * U-C3 · AC-11 — every C3 function is tenant-scoped.
 *
 * Company A calls every exported C3 mutation and read with company B's target ids → `NOT_FOUND`, and
 * B's rows are unchanged afterwards. Every reorder list containing a B id → `REORDER_MISMATCH`, the
 * same code and message as an unknown id (D-167: no existence leak). The DB refuses a cross-tenant
 * link by its composite FK even when the service is bypassed (schema.test.ts proves the FK itself).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CatalogueError, type CatalogueErrorCode } from '../../src/catalogue/errors';
import {
  addModifierOption,
  archiveModifierGroup,
  archiveModifierOption,
  attachModifierGroup,
  createModifierGroup,
  detachModifierGroup,
  getOptionPriceHistory,
  listModifierGroups,
  renameModifierOption,
  reorderModifierOptions,
  reorderProductModifierGroups,
  restoreModifierGroup,
  restoreModifierOption,
  setDefaultModifierOption,
  setOptionAvailable,
  setOptionDelta,
  setOptionShortLabel,
  updateModifierGroup,
  type GroupDetail,
} from '../../src/catalogue/modifiers';
import type { DbDriver } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A, COMPANY_B } from './support/db';
import { insertProduct, linkRows } from './support/c3-products';

const A = COMPANY_A.id;
const B = COMPANY_B.id;
const UNKNOWN = '018f7b00-0000-7000-8000-000000000999';

let db: DbDriver;
let aGroup: GroupDetail;
let aProduct: string;
let bGroup: GroupDetail;
let bProduct: string;

beforeEach(async () => {
  db = await catalogueDb();
  const options = [{ name: 'Sødmælk', deltaInclMinor: 0n }, { name: 'Havre', deltaInclMinor: 500n }];
  aGroup = await createModifierGroup(db, A, { name: 'Mælk', rule: { min: 0, max: null }, options });
  bGroup = await createModifierGroup(db, B, { name: 'Mælk B', rule: { min: 1, max: 1 }, options });
  aProduct = await insertProduct(db, A, 'Latte');
  bProduct = await insertProduct(db, B, 'Latte B');
  await attachModifierGroup(db, A, aProduct, aGroup.id);
  await attachModifierGroup(db, B, bProduct, bGroup.id);
});
afterEach(closeAll);

async function code(promise: Promise<unknown>): Promise<{ code: CatalogueErrorCode; messageDa: string }> {
  const error = await promise.then(() => undefined, (e: unknown) => e);
  if (!(error instanceof CatalogueError)) throw new Error(`expected a CatalogueError, got ${String(error)}`);
  return { code: error.code, messageDa: error.messageDa };
}

/** B's whole modifier state, to prove nothing A did changed it. */
async function snapshotB(): Promise<string> {
  const groups = await listModifierGroups(db, B, { includeArchived: true });
  const history = await Promise.all(bGroup.options.map((o) => getOptionPriceHistory(db, B, o.id)));
  const links = await linkRows(db, B, bProduct);
  return JSON.stringify({ groups, history, links }, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));
}

describe('AC-11 · C3 target ids from another company are NOT_FOUND', () => {
  it('every mutation and read, with B ids, fails NOT_FOUND and leaves B unchanged', async () => {
    const before = await snapshotB();
    const bOption = bGroup.options[0]!.id;
    const calls: [string, () => Promise<unknown>][] = [
      ['updateModifierGroup', () => updateModifierGroup(db, A, bGroup.id, { name: 'Hacked' })],
      ['updateModifierGroup rule', () => updateModifierGroup(db, A, bGroup.id, { rule: { min: 0, max: null } })],
      ['archiveModifierGroup', () => archiveModifierGroup(db, A, bGroup.id)],
      ['restoreModifierGroup', () => restoreModifierGroup(db, A, bGroup.id)],
      ['addModifierOption', () => addModifierOption(db, A, bGroup.id, { name: 'Ekstra', deltaInclMinor: 0n })],
      ['renameModifierOption', () => renameModifierOption(db, A, bOption, 'Hacked')],
      ['setOptionDelta', () => setOptionDelta(db, A, bOption, 999n)],
      ['reorderModifierOptions (target)', () => reorderModifierOptions(db, A, bGroup.id, bGroup.options.map((o) => o.id))],
      ['archiveModifierOption', () => archiveModifierOption(db, A, bOption)],
      ['restoreModifierOption', () => restoreModifierOption(db, A, bOption)],
      ['getOptionPriceHistory', () => getOptionPriceHistory(db, A, bOption)],
      ['attach B group to A product', () => attachModifierGroup(db, A, aProduct, bGroup.id)],
      ['attach A group to B product', () => attachModifierGroup(db, A, bProduct, aGroup.id)],
      ['detach from B product', () => detachModifierGroup(db, A, bProduct, bGroup.id)],
      ['detach B group from A product', () => detachModifierGroup(db, A, aProduct, bGroup.id)],
      ['reorderProductModifierGroups (target)', () => reorderProductModifierGroups(db, A, bProduct, [bGroup.id])],
      // U-C7 presentation setters (RECONCILE-PROTO §6.3).
      ['setOptionShortLabel', () => setOptionShortLabel(db, A, bOption, 'X')],
      ['setOptionAvailable', () => setOptionAvailable(db, A, bOption, false)],
      ['setDefaultModifierOption (B group)', () => setDefaultModifierOption(db, A, bGroup.id, bGroup.options[1]!.id)],
      ['setDefaultModifierOption (B group, clear)', () => setDefaultModifierOption(db, A, bGroup.id, null)],
      ['setDefaultModifierOption (A group, B option)', () => setDefaultModifierOption(db, A, aGroup.id, bOption)],
    ];
    for (const [label, call] of calls) {
      const foreign = await code(call());
      expect(foreign.code, label).toBe('NOT_FOUND');
    }
    expect(await snapshotB()).toBe(before);
    expect(await linkRows(db, A, aProduct)).toHaveLength(1);
  });

  it('a foreign id and an unknown id get the same code and message', async () => {
    const pairs: [() => Promise<unknown>, () => Promise<unknown>][] = [
      [() => archiveModifierGroup(db, A, bGroup.id), () => archiveModifierGroup(db, A, UNKNOWN)],
      [() => setOptionDelta(db, A, bGroup.options[0]!.id, 1n), () => setOptionDelta(db, A, UNKNOWN, 1n)],
      [() => attachModifierGroup(db, A, aProduct, bGroup.id), () => attachModifierGroup(db, A, aProduct, UNKNOWN)],
      [() => attachModifierGroup(db, A, bProduct, aGroup.id), () => attachModifierGroup(db, A, UNKNOWN, aGroup.id)],
    ];
    for (const [foreign, unknown] of pairs) {
      expect(await code(foreign())).toEqual(await code(unknown()));
    }
  });

  it("A's list never shows B's groups", async () => {
    expect((await listModifierGroups(db, A, { includeArchived: true })).map((g) => g.id)).toEqual([aGroup.id]);
  });
});

describe('AC-11 · a B id inside a reorder list is REORDER_MISMATCH, like an unknown id', () => {
  it('options', async () => {
    const own = aGroup.options.map((o) => o.id);
    const foreign = await code(reorderModifierOptions(db, A, aGroup.id, [own[0]!, bGroup.options[0]!.id]));
    const unknown = await code(reorderModifierOptions(db, A, aGroup.id, [own[0]!, UNKNOWN]));
    expect(foreign.code).toBe('REORDER_MISMATCH');
    expect(foreign).toEqual(unknown);
    expect((await listModifierGroups(db, A))[0]!.options.map((o) => o.id)).toEqual(own);
  });

  it('product groups', async () => {
    const foreign = await code(reorderProductModifierGroups(db, A, aProduct, [aGroup.id, bGroup.id]));
    const unknown = await code(reorderProductModifierGroups(db, A, aProduct, [aGroup.id, UNKNOWN]));
    expect(foreign.code).toBe('REORDER_MISMATCH');
    expect(foreign).toEqual(unknown);
  });
});

describe('AC-11 · the DB refuses a cross-tenant link even when the service is bypassed', () => {
  it('direct INSERT of B group onto A product fails on the composite FK', async () => {
    await expect(
      db.query(
        `INSERT INTO catalogue_product_modifier_group (company_id, product_id, group_id, sort_order) VALUES ($1, $2, $3, 1)`,
        [A, aProduct, bGroup.id],
      ),
    ).rejects.toThrow(/foreign key/i);
  });
});

describe('DC-17 · createModifierGroup checks the company exists (NOT_FOUND, never a raw DB error)', () => {
  async function groupCount(): Promise<number> {
    const [row] = await db.query<{ n: number }>('SELECT count(*)::integer AS n FROM catalogue_modifier_group');
    return row?.n ?? -1;
  }

  for (const [label, companyId] of [['an unknown', UNKNOWN], ['a malformed', 'not-a-uuid']] as const) {
    it(`${label} company id is NOT_FOUND and writes nothing`, async () => {
      const before = await groupCount();
      const input = { name: 'Mælk', rule: { min: 1, max: 1 }, options: [{ name: 'Havre', deltaInclMinor: 500n }] };
      expect(await code(createModifierGroup(db, companyId, input))).toEqual({ code: 'NOT_FOUND', messageDa: 'Firmaet findes ikke.' });
      expect(await groupCount()).toBe(before);
    });
  }
});

describe("F-4 · a malformed company id is NOT_FOUND (or []) before the DB, never a raw uuid cast error", () => {
  const BAD = 'not-a-uuid';

  it('listModifierGroups with a malformed or unknown company is []', async () => {
    expect(await listModifierGroups(db, BAD)).toEqual([]);
    expect(await listModifierGroups(db, BAD, { includeArchived: true })).toEqual([]);
    expect(await listModifierGroups(db, UNKNOWN)).toEqual([]);
  });

  it("every C3 function given A's real ids and a malformed company is NOT_FOUND, and A is unchanged", async () => {
    const before = JSON.stringify(await listModifierGroups(db, A, { includeArchived: true }), (_k, v: unknown) =>
      typeof v === 'bigint' ? `${v}n` : v,
    );
    const g = aGroup.id;
    const o = aGroup.options[0]!.id;
    const calls: readonly (readonly [string, () => Promise<unknown>])[] = [
      ['updateModifierGroup', () => updateModifierGroup(db, BAD, g, { name: 'X' })],
      ['archiveModifierGroup', () => archiveModifierGroup(db, BAD, g)],
      ['restoreModifierGroup', () => restoreModifierGroup(db, BAD, g)],
      ['addModifierOption', () => addModifierOption(db, BAD, g, { name: 'Soja', deltaInclMinor: 500n })],
      ['renameModifierOption', () => renameModifierOption(db, BAD, o, 'X')],
      ['setOptionDelta', () => setOptionDelta(db, BAD, o, 100n)],
      ['reorderModifierOptions', () => reorderModifierOptions(db, BAD, g, aGroup.options.map((x) => x.id))],
      ['archiveModifierOption', () => archiveModifierOption(db, BAD, o)],
      ['restoreModifierOption', () => restoreModifierOption(db, BAD, o)],
      ['getOptionPriceHistory', () => getOptionPriceHistory(db, BAD, o)],
      ['attachModifierGroup', () => attachModifierGroup(db, BAD, aProduct, g)],
      ['detachModifierGroup', () => detachModifierGroup(db, BAD, aProduct, g)],
      ['reorderProductModifierGroups', () => reorderProductModifierGroups(db, BAD, aProduct, [g])],
      ['setOptionShortLabel', () => setOptionShortLabel(db, BAD, o, 'X')],
      ['setOptionAvailable', () => setOptionAvailable(db, BAD, o, false)],
      ['setDefaultModifierOption', () => setDefaultModifierOption(db, BAD, g, o)],
    ];
    for (const [name, call] of calls) {
      expect((await code(call())).code, name).toBe('NOT_FOUND');
    }
    const after = JSON.stringify(await listModifierGroups(db, A, { includeArchived: true }), (_k, v: unknown) =>
      typeof v === 'bigint' ? `${v}n` : v,
    );
    expect(after).toBe(before);
  });
});
