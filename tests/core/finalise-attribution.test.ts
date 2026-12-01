/**
 * **Item 5, S-U2 · sale attribution in the finalise path** (SPEC AC-10…AC-12, D-458, D-465, D-466).
 *
 * `employeeId` is required on `finaliseSale` and `recordCorrection`. A missing one is refused at
 * ingress (I-2) before any connection is used. Inside the transaction, after the idempotency
 * pre-check (I-4) and before `allocate`, the employee must exist IN the company, be active at commit
 * time, and carry `emp_id === empId`. A refusal burns no number; a retry of a recorded sale is never
 * re-judged.
 *
 * ⚠️ Attribution is CALLER-ASSERTED, not authenticated, until the step-3 PIN design lands. These
 * tests prove consistency of the asserted value, not identity of the person at the till.
 *
 * Fixtures use synthetic names only.
 */
import { afterAll, describe, expect, it } from 'vitest';

import { migrate } from '../../db/migrate';
import { finaliseSale, FinaliseError } from '../../src/core/finalise';
import { readReplayStream, replayEvents } from '../../src/core/replay';
import type { Db, DbDriver } from '../../src/db/port';
import { aFullCancellation, correct, correctionGrant, sell } from './correction-fixture';
import { ownerFor } from '../support/db-handles';
import { resetPublicSchema } from '../support/reset-schema';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb } from './finalise-fixture';

afterAll(closeAll);

const OTHER_COMPANY = '018f7b00-0004-7000-8000-0000000005c1';
const OTHER_EMPLOYEE = '018f7b00-0004-7000-8000-0000000005c4';
const SECOND_EMPLOYEE = '018f7b00-0004-7000-8000-0000000005e2';
const NO_SUCH_EMPLOYEE = '018f7b00-0004-7000-8000-0000000005ff';

async function nextValue(db: Db): Promise<bigint | undefined> {
  const rows = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [ID.company],
  );
  return rows[0]?.next_value;
}

async function transactionCount(db: Db): Promise<number> {
  const rows = await db.query<{ n: bigint }>('SELECT count(*) AS n FROM journal_transaction');
  return Number(rows[0]?.n ?? 0n);
}

async function deactivate(db: Db, employeeId: string): Promise<void> {
  await db.query('UPDATE employee SET deactivated_at = now() WHERE id = $1', [employeeId]);
}

/** The refusal `promise` rejects with, as a `FinaliseError` (fails the test otherwise). */
async function refusal(promise: Promise<unknown>): Promise<FinaliseError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(FinaliseError);
    return error as FinaliseError;
  }
  throw new Error('expected a refusal, but the call succeeded');
}

/**
 * A driver that counts every use; ingress refusals must leave it at zero. It carries a no-op
 * `close` because `recordTransaction` refuses a non-root handle (`record-needs-a-root-driver`)
 * before `accept` runs — that is a type check on the handle, not a use of it.
 */
function countingDb(db: Db): { db: DbDriver; uses: () => number } {
  let uses = 0;
  return {
    db: {
      close: async (): Promise<void> => undefined,
      query: async <T>(sql: string, params?: unknown[]): Promise<T[]> => {
        uses += 1;
        return db.query<T>(sql, params);
      },
      transaction: <T>(fn: (tx: Db) => Promise<T>): Promise<T> => {
        uses += 1;
        return db.transaction<T>(fn);
      },
    },
    uses: () => uses,
  };
}

/** One recorded sale, so the counter row exists and "unchanged" is a real comparison. */
async function withOneSale(): Promise<Db> {
  const db = await migratedDb();
  await finaliseSale(db, deps(), aSale({ eventId: eventId('a0') }));
  expect(await nextValue(db)).toBe(2n);
  return db;
}

describe(`S-U2 · attribution in the finalise path (${LEG})`, () => {
  it('missing or null employeeId is employee-required at ingress, before any connection is used', async () => {
    const db = await migratedDb();
    for (const value of [undefined, null]) {
      const counting = countingDb(db);
      const error = await refusal(
        finaliseSale(counting.db, deps(), aSale({ employeeId: value } as never)),
      );
      expect(error.code).toBe('employee-required');
      expect(error.field).toBe('employeeId');
      expect(counting.uses()).toBe(0);
    }
    // And for a correction, through the same `accept`.
    const { employeeId: _dropped, ...withoutEmployee } = aFullCancellation(
      // A stand-in original: the refusal happens before anything about it is looked up.
      { transactionId: NO_SUCH_EMPLOYEE, payload: { transAmntInMinor: '12500' } } as never,
      eventId('a9'),
    );
    const counting = countingDb(db);
    // The grant is minted on the RAW handle (U-A4a): the assertion is that `recordCorrection`
    // itself uses no connection, not that the fixture grant does (D-1123).
    const error = await refusal(correct(counting.db, withoutEmployee as never, db));
    expect(error.code).toBe('employee-required');
    expect(counting.uses()).toBe(0);
  });

  it('an unknown employee is employee-not-found and burns no number', async () => {
    const db = await withOneSale();
    const error = await refusal(
      finaliseSale(db, deps(), aSale({ eventId: eventId('a1'), employeeId: NO_SUCH_EMPLOYEE })),
    );
    expect(error.code).toBe('employee-not-found');
    expect(error.field).toBe('employeeId');
    expect(await nextValue(db)).toBe(2n);
    expect(await transactionCount(db)).toBe(1);
  });

  it("another company's employee is refused exactly like a non-existent one (no cross-tenant hint)", async () => {
    const db = await withOneSale();
    await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
      OTHER_COMPANY,
      '99999998',
      'Test Anden ApS',
    ]);
    await db.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, '1002', 'Test', 'Medarbejder-Anden')`,
      [OTHER_EMPLOYEE, OTHER_COMPANY],
    );

    const crossTenant = await refusal(
      finaliseSale(db, deps(), aSale({ eventId: eventId('a2'), employeeId: OTHER_EMPLOYEE })),
    );
    const unknown = await refusal(
      finaliseSale(db, deps(), aSale({ eventId: eventId('a3'), employeeId: NO_SUCH_EMPLOYEE })),
    );
    expect(crossTenant.code).toBe('employee-not-found');
    // Same code, same field, same message modulo the id the caller itself supplied.
    expect(crossTenant.field).toBe(unknown.field);
    expect(crossTenant.message.replace(OTHER_EMPLOYEE, '<id>')).toBe(
      unknown.message.replace(NO_SUCH_EMPLOYEE, '<id>'),
    );
    expect(crossTenant.message).not.toContain(OTHER_COMPANY);
    expect(await nextValue(db)).toBe(2n);
    expect(await transactionCount(db)).toBe(1);
  });

  it('a deactivated employee is employee-deactivated and burns no number', async () => {
    const db = await withOneSale();
    await deactivate(db, ID.employee);
    const error = await refusal(finaliseSale(db, deps(), aSale({ eventId: eventId('a4') })));
    expect(error.code).toBe('employee-deactivated');
    expect(error.field).toBe('employeeId');
    expect(await nextValue(db)).toBe(2n);
    expect(await transactionCount(db)).toBe(1);
  });

  it('empId not equal to the employee row is emp-id-mismatch; the message names neither value', async () => {
    const db = await withOneSale();
    await db.query(
      `INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, 'E-2002', 'Test', 'Medarbejder-To')`,
      [SECOND_EMPLOYEE, ID.company],
    );
    // `aSale()` signs `empId: '1002'`; the named row's `emp_id` is `E-2002`.
    const error = await refusal(
      finaliseSale(db, deps(), aSale({ eventId: eventId('a5'), employeeId: SECOND_EMPLOYEE })),
    );
    expect(error.code).toBe('emp-id-mismatch');
    expect(error.field).toBe('empId');
    expect(error.message).not.toContain('1002');
    expect(error.message).not.toContain('E-2002');
    expect(await nextValue(db)).toBe(2n);
    expect(await transactionCount(db)).toBe(1);
  });

  it('happy path: journal_event.employee_id is the attributed employee; an uppercase uuid matches', async () => {
    const db = await migratedDb();
    const result = await finaliseSale(
      db,
      deps(),
      aSale({ eventId: eventId('a6'), employeeId: ID.employee.toUpperCase() }),
    );
    expect(result.replayed).toBe(false);
    const rows = await db.query<{ employee_id: string }>(
      'SELECT employee_id FROM journal_event WHERE event_id = $1',
      [eventId('a6')],
    );
    expect(rows).toEqual([{ employee_id: ID.employee }]);
  });

  it('a retry of an already-recorded sale still replays after the employee is deactivated (AC-12)', async () => {
    const db = await migratedDb();
    const input = aSale({ eventId: eventId('a7') });
    const first = await finaliseSale(db, deps(), input);
    await deactivate(db, ID.employee);

    const retry = await finaliseSale(db, deps(), input);
    expect(retry.replayed).toBe(true);
    expect(retry.nr).toBe(first.nr);
    expect(retry.transactionId).toBe(first.transactionId);
    expect(await nextValue(db)).toBe(2n);
  });

  it('journal replay still reproduces a sale whose employee was deactivated afterwards (AC-12)', async () => {
    // History is not re-judged: replay checks only that the employee ROW exists (§7.13,
    // `assertMasterData`), never its active status.
    const db = await migratedDb();
    const recorded = await finaliseSale(db, deps(), aSale({ eventId: eventId('c1') }));
    await deactivate(db, ID.employee);

    const events = await readReplayStream(db, ID.company);
    const masterTables = ['company', 'location', 'cash_register', 'employee', 'signing_key', 'chain_segment'];
    const master = new Map<string, Record<string, unknown>[]>();
    for (const table of masterTables) {
      master.set(table, await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`));
    }

    // An empty store, master data provisioned identically (§7 R-6) — the employee still deactivated.
    await resetPublicSchema(ownerFor(db));
    await migrate(ownerFor(db));
    for (const table of masterTables) {
      for (const row of master.get(table) ?? []) {
        const keys = Object.keys(row);
        await db.query(
          `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${String(i + 1)}`).join(', ')})`,
          keys.map((key) => row[key]),
        );
      }
    }
    const deactivated = await db.query<{ deactivated_at: unknown }>(
      'SELECT deactivated_at FROM employee WHERE id = $1',
      [ID.employee],
    );
    expect(deactivated[0]?.deactivated_at).not.toBeNull();
    expect(await transactionCount(db)).toBe(0);

    const result = await replayEvents(db, ID.company, events);
    expect(result.eventsAppended).toBe(1);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0]?.inserted).toBe(true);
    expect(result.transactions[0]?.transactionId).toBe(recorded.transactionId);
    expect(result.transactions[0]?.nr).toBe(String(recorded.nr));
    expect(await transactionCount(db)).toBe(1);
    const rows = await db.query<{ employee_id: string }>(
      'SELECT employee_id FROM journal_event WHERE event_id = $1',
      [eventId('c1')],
    );
    expect(rows).toEqual([{ employee_id: ID.employee }]);
  });

  it('a correction by a deactivated employee is refused the same way, burning no number', async () => {
    const db = await migratedDb();
    const sale = await sell(db, aSale({ eventId: eventId('a8') }));
    // U-A4a: the grant must be minted while the employee is still active — the fixture's sign-in
    // itself refuses a deactivated employee, so minting after `deactivate` would test the fixture,
    // not the correction (D-1123). The correction's own I-5 check then refuses at commit time.
    const input = aFullCancellation(sale, eventId('b8'));
    const authority = await correctionGrant(db, input);
    await deactivate(db, ID.employee);

    const error = await refusal(correct(db as never, { ...input, authority }));
    expect(error.code).toBe('employee-deactivated');
    expect(await nextValue(db)).toBe(2n);
    expect(await transactionCount(db)).toBe(1);
  });
});
