/**
 * AC-16.16 — production reads the catalogue's articles (item 16 A-U-1, PLAN §6.2.4; J-28, J-29 / D-309).
 *
 * Its own file, not a describe in `production-master-data.test.ts`: it needs its OWN signed journal,
 * and `migratedDb()` resets the one shared Postgres database, so a second journal in that file would
 * wipe the first on the PG leg.
 *
 * Data (all TEST-ONLY, created through the catalogue's PUBLIC services — no INSERT into a catalogue
 * table): `buildSignedJournal`'s `catalogue` hook creates a category, two products (coffee, bun), a
 * modifier group with one option and an UNSOLD product, so the journal's coffee/bun lines carry real
 * `V…` ids. Then this file sells one more transaction holding a coffee line, an OPTION line (`M…`) and
 * a `GHOST` line (in no catalogue), adds an axis to the coffee product (its sold base variant becomes
 * SUPERSEDED) and archives the bun variant AFTER its sale. The journal's partial refund carries the
 * bun's `art_id` on a CORRECTION line. Company B, in the same DB, gets its own article.
 *
 * Expected: among the gaps of the production composition, exactly ONE `CAT` (`artID GHOST`, owner
 * `catalogue`); `master.articles` holds exactly `listArticles(db, company)`; company B's article is absent.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addAxis,
  archiveVariant,
  createCategory,
  createModifierGroup,
  createProduct,
  listArticles,
  type ArticleRow,
} from '../../src/catalogue';
import { asPaymentType, type MinorUnits } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { PENDING_ADVISOR_MAPPING } from '../../src/export/mapping-defaults';
import { productionMasterData } from '../../src/export/production-master-data';
import type { SaftGap, SaftMasterData, SaftSoftwareIdentity } from '../../src/export/types';
import { exportSaft } from '../../src/export/write';
import { sell } from '../core/correction-fixture';
import { aSale, closeAll, eventId, ID, LEG, STANDARD_RATE } from '../core/finalise-fixture';
import { ownerFor } from '../support/db-handles';
import { buildSignedJournal, REQUEST, type SignedJournal } from './fixtures/TEST-ONLY-signed-journal';

const SOFTWARE: SaftSoftwareIdentity = { softwareDesc: 'POS-all-in-one', softwareVersion: '0.0.0' };
const COMPANY_B = '018f7b00-0007-7000-8000-0000000000b1';

interface Seeded {
  coffeeProductId: string;
  coffee: string;
  bunVariantId: string;
  bun: string;
  option: string;
  unsold: string;
}
const seeded: Partial<Seeded> = {};
const got = <K extends keyof Seeded>(k: K): Seeded[K] => {
  const v = seeded[k];
  if (v === undefined) throw new Error(`not seeded: ${k}`);
  return v;
};

async function seedCatalogue(db: DbDriver): Promise<{ coffee: string; bun: string }> {
  const category = await createCategory(db, ID.company, { name: 'TEST-ONLY Drikke' });
  const coffee = await createProduct(db, ID.company, {
    categoryId: category.id,
    name: 'TEST-ONLY Kaffe',
    priceInclMinor: 12_500n as MinorUnits,
  });
  const bun = await createProduct(db, ID.company, {
    categoryId: category.id,
    name: 'TEST-ONLY Kanelsnegl',
    priceInclMinor: 7_500n as MinorUnits,
  });
  const group = await createModifierGroup(db, ID.company, {
    name: 'TEST-ONLY Mælk',
    rule: { min: 0, max: 1 },
    options: [{ name: 'TEST-ONLY Havre', deltaInclMinor: 500n as MinorUnits }],
  });
  const unsold = await createProduct(db, ID.company, {
    categoryId: category.id,
    name: 'TEST-ONLY Usolgt',
    priceInclMinor: 1_000n as MinorUnits,
  });
  Object.assign(seeded, {
    coffeeProductId: coffee.productId,
    coffee: coffee.artId,
    bunVariantId: bun.variantId,
    bun: bun.artId,
    option: group.options[0]!.artId,
    unsold: unsold.artId,
  });
  return { coffee: coffee.artId, bun: bun.artId };
}

let journal: SignedJournal;
let master: SaftMasterData;
let catalogueA: ArticleRow[];
let companyBArtId: string;
let gaps: readonly SaftGap[];

beforeAll(async () => {
  journal = await buildSignedJournal({ paymentPredefined: false, catalogue: seedCatalogue });
  const db = journal.db;

  // One more sale on register A: a variant line, an option line right after it, and a GHOST line.
  await sell(
    db,
    aSale({
      eventId: eventId('d1'),
      occurredAt: new Date('2026-06-01T11:30:00.000Z'),
      lines: [
        { nr: '1', lineId: 'L1', lineType: 'article', description: 'TEST-ONLY Kaffe', lineAmntInMinor: 12_500n as MinorUnits, lineAmntExMinor: 10_000n as MinorUnits, qnt: '1.000000', artId: got('coffee'), taxRule: STANDARD_RATE },
        { nr: '2', lineId: 'L2', lineType: 'article', description: 'TEST-ONLY Havre', lineAmntInMinor: 500n as MinorUnits, lineAmntExMinor: 400n as MinorUnits, qnt: '1.000000', artId: got('option'), taxRule: STANDARD_RATE },
        { nr: '3', lineId: 'L3', lineType: 'article', description: 'TEST-ONLY spøgelse', lineAmntInMinor: 7_500n as MinorUnits, lineAmntExMinor: 6_000n as MinorUnits, qnt: '1.000000', artId: 'GHOST', taxRule: STANDARD_RATE },
      ],
      transAmntInMinor: 20_500n as MinorUnits,
      transAmntExMinor: 16_400n as MinorUnits,
      payments: [
        { nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: null, amountMinor: 20_500n as MinorUnits, empId: '1002', label: 'Kontant' },
      ],
    }),
  );

  // After the sales: the coffee's sold base variant is superseded, and the bun variant is archived.
  await addAxis(db, ID.company, got('coffeeProductId'), { name: 'TEST-ONLY Størrelse', values: ['TEST-ONLY Lille', 'TEST-ONLY Stor'] });
  await archiveVariant(db, ID.company, got('bunVariantId'));

  // Company B, same DB, with one article of its own.
  await ownerFor(db).query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [COMPANY_B, '87650001', 'TEST-ONLY Anden ApS']);
  const categoryB = await createCategory(db, COMPANY_B, { name: 'TEST-ONLY B-Drikke' });
  companyBArtId = (await createProduct(db, COMPANY_B, { categoryId: categoryB.id, name: 'TEST-ONLY B-Kaffe', priceInclMinor: 3_000n as MinorUnits })).artId;

  catalogueA = await listArticles(db, ID.company);
  master = await productionMasterData(db, REQUEST, SOFTWARE);
  const result = await exportSaft(db, REQUEST, master, PENDING_ADVISOR_MAPPING);
  if (result.kind !== 'gaps') throw new Error('expected gaps (no supplier name is given)');
  gaps = result.gaps;
  for (const g of gaps) console.log(`[A-U-1 ${LEG}]   ${g.code} ${g.element} ${g.subject} (${g.owner})`);
}, 180_000);

afterAll(async () => {
  await closeAll();
});

describe(`AC-16.16 — the scenario is what it claims to be [${LEG}]`, () => {
  it('the journal lines carry the catalogue ids: variant, option, GHOST, and the correction inherits the bun', async () => {
    const lineArtIds = await journal.db.query<{ art_id: string }>('SELECT DISTINCT art_id FROM transaction_line ORDER BY art_id');
    expect(lineArtIds.map((r) => r.art_id).sort()).toEqual([got('bun'), got('coffee'), got('option'), 'GHOST'].sort());
    const correctionLines = await journal.db.query<{ art_id: string }>(
      'SELECT art_id FROM transaction_line WHERE transaction_id = $1',
      [journal.correction.transactionId],
    );
    expect(correctionLines.map((r) => r.art_id)).toEqual([got('bun')]);
  });

  it('the sold coffee base variant is superseded and the sold bun variant archived, and both are still listed', () => {
    const byId = new Map(catalogueA.map((a) => [a.artId, a]));
    expect(byId.get(got('coffee'))?.archived).toBe(true);
    expect(byId.get(got('bun'))?.archived).toBe(true);
    expect(byId.get(got('option'))?.kind).toBe('option');
    // addAxis minted two new variants for the coffee; the unsold product is there too.
    expect(catalogueA).toHaveLength(6);
  });
});

describe(`AC-16.16 — production gaps: exactly one CAT, for GHOST [${LEG}]`, () => {
  it('CAT is reported for GHOST only — never for an option, an archived, a superseded or a corrected article', () => {
    expect(gaps.filter((g) => g.code === 'CAT')).toEqual([
      { code: 'CAT', element: 'auditfile/company/articles/article', subject: 'artID GHOST', owner: 'catalogue' },
    ]);
  });

  it('master.articles holds exactly the company’s catalogue articles, keyed by artID', () => {
    expect(master.articles).toBeDefined();
    expect(master.articles!.size).toBe(catalogueA.length);
    expect([...master.articles!.keys()].sort()).toEqual(catalogueA.map((a) => a.artId).sort());
    for (const a of catalogueA) {
      expect(master.articles!.get(a.artId)).toEqual({
        artID: a.artId,
        dateOfEntry: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) as unknown as string,
        artDesc: a.description,
      });
    }
  });

  it('company B’s article is not in company A’s map, and B reads only its own', async () => {
    expect(master.articles!.has(companyBArtId)).toBe(false);
    const masterB = await productionMasterData(journal.db, { ...REQUEST, companyId: COMPANY_B }, SOFTWARE);
    expect([...(masterB.articles?.keys() ?? [])]).toEqual([companyBArtId]);
  });
});
