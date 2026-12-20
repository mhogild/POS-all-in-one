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
import type { OperatorContext } from '../../src/staff';
import type { AddLineRequest } from '../../src/checkout/types';
import { PREFINAL_EVENT_TYPE, saleDiscontinuedV1 } from '../../src/checkout/events';
import { listOpenOrders } from '../../src/checkout/open-orders';
import { asEventId } from '../../src/contract/types';
import type { DbDriver } from '../../src/db/port';
import { append } from '../../src/journal/repository';
import { JOURNAL_TABLES } from '../../src/journal/append-only';
import { deps, ID, migratedDb, uuid } from '../core/finalise-fixture';
import { createOperatorKit, type OperatorKit } from '../support/operator';

/** The till: a company, a location, a register. NO employee (U-A7a) — the operator is signed in per call. */
export const CTX: TillContext = {
  companyId: ID.company,
  locationId: ID.location,
  cashRegisterId: ID.register,
};
/** The synthetic employee `migratedDb` seeds (`Test Medarbejder-1002`, tests/core/finalise-fixture.ts). */
export const OPERATOR_EMP_ID = '1002';

/** The service as most tests drive it: every call carries the harness's default operator. */
export interface BoundService {
  view: CheckoutService['view'];
  current: CheckoutService['current'];
  addLine(req: Parameters<CheckoutService['addLine']>[0]): ReturnType<CheckoutService['addLine']>;
  updateLine(id: string, change: Parameters<CheckoutService['updateLine']>[1]): ReturnType<CheckoutService['updateLine']>;
  removeLine(id: string): ReturnType<CheckoutService['removeLine']>;
  clear(): ReturnType<CheckoutService['clear']>;
  finalise(tender: Parameters<CheckoutService['finalise']>[0]): ReturnType<CheckoutService['finalise']>;
  next(): ReturnType<CheckoutService['next']>;
  receipt: CheckoutService['receipt'];
}
export function bindOperator(s: CheckoutService, op: OperatorContext): BoundService {
  return {
    view: () => s.view(), current: () => s.current(), receipt: (id) => s.receipt(id),
    addLine: (r) => s.addLine(r, op), updateLine: (id, c) => s.updateLine(id, c, op), removeLine: (id) => s.removeLine(id, op),
    clear: () => s.clear(op), finalise: (t) => s.finalise(t, op), next: () => s.next(op),
  };
}

export interface Harness {
  readonly db: DbDriver;
  view: TillView;
  /** Signs operators in (the real `signIn`) on the registry every service of this harness shares. */
  readonly kit: OperatorKit;
  /** The default operator: employee `1002`, signed in on the harness register. */
  op: OperatorContext;
  /** The service bound to `op`. */
  service(overrides?: Partial<CheckoutDeps>, ctx?: TillContext): BoundService;
  /** The service itself: operator per call. */
  raw(overrides?: Partial<CheckoutDeps>, ctx?: TillContext): CheckoutService;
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
  const kit = createOperatorKit(db);
  await kit.enrol({ companyId: ID.company, employeeId: ID.employee });
  const h: Harness = {
    db,
    kit,
    op: await kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.employee }),
    view: undefined as unknown as TillView,
    raw: (overrides = {}, ctx = CTX) => createCheckoutService(
      { db, finalise: deps(), clock, payments: { cash: cashPort(), 'card-manual': manualCardPort() }, sessions: kit.registry, pepper: kit.pepper, ...overrides }, ctx),
    service: (overrides, ctx) => bindOperator(h.raw(overrides, ctx), h.op),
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

/**
 * For files that share one database across tests: ends every order earlier tests left open on the default register.
 * Since U-T3b a new service takes up the register's open orders, so a leftover would become the next test's order.
 */
export async function endLeftoverOrders(db: DbDriver): Promise<void> {
  const { orders } = await listOpenOrders(db, { companyId: ID.company, cashRegisterId: ID.register });
  for (const o of orders) {
    await db.transaction((tx) => append(tx, {
      eventId: asEventId(uuid()), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register, employeeId: ID.employee,
      eventType: PREFINAL_EVENT_TYPE.discontinued, occurredAt: new Date('2026-06-01T09:00:00.000Z'),
      payload: saleDiscontinuedV1(o.orderId, o.lineCount, o.openValueMinor), schemaVersion: 1,
      saftEventType: PREFINAL_EVENT_TYPE.discontinued, saftPredefinedBasicId: null,
    }));
  }
}
