/**
 * Catalogue test fixture — item 3, build unit U-C1. Not a test file (`vitest.config.ts` collects
 * `*.test.ts` only).
 *
 * A migrated database plus two companies, A and B, so every tenant test has a foreign company to
 * aim at. Same pattern as `tests/core/finalise-fixture.ts`: `createDb()` → GUARDED
 * `resetPublicSchema` (D-13, R-3) → `migrate`. Runs on whichever driver `DATABASE_URL` selects:
 * PGlite locally, real Postgres 17 in CI. On the Postgres leg the database is shared across the run,
 * which is why the reset is per call.
 *
 * The catalogue migration is located BY SUFFIX (`_catalogue.sql`), never by number: `0003` is
 * provisional and the driver renumbers it at merge time (LANES R-2, D-164).
 */
import { readdirSync, readFileSync } from 'node:fs';

import { migrate } from '../../../db/migrate';
import { createDb, type DbDriver } from '../../../src/db/port';
import { resetPublicSchema } from '../../support/reset-schema';

/** Which leg this run is on. */
export const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';

export const COMPANY_A = { id: '018f7b00-00c1-7000-8000-00000000000a', cvr: '12345678', name: 'Café A' } as const;
export const COMPANY_B = { id: '018f7b00-00c1-7000-8000-00000000000b', cvr: '87654321', name: 'Café B' } as const;

const MIGRATIONS_DIR = new URL('../../../db/migrations/', import.meta.url);

/** The catalogue migration's file name, found by suffix. Throws unless exactly one matches. */
export function catalogueMigrationFile(): string {
  const matches = readdirSync(MIGRATIONS_DIR).filter((name) => /_catalogue\.sql$/.test(name));
  if (matches.length !== 1) {
    throw new Error(`expected exactly one *_catalogue.sql in db/migrations/, found ${JSON.stringify(matches)}`);
  }
  return matches[0] as string;
}

export function catalogueMigrationSql(): string {
  return readFileSync(new URL(catalogueMigrationFile(), MIGRATIONS_DIR), 'utf8');
}

/** The ten catalogue tables, alphabetical. */
export const CATALOGUE_TABLES = [
  'catalogue_axis_value',
  'catalogue_category',
  'catalogue_modifier_group',
  'catalogue_modifier_option',
  'catalogue_option_axis',
  'catalogue_option_price',
  'catalogue_product',
  'catalogue_product_modifier_group',
  'catalogue_variant',
  'catalogue_variant_price',
] as const;

const openDrivers: DbDriver[] = [];

/** A migrated database holding companies A and B and nothing else. */
export async function catalogueDb(): Promise<DbDriver> {
  const db = await createDb();
  openDrivers.push(db);
  await resetPublicSchema(db);
  await migrate(db);
  for (const company of [COMPANY_A, COMPANY_B]) {
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [company.id, company.cvr, company.name]);
  }
  return db;
}

export async function closeAll(): Promise<void> {
  while (openDrivers.length > 0) {
    await openDrivers.pop()?.close();
  }
}
