/**
 * Shared setup for U-K3b's finalise and receipt tests. Not a test file (`*.test.ts` only are collected).
 * A real migrated DB (`migratedDb`, the café catalogue via `seedCafeProve`) and the test signing deps of
 * `tests/core/finalise-fixture.ts`, which is read-only here. The shipped signer adapter is U-K5a's.
 */
import { expect } from 'vitest';

import { seedCafeProve } from '../../src/catalogue/seed';
import type { TillProduct, TillView } from '../../src/catalogue/types';
import { CheckoutError, type CheckoutErrorCode } from '../../src/checkout/errors';
import { cashPort, manualCardPort, type CashTender, type ManualCardTender, type PaymentPort } from '../../src/checkout/payment';
import { createCheckoutService, type CheckoutDeps, type CheckoutService, type TillContext } from '../../src/checkout/service';
import type { AddLineRequest } from '../../src/checkout/types';
import type { DbDriver } from '../../src/db/port';
import { JOURNAL_TABLES } from '../../src/journal/append-only';
import { deps, ID, migratedDb } from '../core/finalise-fixture';

export const CTX: TillContext = {
  companyId: ID.company,
  locationId: ID.location,
  cashRegisterId: ID.register,
  // S-U2: finaliseSale requires an attributed employee. This is the synthetic employee `migratedDb` seeds
  // (`Test Medarbejder-1002`, tests/core/finalise-fixture.ts); empId must equal its emp_id (emp-id-mismatch).
  empId: '1002',                   // D-405
  employeeId: ID.employee,
};

export interface Harness {
  readonly db: DbDriver;
  view: TillView;
  service(overrides?: Partial<CheckoutDeps>, ctx?: TillContext): CheckoutService;
  line(name: string, options?: readonly string[], quantity?: number, variant?: number): AddLineRequest;
  /** Every row of the five journal tables plus the counter: the "nothing written" witness. */
  snapshot(): Promise<string>;
}

/** Ports that count their calls, around the real cash and manual-card ports. */
export function countingPorts(): { calls: string[]; payments: CheckoutDeps['payments'] } {
  const calls: string[] = [];
  const wrap = <R extends CashTender | ManualCardTender>(port: PaymentPort<R>): PaymentPort<R> => ({
    method: port.method,
    tender: (req, ctx) => { calls.push(port.method); return port.tender(req, ctx); },
  });
  return { calls, payments: { cash: wrap(cashPort()), 'card-manual': wrap(manualCardPort()) } };
}

const json = (rows: unknown): string => JSON.stringify(rows, (_k, v: unknown) => (typeof v === 'bigint' ? `${v}n` : v));

export async function harness(): Promise<Harness> {
  const db = await migratedDb();
  expect(await seedCafeProve(db, ID.company)).toEqual({ loaded: true });
  let tick = Date.parse('2026-06-01T09:00:00.000Z');
  const clock = (): Date => new Date((tick += 1000));
  const h: Harness = {
    db,
    view: undefined as unknown as TillView,
    service: (overrides = {}, ctx = CTX) => createCheckoutService(
      { db, finalise: deps(), clock, payments: { cash: cashPort(), 'card-manual': manualCardPort() }, ...overrides }, ctx),
    line(name, options = [], quantity = 1, variant = 0) {
      const p: TillProduct | undefined = h.view.categories.flatMap((c) => c.products).find((x) => x.name === name);
      if (p === undefined) throw new Error(`no product ${name}`);
      const optionIds = options.map((o) => p.modifierGroups.flatMap((g) => g.options).find((x) => x.name === o)!.optionId);
      return { productId: p.productId, variantId: p.variants[variant]!.variantId, optionIds, quantity };
    },
    async snapshot() {
      const out: unknown[] = [];
      for (const table of [...JOURNAL_TABLES, 'consecutive_number_counter']) {
        out.push(table, await db.query(`SELECT * FROM ${table} ORDER BY 1`));
      }
      return json(out);
    },
  };
  h.view = await h.service().view();
  return h;
}

export async function refusal(p: Promise<unknown>, code: CheckoutErrorCode): Promise<CheckoutError> {
  const e: unknown = await p.then(() => undefined, (x: unknown) => x);
  expect(e).toBeInstanceOf(CheckoutError);
  expect((e as CheckoutError).code).toBe(code);
  return e as CheckoutError;
}

export const count = async (db: DbDriver, sql: string, params: unknown[] = []): Promise<number> =>
  Number((await db.query<{ n: bigint }>(`SELECT count(*) AS n FROM ${sql}`, params))[0]!.n);
