/**
 * Regenerates src/api/till-view.json: the REAL "Café Prøve" seed (src/catalogue/seed.ts), projected by
 * the real getTillView over a fresh PGlite database. Nothing in the fixture is hand-written, so the
 * fake shows exactly the names, prices and rules the catalogue builds.
 *
 * Run from the REPO ROOT (it uses the root's PGlite and test support):
 *   npx tsx apps/till/web/scripts/gen-till-view.ts
 * Bigints are written as base-10 text; src/api/fixture.ts revives them. Ids are fresh uuids per run.
 */
import { writeFileSync } from 'node:fs';

import { seedCafeProve } from '../../../../src/catalogue/seed';
import { getTillView } from '../../../../src/catalogue/till-view';
import { catalogueDb, closeAll, COMPANY_A } from '../../../../tests/catalogue/support/db';

const db = await catalogueDb();
await seedCafeProve(db, COMPANY_A.id);
const view = await getTillView(db, COMPANY_A.id);
const json = JSON.stringify(view, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v), 2);
writeFileSync(new URL('../src/api/till-view.json', import.meta.url), `${json}\n`);
await closeAll();
console.log(`wrote till-view.json: ${view.categories.length} categories`);
