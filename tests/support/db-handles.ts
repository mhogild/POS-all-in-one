/**
 * Test database identities — O-4 unit 2 (U-O4-2), `.planning/journal-immutability/PLAN-U2.md` §6.1.
 *
 * Not a test file itself; `vitest.config.ts` collects `*.test.ts` only.
 *
 * Three handles, by role:
 *   app    the application login, `pos_app` on the Postgres leg (DATABASE_URL). `createDb()` runs the
 *          startup role check on it. Every ordinary test writes through this one, so the WHOLE suite
 *          runs as `pos_app` on Postgres (AC-O4-7d).
 *   owner  `pos_owner`, reached through the migration login (OWNER_DATABASE_URL). Resets the schema,
 *          migrates, and is the principal the journal triggers exist to stop.
 *   admin  a superuser (ADMIN_DATABASE_URL). Only for what needs one: R-3's `CREATE DATABASE`,
 *          AC-O4-2's `session_replication_role = replica`, and the AC-O4-7e superuser refusal.
 *
 * PGlite leg: ONE in-process driver, and `app === owner === admin`. PGlite is single-user and that
 * user is a superuser, so role separation cannot apply there (D-186). That is the limit, stated.
 *
 * OWNER_DATABASE_URL and ADMIN_DATABASE_URL are TEST-ONLY variables. Nothing under `src/` or `db/` may
 * read them (asserted in `tests/db/role-separation.test.ts`). On the Postgres leg an unset one THROWS;
 * it never falls back to the app URL, which would silently run owner work as the app.
 */
import { afterEach, beforeEach } from 'vitest';

import { migrate } from '../../db/migrate';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { resetPublicSchema } from './reset-schema';

export const IS_POSTGRES_LEG: boolean = (process.env['DATABASE_URL'] ?? '') !== '';

export interface TestHandles {
  readonly app: DbDriver;
  readonly owner: DbDriver;
  readonly admin: DbDriver;
}

const registry = new WeakMap<Db, TestHandles>();
const opened: DbDriver[] = [];
/**
 * Index into `opened` marking the start of the CURRENT TEST's handles. On the PGlite leg every
 * `createDb()` is a whole in-process WASM Postgres; holding one per test until `afterAll` is what
 * made the heavy core files grow past 4 GB (D-435, BACKLOG B-4). Handles opened in a `beforeAll`
 * sit below the boundary and survive for the file; handles opened inside an `it`/`beforeEach` are
 * closed by the `afterEach` below. Postgres-leg pools are small and bounded, so they are left alone.
 */
let boundary = 0;

function requiredUrl(name: 'OWNER_DATABASE_URL' | 'ADMIN_DATABASE_URL'): string {
  const value = process.env[name] ?? '';
  if (value === '') {
    throw new Error(`${name} must be set on the Postgres leg (DATABASE_URL is set); it never falls back to the app URL`);
  }
  return value;
}

async function track(driver: Promise<DbDriver>): Promise<DbDriver> {
  const handle = await driver;
  opened.push(handle);
  return handle;
}

function register(handles: TestHandles): TestHandles {
  registry.set(handles.app, handles);
  registry.set(handles.owner, handles);
  return handles;
}

/** Opens the three handles. On PGlite they are one driver. */
export async function openTestHandles(): Promise<TestHandles> {
  if (!IS_POSTGRES_LEG) {
    const single = await track(createDb());
    return register({ app: single, owner: single, admin: single });
  }
  const owner = await track(createDb(requiredUrl('OWNER_DATABASE_URL'), { purpose: 'admin' }));
  const admin = await track(createDb(requiredUrl('ADMIN_DATABASE_URL'), { purpose: 'admin' }));
  const app = await track(createDb(process.env['DATABASE_URL']));
  return register({ app, owner, admin });
}

/**
 * A reset, migrated database: owner and admin are opened, the schema is reset and migrated ON THE
 * OWNER, and only then is the app handle opened (its startup check needs the migrated grants).
 * Use `.app` for the test itself.
 */
export async function freshTestDb(): Promise<TestHandles> {
  if (!IS_POSTGRES_LEG) {
    const single = await track(createDb());
    await resetPublicSchema(single);
    await migrate(single);
    return register({ app: single, owner: single, admin: single });
  }
  const owner = await track(createDb(requiredUrl('OWNER_DATABASE_URL'), { purpose: 'admin' }));
  const admin = await track(createDb(requiredUrl('ADMIN_DATABASE_URL'), { purpose: 'admin' }));
  await resetPublicSchema(owner);
  await migrate(owner);
  const app = await track(createDb(process.env['DATABASE_URL']));
  return register({ app, owner, admin });
}

function lookup(db: Db, which: 'owner' | 'admin'): Db {
  const handles = registry.get(db);
  if (handles !== undefined) return handles[which];
  if (!IS_POSTGRES_LEG) return db;
  throw new Error(
    `${which}For: this handle was not opened by openTestHandles()/freshTestDb() (a tx handle is never registered)`,
  );
}

/** The owner handle that belongs to `db`. On PGlite, an unregistered handle is its own owner. */
export function ownerFor(db: Db): Db {
  return lookup(db, 'owner');
}

/** The superuser handle that belongs to `db`. On PGlite, an unregistered handle is its own admin. */
export function adminFor(db: Db): Db {
  return lookup(db, 'admin');
}

/** Closes every handle this module opened. Idempotent. */
export async function closeTestHandles(): Promise<void> {
  while (opened.length > 0) {
    await opened.pop()?.close();
  }
  boundary = 0;
}

/**
 * Per-test lifecycle hooks. This module is imported only by files under `tests/` (the lint scan
 * that keeps `src/` from importing `tests/` also keeps it out of non-test processes), so these
 * register on the importing test file's suite at collection time.
 */
beforeEach(() => {
  boundary = opened.length;
});

afterEach(async () => {
  if (IS_POSTGRES_LEG) return;
  while (opened.length > boundary) {
    await opened.pop()?.close();
  }
});
