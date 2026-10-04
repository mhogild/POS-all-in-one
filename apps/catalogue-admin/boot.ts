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
 */
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';

import { migrate } from '../../db/migrate';
import { SEED_COMPANY, seedCafeProve } from '../../src/catalogue/index';
import { createPGliteDriver } from '../../src/db/pglite';
import type { DbDriver } from '../../src/db/port';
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

/** Boots the admin on `127.0.0.1:<port>`. `port` 0 picks a free port (tests). */
export async function bootAdmin(port: number): Promise<AdminInstance> {
  const db = await createPGliteDriver();
  try {
    await migrate(db);
    const companyId = randomUUID();
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [companyId, SEED_COMPANY.cvr, SEED_COMPANY.name]);
    await seedCafeProve(db, companyId);
    const server = createAdminServer({ db, companyId });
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
