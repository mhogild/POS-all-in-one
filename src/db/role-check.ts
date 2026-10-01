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
import { JOURNAL_TABLES } from '../journal/append-only';
import type { Db } from './port';

export const OWNER_ROLE = 'pos_owner';
export const MIGRATOR_LOGIN = 'pos_migrator';
export const APP_ROLE = 'pos_app';
export const PGLITE_VERSION_PATTERN = /\(PGlite \d/;

export interface AppConnectionFacts {
  currentUser: string;
  sessionUser: string;
  currentIsSuperuser: boolean;
  sessionIsSuperuser: boolean;
  currentOwnsSchema: boolean;
  sessionOwnsSchema: boolean;
  journalWritable: boolean;
}

export type AppConnectionVerdict =
  | { ok: true }
  | { ok: false; rule: 'superuser' | 'schema-owner' | 'journal-writable' | 'no-public-schema'; detail: string };

/**
 * The app check's rules, in order (PLAN-U2 §4.2). Pure. `schema-owner` means "is, or is a member
 * of, the owner of `public`" (`pos_owner` once provisioned), which holds on an unmigrated database
 * too. `journal-writable` catches owning a journal table or holding a mis-granted privilege on one.
 */
export function appConnectionVerdict(facts: AppConnectionFacts | undefined): AppConnectionVerdict {
  if (facts === undefined) {
    return { ok: false, rule: 'no-public-schema', detail: 'the database has no schema named public' };
  }
  const who = `current_user=${facts.currentUser} session_user=${facts.sessionUser}`;
  if (facts.currentIsSuperuser || facts.sessionIsSuperuser) {
    return { ok: false, rule: 'superuser', detail: `${who} is a superuser` };
  }
  if (facts.currentOwnsSchema || facts.sessionOwnsSchema) {
    return { ok: false, rule: 'schema-owner', detail: `${who} is, or is a member of, the owner of schema public` };
  }
  if (facts.journalWritable) {
    return {
      ok: false,
      rule: 'journal-writable',
      detail: `${who} owns a journal table or holds UPDATE/DELETE/TRUNCATE/TRIGGER on one`,
    };
  }
  return { ok: true };
}

export class AppConnectionRefusedError extends Error {
  constructor(
    readonly rule: string,
    detail: string,
  ) {
    // Names the users and the rule. Never a URL, never a credential (D-185).
    super(
      `the application refuses to start on this connection (${rule}): ${detail}. ` +
        `The app must log in as ${APP_ROLE} (DATABASE_URL); migrations use MIGRATION_DATABASE_URL.`,
    );
    this.name = 'AppConnectionRefusedError';
  }
}

/** The frozen check SQL (PLAN-U2 §4.2). `$1` is the journal table list. */
const APP_CHECK_SQL = `SELECT current_user::text AS current_user_name, session_user::text AS session_user_name,
       (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = current_user) AS current_is_superuser,
       (SELECT r.rolsuper FROM pg_catalog.pg_roles r WHERE r.rolname = session_user) AS session_is_superuser,
       pg_catalog.pg_has_role(current_user, n.nspowner, 'MEMBER') AS current_owns_schema,
       pg_catalog.pg_has_role(session_user, n.nspowner, 'MEMBER') AS session_owns_schema,
       EXISTS (SELECT 1 FROM pg_catalog.pg_class c
                WHERE c.relnamespace = n.oid AND c.relname = ANY($1::text[])
                  AND (pg_catalog.pg_has_role(session_user, c.relowner, 'MEMBER')
                       OR pg_catalog.has_table_privilege(current_user, c.oid, 'UPDATE, DELETE, TRUNCATE, TRIGGER')
                       OR pg_catalog.has_any_column_privilege(current_user, c.oid, 'UPDATE'))) AS journal_writable
  FROM pg_catalog.pg_namespace n WHERE n.nspname = 'public'`;

/**
 * Refuses to let the application run as a superuser, as (a member of) the schema owner, or with any
 * write privilege beyond INSERT on a journal table. Called by `createDb()` on the POSTGRES driver
 * only; PGlite is exempt by driver branch (single-user superuser, D-186).
 *
 * A misconfiguration rail: it catches a wrong DATABASE_URL at the earliest point. The grants in
 * migration 0004 are the boundary, not this function.
 */
export async function assertAppConnection(db: Db): Promise<void> {
  const [row] = await db.query<{
    current_user_name: string;
    session_user_name: string;
    current_is_superuser: boolean;
    session_is_superuser: boolean;
    current_owns_schema: boolean;
    session_owns_schema: boolean;
    journal_writable: boolean;
  }>(APP_CHECK_SQL, [[...JOURNAL_TABLES]]);
  const verdict = appConnectionVerdict(
    row === undefined
      ? undefined
      : {
          currentUser: row.current_user_name,
          sessionUser: row.session_user_name,
          currentIsSuperuser: row.current_is_superuser,
          sessionIsSuperuser: row.session_is_superuser,
          currentOwnsSchema: row.current_owns_schema,
          sessionOwnsSchema: row.session_owns_schema,
          journalWritable: row.journal_writable,
        },
  );
  if (!verdict.ok) throw new AppConnectionRefusedError(verdict.rule, verdict.detail);
}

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
