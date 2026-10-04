/**
 * Item 16 build unit S-U-6 — `journal_event.saft_event_type NOT NULL` (PLAN §6.3, D-310; closes F-9).
 *
 * AC-16.19 (schema), AC-16.20 (a NULL row refuses the migration; nothing is backfilled) and
 * AC-16.21 (immutability untouched; the file holds no mutating or privilege token).
 *
 * The migration is found by its `_saft_event_type_not_null.sql` suffix, NEVER by number: it is
 * numbered at integration (LANES R-2) and a renumber must not touch this file.
 *
 * Runs on whichever driver `DATABASE_URL` selects: PGlite locally, Postgres 17 in CI. Role
 * semantics (the insert as `pos_app`) are real only on the Postgres leg; on PGlite every handle is
 * the one superuser (D-186).
 *
 * NO ROW IS EVER UPDATED OR DELETED HERE. The NULL row the refusal needs is written by an INSERT
 * into a database migrated only through the migration before this one, where the column is still
 * nullable — the state a pre-S-U-6 writer could have left behind.
 */
import { copyFile, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { migrate } from '../../db/migrate';
import type { Db, DbDriver } from '../../src/db/port';
import { closeTestHandles, freshTestDb, IS_POSTGRES_LEG, openTestHandles } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';

const LEG = IS_POSTGRES_LEG ? 'Postgres' : 'PGlite';
const SUFFIX = '_saft_event_type_not_null.sql';
const MIGRATIONS_DIR = fileURLToPath(new URL('../../db/migrations/', import.meta.url));

const ID = {
  company: '018f7a00-0016-7000-8000-000000000001',
  eventNull: '018f7a00-0016-7000-8000-000000000011',
  eventSet: '018f7a00-0016-7000-8000-000000000012',
  eventOther: '018f7a00-0016-7000-8000-000000000013',
} as const;

afterEach(async () => {
  await closeTestHandles();
});

/** This unit's migration file name, found by suffix. Exactly one must exist. */
async function migrationFile(): Promise<string> {
  const matches = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(SUFFIX));
  expect(matches, `exactly one migration ending ${SUFFIX}`).toHaveLength(1);
  return matches[0] as string;
}

/**
 * A database migrated through every migration BEFORE this unit's, and no further: a temp dir
 * holding copies of those files (the `db0001()` pattern of `migration-0002.test.ts`). The copies
 * are byte-identical, so the later full `migrate(db)` accepts their recorded checksums.
 */
async function dbBeforeThisMigration(): Promise<{ db: DbDriver; version: string }> {
  const file = await migrationFile();
  const earlier = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql') && f < file).sort();
  const dir = await mkdtemp(join(tmpdir(), 'pos-before-saft-event-type-'));
  for (const f of earlier) await copyFile(join(MIGRATIONS_DIR, f), join(dir, f));
  const { owner: db } = await openTestHandles();
  await resetPublicSchema(db);
  await migrate(db, dir);
  return { db, version: file.replace(/\.sql$/, '') };
}

async function seedCompany(db: Db): Promise<void> {
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
    ID.company,
    '16160006',
    'TEST-ONLY S-U-6 ApS',
  ]);
}

/** Inserts one event; `saftEventType` null leaves the column NULL (only possible before S-U-6). */
async function insertEvent(db: Db, eventId: string, saftEventType: string | null): Promise<void> {
  await db.query(
    `INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version,
                                saft_event_type)
     VALUES ($1, $2, 'sale.finalised', '2026-10-04T10:00:00Z', '{}'::jsonb, 1, $3)`,
    [eventId, ID.company, saftEventType],
  );
}

/** Every journal_event row, rendered whole as text — "byte-identical" is compared on this. */
async function eventRows(db: Db): Promise<string[]> {
  const rows = await db.query<{ r: string }>(
    'SELECT row_to_json(e)::text AS r FROM journal_event e ORDER BY event_id',
  );
  return rows.map((row) => row.r);
}

async function isNullable(db: Db): Promise<string | undefined> {
  const rows = await db.query<{ is_nullable: string }>(
    `SELECT is_nullable FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'journal_event' AND column_name = 'saft_event_type'`,
  );
  return rows[0]?.is_nullable;
}

async function recorded(db: Db, version: string): Promise<boolean> {
  const rows = await db.query<{ n: number }>(
    'SELECT count(*)::int AS n FROM schema_migrations WHERE version = $1',
    [version],
  );
  return rows[0]?.n === 1;
}

async function errorOf(attempt: () => Promise<unknown>): Promise<{ code?: unknown; message?: unknown } | undefined> {
  return attempt().then(
    () => undefined,
    (e: unknown) => e as { code?: unknown; message?: unknown },
  );
}

describe(`AC-16.19 — saft_event_type is NOT NULL [${LEG}]`, () => {
  it("is_nullable = 'NO'; an insert without it is refused 23502 (as the app login); with it, accepted", async () => {
    const { app, owner } = await freshTestDb();
    expect(await isNullable(owner)).toBe('NO');
    await seedCompany(owner);

    const refused = await errorOf(() =>
      app.query(
        `INSERT INTO journal_event (event_id, company_id, event_type, occurred_at, payload, schema_version)
         VALUES ($1, $2, 'sale.finalised', now(), '{}'::jsonb, 1)`,
        [ID.eventNull, ID.company],
      ),
    );
    expect(String(refused?.code)).toBe('23502');
    // An explicit NULL is refused the same way.
    expect(String((await errorOf(() => insertEvent(app, ID.eventOther, null)))?.code)).toBe('23502');

    await insertEvent(app, ID.eventSet, 'sale.finalised');
    const rows = await app.query<{ event_id: string; saft_event_type: string }>(
      'SELECT event_id, saft_event_type FROM journal_event ORDER BY event_id',
    );
    expect(rows).toEqual([{ event_id: ID.eventSet, saft_event_type: 'sale.finalised' }]);
  });

  it('re-executing the raw file on a migrated database is a no-op', async () => {
    const { owner } = await freshTestDb();
    await seedCompany(owner);
    await insertEvent(owner, ID.eventSet, 'sale.finalised');
    const before = await eventRows(owner);
    const sql = await readFile(join(MIGRATIONS_DIR, await migrationFile()), 'utf8');

    await owner.query(sql);
    await owner.query(sql);

    expect(await isNullable(owner)).toBe('NO');
    expect(await eventRows(owner)).toEqual(before);
  });
});

describe(`AC-16.20 — a NULL row refuses the migration, and nothing is backfilled [${LEG}]`, () => {
  it('REFUSES with a message naming the column, the count and "no backfill"; rolls back whole; the NULL row is still NULL', async () => {
    const { db, version } = await dbBeforeThisMigration();
    await seedCompany(db);
    await insertEvent(db, ID.eventNull, null);
    await insertEvent(db, ID.eventSet, 'sale.finalised');
    const before = await eventRows(db);
    expect(await isNullable(db)).toBe('YES');

    const refusal = await errorOf(() => migrate(db));
    expect(refusal, 'migrate must reject').toBeDefined();
    const message = String(refusal?.message);
    expect(message).toContain('saft_event_type');
    expect(message).toContain('1 row(s)');
    expect(message).toContain('no backfill');

    expect(await recorded(db, version)).toBe(false);
    expect(await isNullable(db)).toBe('YES');
    expect(await eventRows(db)).toEqual(before);
    const nullRow = await db.query<{ saft_event_type: string | null }>(
      'SELECT saft_event_type FROM journal_event WHERE event_id = $1',
      [ID.eventNull],
    );
    expect(nullRow).toEqual([{ saft_event_type: null }]);
  });

  it('MIGRATES the same two events when neither is NULL, leaving both unchanged', async () => {
    const { db, version } = await dbBeforeThisMigration();
    await seedCompany(db);
    await insertEvent(db, ID.eventNull, 'sale.finalised');
    await insertEvent(db, ID.eventSet, 'sale.finalised');
    const before = await eventRows(db);

    await migrate(db);

    expect(await recorded(db, version)).toBe(true);
    expect(await isNullable(db)).toBe('NO');
    expect(await eventRows(db)).toEqual(before);
  });

  it('MIGRATES an empty journal (the preflight is not constant-folded)', async () => {
    const { db, version } = await dbBeforeThisMigration();
    await migrate(db);
    expect(await recorded(db, version)).toBe(true);
    expect(await isNullable(db)).toBe('NO');
  });
});

describe(`AC-16.21 — immutability untouched [${LEG}]`, () => {
  it("both journal_event triggers are still tgenabled = 'A' after the migration", async () => {
    const { owner } = await freshTestDb();
    const triggers = await owner.query<{ tgname: string; tgenabled: string }>(
      `SELECT t.tgname, t.tgenabled::text AS tgenabled
         FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE NOT t.tgisinternal AND n.nspname = 'public' AND c.relname = 'journal_event'
        ORDER BY t.tgname`,
    );
    expect(triggers).toHaveLength(2);
    expect(triggers.every((row) => row.tgenabled === 'A')).toBe(true);
  });
});

/**
 * Static: the migration text, lexed in ONE left-to-right pass so that a `--` or `/*` inside a string
 * literal or a dollar-quoted body cannot hide the rest of a line (and a quote inside a comment cannot
 * open a literal). Comments are dropped; `'…'` literals and `$tag$…$tag$` bodies are blanked in the
 * code and collected separately. Its header comments may name what it does NOT do; its statements
 * may not. The literals (today only the refusal message) get their own assertion.
 */
function lexSql(sql: string): { code: string; literals: string[] } {
  let code = '';
  const literals: string[] = [];
  let i = 0;
  while (i < sql.length) {
    const rest = sql.slice(i);
    if (rest.startsWith('--')) {
      const nl = sql.indexOf('\n', i);
      i = nl === -1 ? sql.length : nl;
      code += ' ';
    } else if (rest.startsWith('/*')) {
      const end = sql.indexOf('*/', i + 2);
      if (end === -1) throw new Error('unterminated /* comment');
      i = end + 2;
      code += ' ';
    } else if (rest.startsWith("'")) {
      let j = i + 1;
      let text = '';
      for (;;) {
        if (j >= sql.length) throw new Error('unterminated string literal');
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            text += "'";
            j += 2;
            continue;
          }
          break;
        }
        text += sql[j];
        j += 1;
      }
      literals.push(text);
      code += "''";
      i = j + 1;
    } else {
      const tag = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest)?.[0];
      if (tag !== undefined) {
        const end = sql.indexOf(tag, i + tag.length);
        if (end === -1) throw new Error(`unterminated ${tag} body`);
        literals.push(sql.slice(i + tag.length, end));
        code += "''";
        i = end + tag.length;
      } else {
        code += sql[i];
        i += 1;
      }
    }
  }
  return { code, literals };
}

describe('AC-16.21 — the migration file holds no mutating or privilege token (static)', () => {
  const FORBIDDEN = /\b(?:UPDATE|DELETE|TRUNCATE|DISABLE|ENABLE|DROP|GRANT|REVOKE|DO)\b/i;

  async function lexed(): Promise<{ code: string; literals: string[] }> {
    return lexSql(await readFile(join(MIGRATIONS_DIR, await migrationFile()), 'utf8'));
  }
  const body = async (): Promise<string> => (await lexed()).code;

  it('the comment-stripped code matches none of the forbidden words (whole word, any case)', async () => {
    const text = await body();
    expect(text.match(FORBIDDEN)?.[0]).toBeUndefined();
  });

  it('the only literals are the refusal message: it names the rule, is number-free, holds no forbidden word', async () => {
    const { literals } = await lexed();
    expect(literals).toHaveLength(2); // the message is two literals joined around `count(*)`
    const message = literals.join('<n>');
    expect(message).toBe(
      'saft_event_type NOT NULL (item 16 S-U-6, F-9) refused: journal_event holds <n> row(s) with NULL saft_event_type; no backfill: see PLAN §6.3',
    );
    expect(message).not.toMatch(/\b0\d{3}\b/); // no migration number, so a renumber does not touch it
    expect(message.match(FORBIDDEN)?.[0]).toBeUndefined();
  });

  it('the lexer does not let a -- inside a literal or a dollar body hide code', () => {
    const { code, literals } = lexSql(
      "SELECT '-- x'; DELETE FROM t; SELECT $q$ -- y $q$; DROP TABLE t; -- c 'z\nSELECT 1",
    );
    expect(literals).toEqual(['-- x', ' -- y ']);
    expect(code.match(FORBIDDEN)?.[0]).toBe('DELETE');
    expect(code).toContain('DROP TABLE t');
    expect(code).toContain('SELECT 1');
    expect(code).not.toContain("'z");
  });

  it('the matcher itself is live: whole words of any case hit, substrings do not', () => {
    for (const hit of ['update x', 'Delete', 'do $$', 'DISABLE TRIGGER', 'grant select', 'x;drop']) {
      expect(FORBIDDEN.test(hit), hit).toBe(true);
    }
    for (const miss of ['updated_at', 'saft_do', 'dropped', 'grants', 'NOT NULL', 'enabled']) {
      expect(FORBIDDEN.test(miss), miss).toBe(false);
    }
  });

  it('the body is exactly two statements: the preflight SELECT and the ALTER … SET NOT NULL', async () => {
    // String literals are already blanked by the lexer: the refusal message itself contains a `;`.
    const statements = (await body())
      .split(';')
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s !== '');
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^SELECT CAST\(/);
    expect(statements[0]).toMatch(/FROM journal_event WHERE saft_event_type IS NULL HAVING count\(\*\) > 0$/);
    expect(statements[1]).toBe('ALTER TABLE journal_event ALTER COLUMN saft_event_type SET NOT NULL');
  });
});
