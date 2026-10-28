/**
 * The till's in-process dev boot — item 4, build unit U-K5a (PLAN §3, D-418, D-421 S-1-A, D-405).
 *
 * Everything the till server needs except the network (U-K5b adds that):
 *
 *   in-memory PGlite (`createPGliteDriver()`, which takes no arguments, so it cannot be given a dataDir)
 *   -> migrate -> company (Café Prøve, `SEED_COMPANY`) + location + cash_register -> `seedCafeProve`
 *   -> an ephemeral dev key pair + certificate, in memory (`dev-key.ts`) -> its `signing_key` row
 *   -> `InMemoryPrivateKeyProvider` -> `createCheckoutService(…, { empId: 'TEST-FIXTURE', employeeId: <dev employee> })`.
 * The dev employee (D-438) is ONE synthetic row, created through the existing `createEmployee` in this
 * boot's own in-memory DB; S-U2's finalise refusal for an unattributed till is untouched.
 *
 * It reads NO database URL and NO key variable. The one environment read is `NODE_ENV`, once, and only
 * `development`, `test` or unset are accepted (D-437 (2); `dev-key.ts` re-checks on its own read). This
 * boot has no production key, no stored database and no fallback. If the key cannot be generated, the
 * boot fails. Everything dies with the process.
 */
import { randomUUID } from 'node:crypto';

import { migrate } from '../../../db/migrate';
import { SEED_COMPANY, seedCafeProve } from '../../../src/catalogue/seed';
import { cashPort, manualCardPort } from '../../../src/checkout/payment';
import { createCheckoutService, type CheckoutService, type TillContext } from '../../../src/checkout/service';
import { finalisationSignerFor } from '../../../src/checkout/signer';
import { createPGliteDriver } from '../../../src/db/pglite';
import type { DbDriver } from '../../../src/db/port';
import { createCounterAllocator } from '../../../src/numbering/counter-allocator';
import { InMemoryPrivateKeyProvider } from '../../../src/signing/key-store';
import { createEmployee } from '../../../src/staff';
import { generateTillDevKey, isDevEnvironment } from './dev-key';

export interface TillInstance {
  readonly service: CheckoutService;
  readonly db: DbDriver;
  readonly ctx: TillContext;
  close(): Promise<void>;
}

export const TILL_LOCATION_NAME = 'Café Prøve (dev)';
export const TILL_REGISTER_ID = 'DEV-TILL-1';
export const TILL_KEY_VERSION = 'dev-ephemeral-1';
/** D-438: the one synthetic dev employee. Not a person; exists only in this boot's in-memory DB. */
export const DEV_EMPLOYEE_FIRST_NAME = 'Test';
export const DEV_EMPLOYEE_SUR_NAME = 'Medarbejder – dev';

export async function bootTill(): Promise<TillInstance> {
  const nodeEnv = process.env['NODE_ENV'];
  if (!isDevEnvironment(nodeEnv)) {
    throw new Error(`bootTill runs only when NODE_ENV is development, test or unset (an in-memory dev till with a throwaway key); got ${JSON.stringify(nodeEnv)}`);
  }
  const clock = (): Date => new Date();
  const db = await createPGliteDriver();
  try {
    await migrate(db);
    let ctx: TillContext = {
      companyId: randomUUID(),
      locationId: randomUUID(),
      cashRegisterId: randomUUID(),
      empId: 'TEST-FIXTURE', // D-405: a process-config fixture, never presented as a signed-in user
      employeeId: null,
    };
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [ctx.companyId, SEED_COMPANY.cvr, SEED_COMPANY.name]);
    await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [ctx.locationId, ctx.companyId, TILL_LOCATION_NAME]);
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1, $2, $3, $4, $5)`,
      [ctx.cashRegisterId, ctx.companyId, ctx.locationId, TILL_REGISTER_ID, 'DEV-SN-1'],
    );
    await seedCafeProve(db, ctx.companyId);
    // D-438: S-U2 refuses to finalise without an attributed employee. Seed one synthetic row (dev boot
    // only: the NODE_ENV allowlist above has already refused every other environment).
    const devEmployee = await createEmployee(db, {
      companyId: ctx.companyId, empId: ctx.empId, firstName: DEV_EMPLOYEE_FIRST_NAME, surName: DEV_EMPLOYEE_SUR_NAME,
    });
    ctx = { ...ctx, employeeId: devEmployee.id };

    // The public half goes into signing_key; the private half only into this process's memory.
    // The dev certificate lives 24 h (dev-key.ts) and NOTHING checks its notAfter: signing and verifying
    // read only the key, and valid_to stays NULL like every existing key row. Dev only (D-437 (5)); a
    // till running past a day keeps signing with an expired dev certificate.
    const issuedAt = clock();
    const key = generateTillDevKey(issuedAt);
    await db.query(
      `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
       VALUES ($1, $2, $3, $4, $5, $6, NULL)`,
      [randomUUID(), ctx.companyId, ctx.cashRegisterId, TILL_KEY_VERSION, key.certificatePem, issuedAt],
    );
    const privateKeys = new InMemoryPrivateKeyProvider().set(ctx.companyId, ctx.cashRegisterId, TILL_KEY_VERSION, key.privateKeyPem);

    const service = createCheckoutService({
      db,
      finalise: { allocator: createCounterAllocator(), signerFor: finalisationSignerFor(privateKeys, clock), now: clock },
      clock,
      payments: { cash: cashPort(), 'card-manual': manualCardPort() },
    }, ctx);
    return { service, db, ctx, close: () => db.close() };
  } catch (error) {
    await db.close();
    throw error;
  }
}
