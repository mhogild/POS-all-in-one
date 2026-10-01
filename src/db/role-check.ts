/**
 * Connection identity checks — O-4 unit 2 (U-O4-2), `.planning/journal-immutability/PLAN-U2.md` §4.2.
 *
 * Postgres deployments split three roles (`db/provision.ts`): `pos_owner` owns every object and never
 * logs in, `pos_migrator` logs in and starts its sessions as `pos_owner`, and `pos_app` is the
 * application. These checks refuse a connection that is the wrong one of those.
 *
 * They are a MISCONFIGURATION RAIL, not the security boundary. The boundary is the grants in
 * migration `0004_role_grants.sql`: `pos_app` cannot UPDATE/DELETE/TRUNCATE a journal table, or
 * disable its triggers, whatever these functions say.
 */
import type { Db } from './port';

export const OWNER_ROLE = 'pos_owner';
export const MIGRATOR_LOGIN = 'pos_migrator';
export const APP_ROLE = 'pos_app';
export const PGLITE_VERSION_PATTERN = /\(PGlite \d/;

export class MigrationConnectionRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationConnectionRefusedError';
  }
}

/**
 * Migrations must run as `pos_owner` (by logging in as `pos_migrator`), so that every object they
 * create is owned by the owner role and never by the app or a superuser. PGlite is allowed: it is
 * single-user, and role separation cannot apply there (D-186). `version()` is a safe discriminator
 * here because a server cannot be a PGlite build.
 */
export async function assertMigrationConnection(
  db: Db,
): Promise<{ currentUser: string; sessionUser: string; pglite: boolean }> {
  const [row] = await db.query<{ version: string; cu: string; su: string }>(
    'SELECT pg_catalog.version() AS version, current_user::text AS cu, session_user::text AS su',
  );
  if (row === undefined) {
    throw new MigrationConnectionRefusedError('migrations run as pos_owner; the identity query returned no row');
  }
  const facts = { currentUser: row.cu, sessionUser: row.su, pglite: PGLITE_VERSION_PATTERN.test(row.version) };
  if (facts.pglite) return facts;
  if (row.cu !== OWNER_ROLE) {
    throw new MigrationConnectionRefusedError(
      `migrations run as ${OWNER_ROLE} (log in as ${MIGRATOR_LOGIN}); this connection is current_user=${row.cu}`,
    );
  }
  return facts;
}
