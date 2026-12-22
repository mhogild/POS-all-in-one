/**
 * The till's in-process dev boot — item 4, U-K5a (PLAN §3, D-418, D-421 S-1-A); sessions since item 5, U-A7b (D-867).
 *
 * Everything the till server needs except the network (`server.ts` adds that):
 *
 *   in-memory PGlite (`createPGliteDriver()`, which takes no arguments, so it cannot be given a dataDir)
 *   -> migrate -> company (Café Prøve, `SEED_COMPANY`) + location + cash_register -> `seedCafeProve`
 *   -> an ephemeral dev key pair + certificate, in memory (`dev-key.ts`) -> its `signing_key` row
 *   -> `InMemoryPrivateKeyProvider` -> `createCheckoutService(…, { sessions }, ctx)`.
 *
 * U-A7b: there is NO dev operator any more. The D-438 single dev employee, the per-boot random dev PIN and the arg-less
 * dev-operator adapter (D-691) are gone. Instead `dev-staff.ts` seeds one manager and two staff (synthetic, PINs
 * handed in by the caller: typed at the TTY by `main.ts`, fixed test PINs in `e2e-main.ts`), an in-memory dev pepper
 * (which refuses `NODE_ENV=production`) and an `OperatorSessionRegistry` back the REAL `signIn` behind
 * `POST /api/session/sign-in`. `TillInstance.checkout` is the raw operator-per-call service; the routes pass it the operator
 * the bearer token resolves to. A 5 s timer sweeps idle sessions so their `staff.signed_out` events are written (D-502 gate:
 * `close()` clears it and waits for a sweep in flight before the database closes).
 *
 * It reads NO database URL and NO key variable. The one environment read is `NODE_ENV`, once, and only `development` or
 * `test` are accepted (D-437 (2), SA-5 (7): stricter than the dev key's own check, which also takes "unset"). This boot has
 * no production key, no stored database and no fallback. If the key cannot be generated, the boot fails. Everything dies
 * with the process.
 */
import { randomUUID } from 'node:crypto';

import { migrate } from '../../../db/migrate';
import { SEED_COMPANY, seedCafeProve } from '../../../src/catalogue/seed';
import { cashPort, manualCardPort } from '../../../src/checkout/payment';
import { createCorrectionService, type CorrectionService } from '../../../src/checkout/correction';
import { createCheckoutService, type CheckoutService, type TillContext } from '../../../src/checkout/service';
import { OPEN_ORDER_LABELS_DEFAULT } from '../../../src/checkout/orders';
import { finalisationSignerFor } from '../../../src/checkout/signer';
import { createPGliteDriver } from '../../../src/db/pglite';
import type { DbDriver } from '../../../src/db/port';
import { createCounterAllocator } from '../../../src/numbering/counter-allocator';
import { createReportService } from '../../../src/day-end/report-service';
import { createDrawerService, type DrawerService } from '../../../src/drawer/service';
import { createKitchenService, type KitchenService } from '../../../src/kitchen';
import type { ReportService } from '../../../src/reports/day-end';
import type { SerialRunner } from '../../../src/drawer/types';
import { InMemoryPrivateKeyProvider } from '../../../src/signing/key-store';
import {
  createDevTestPepperPort, createOperatorSessionRegistry, generateDevTestPepperKey, sweepOperatorSessions,
  type OperatorSessionRegistry, type PepperPort,
} from '../../../src/staff';
import { createTillAuth, type TillAuth } from './auth';
import { generateTillDevKey } from './dev-key';
import { isSeedableEnvironment, seedDevStaff, type DevStaffRow, type ObtainPin } from './dev-staff';

export const SESSION_SWEEP_MS = 5_000;

export interface TillBootOptions {
  /** Hands over each dev person's PIN (see `dev-staff.ts`). `main.ts` types them; `e2e-main.ts` has fixed test PINs. */
  readonly obtainPin: ObtainPin;
  /** The company's idle rule in whole seconds, 15–300 (default 60). `e2e-main.ts` lowers it to 15. */
  readonly idleSeconds?: number;
  /** TESTS ONLY: a pepper port wrapping the dev one (e.g. a call counter). */
  readonly pepper?: PepperPort;
  /** TESTS ONLY: a registry on a test clock. */
  readonly sessions?: OperatorSessionRegistry;
  /** TESTS ONLY: the sweep period. */
  readonly sweepMs?: number;
}

export interface TillInstance {
  /** The raw operator-per-call service (U-A7a). The routes hand it the operator the bearer token resolves to. */
  readonly checkout: CheckoutService;
  /** U-A4b: the correction service behind `POST /api/corrections` (PLAN-U-A4B; D-1128). */
  readonly correction: CorrectionService;
  /** Sign-in, bearer resolve, sign-out and tiles (`auth.ts`). */
  readonly auth: TillAuth;
  readonly db: DbDriver;
  readonly ctx: TillContext;
  /** The registry behind `auth` (an opaque handle; the routes never touch it). Tests set the idle rule through it. */
  readonly sessions: OperatorSessionRegistry;
  /** The seeded dev people: ids and display names only, never a PIN. */
  readonly staff: readonly DevStaffRow[];
  /** D-699: ONE runner shared by the checkout, drawer and report services (U-D11 wires the latter two to it). */
  readonly serial: SerialRunner;
  /** U-D11: the day-end services, on the shared runner, the till's own register (D-749). */
  readonly drawer: DrawerService;
  readonly reports: ReportService;
  /** U-K3 (item 8): the kitchen screen's feed and done tap, on the shared runner, the till's own register. */
  readonly kitchen: KitchenService;
  close(): Promise<void>;
}

export const TILL_LOCATION_NAME = 'Café Prøve (dev)';
export const TILL_REGISTER_ID = 'DEV-TILL-1';
export const TILL_KEY_VERSION = 'dev-ephemeral-1';

export async function bootTill(opts: TillBootOptions): Promise<TillInstance> {
  const nodeEnv = process.env['NODE_ENV'];
  if (!isSeedableEnvironment(nodeEnv)) {
    throw new Error(`bootTill runs only when NODE_ENV is "development" or "test" (an in-memory dev till with a throwaway key); got ${JSON.stringify(nodeEnv)}`);
  }
  const clock = (): Date => new Date();
  const db = await createPGliteDriver();
  let sweepTimer: NodeJS.Timeout | undefined;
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
    const pepper = opts.pepper ?? createDevTestPepperPort({ keys: new Map([[1, generateDevTestPepperKey()]]), currentVersion: 1 });
    const staff = await seedDevStaff(db, { companyId: ctx.companyId, pepper, obtainPin: opts.obtainPin });
    const sessions = opts.sessions ?? createOperatorSessionRegistry();
    if (opts.idleSeconds !== undefined) sessions.setIdleTimeoutSeconds(ctx.companyId, opts.idleSeconds);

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

    // D-699: one runner shared with the drawer and report services at boot, so a drawer close cannot commit
    // between the checkout gate's read and `finaliseSale` (D-901's race). U-D12 (D-670/D-711): the drawer gate
    // is ON here — the literal `true`, still no env var, argv flag or CLI turns it on or off (AC-Z.54).
    let sharedChain: Promise<unknown> = Promise.resolve();
    const serial: SerialRunner = (fn) => {
      const run = sharedChain.then(fn);
      sharedChain = run.catch(() => undefined);
      return run;
    };
    const finalise = { allocator: createCounterAllocator(), signerFor: finalisationSignerFor(privateKeys, clock), now: clock };
    const checkout = createCheckoutService({
      db,
      finalise,
      clock,
      payments: { cash: cashPort(), 'card-manual': manualCardPort() },
      sessions,
      pepper,   // U-T8a: the service checks an approving manager's PIN with it; no route hands it one yet
      requireDrawerSession: true,
      serial,
      openOrderLabels: OPEN_ORDER_LABELS_DEFAULT,
    }, ctx);
    await checkout.ready();   // U-T3b: the register's open orders, from the journal (none in a new in-memory database)
    // U-A4b (D-1128): the correction service shares the same finalise deps, clock, sessions, pepper and serial
    // runner, so a correction cannot interleave a finalise on this till (D-699).
    const correction = createCorrectionService({ db, finalise, clock, sessions, pepper, serial }, ctx);
    const auth = createTillAuth({ db, sessions, pepper, companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId });

    // U-D11: the drawer and report services on the SAME runner as the checkout (D-699/D-901), the till's own register.
    // The standard float is NOT configured here (null, D-658); AC-Z.54: no route, env var or CLI sets either host option —
    // only U-D12 may flip the checkout's drawer gate, and only in its own integration (D-670/D-711).
    const drawer = createDrawerService({
      companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId, db, sessions, locationId: ctx.locationId,
      clock, standardFloatMinor: null, serial,
    });
    const reports = createReportService({
      companyId: ctx.companyId, cashRegisterId: ctx.cashRegisterId, db, sessions, locationId: ctx.locationId, clock, serial,
    });

    // U-K3: on the SAME runner, so a done tap and a finalise or line change on its order cannot interleave.
    const kitchen = createKitchenService({ db, clock, ctx, sessions, serial });
    await kitchen.ready();   // the lines already marked done, from the journal

    // PLAN §4.2 / D-502: idle sessions end lazily; this writes their `staff.signed_out` (reason `idle`) within one period.
    // One sweep at a time. A failure is logged by class name ONLY (never a message, which could carry an id).
    let inFlight: Promise<void> | undefined;
    sweepTimer = setInterval(() => {
      if (inFlight !== undefined) return;
      inFlight = sweepOperatorSessions(db, sessions).then(undefined, (error: unknown) => {
        const name = error instanceof Error && /^[A-Za-z]{1,64}$/.test(error.name) ? error.name : 'unknown';
        console.error(`till-server: session sweep failed (${name})`);
      }).finally(() => { inFlight = undefined; });
    }, opts.sweepMs ?? SESSION_SWEEP_MS);
    sweepTimer.unref();
    return {
      checkout, correction, auth, db, ctx, sessions, staff, serial, drawer, reports, kitchen,
      close: async () => {
        clearInterval(sweepTimer);
        await inFlight;
        await db.close();
      },
    };
  } catch (error) {
    clearInterval(sweepTimer);
    await db.close();
    throw error;
  }
}
