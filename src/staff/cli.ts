/**
 * Host-only CLI wrapper for first-manager bootstrap and manager recovery — AUTH-DESIGN §6.3; build unit U-A5b
 * (D-467 human-approved S-1 design; D-512, D-524…). `npm run staff:bootstrap` → `cli-main.ts` → `runStaffCli` here.
 *
 *   staff:bootstrap bootstrap --company <uuid> --employee <uuid>
 *   staff:bootstrap bootstrap --company <uuid> --create-manager --emp-id <id> --first-name <n> --sur-name <n>
 *   staff:bootstrap recover   --company <uuid> --employee <uuid>
 *
 * WHY IT MAY EXIST. Every other staff action needs a manager (§6.2), so the first manager's PIN is set by "the
 * machine itself": whoever has OS access to the server already holds the database and the pepper, so this adds no
 * trust that did not exist — and it is journalled (`pin_set` with `bootstrap: true` / `recover: true`, by `bootstrap.ts`).
 *
 * WHAT IT REFUSES (each BEFORE a PIN is read, and where possible before the database is opened):
 *   - unknown or extra arguments (a `--pin` flag or any value in argv would put a PIN in the process list);
 *   - a stdin or stdout that is not a TTY (a pipe, a file, a script, a service);
 *   - no `DATABASE_URL`: that would open a fresh EMPTY in-memory database and "bootstrap" nothing;
 *   - a `DATABASE_URL` whose host is not this machine (loopback or a unix-socket directory) — "any network path";
 *   - no pepper: the pepper comes from the host's configured source (`CliHost.loadPepper`). Where production
 *     pepper custody lives is an S-2 question; `cli-main.ts` configures NONE, so until S-2 the real command stops
 *     here with `pepper-source-not-configured`. This file invents no key file, environment variable or default.
 *
 * WHAT IT NEVER DOES. It binds no port and imports no network module (`tests/staff/import-boundary.test.ts`). The PIN
 * is read twice with no echo, held in two local strings, passed to `bootstrap.ts`, and never written to stdout,
 * stderr, an error, argv or the journal. Only `bootstrap.ts` and `employees.ts` writes happen here — the cores, not a
 * second implementation.
 *
 * IMPORT BOUNDARY (D-512, amended by D-796): this and the catalogue admin's host-side boot (`apps/catalogue-admin/boot.ts`, U-A6, an exact
 * file exception in the guard) are the only importers of `./bootstrap` and `./host-create`. Nothing else under `apps/` or `tools/` may import
 * it, `signIn`, `verifyEmployeePin`, `resolveOperator`, `signOut` or the cores (`tests/staff/n1-guard.test.ts`).
 */
import type { Db, DbDriver } from '../db/port';
import { bootstrapManagerPin, recoverManagerPin, StaffBootstrapError, type SetManagerPinResult } from './bootstrap';
import { createManagerOnHost } from './host-create';
import { StaffError } from './errors';
import type { PepperPort } from './pepper';

/** The terminal. `readSecret` must not echo; the host implements it over a raw TTY. */
export interface CliIo {
  readonly stdinIsTTY: boolean;
  readonly stdoutIsTTY: boolean;
  out(line: string): void;
  err(line: string): void;
  readSecret(prompt: string): Promise<string>;
}

/** Everything the command takes from its host, so tests (and, later, S-2) can supply them. */
export interface CliHost {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly io: CliIo;
  /** Opens the database named by `DATABASE_URL` as the application login. Called only after every refusal above. */
  openDb(): Promise<DbDriver>;
  /** The pepper from the host's configured source. Throws when there is none (S-2 open). */
  loadPepper(): PepperPort;
}

/** Exit codes: 0 done · 1 refused or failed · 2 bad invocation or not a host terminal. */
export type CliExit = 0 | 1 | 2;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PIN_TRIES = 3;
const FLAGS_WITH_VALUE = new Set(['--company', '--employee', '--emp-id', '--first-name', '--sur-name']);
const FLAGS_BARE = new Set(['--create-manager']);

export const USAGE = [
  'usage: staff:bootstrap bootstrap --company <uuid> (--employee <uuid> | --create-manager --emp-id <id> --first-name <n> --sur-name <n>)',
  '       staff:bootstrap recover   --company <uuid> --employee <uuid>',
  'Host terminal only. The PIN is typed at the prompt, twice; it is never an argument.',
].join('\n');

interface Parsed {
  readonly mode: 'bootstrap' | 'recover';
  readonly companyId: string;
  readonly employeeId?: string;
  readonly create?: { readonly empId: string; readonly firstName: string; readonly surName: string };
}

class Refusal extends Error {
  constructor(readonly code: string, readonly exit: CliExit = 1) {
    super(code);
    this.name = 'CliRefusal';
  }
}

/** Strict argv parsing. A refusal names a flag only when it looks like one; it never echoes a value. */
function parseArgs(argv: readonly string[]): Parsed {
  const [mode, ...rest] = argv;
  if (mode !== 'bootstrap' && mode !== 'recover') throw new Refusal('bad-invocation', 2);
  const values = new Map<string, string>();
  const bare = new Set<string>();
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i] as string;
    if (FLAGS_BARE.has(arg)) {
      bare.add(arg);
    } else if (FLAGS_WITH_VALUE.has(arg)) {
      const value = rest[i + 1];
      if (value === undefined || value.startsWith('--') || values.has(arg)) throw new Refusal('bad-invocation', 2);
      values.set(arg, value);
      i += 1;
    } else {
      throw new Refusal('bad-invocation', 2);
    }
  }
  const companyId = values.get('--company');
  const employeeId = values.get('--employee');
  if (companyId === undefined || !UUID.test(companyId)) throw new Refusal('bad-invocation', 2);
  if (employeeId !== undefined && !UUID.test(employeeId)) throw new Refusal('bad-invocation', 2);
  const wantsCreate = bare.has('--create-manager');
  if (mode === 'recover') {
    if (employeeId === undefined || wantsCreate || values.size !== 2) throw new Refusal('bad-invocation', 2);
    return { mode, companyId, employeeId };
  }
  if (wantsCreate) {
    const empId = values.get('--emp-id');
    const firstName = values.get('--first-name');
    const surName = values.get('--sur-name');
    if (employeeId !== undefined || empId === undefined || firstName === undefined || surName === undefined || values.size !== 4) {
      throw new Refusal('bad-invocation', 2);
    }
    return { mode, companyId, create: { empId, firstName, surName } };
  }
  if (employeeId === undefined || values.size !== 2) throw new Refusal('bad-invocation', 2);
  return { mode, companyId, employeeId };
}

/**
 * `DATABASE_URL` must name THIS machine: loopback host, or an empty host with a unix-socket directory in `?host=`.
 * Returns nothing; throws a `Refusal`. Credentials in the URL are never echoed.
 */
export function assertLocalDatabaseUrl(url: string | undefined): void {
  if (url === undefined || url.trim() === '') throw new Refusal('no-database-configured');
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Refusal('database-url-unreadable');
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') throw new Refusal('database-url-unreadable');
  const socketDir = parsed.searchParams.get('host');
  const hostname = parsed.hostname.toLowerCase();
  if (parsed.searchParams.has('hostaddr') || parsed.searchParams.getAll('host').length > 1) throw new Refusal('remote-database');
  if (hostname === '' && socketDir !== null && socketDir.startsWith('/')) return;
  if (socketDir !== null) throw new Refusal('remote-database');
  if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1') return;
  throw new Refusal('remote-database');
}

const MESSAGES: Readonly<Record<string, string>> = {
  'bad-invocation': USAGE,
  'not-a-tty': 'refused: this command runs only from a terminal on the server host (stdin and stdout must be a TTY).',
  'no-database-configured': 'refused: DATABASE_URL is not set; there is no database to act on.',
  'database-url-unreadable': 'refused: DATABASE_URL is not a postgres URL this command can read.',
  'remote-database': 'refused: the database is not on this machine; this command acts on the host\'s own database only.',
  'pepper-source-not-configured': 'refused: no PIN pepper source is configured on this host (production pepper custody is an open S-2 question).',
  'pepper-unavailable': 'refused: the PIN pepper could not be loaded.',
  'pins-do-not-qualify': 'refused: no acceptable PIN was entered; nothing was written.',
};

/** Runs the command. Returns the exit code; writes only through `host.io`. Never throws for a refusal. */
export async function runStaffCli(argv: readonly string[], host: CliHost): Promise<CliExit> {
  const { io } = host;
  let db: DbDriver | undefined;
  try {
    const parsed = parseArgs(argv);
    if (!io.stdinIsTTY || !io.stdoutIsTTY) throw new Refusal('not-a-tty', 2);
    assertLocalDatabaseUrl(host.env['DATABASE_URL']);
    let pepper: PepperPort;
    try {
      pepper = host.loadPepper();
    } catch (error) {
      throw new Refusal(error instanceof Error && error.name === 'PepperSourceNotConfiguredError' ? 'pepper-source-not-configured' : 'pepper-unavailable');
    }

    db = await host.openDb();
    // Refuse BEFORE a PIN is typed: bootstrap is only for a company with no usable manager (bootstrap.ts repeats it
    // under row locks, so this is the friendly check and that is the binding one).
    if (parsed.mode === 'bootstrap' && (await hasUsableManager(db, parsed.companyId))) {
      throw new StaffBootstrapError('manager-exists', `company ${parsed.companyId} already has an active manager with a PIN; use recover`);
    }
    const employeeId = parsed.create === undefined ? (parsed.employeeId as string) : await createManager(db, parsed);
    const set = parsed.mode === 'bootstrap' ? bootstrapManagerPin : recoverManagerPin;

    for (let attempt = 1; attempt <= MAX_PIN_TRIES; attempt += 1) {
      const pin = await io.readSecret('New manager PIN (6 digits): ');
      const confirmation = await io.readSecret('Repeat the PIN: ');
      const result: SetManagerPinResult = await set(db, { companyId: parsed.companyId, employeeId, pin, confirmation, pepper });
      if (result.ok) {
        io.out(`done: ${parsed.mode} PIN set for employee ${employeeId} (journalled).`);
        return 0;
      }
      io.err(`That PIN was not accepted (${result.refusal}). ${attempt < MAX_PIN_TRIES ? 'Try again.' : ''}`.trim());
    }
    throw new Refusal('pins-do-not-qualify');
  } catch (error) {
    return report(error, io);
  } finally {
    if (db !== undefined) await db.close().catch(() => undefined);
  }
}

async function hasUsableManager(db: Db, companyId: string): Promise<boolean> {
  const usable = await db.query<{ employee_id: string }>(
    `SELECT c.employee_id FROM employee_credential c
       JOIN employee e ON e.id = c.employee_id AND e.company_id = c.company_id
      WHERE c.company_id = $1 AND e.role = 'manager' AND e.deactivated_at IS NULL
        AND c.pin_credential IS NOT NULL AND c.must_set = false LIMIT 1`,
    [companyId],
  );
  return usable.length > 0;
}

/** The "creates a manager" half of §6.3. The caller has already refused when a usable manager exists. */
async function createManager(db: Db, parsed: Parsed): Promise<string> {
  const create = parsed.create as NonNullable<Parsed['create']>;
  const created = await createManagerOnHost(db, { companyId: parsed.companyId, empId: create.empId, firstName: create.firstName, surName: create.surName });
  return created.id;
}

/** Maps anything thrown to one line for the operator. Codes and ids only — never a message that could hold input. */
function report(error: unknown, io: CliIo): CliExit {
  if (error instanceof Refusal) {
    io.err(MESSAGES[error.code] ?? `refused: ${error.code}`);
    return error.exit;
  }
  if (error instanceof StaffBootstrapError) {
    io.err(`refused: ${error.code}`);
    return 1;
  }
  if (error instanceof StaffError) {
    io.err(`refused: ${error.code} (${error.field})`);
    return 1;
  }
  const name = error instanceof Error ? error.name : 'unknown';
  io.err(`failed: ${/^[A-Za-z0-9_]{1,64}$/.test(name) ? name : 'error'}; nothing was printed that could hold a PIN.`);
  return 1;
}
