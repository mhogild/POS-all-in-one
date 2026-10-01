/**
 * The migration runner — PLAN.md P-D9, build unit U-0.
 *
 * Plain numbered `.sql` files and about fifty lines of runner. No ORM, no migration library, on
 * purpose: AC-1 requires a review pass that finds no mutating statement against a journal table,
 * and that review is only cheap if every statement in the system is visible in `db/migrations/`.
 *
 * Two independent guarantees that re-running is safe:
 *   1. this runner records each applied version and skips it thereafter, and
 *   2. every statement in the migration files is itself `IF NOT EXISTS`.
 *
 * Applied files are checksummed. Editing a migration that has already run is a hard error rather
 * than a silent no-op — a 5-year statutory record cannot have a schema whose history is editable.
 *
 * CLI:  npm run migrate            (PGlite, in-process — mostly useful as a smoke check)
 *       MIGRATION_DATABASE_URL=postgres://pos_migrator:pass@host:5432/db npm run migrate
 *
 * The CLI reads MIGRATION_DATABASE_URL, never DATABASE_URL: on Postgres the app's login (`pos_app`)
 * cannot and must not migrate (O-4 unit 2, PLAN-U2 §4.3). Migrations run as `pos_owner`, reached by
 * logging in as `pos_migrator`, whose sessions start as the owner (`db/provision.ts`). If
 * DATABASE_URL is set and MIGRATION_DATABASE_URL is not, the CLI exits 1 rather than guess.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDb, type Db } from '../src/db/port';
import { assertMigrationConnection } from '../src/db/role-check';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

export interface AppliedMigration {
  version: string;
  skipped: boolean;
}

/**
 * Applies every not-yet-applied migration, in filename order, each in its own transaction.
 * Throws `MigrationConnectionRefusedError` first unless the connection is PGlite or
 * `current_user = pos_owner` (PLAN-U2 §4.3).
 */
export async function migrate(db: Db, dir: string = MIGRATIONS_DIR): Promise<AppliedMigration[]> {
  // O-4 unit 2: on Postgres, only pos_owner (logged in as pos_migrator) may migrate, so everything
  // created is owned by the owner role and never by the app or a superuser. PGlite is allowed (D-186).
  await assertMigrationConnection(db);
  await db.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
        version    text        PRIMARY KEY,
        checksum   text        NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  const recorded = new Map(
    (await db.query<{ version: string; checksum: string }>('SELECT version, checksum FROM schema_migrations')).map(
      (row) => [row.version, row.checksum] as const,
    ),
  );

  const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort();
  const applied: AppliedMigration[] = [];

  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    const sql = await readFile(join(dir, file), 'utf8');
    const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');
    const previous = recorded.get(version);

    if (previous !== undefined) {
      if (previous !== checksum) {
        throw new Error(
          `Migration ${version} has already been applied but its contents have changed ` +
            `(recorded ${previous}, found ${checksum}). Add a new migration; never edit an applied one.`,
        );
      }
      applied.push({ version, skipped: true });
      continue;
    }

    await db.transaction(async (tx) => {
      await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [version, checksum]);
    });
    applied.push({ version, skipped: false });
  }

  return applied;
}

// CLI entry point. Kept out of the exported surface so tests drive `migrate(db)` directly.
const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const url = process.env['MIGRATION_DATABASE_URL'];
  if ((url ?? '') === '' && (process.env['DATABASE_URL'] ?? '') !== '') {
    console.error(
      "migrate reads MIGRATION_DATABASE_URL; DATABASE_URL is the application's (pos_app) and cannot migrate",
    );
    process.exit(1);
  }
  try {
    // An empty string selects PGlite. Never pass `undefined`: createDb would fall back to DATABASE_URL.
    const db = await createDb(url ?? '', { purpose: 'admin' });
    try {
      const who = await assertMigrationConnection(db);
      console.log(
        who.pglite
          ? 'migrate: PGlite (single-user)'
          : `migrate: current_user=${who.currentUser} session_user=${who.sessionUser}`,
      );
      for (const { version, skipped } of await migrate(db)) {
        console.log(`${skipped ? 'skip ' : 'apply'} ${version}`);
      }
    } finally {
      await db.close();
    }
  } catch (error) {
    // The message only, with the connection string and its password removed: an error object's
    // own properties (a URL parse error's `input`) could carry the credential (D-185).
    console.error(`migrate failed: ${redactUrl(error instanceof Error ? error.message : String(error), url ?? '')}`);
    process.exit(1);
  }
}

function redactUrl(message: string, url: string): string {
  let password = '';
  try {
    password = decodeURIComponent(new URL(url).password);
  } catch {
    // not a URL: nothing further to redact
  }
  let out = message;
  for (const secret of [url, password]) {
    if (secret !== '') out = out.split(secret).join('***');
  }
  return out;
}
