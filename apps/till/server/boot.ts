/**
 * The till's in-process dev boot — item 4, build unit U-K5a (PLAN §3, D-418, D-421 S-1-A, D-405).
 *
 * Everything the till server needs except the network (U-K5b adds that):
 *
 *   in-memory PGlite (`createPGliteDriver()`, which takes no arguments, so it cannot be given a dataDir)
 *   -> migrate -> company (Café Prøve, `SEED_COMPANY`) + location + cash_register -> `seedCafeProve`
 *   -> an ephemeral dev key pair + certificate, in memory (`dev-key.ts`) -> its `signing_key` row
 *   -> `InMemoryPrivateKeyProvider` -> `createCheckoutService(…, { sessions }, ctx)`; the service takes an operator per call (U-A7a).
 * The dev employee (D-438) is ONE synthetic row, created through the existing `createEmployee` in this
 * boot's own in-memory DB; S-U2's finalise refusal for an unattributed till is untouched.
 *
 * U-A7a (D-691): the service now takes the signed-in operator per call. Until U-A7b adds the real sign-in
 * routes, `TillInstance.service` is a `DevOperatorService` — the arg-less shape the routes use — that signs the
 * ONE dev employee in on this boot's own registry (a dev-only PIN and pepper, in-memory) and passes that
 * operator on every call. U-A7b REPLACES it: delete `devOperatorService` and `DevOperatorService`, hand
 * `till.checkout` (the raw service) to the routes together with the operator the bearer token resolves to.
 *
 * It reads NO database URL and NO key variable. The one environment read is `NODE_ENV`, once, and only
 * `development`, `test` or unset are accepted (D-437 (2); `dev-key.ts` re-checks on its own read). This
 * boot has no production key, no stored database and no fallback. If the key cannot be generated, the
 * boot fails. Everything dies with the process.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { migrate } from '../../../db/migrate';
import { SEED_COMPANY, seedCafeProve } from '../../../src/catalogue/seed';
import { cashPort, manualCardPort } from '../../../src/checkout/payment';
import { createCheckoutService, type CheckoutService, type TillContext } from '../../../src/checkout/service';
import { finalisationSignerFor } from '../../../src/checkout/signer';
import { createPGliteDriver } from '../../../src/db/pglite';
import type { DbDriver } from '../../../src/db/port';
import { createCounterAllocator } from '../../../src/numbering/counter-allocator';
import { InMemoryPrivateKeyProvider } from '../../../src/signing/key-store';
import {
  PIN_LENGTH, createDevTestPepperPort, createEmployee, createOperatorSessionRegistry, encodePinCredential, hashNewPin, resolveOperator, signIn,
  type OperatorContext,
} from '../../../src/staff';
import { generateTillDevKey, isDevEnvironment } from './dev-key';

/** The service as the routes call it today: no operator argument (U-A7b replaces this with the real operator). */
export interface DevOperatorService {
  view(): ReturnType<CheckoutService['view']>;
  current(): ReturnType<CheckoutService['current']>;
  addLine(req: Parameters<CheckoutService['addLine']>[0]): ReturnType<CheckoutService['addLine']>;
  updateLine(orderLineId: string, change: Parameters<CheckoutService['updateLine']>[1]): ReturnType<CheckoutService['updateLine']>;
  removeLine(orderLineId: string): ReturnType<CheckoutService['removeLine']>;
  clear(): ReturnType<CheckoutService['clear']>;
  finalise(tender: Parameters<CheckoutService['finalise']>[0]): ReturnType<CheckoutService['finalise']>;
  next(): ReturnType<CheckoutService['next']>;
  receipt(transactionId: string): ReturnType<CheckoutService['receipt']>;
}

export interface TillInstance {
  readonly service: DevOperatorService;
  /** The raw operator-per-call service (U-A7a). The routes do not use it until U-A7b. */
  readonly checkout: CheckoutService;
  readonly db: DbDriver;
  readonly ctx: TillContext;
  /** D-438: the one synthetic dev employee the dev operator signs in as. */
  readonly devEmployee: { readonly id: string; readonly empId: string };
  close(): Promise<void>;
}

export const TILL_LOCATION_NAME = 'Café Prøve (dev)';
export const TILL_REGISTER_ID = 'DEV-TILL-1';
export const TILL_KEY_VERSION = 'dev-ephemeral-1';
/** D-438: the one synthetic dev employee. Not a person; exists only in this boot's in-memory DB. */
export const DEV_EMPLOYEE_FIRST_NAME = 'Test';
export const DEV_EMPLOYEE_SUR_NAME = 'Medarbejder – dev';

const DEV_EMP_ID = 'TEST-FIXTURE'; // D-405/D-438: a fixture, never presented as a signed-in person

export async function bootTill(): Promise<TillInstance> {
  const nodeEnv = process.env['NODE_ENV'];
  if (!isDevEnvironment(nodeEnv)) {
    throw new Error(`bootTill runs only when NODE_ENV is development, test or unset (an in-memory dev till with a throwaway key); got ${JSON.stringify(nodeEnv)}`);
  }
  const clock = (): Date => new Date();
  const db = await createPGliteDriver();
  try {
    await migrate(db);
    const ctx: TillContext = {
      companyId: randomUUID(),
      locationId: randomUUID(),
      cashRegisterId: randomUUID(),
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
      companyId: ctx.companyId, empId: DEV_EMP_ID, firstName: DEV_EMPLOYEE_FIRST_NAME, surName: DEV_EMPLOYEE_SUR_NAME,
    });
    // U-A7a (D-691): a dev PIN credential + an in-memory dev pepper, so the dev operator signs in through the
    // REAL `signIn` (throttle, journal events, idle). Same INSERT shape as the staff tests; setting a PIN is U-A5's.
    const pepper = createDevTestPepperPort({ keys: new Map([[1, randomBytes(32)]]), currentVersion: 1 });
    // F-3 (review): the PIN is random PER BOOT, never printed or logged (PLAN §5), and lives only in this closure,
    // so the credential row below is unusable by anything else even after U-A7b adds a sign-in route.
    const pinLength = PIN_LENGTH[devEmployee.role].min;
    let devPin = '';
    let made: Awaited<ReturnType<typeof hashNewPin>> | undefined;
    for (let attempt = 0; attempt < 200 && !(made?.ok ?? false); attempt += 1) {
      devPin = String(randomInt(0, 10 ** pinLength)).padStart(pinLength, '0');
      made = await hashNewPin(
        { pin: devPin, confirmation: devPin, role: devEmployee.role, companyId: ctx.companyId, employeeId: devEmployee.id }, pepper);
    }
    if (made === undefined || !made.ok) throw new Error('dev boot: no random dev PIN passed the PIN policy');
    await db.query(
      `INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set)
       VALUES ($1, $2, $3, $4, false)`,
      [devEmployee.id, ctx.companyId, encodePinCredential(made.credential), clock()],
    );
    const sessions = createOperatorSessionRegistry();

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
      sessions,
    }, ctx);

    // The dev operator: the token is held here (never leaves the process); every call resolves it (refreshing
    // idle) and signs the dev employee in again when the session is gone. U-A7b deletes this block.
    let token: string | null = null;
    const signInDev = async (): Promise<OperatorContext> => {
      const signed = await signIn(db, sessions, {
        companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId, employeeId: devEmployee.id, pin: devPin, pepper,
      });
      if (!signed.ok) throw new Error(`dev boot: the dev operator could not sign in (${signed.reason})`);
      token = signed.token;
      return signed.context;
    };
    // F-1 (review): ONE sign-in in flight. Concurrent calls (a double tap on a cold boot or after the idle
    // timeout) join it; a second signIn would end the first session (`switched`) and 401 one request.
    let pending: Promise<OperatorContext> | null = null;
    const operator = async (): Promise<OperatorContext> => {
      for (;;) {
        if (pending === null && token !== null) {
          const resolved = resolveOperator(sessions, { token, cashRegisterId: ctx.cashRegisterId });
          if (resolved.ok) return resolved.context;
        }
        pending ??= signInDev().finally(() => { pending = null; });
        const context = await pending;
        // re-check the session before reuse: it may have gone idle or been replaced while we waited
        const again = token === null ? undefined : resolveOperator(sessions, { token, cashRegisterId: ctx.cashRegisterId });
        if (again?.ok === true && again.context === context) return context;
      }
    };
    const devService = devOperatorService(service, operator);
    return { service: devService, checkout: service, db, ctx, devEmployee: { id: devEmployee.id, empId: DEV_EMP_ID }, close: () => db.close() };
  } catch (error) {
    await db.close();
    throw error;
  }
}

/** Binds the raw service to the dev operator. U-A7b deletes this (see the file header). */
function devOperatorService(service: CheckoutService, operator: () => Promise<OperatorContext>): DevOperatorService {
  return {
    view: () => service.view(),
    current: () => service.current(),
    addLine: async (req) => service.addLine(req, await operator()),
    updateLine: async (id, change) => service.updateLine(id, change, await operator()),
    removeLine: async (id) => service.removeLine(id, await operator()),
    clear: async () => service.clear(await operator()),
    finalise: async (tender) => service.finalise(tender, await operator()),
    next: async () => service.next(await operator()),
    receipt: (id) => service.receipt(id),
  };
}
