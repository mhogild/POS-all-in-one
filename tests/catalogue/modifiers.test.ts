/**
 * U-C3 · AC-4, AC-5 — modifier groups, options and product attachment (PLAN §2.4, §3 U-C3 "Tests").
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, Postgres 17 in CI.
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
  listModifierGroups,
  renameModifierOption,
  reorderModifierOptions,
  reorderProductModifierGroups,
  restoreModifierGroup,
  restoreModifierOption,
  updateModifierGroup,
  type GroupDetail,
} from '../../src/catalogue/modifiers';
import type { ModifierRule } from '../../src/catalogue/types';
import type { Db, DbDriver } from '../../src/db/port';
import { catalogueDb, closeAll, COMPANY_A } from './support/db';
import { archiveProductRow, attachedGroupIds, insertProduct, linkRows } from './support/c3-products';

const A = COMPANY_A.id;
let db: DbDriver;

beforeEach(async () => {
  db = await catalogueDb();
});
afterEach(closeAll);

async function refusedWith(promise: Promise<unknown>, code: CatalogueErrorCode): Promise<CatalogueError> {
  const error = await promise.then(
    () => { throw new Error(`expected ${code}, but it resolved`); },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(CatalogueError);
  const ce = error as CatalogueError;
  expect(ce.code).toBe(code);
  expect(ce.messageDa.trim().length).toBeGreaterThan(0);
  expect(ce.messageDa).not.toMatch(/SELECT|INSERT|UPDATE|catalogue_|\n\s+at /);
  return ce;
}

const opts = (...names: string[]) => names.map((name, i) => ({ name, deltaInclMinor: BigInt(i * 500) }));

async function milk(rule: ModifierRule = { min: 1, max: 1 }): Promise<GroupDetail> {
  return createModifierGroup(db, A, { name: 'Mælk', rule, options: [
    { name: 'Sødmælk', deltaInclMinor: 0n },
    { name: 'Havre', deltaInclMinor: 500n },
    { name: 'Soja', deltaInclMinor: 500n },
  ] });
}

async function groupById(id: string): Promise<GroupDetail> {
  const found = (await listModifierGroups(db, A, { includeArchived: true })).find((g) => g.id === id);
  if (found === undefined) throw new Error(`group ${id} not listed`);
  return found;
}

describe('AC-4 · rule matrix on create', () => {
  it.each<[string, ModifierRule, number]>([
    ['(0, null) unbounded', { min: 0, max: null }, 0],
    ['(1, 1) exactly one', { min: 1, max: 1 }, 1],
    ['(0, 3) up to three', { min: 0, max: 3 }, 0],
    ['(2, 2) with 2 options', { min: 2, max: 2 }, 2],
    ['(1, null) with 1 option', { min: 1, max: null }, 1],
  ])('accepts %s', async (_label, rule, optionCount) => {
    const names = ['Sødmælk', 'Havre', 'Soja'].slice(0, Math.max(optionCount, 0));
    const group = await createModifierGroup(db, A, { name: 'Mælk', rule, options: opts(...names) });
    expect(group.rule).toEqual(rule);
    expect(group.options).toHaveLength(names.length);
    expect((await groupById(group.id)).rule).toEqual(rule);
  });

  it('refuses min greater than the option count with RULE_EXCEEDS_OPTIONS', async () => {
    await refusedWith(createModifierGroup(db, A, { name: 'Mælk', rule: { min: 1, max: 1 } }), 'RULE_EXCEEDS_OPTIONS');
    await refusedWith(createModifierGroup(db, A, { name: 'Mælk', rule: { min: 2, max: 2 }, options: opts('Havre') }), 'RULE_EXCEEDS_OPTIONS');
    expect(await listModifierGroups(db, A, { includeArchived: true })).toEqual([]);
  });

  it.each<[string, unknown]>([
    ['max < max(min, 1): (0, 0)', { min: 0, max: 0 }],
    ['max < min: (2, 1)', { min: 2, max: 1 }],
    ['negative min', { min: -1, max: 1 }],
    ['fractional min', { min: 0.5, max: 1 }],
    ['fractional max', { min: 0, max: 1.5 }],
    ['string min', { min: '1', max: 1 }],
    ['missing max', { min: 0 }],
    ['min beyond int4', { min: 2 ** 31, max: null }],
    ['no rule', undefined],
  ])('refuses %s with INVALID_RULE', async (_label, rule) => {
    await refusedWith(
      createModifierGroup(db, A, { name: 'Mælk', rule: rule as ModifierRule, options: opts('a', 'b', 'c') }),
      'INVALID_RULE',
    );
  });

  it('refuses an empty or over-long group name with INVALID_NAME and NFC-normalises names', async () => {
    await refusedWith(createModifierGroup(db, A, { name: '   ', rule: { min: 0, max: null } }), 'INVALID_NAME');
    await refusedWith(createModifierGroup(db, A, { name: 'x'.repeat(81), rule: { min: 0, max: null } }), 'INVALID_NAME');
    const decomposed = 'Mæ'.normalize('NFD') + 'lk';
    const group = await createModifierGroup(db, A, { name: `  ${decomposed} `, rule: { min: 0, max: null }, options: [{ name: 'Söd', deltaInclMinor: 0n }] });
    expect(group.name).toBe('Mælk');
    expect((await groupById(group.id)).options[0]?.name).toBe('Söd');
  });
});

describe('AC-4 · rule on update', () => {
  it('re-checks min against the ACTIVE option count', async () => {
    const group = await milk({ min: 0, max: null });
    await updateModifierGroup(db, A, group.id, { rule: { min: 3, max: 3 } });
    expect((await groupById(group.id)).rule).toEqual({ min: 3, max: 3 });
    await updateModifierGroup(db, A, group.id, { rule: { min: 0, max: 3 } });
    await archiveModifierOption(db, A, group.options[2]!.id);
    await refusedWith(updateModifierGroup(db, A, group.id, { rule: { min: 3, max: null } }), 'RULE_EXCEEDS_OPTIONS');
    await refusedWith(updateModifierGroup(db, A, group.id, { rule: { min: 1, max: 0 } }), 'INVALID_RULE');
    expect((await groupById(group.id)).rule).toEqual({ min: 0, max: 3 });
  });

  it('renames in place', async () => {
    const group = await milk();
    await updateModifierGroup(db, A, group.id, { name: 'Mælketype' });
    expect((await groupById(group.id)).name).toBe('Mælketype');
  });
});

describe('AC-4 · archiving an option may not break min', () => {
  it('archives down to min, then refuses with ARCHIVE_BREAKS_MIN', async () => {
    const group = await milk({ min: 1, max: 1 });
    const [sod, havre, soja] = group.options;
    await archiveModifierOption(db, A, soja!.id);
    await archiveModifierOption(db, A, havre!.id);
    await refusedWith(archiveModifierOption(db, A, sod!.id), 'ARCHIVE_BREAKS_MIN');
    const after = await groupById(group.id);
    expect(after.options.filter((o) => o.archivedAt === null).map((o) => o.id)).toEqual([sod!.id]);
  });

  it('archiving an already archived option is a no-op, even at min', async () => {
    const group = await milk({ min: 2, max: null });
    await archiveModifierOption(db, A, group.options[0]!.id);
    await archiveModifierOption(db, A, group.options[0]!.id);
    await refusedWith(archiveModifierOption(db, A, group.options[1]!.id), 'ARCHIVE_BREAKS_MIN');
  });

  it('min 0 lets every option be archived', async () => {
    const group = await milk({ min: 0, max: null });
    for (const o of group.options) await archiveModifierOption(db, A, o.id);
    expect((await groupById(group.id)).options.every((o) => o.archivedAt !== null)).toBe(true);
  });

  it('concurrent archives cannot both pass the min check (group row lock)', async () => {
    // Bites on the Postgres leg (real concurrent transactions); PGlite serialises and must pass too.
    for (let round = 0; round < 3; round += 1) {
      const group = await createModifierGroup(db, A, { name: `Mælk ${round}`, rule: { min: 1, max: 1 }, options: opts('Sødmælk', 'Havre') });
      const results = await Promise.allSettled(group.options.map((o) => archiveModifierOption(db, A, o.id)));
      const refused = results.filter((r) => r.status === 'rejected');
      expect(refused).toHaveLength(1);
      expect(((refused[0] as PromiseRejectedResult).reason as CatalogueError).code).toBe('ARCHIVE_BREAKS_MIN');
      expect((await groupById(group.id)).options.filter((o) => o.archivedAt === null)).toHaveLength(1);
    }
  });

  it('restoring an option in an archived group is PARENT_ARCHIVED (restore the group first)', async () => {
    const group = await milk({ min: 0, max: null });
    const sod = group.options[0]!;
    await archiveModifierOption(db, A, sod.id);
    await archiveModifierGroup(db, A, group.id);
    await refusedWith(restoreModifierOption(db, A, sod.id), 'PARENT_ARCHIVED');
    expect((await groupById(group.id)).options.find((o) => o.id === sod.id)!.archivedAt).toBeInstanceOf(Date);
    await restoreModifierGroup(db, A, group.id);
    await restoreModifierOption(db, A, sod.id);
    expect((await groupById(group.id)).options.find((o) => o.id === sod.id)!.archivedAt).toBeNull();
  });

  it('restore brings an option back at the end of the active order, same artID', async () => {
    const group = await milk({ min: 0, max: null });
    const [sod, havre, soja] = group.options;
    await archiveModifierOption(db, A, sod!.id);
    await restoreModifierOption(db, A, sod!.id);
    const after = await groupById(group.id);
    expect(after.options.map((o) => o.id)).toEqual([havre!.id, soja!.id, sod!.id]);
    expect(after.options[2]).toMatchObject({ artId: sod!.artId, archivedAt: null });
    await restoreModifierOption(db, A, sod!.id); // idempotent
    expect((await groupById(group.id)).options.map((o) => o.id)).toEqual([havre!.id, soja!.id, sod!.id]);
  });
});

describe('AC-5 · options', () => {
  it('each option gets its own M-prefixed artID, unique', async () => {
    const group = await milk();
    for (const o of group.options) expect(o.artId).toMatch(/^M[0-9a-f]{32}$/);
    expect(new Set(group.options.map((o) => o.artId)).size).toBe(3);
    const added = await addModifierOption(db, A, group.id, { name: 'Mandel', deltaInclMinor: 600n });
    expect(added.artId).toMatch(/^M[0-9a-f]{32}$/);
    expect(group.options.map((o) => o.artId)).not.toContain(added.artId);
  });

  it('accepts a 0 delta, refuses a negative, a number and a too-large delta with INVALID_PRICE', async () => {
    const group = await createModifierGroup(db, A, { name: 'Ekstra', rule: { min: 0, max: null } });
    const zero = await addModifierOption(db, A, group.id, { name: 'Ingen', deltaInclMinor: 0n });
    expect(zero.deltaInclMinor).toBe(0n);
    await refusedWith(addModifierOption(db, A, group.id, { name: 'Rabat', deltaInclMinor: -1n }), 'INVALID_PRICE');
    await refusedWith(addModifierOption(db, A, group.id, { name: 'Float', deltaInclMinor: 5 as unknown as bigint }), 'INVALID_PRICE');
    await refusedWith(addModifierOption(db, A, group.id, { name: 'Stor', deltaInclMinor: 1_000_000_000n }), 'INVALID_PRICE');
    await refusedWith(
      createModifierGroup(db, A, { name: 'X', rule: { min: 0, max: null }, options: [{ name: 'Rabat', deltaInclMinor: -500n }] }),
      'INVALID_PRICE',
    );
    expect((await groupById(group.id)).options.map((o) => o.name)).toEqual(['Ingen']);
  });

  it('carries no VAT field (D-157)', async () => {
    const group = await milk();
    // U-C7 added shortLabel / available / isDefault (RECONCILE-PROTO §6.2); still no VAT field.
    expect(Object.keys(group.options[0]!).sort()).toEqual([
      'archivedAt', 'artId', 'available', 'deltaInclMinor', 'id', 'isDefault', 'name', 'shortLabel',
    ]);
    const columns = await db.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'catalogue_modifier_option'`,
    );
    expect(columns.map((c) => c.column_name)).not.toContain('vat_code');
  });

  it('adds options last, renames in place, and lists the delta as a bigint', async () => {
    const group = await milk({ min: 0, max: null });
    const mandel = await addModifierOption(db, A, group.id, { name: 'Mandel', deltaInclMinor: 600n });
    await renameModifierOption(db, A, mandel.id, ' Mandelmælk ');
    const after = await groupById(group.id);
    expect(after.options.map((o) => o.name)).toEqual(['Sødmælk', 'Havre', 'Soja', 'Mandelmælk']);
    expect(after.options[3]).toMatchObject({ artId: mandel.artId, deltaInclMinor: 600n });
    expect(typeof after.options[3]!.deltaInclMinor).toBe('bigint');
  });

  it('refuses a new option on an archived group with PARENT_ARCHIVED', async () => {
    const group = await milk({ min: 0, max: null });
    await archiveModifierGroup(db, A, group.id);
    await refusedWith(addModifierOption(db, A, group.id, { name: 'Mandel', deltaInclMinor: 0n }), 'PARENT_ARCHIVED');
  });
});

describe('AC-4 · group archive and listing', () => {
  it('archive hides from the default list, includeArchived shows it, restore brings it back', async () => {
    const g1 = await milk();
    const g2 = await createModifierGroup(db, A, { name: 'Sirup', rule: { min: 0, max: 2 }, options: opts('Vanilje', 'Karamel') });
    expect((await listModifierGroups(db, A)).map((g) => g.id)).toEqual([g1.id, g2.id]);
    await archiveModifierGroup(db, A, g1.id);
    await archiveModifierGroup(db, A, g1.id); // idempotent
    expect((await listModifierGroups(db, A)).map((g) => g.id)).toEqual([g2.id]);
    const all = await listModifierGroups(db, A, { includeArchived: true });
    expect(all.map((g) => g.id)).toEqual([g1.id, g2.id]);
    expect(all[0]!.archivedAt).toBeInstanceOf(Date);
    await restoreModifierGroup(db, A, g1.id);
    expect((await listModifierGroups(db, A)).map((g) => g.id)).toEqual([g1.id, g2.id]);
  });

  it('lists archived options after active ones', async () => {
    const group = await milk({ min: 0, max: null });
    await archiveModifierOption(db, A, group.options[0]!.id);
    const listed = await groupById(group.id);
    expect(listed.options.map((o) => o.name)).toEqual(['Havre', 'Soja', 'Sødmælk']);
    expect(listed.options[2]!.archivedAt).toBeInstanceOf(Date);
  });
});

describe('AC-4 · reorder options', () => {
  it('writes the given order dense 0..n-1', async () => {
    const group = await milk();
    const [a, b, c] = group.options.map((o) => o.id);
    await reorderModifierOptions(db, A, group.id, [c!, a!, b!]);
    expect((await groupById(group.id)).options.map((o) => o.id)).toEqual([c, a, b]);
    const orders = await db.query<{ sort_order: number }>(
      `SELECT sort_order FROM catalogue_modifier_option WHERE group_id = $1 ORDER BY sort_order`, [group.id]);
    expect(orders.map((r) => r.sort_order)).toEqual([0, 1, 2]);
  });

  it('refuses anything but exactly the active set with REORDER_MISMATCH, same message each time', async () => {
    const group = await milk({ min: 0, max: null });
    const other = await milk({ min: 0, max: null });
    const [a, b, c] = group.options.map((o) => o.id);
    await archiveModifierOption(db, A, c!);
    const messages = new Set<string>();
    for (const list of [
      [a!],                                         // missing
      [a!, b!, b!],                                 // duplicate
      [a!, b!, c!],                                 // archived
      [a!, b!, other.options[0]!.id],               // another group's option
      [a!, b!, '018f7b00-0000-7000-8000-000000000999'], // unknown
      [a!, 'not-a-uuid'],                           // malformed
    ]) {
      messages.add((await refusedWith(reorderModifierOptions(db, A, group.id, list), 'REORDER_MISMATCH')).messageDa);
    }
    expect(messages.size).toBe(1);
    expect((await groupById(group.id)).options.map((o) => o.id)).toEqual([a, b, c]);
  });
});

describe('AC-4 · attachment', () => {
  it('one group attaches to two products', async () => {
    const group = await milk();
    const latte = await insertProduct(db, A, 'Latte');
    const cappuccino = await insertProduct(db, A, 'Cappuccino');
    await attachModifierGroup(db, A, latte, group.id);
    await attachModifierGroup(db, A, cappuccino, group.id);
    expect(await attachedGroupIds(db, A, latte)).toEqual([group.id]);
    expect(await attachedGroupIds(db, A, cappuccino)).toEqual([group.id]);
  });

  it('appends each attachment last', async () => {
    const product = await insertProduct(db, A, 'Latte');
    const g1 = await milk();
    const g2 = await createModifierGroup(db, A, { name: 'Sirup', rule: { min: 0, max: null } });
    const g3 = await createModifierGroup(db, A, { name: 'Shot', rule: { min: 0, max: 2 } });
    for (const g of [g2, g1, g3]) await attachModifierGroup(db, A, product, g.id);
    expect(await attachedGroupIds(db, A, product)).toEqual([g2.id, g1.id, g3.id]);
  });

  it('double attach is ALREADY_ATTACHED', async () => {
    const group = await milk();
    const product = await insertProduct(db, A, 'Latte');
    await attachModifierGroup(db, A, product, group.id);
    await refusedWith(attachModifierGroup(db, A, product, group.id), 'ALREADY_ATTACHED');
  });

  it('detach archives the link row (no row removed); re-attach restores it at the end', async () => {
    const product = await insertProduct(db, A, 'Latte');
    const g1 = await milk();
    const g2 = await createModifierGroup(db, A, { name: 'Sirup', rule: { min: 0, max: null } });
    const g3 = await createModifierGroup(db, A, { name: 'Shot', rule: { min: 0, max: 2 } });
    for (const g of [g1, g2, g3]) await attachModifierGroup(db, A, product, g.id);

    await detachModifierGroup(db, A, product, g1.id);
    const rows = await linkRows(db, A, product);
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.group_id === g1.id)!.archived_at).toBeInstanceOf(Date);
    expect(await attachedGroupIds(db, A, product)).toEqual([g2.id, g3.id]);

    await attachModifierGroup(db, A, product, g1.id);
    expect(await linkRows(db, A, product)).toHaveLength(3);
    expect(await attachedGroupIds(db, A, product)).toEqual([g2.id, g3.id, g1.id]);
  });

  it('detaching a group that is not attached (or already detached) is NOT_FOUND', async () => {
    const group = await milk();
    const product = await insertProduct(db, A, 'Latte');
    await refusedWith(detachModifierGroup(db, A, product, group.id), 'NOT_FOUND');
    await attachModifierGroup(db, A, product, group.id);
    await detachModifierGroup(db, A, product, group.id);
    await refusedWith(detachModifierGroup(db, A, product, group.id), 'NOT_FOUND');
  });

  it('detach is allowed on an archived group and on an archived product (cleanup must not trap the owner)', async () => {
    const group = await milk();
    const p1 = await insertProduct(db, A, 'Latte');
    const p2 = await insertProduct(db, A, 'Cappuccino');
    await attachModifierGroup(db, A, p1, group.id);
    await attachModifierGroup(db, A, p2, group.id);
    await archiveModifierGroup(db, A, group.id);
    await detachModifierGroup(db, A, p1, group.id);
    expect(await attachedGroupIds(db, A, p1)).toEqual([]);
    await restoreModifierGroup(db, A, group.id);
    await archiveProductRow(db, A, p2);
    await detachModifierGroup(db, A, p2, group.id);
    expect(await attachedGroupIds(db, A, p2)).toEqual([]);
  });

  it('refuses attaching an archived group or to an archived product with PARENT_ARCHIVED', async () => {
    const group = await milk();
    const product = await insertProduct(db, A, 'Latte');
    await archiveModifierGroup(db, A, group.id);
    await refusedWith(attachModifierGroup(db, A, product, group.id), 'PARENT_ARCHIVED');
    await restoreModifierGroup(db, A, group.id);
    await archiveProductRow(db, A, product);
    await refusedWith(attachModifierGroup(db, A, product, group.id), 'PARENT_ARCHIVED');
    expect(await linkRows(db, A, product)).toEqual([]);
  });

  it('unknown product or group is NOT_FOUND', async () => {
    const group = await milk();
    const product = await insertProduct(db, A, 'Latte');
    const ghost = '018f7b00-0000-7000-8000-000000000999';
    await refusedWith(attachModifierGroup(db, A, ghost, group.id), 'NOT_FOUND');
    await refusedWith(attachModifierGroup(db, A, product, ghost), 'NOT_FOUND');
    await refusedWith(attachModifierGroup(db, A, 'not-a-uuid', group.id), 'NOT_FOUND');
  });
});

describe('AC-4 · attach checks the group inside the transaction, under a lock', () => {
  /** A Db that records every statement, including those issued inside transactions. */
  function recording(inner: Db, log: string[]): Db {
    return {
      query: <T>(sql: string, params?: unknown[]) => { log.push(sql.replace(/\s+/g, ' ').trim()); return inner.query<T>(sql, params); },
      transaction: <T>(fn: (tx: Db) => Promise<T>) => inner.transaction((tx) => fn(recording(tx, log))),
    };
  }

  it('locks product FOR UPDATE, then group FOR SHARE, before the link is written', async () => {
    const group = await milk();
    const product = await insertProduct(db, A, 'Latte');
    const log: string[] = [];
    await attachModifierGroup(recording(db, log), A, product, group.id);
    const productLock = log.findIndex((s) => /FROM catalogue_product WHERE .* FOR UPDATE$/.test(s));
    const groupLock = log.findIndex((s) => /FROM catalogue_modifier_group WHERE .* FOR SHARE$/.test(s));
    const write = log.findIndex((s) => /^INSERT INTO catalogue_product_modifier_group/.test(s));
    expect(productLock).toBeGreaterThanOrEqual(0);
    expect(groupLock).toBeGreaterThan(productLock);
    expect(write).toBeGreaterThan(groupLock);
  });

  it('archive-vs-attach race: attach either commits before the archive or is refused, never in between', async () => {
    // Checks only that each outcome is an allowed one: the archive succeeds, and attach either
    // succeeds with an active link or is refused PARENT_ARCHIVED with no link row. An attach that
    // commits first legitimately leaves an active link to a group archived after it (archiving a
    // group leaves its links; the till view hides archived groups). This test cannot tell a locked
    // implementation from an unlocked one, on either leg; the lock itself is proven by the
    // statement-order test above (product FOR UPDATE -> group FOR SHARE -> link INSERT).
    for (let round = 0; round < 5; round += 1) {
      const group = await milk();
      const product = await insertProduct(db, A, `Latte ${round}`);
      const [archive, attach] = await Promise.allSettled([
        archiveModifierGroup(db, A, group.id),
        attachModifierGroup(db, A, product, group.id),
      ]);
      expect(archive.status).toBe('fulfilled');
      expect((await groupById(group.id)).archivedAt).toBeInstanceOf(Date);
      if (attach.status === 'rejected') {
        expect((attach.reason as CatalogueError).code).toBe('PARENT_ARCHIVED');
        expect(await linkRows(db, A, product)).toEqual([]);
      } else {
        expect(await attachedGroupIds(db, A, product)).toEqual([group.id]);
      }
    }
  });
});

describe('ids are canonicalised to lowercase', () => {
  it('accepts upper-case target ids and reorder ids', async () => {
    const group = await milk({ min: 0, max: null });
    const product = await insertProduct(db, A, 'Latte');
    const up = (id: string) => id.toUpperCase();
    await attachModifierGroup(db, A, up(product), up(group.id));
    expect(await attachedGroupIds(db, A, product)).toEqual([group.id]);
    await refusedWith(attachModifierGroup(db, A, product, up(group.id)), 'ALREADY_ATTACHED');
    await reorderProductModifierGroups(db, A, up(product), [up(group.id)]);
    const [a, b, c] = group.options.map((o) => o.id);
    await reorderModifierOptions(db, A, up(group.id), [up(c!), a!, up(b!)]);
    expect((await groupById(group.id)).options.map((o) => o.id)).toEqual([c, a, b]);
    await refusedWith(reorderModifierOptions(db, A, group.id, [c!, up(c!), a!]), 'REORDER_MISMATCH'); // same id twice
    await archiveModifierOption(db, A, up(a!));
    await restoreModifierOption(db, A, up(a!));
    await detachModifierGroup(db, A, up(product), up(group.id));
    expect(await attachedGroupIds(db, A, product)).toEqual([]);
  });
});

describe('AC-4 · reorder a product’s groups', () => {
  it('writes the given order dense 0..n-1', async () => {
    const product = await insertProduct(db, A, 'Latte');
    const groups = [await milk(), await createModifierGroup(db, A, { name: 'Sirup', rule: { min: 0, max: null } })];
    for (const g of groups) await attachModifierGroup(db, A, product, g.id);
    await reorderProductModifierGroups(db, A, product, [groups[1]!.id, groups[0]!.id]);
    const rows = await linkRows(db, A, product);
    expect(rows.map((r) => [r.group_id, r.sort_order])).toEqual([[groups[1]!.id, 0], [groups[0]!.id, 1]]);
  });

  it('refuses a detached, archived-group, unattached or malformed id with REORDER_MISMATCH', async () => {
    const product = await insertProduct(db, A, 'Latte');
    const g1 = await milk();
    const g2 = await createModifierGroup(db, A, { name: 'Sirup', rule: { min: 0, max: null } });
    const g3 = await createModifierGroup(db, A, { name: 'Shot', rule: { min: 0, max: 2 } });
    const unattached = await createModifierGroup(db, A, { name: 'Is', rule: { min: 0, max: 1 } });
    for (const g of [g1, g2, g3]) await attachModifierGroup(db, A, product, g.id);
    await detachModifierGroup(db, A, product, g2.id);
    await archiveModifierGroup(db, A, g3.id);
    // The active set is now [g1] only.
    await reorderProductModifierGroups(db, A, product, [g1.id]);
    for (const list of [[g1.id, g2.id], [g1.id, g3.id], [g1.id, unattached.id], [], [g1.id, g1.id], ['x']]) {
      await refusedWith(reorderProductModifierGroups(db, A, product, list), 'REORDER_MISMATCH');
    }
  });
});
