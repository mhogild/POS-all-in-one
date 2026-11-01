/**
 * Test support for tills that take a signed-in operator per call (U-A7a, PLAN-AUTH-UNITS §4.1).
 *
 * A context is minted ONLY by the real `signIn` (WeakSet brand, U-A3). Nothing here forges one, and no test
 * may build an `OperatorContext` or a `TillContext` carrying an employee by hand (the scan in
 * `tests/checkout/operator.test.ts` pins that). The credential INSERT is TEST SUPPORT ONLY — setting a PIN is U-A5's.
 * Every value is synthetic. Not a test file (`*.test.ts` only are collected).
 */
import type { Db } from '../../src/db/port';
import {
  createDevTestPepperPort,
  encodePinCredential,
  hashNewPin,
  signIn,
  type OperatorContext,
  type OperatorSessionRegistry,
  type PepperPort,
} from '../../src/staff';
import { createOperatorSessionRegistryWithClock } from '../../src/staff/session';

export const TEST_PIN = '830516';

export interface OperatorKit {
  readonly registry: OperatorSessionRegistry;
  readonly pepper: PepperPort;
  /** The registry's clock (separate from the till's journal clock). */
  now(): Date;
  advance(seconds: number): void;
  /** An `employee` row (active, `staff` unless told otherwise) with a PIN credential. */
  addEmployee(input: { companyId: string; employeeId: string; empId: string; role?: 'staff' | 'manager' }): Promise<void>;
  /** A PIN credential for an employee row that already exists. */
  enrol(input: { companyId: string; employeeId: string; role?: 'staff' | 'manager' }): Promise<void>;
  /** The real `signIn`. Ends whoever was signed in on that register (`switched`). */
  signInAs(input: { companyId: string; cashRegisterId: string; employeeId: string }): Promise<OperatorContext>;
}

export function createOperatorKit(db: Db, startAt: Date = new Date('2026-06-01T08:00:00.000Z')): OperatorKit {
  let clock = startAt;
  const registry = createOperatorSessionRegistryWithClock(() => clock);
  const pepper = createDevTestPepperPort({ keys: new Map([[1, Buffer.alloc(32, 0x5a)]]), currentVersion: 1, env: {} });
  const kit: OperatorKit = {
    registry,
    pepper,
    now: () => clock,
    advance(seconds) { clock = new Date(clock.getTime() + seconds * 1000); },
    async enrol({ companyId, employeeId, role = 'staff' }) {
      const made = await hashNewPin({ pin: TEST_PIN, confirmation: TEST_PIN, role, companyId, employeeId }, pepper);
      if (!made.ok) throw new Error('fixture PIN refused by policy');
      await db.query(
        `INSERT INTO employee_credential (employee_id, company_id, pin_credential, set_at, must_set)
         VALUES ($1, $2, $3, '2026-05-01T08:00:00Z', false)`,
        [employeeId, companyId, encodePinCredential(made.credential)],
      );
    },
    async addEmployee({ companyId, employeeId, empId, role = 'staff' }) {
      await db.query(
        `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name, role, created_at)
         VALUES ($1, $2, $3, 'Test', 'Operatør-' || $3::text, $4, '2026-05-01T08:00:00Z')`,
        [employeeId, companyId, empId, role],
      );
      await kit.enrol({ companyId, employeeId, role });
    },
    async signInAs({ companyId, cashRegisterId, employeeId }) {
      const result = await signIn(db, registry, { companyId, cashRegisterId, employeeId, pin: TEST_PIN, pepper });
      if (!result.ok) throw new Error(`fixture sign-in refused: ${result.reason}`);
      return result.context;
    },
  };
  return kit;
}
