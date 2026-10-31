/**
 * Admin boot — item 3, build unit U-C5 (RESEARCH §6.7, PLAN §1 "Admin data source").
 *
 * The admin's data lives in an IN-MEMORY PGlite, created here, migrated, given one company (Café
 * Prøve) and seeded. It never opens the environment-selected database driver and reads no database
 * connection variable, so it cannot reach a real Postgres even when one is configured for the rest
 * of the repo. Everything resets on restart; the pages say so (`html.ts`'s banner).
 *
 * The only configurable thing is the PORT (`ADMIN_PORT`, default 4317, read by `main.ts`). The host
 * is `server.ts`'s literal `LISTEN_HOST`.
 *
 * U-A6 (D-578, D-685): the same in-memory database also gets ONE synthetic manager ("Leder – dev",
 * empId `ADMIN-DEV`) and an in-memory dev pepper (which refuses `NODE_ENV=production`). The manager's PIN
 * is set through U-A5a's `bootstrapManagerPin` from whatever `obtainPin` hands over: `main.ts` reads it
 * from the TTY, `e2e-main.ts` passes a fixed synthetic test PIN. This module reads no PIN from the
 * environment, the command line, a file or a default. Its manager, locks and sessions are its own and die with it.
 *
 * SA-4 / D-596 (BINDING): admin sign-in and sign-out are NOT journalled, and that is acceptable only while this
 * database is the throwaway in-memory one above. Any change that points the admin at a shared or persistent
 * database is a new S-1 (D-168) and must journal admin sign-in/out first (see `server.ts` `handleSignIn`).
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';

import { migrate } from '../../db/migrate';
import { SEED_COMPANY, seedCafeProve } from '../../src/catalogue/index';
import { createPGliteDriver } from '../../src/db/pglite';
import type { DbDriver } from '../../src/db/port';
import { createDevTestPepperPort, generateDevTestPepperKey, type PepperPort, type PinPolicyRefusal } from '../../src/staff/index';
import { bootstrapManagerPin } from '../../src/staff/bootstrap';
import { createManagerOnHost } from '../../src/staff/host-create';
import { createAdminSessions, type AdminSessions } from './auth';
import { createAdminServer, listen } from './server';

export const DEFAULT_ADMIN_PORT = 4317;

/** `ADMIN_PORT`'s text -> a port 1..65535. Unset or empty -> 4317. Anything else throws. */
export function parseAdminPort(text: string | undefined): number {
  if (text === undefined || text === '') return DEFAULT_ADMIN_PORT;
  if (!/^\d{1,5}$/.test(text) || Number(text) < 1 || Number(text) > 65535) {
    throw new Error(`ADMIN_PORT must be a whole number from 1 to 65535, got ${JSON.stringify(text)}`);
  }
  return Number(text);
}

export interface AdminInstance {
  readonly db: DbDriver;
  readonly companyId: string;
  readonly server: Server;
  readonly port: number;
  close(): Promise<void>;
}

export interface BootOptions {
  /**
   * Hands over the manager's PIN and its confirmation. Called again, with the policy refusal, until the
   * PIN is accepted (at most `MAX_PIN_ATTEMPTS` times).
   */
  readonly obtainPin: (previousRefusal?: PinPolicyRefusal) => Promise<{ readonly pin: string; readonly confirmation: string }>;
  /** TESTS ONLY: a pepper port wrapping the dev one (e.g. a call counter). */
  readonly pepper?: PepperPort;
  /** TESTS ONLY: sessions on a test clock. */
  readonly sessions?: AdminSessions;
}

export const ADMIN_DEV_EMP_ID = 'ADMIN-DEV';
const MAX_PIN_ATTEMPTS = 10;

/** Boots the admin on `127.0.0.1:<port>`. `port` 0 picks a free port (tests). */
export async function bootAdmin(port: number, opts: BootOptions): Promise<AdminInstance> {
  const db = await createPGliteDriver();
  try {
    await migrate(db);
    const companyId = randomUUID();
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [companyId, SEED_COMPANY.cvr, SEED_COMPANY.name]);
    await seedCafeProve(db, companyId);
    const pepper = opts.pepper ?? createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 });
    // D-796: `createEmployee` refuses role 'manager' since U-A5b (D-530). This boot is the host operator creating the first
    // manager of its own throwaway DB (AUTH-DESIGN §6.3: whoever runs the process is the root of trust), so it uses the
    // host-only creator; the PIN still comes only through `bootstrapManagerPin`. The dev pepper refuses NODE_ENV=production.
    const manager = await createManagerOnHost(db, { companyId, empId: ADMIN_DEV_EMP_ID, firstName: 'Leder', surName: '– dev' });
    let refusal: PinPolicyRefusal | undefined;
    for (let attempt = 1; ; attempt++) {
      if (attempt > MAX_PIN_ATTEMPTS) throw new Error('catalogue-admin: no acceptable manager PIN was given');
      const { pin, confirmation } = await opts.obtainPin(refusal);
      const set = await bootstrapManagerPin(db, { companyId, employeeId: manager.id, pin, confirmation, pepper });
      if (set.ok) break;
      refusal = set.refusal;
    }
    const server = createAdminServer({ db, companyId, sessions: opts.sessions ?? createAdminSessions(), pepper });
    const bound = await listen(server, port);
    return {
      db,
      companyId,
      server,
      port: bound.port,
      close: async () => {
        await new Promise<void>((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
        await db.close();
      },
    };
  } catch (error) {
    await db.close();
    throw error;
  }
}
