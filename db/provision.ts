/**
 * Role provisioning — O-4 unit 2 (U-O4-2), `.planning/journal-immutability/PLAN-U2.md` §3.
 *
 * POSTGRES ONLY. Creates the three cluster-level roles the role split needs, and is the only thing in
 * the repository that does. Roles are never created by a migration: that would make every migration
 * run need CREATEROLE. Run once per database by a SUPERUSER, before `npm run migrate`:
 *
 *   PROVISION_DATABASE_URL=postgres://user:pass@host:5432/db \
 *   POS_MIGRATOR_PASSWORD=... POS_APP_PASSWORD=... npm run provision
 *
 *   pos_owner     NOLOGIN. Owns schema `public` and everything in it. Never logs in.
 *   pos_migrator  LOGIN. Member of pos_owner, and its sessions start AS pos_owner
 *                 (`ALTER ROLE pos_migrator SET role = 'pos_owner'`), so what it creates is owned
 *                 by pos_owner. Used by `npm run migrate` (MIGRATION_DATABASE_URL).
 *   pos_app       LOGIN. The application (DATABASE_URL). No memberships. Its privileges are granted
 *                 by migration 0004, not here.
 *
 * CREDENTIALS (D-185, the human's hard constraint): there are NO defaults. Each of the three
 * variables must be set and non-empty, or this exits 1 naming the variable, never its value. The
 * passwords are sent once, as escaped literals in `ALTER ROLE … PASSWORD`, and are never logged and
 * never placed in an error message: every error this script prints passes through `redact()`.
 *
 * Idempotent: running it twice is green. It refuses a non-superuser connection, and it refuses a
 * database in which any relation in `public` is owned by a role other than pos_owner (ownership
 * transfer of an existing database is out of scope, PLAN-U2 §3.2).
 */
import { pathToFileURL } from 'node:url';
import pg from 'pg';

/** No passwords; idempotent; needs a superuser. Exported for the PGlite `SET ROLE` simulation test. */
export const PROVISION_ROLES_SQL = `
DO $provision$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_owner') THEN CREATE ROLE pos_owner; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_migrator') THEN CREATE ROLE pos_migrator; END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'pos_app') THEN CREATE ROLE pos_app; END IF;
END
$provision$;
ALTER ROLE pos_owner    NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
ALTER ROLE pos_migrator LOGIN   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT;
ALTER ROLE pos_app      LOGIN   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
GRANT pos_owner TO pos_migrator WITH INHERIT TRUE, SET TRUE;
ALTER ROLE pos_migrator SET role = 'pos_owner';
ALTER SCHEMA public OWNER TO pos_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO pos_app;
DO $db$
BEGIN
    EXECUTE pg_catalog.format('GRANT CREATE ON DATABASE %I TO pos_owner', pg_catalog.current_database());
END
$db$;
`;

const REQUIRED = ['PROVISION_DATABASE_URL', 'POS_MIGRATOR_PASSWORD', 'POS_APP_PASSWORD'] as const;

class ProvisionRefusedError extends Error {}

/** Removes every secret this script holds from a message before it is printed. */
function redact(message: string, secrets: readonly string[]): string {
  let out = message;
  for (const secret of secrets) {
    if (secret.length > 0) out = out.split(secret).join('***');
  }
  return out;
}

/** The password embedded in a connection URL, decoded, so `redact` removes it in that form too. */
function urlPassword(url: string): string {
  try {
    return decodeURIComponent(new URL(url).password);
  } catch {
    return '';
  }
}

async function provision(url: string, migratorPassword: string, appPassword: string): Promise<string> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const [me] = (
      await client.query<{ rolsuper: boolean }>(
        'SELECT rolsuper FROM pg_catalog.pg_roles WHERE rolname = current_user',
      )
    ).rows;
    if (me?.rolsuper !== true) {
      throw new ProvisionRefusedError(
        'provision needs a superuser connection (PROVISION_DATABASE_URL); this one is not',
      );
    }

    const foreign = (
      await client.query<{ relname: string; owner: string }>(
        `SELECT c.relname::text AS relname, pg_catalog.pg_get_userbyid(c.relowner)::text AS owner
           FROM pg_catalog.pg_class c
           JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND pg_catalog.pg_get_userbyid(c.relowner) <> 'pos_owner'
          ORDER BY c.relname`,
      )
    ).rows;
    if (foreign.length > 0) {
      throw new ProvisionRefusedError(
        'provision refuses: relations in public are owned by a role other than pos_owner ' +
          `(${foreign.map((r) => `${r.relname} owned by ${r.owner}`).join(', ')}). ` +
          'Transferring ownership of an existing database is out of scope (PLAN-U2 §3.2).',
      );
    }

    await client.query(PROVISION_ROLES_SQL);
    await client.query(`ALTER ROLE pos_migrator PASSWORD ${client.escapeLiteral(migratorPassword)}`);
    await client.query(`ALTER ROLE pos_app PASSWORD ${client.escapeLiteral(appPassword)}`);

    const [db] = (await client.query<{ db: string }>('SELECT pg_catalog.current_database()::text AS db')).rows;
    return db?.db ?? '';
  } finally {
    await client.end();
  }
}

const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  const missing = REQUIRED.filter((name) => (process.env[name] ?? '') === '');
  if (missing.length > 0) {
    console.error(`provision: ${missing.join(', ')} must be set and non-empty (there are no defaults)`);
    process.exit(1);
  }
  const url = process.env['PROVISION_DATABASE_URL'] ?? '';
  const migratorPassword = process.env['POS_MIGRATOR_PASSWORD'] ?? '';
  const appPassword = process.env['POS_APP_PASSWORD'] ?? '';
  const secrets = [url, migratorPassword, appPassword, urlPassword(url)];
  try {
    const database = await provision(url, migratorPassword, appPassword);
    console.log(`provision: pos_owner, pos_migrator, pos_app ready on ${database}`);
  } catch (error) {
    // Only the message, redacted; never the error object, whose properties (e.g. a URL parse
    // error's `input`) could carry the connection string.
    const message = error instanceof Error ? error.message : String(error);
    console.error(`provision failed: ${redact(message, secrets)}`);
    process.exit(1);
  }
}
