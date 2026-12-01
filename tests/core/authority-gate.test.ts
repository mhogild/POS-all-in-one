/**
 * U-A4a — the `AuthorityGrant` gate (AUTH-DESIGN §4.2, §4.3, §4.4; D-473, D-474, D-477). Closes the D-107
 * tripwire: no correction and no void is recorded without a genuine, bound, unexpired, unspent grant from an
 * active manager. Grants are minted through the real path (`signIn` + `authoriseActionAt`, see
 * `tests/support/authority.ts`). Every value is synthetic.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { asEventId } from '../../src/contract/types';
import { claimAuthorityGrantIssuer, isIssuedAuthorityGrant, type AuthorityGrant } from '../../src/core/authority';
import { recordCorrection } from '../../src/core/correction';
import { finaliseSale } from '../../src/core/finalise';
import type { DbDriver } from '../../src/db/port';
import { append } from '../../src/journal/repository';
import { OperatorSessionError } from '../../src/staff';
import { authoriseActionAt } from '../../src/staff/authority';
import { deactivateEmployeeAt } from '../../src/staff/manage';
import { AUTHORITY_PIN, FIXTURE_MANAGER, fixturePepper, grantFor, operatorFor } from '../support/authority';
import {
  aFullCancellation,
  aPartialRefund,
  aSale,
  aTwoLineSale,
  closeAll,
  correct,
  correctionGrant,
  deps,
  eventId,
  ID,
  migratedDb,
  saleVoidGrant,
  sell,
} from './correction-fixture';

let db: DbDriver;
beforeEach(async () => {
  db = await migratedDb({ withSecondRegister: true });
});
afterAll(closeAll);

const FIXED_NOW = new Date('2026-06-01T12:00:00.000Z');

async function counts(): Promise<{ events: number; approvals: number; transactions: number; next: bigint }> {
  const [row] = await db.query<{ e: number; a: number; t: number }>(
    `SELECT (SELECT count(*)::int FROM journal_event) AS e,
            (SELECT count(*)::int FROM journal_event WHERE event_type = 'authority.approved') AS a,
            (SELECT count(*)::int FROM journal_transaction) AS t`,
  );
  const [counter] = await db.query<{ next_value: bigint }>(
    'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
    [ID.company],
  );
  return { events: Number(row?.e), approvals: Number(row?.a), transactions: Number(row?.t), next: counter?.next_value ?? 0n };
}

/** A sale and a full cancellation of it, plus a genuine grant for exactly that cancellation. */
async function cancellationWithGrant(saleSuffix: string, corrSuffix: string) {
  const sale = await sell(db, aTwoLineSale({ eventId: eventId(saleSuffix) }));
  const input = aFullCancellation(sale, eventId(corrSuffix));
  const grant = await correctionGrant(db, input);
  return { sale, input, grant };
}

/** Asserts a refusal by code, with nothing written: no event, no approval, no row, no number. */
async function refusedWithNothingWritten(run: () => Promise<unknown>, code: RegExp): Promise<Error> {
  const before = await counts();
  const error = await run().then(
    () => { throw new Error('expected a refusal'); },
    (e: unknown) => e as Error,
  );
  expect(error.message).toMatch(code);
  expect(error.message).not.toContain(AUTHORITY_PIN);
  expect(await counts()).toEqual(before);
  return error;
}

describe('U-A4a · the module boundary (D-477)', () => {
  it('src/core never imports src/staff, and only src/staff/authority.ts claims the grant issuer', async () => {
    const walk = async (dir: string): Promise<string[]> => {
      const out: string[] = [];
      for (const e of await readdir(dir, { withFileTypes: true })) {
        if (e.isDirectory()) out.push(...(await walk(join(dir, e.name))));
        else if (e.name.endsWith('.ts')) out.push(join(dir, e.name));
      }
      return out;
    };
    for (const file of await walk('src/core')) {
      expect(await readFile(file, 'utf8'), file).not.toMatch(/from\s+['"][^'"]*\/staff(\/|['"])/);
    }
    const claimers: string[] = [];
    for (const file of await walk('src')) {
      if (/(?<!function )claimAuthorityGrantIssuer\(\)/.test(await readFile(file, 'utf8'))) claimers.push(file.replace(/\\/g, '/'));
    }
    expect(claimers).toEqual(['src/staff/authority.ts']);
  });

  it('the issuer is claimed once; a second claim throws', () => {
    expect(() => claimAuthorityGrantIssuer()).toThrow(/authority-issuer-already-claimed/);
  });
});

describe('U-A4a · authoriseAction (§4.2)', () => {
  const request = (overrides: Partial<Parameters<typeof grantFor>[1]> = {}) => ({
    companyId: ID.company,
    cashRegisterId: ID.register,
    requesterEmployeeId: ID.employee,
    action: 'sale.void' as const,
    forEventId: eventId('c1'),
    bind: {},
    ...overrides,
  });

  it('mints a frozen, genuine grant: UUID v7, +60 s, bound, not self-approved', async () => {
    const grant = await grantFor(db, request());
    expect(isIssuedAuthorityGrant(grant)).toBe(true);
    expect(Object.isFrozen(grant)).toBe(true);
    expect(grant.grantId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(grant.expiresAt.getTime() - grant.issuedAt.getTime()).toBe(60_000);
    expect(grant).toMatchObject({
      companyId: ID.company,
      cashRegisterId: ID.register,
      action: 'sale.void',
      forEventId: eventId('c1'),
      approverEmployeeId: FIXTURE_MANAGER.id,
      requestedByEmployeeId: ID.employee,
      selfApproved: false,
    });
    expect(JSON.stringify(grant)).not.toContain(AUTHORITY_PIN);
    expect(isIssuedAuthorityGrant({ ...grant })).toBe(false);
  });

  it('a wrong PIN is rejected (and counted); a non-manager with the right PIN is not-a-manager', async () => {
    await grantFor(db, request()); // provisions the manager and the requester's session
    const { context, sessions } = await operatorFor(db, ID.company, ID.register, ID.employee);
    const base = { companyId: ID.company, cashRegisterId: ID.register, action: 'sale.void' as const, forEventId: eventId('c2'), requestedBy: context, bind: {}, now: FIXED_NOW };
    const wrong = await authoriseActionAt(db, { pepper: fixturePepper, sessions }, { ...base, approverEmployeeId: FIXTURE_MANAGER.id, pin: '471902' });
    expect(wrong).toEqual({ ok: false, reason: 'rejected' });
    const [row] = await db.query<{ failed_count: number }>('SELECT failed_count FROM employee_credential WHERE employee_id = $1', [FIXTURE_MANAGER.id]);
    expect(row?.failed_count).toBe(1);
    const staff = await authoriseActionAt(db, { pepper: fixturePepper, sessions }, { ...base, approverEmployeeId: ID.employee, pin: AUTHORITY_PIN });
    expect(staff).toEqual({ ok: false, reason: 'not-a-manager' });
  });

  it('refuses a look-alike requester, a context for another register, a bad action or bind — before any PIN attempt', async () => {
    await grantFor(db, request());
    const { context, sessions } = await operatorFor(db, ID.company, ID.register, ID.employee);
    const base = { companyId: ID.company, cashRegisterId: ID.register, approverEmployeeId: FIXTURE_MANAGER.id, pin: AUTHORITY_PIN, action: 'sale.void' as const, forEventId: eventId('c3'), requestedBy: context, bind: {}, now: FIXED_NOW };
    const d = { pepper: fixturePepper, sessions };
    await expect(authoriseActionAt(db, d, { ...base, requestedBy: { ...context } })).rejects.toThrow(OperatorSessionError);
    await expect(authoriseActionAt(db, d, { ...base, cashRegisterId: ID.registerB })).rejects.toThrow(/context-mismatch/);
    await expect(authoriseActionAt(db, d, { ...base, action: 'refund.anything' as never })).rejects.toThrow(/invalid-input/);
    await expect(authoriseActionAt(db, d, { ...base, bind: { correctsTransactionId: ID.company } })).rejects.toThrow(/invalid-input/);
    await expect(authoriseActionAt(db, d, { ...base, action: 'correction.partial_refund', bind: {} })).rejects.toThrow(/invalid-input/);
    const [row] = await db.query<{ failed_count: number }>('SELECT failed_count FROM employee_credential WHERE employee_id = $1', [FIXTURE_MANAGER.id]);
    expect(row?.failed_count).toBe(0);
  });
});

describe('U-A4a · fail closed (§4.3)', () => {
  it('a correction without a grant is refused authority-required, writing nothing', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a1') }));
    await refusedWithNothingWritten(() => recordCorrection(db, deps(), aFullCancellation(sale, eventId('b1'))), /authority-required/);
  });

  it('a void sale without a grant is refused authority-required, writing nothing', async () => {
    await refusedWithNothingWritten(() => finaliseSale(db, deps(), aSale({ eventId: eventId('a2'), voidTransaction: true })), /authority-required/);
  });

  it('a plain SALE runs exactly as before: no grant, no A-1, no approval event', async () => {
    const result = await sell(db, aSale({ eventId: eventId('a3') }));
    expect(result.replayed).toBe(false);
    expect((await counts()).approvals).toBe(0);
  });

  it('a grant on a plain SALE is refused (nothing there spends one)', async () => {
    const input = aSale({ eventId: eventId('a4'), voidTransaction: true });
    const authority = await saleVoidGrant(db, input);
    await refusedWithNothingWritten(() => finaliseSale(db, deps(), { ...input, voidTransaction: false, authority }), /authority-mismatch/);
  });
});

describe('U-A4a · ingress binding (no DB)', () => {
  it('a forged look-alike is refused authority-grant-not-issued', async () => {
    const { input, grant } = await cancellationWithGrant('a5', 'b5');
    const forged = { ...grant } as AuthorityGrant;
    await refusedWithNothingWritten(() => recordCorrection(db, deps(), { ...input, authority: forged }), /authority-grant-not-issued/);
  });

  it('a grant for another event, company, register, requester, bind or action is refused authority-mismatch', async () => {
    const { sale, input, grant } = await cancellationWithGrant('a6', 'b6');
    const other = await sell(db, aTwoLineSale({ eventId: eventId('a7') }));
    const cases: Array<[string, Parameters<typeof recordCorrection>[2]]> = [
      ['forEventId', { ...input, eventId: eventId('b7'), authority: grant }],
      ['companyId', { ...input, companyId: '018f7b00-0004-7000-8000-0000000000ee', authority: grant }],
      ['cashRegisterId', { ...input, cashRegisterId: ID.registerB, authority: grant }],
      ['requestedByEmployeeId', { ...input, employeeId: FIXTURE_MANAGER.id, authority: grant }],
      // (a null employee is refused earlier still, by S-U2's attribution check: `employee-required`.)
      ['bind', { ...aFullCancellation(other, eventId('b6')), authority: grant }],
      ['action', { ...aPartialRefund(sale, eventId('b6'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]), authority: grant }],
    ];
    for (const [field, attempt] of cases) {
      const error = await refusedWithNothingWritten(() => recordCorrection(db, deps(), attempt), /authority-mismatch/);
      expect(error.message, field).toContain(`authority.${field}`);
    }
  });

  it('U-T8a (6-A/6-B = A, D-1128): an order.* grant cannot spend a correction — action mismatch, nothing written', async () => {
    const { input } = await cancellationWithGrant('a9', 'b9');
    const orderGrant = await grantFor(db, {
      companyId: ID.company, cashRegisterId: ID.register, requesterEmployeeId: ID.employee,
      action: 'order.line_void', forEventId: input.eventId.toString(),
      bind: { orderId: '018f7b00-0004-7000-8000-0000000000d1', orderLineId: '018f7b00-0004-7000-8000-0000000000d2' },
      now: FIXED_NOW,
    });
    expect(orderGrant.action).toBe('order.line_void');
    // the bind and forEventId match the correction, but the ACTION does not: refused, nothing written
    await refusedWithNothingWritten(
      () => recordCorrection(db, deps(), { ...input, authority: orderGrant }),
      /authority-mismatch/,
    );
  });
});

describe('U-A4a · step A-1 (under the transaction)', () => {
  it('spends the grant: one authority.approved event, event_id = grantId, payload v1, approver as employee', async () => {
    const { input, grant } = await cancellationWithGrant('a8', 'b8');
    const before = await counts();
    const result = await recordCorrection(db, deps(), { ...input, authority: grant });
    expect(result.replayed).toBe(false);
    expect(await counts()).toEqual({ ...before, events: before.events + 2, approvals: 1, transactions: before.transactions + 1, next: before.next + 1n });
    const [event] = await db.query<{ employee_id: string; cash_register_id: string; saft_event_type: string; saft_predefined_basic_id: string | null; occurred_at: Date | string; payload: unknown; schema_version: number }>(
      `SELECT employee_id, cash_register_id, saft_event_type, saft_predefined_basic_id, occurred_at, payload, schema_version
         FROM journal_event WHERE event_id = $1 AND event_type = 'authority.approved'`,
      [grant.grantId],
    );
    expect(event).toMatchObject({ employee_id: FIXTURE_MANAGER.id, cash_register_id: ID.register, saft_event_type: 'authority.approved', saft_predefined_basic_id: null, schema_version: 1 });
    expect(new Date(event!.occurred_at).getTime()).toBe(grant.issuedAt.getTime());
    expect(event!.payload).toEqual({
      action: 'correction.full_cancellation',
      forEventId: input.eventId,
      requestedByEmployeeId: ID.employee,
      selfApproved: false,
      bind: { correctsTransactionId: input.correctsTransactionId },
    });
  });

  it('an expired grant is refused authority-grant-expired, with no approval and no number', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('a9') }));
    const input = aFullCancellation(sale, eventId('b9'));
    const stale = await correctionGrant(db, input, new Date(FIXED_NOW.getTime() - 60_000));
    await refusedWithNothingWritten(() => recordCorrection(db, deps(), { ...input, authority: stale }), /authority-grant-expired/);
  });

  it('a grant dated more than 5 s ahead of the server clock is refused authority-grant-not-issued; 5 s is accepted (D-507, D-736)', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('af') }));
    const input = aFullCancellation(sale, eventId('bf'));
    const ahead = await correctionGrant(db, input, new Date(FIXED_NOW.getTime() + 5_001));
    await refusedWithNothingWritten(() => recordCorrection(db, deps(), { ...input, authority: ahead }), /authority-grant-not-issued/);
    const edge = await correctionGrant(db, input, new Date(FIXED_NOW.getTime() + 5_000));
    await recordCorrection(db, deps(), { ...input, authority: edge });
  });

  it('a manager demoted, or deactivated, between mint and use is refused authority-approver-revoked', async () => {
    const { input, grant } = await cancellationWithGrant('aa', 'ba');
    await db.query("UPDATE employee SET role = 'staff' WHERE id = $1", [FIXTURE_MANAGER.id]);
    await refusedWithNothingWritten(() => recordCorrection(db, deps(), { ...input, authority: grant }), /authority-approver-revoked/);
    await db.query("UPDATE employee SET role = 'manager', deactivated_at = '2026-06-01T11:59:00Z' WHERE id = $1", [FIXTURE_MANAGER.id]);
    await refusedWithNothingWritten(() => recordCorrection(db, deps(), { ...input, authority: grant }), /authority-approver-revoked/);
  });

  it('a grant whose approval is already journalled is refused authority-grant-already-used', async () => {
    const input = aSale({ eventId: eventId('ab'), voidTransaction: true });
    const grant = await saleVoidGrant(db, input);
    // As if a concurrent submission had spent it under this id (the loser of a void race reaches A-1).
    await append(db, {
      eventId: asEventId(grant.grantId), companyId: ID.company, locationId: ID.location, cashRegisterId: ID.register,
      employeeId: FIXTURE_MANAGER.id, eventType: 'authority.approved', occurredAt: FIXED_NOW, payload: {}, schemaVersion: 1,
      saftEventType: 'authority.approved', saftPredefinedBasicId: null,
    });
    await refusedWithNothingWritten(() => finaliseSale(db, deps(), { ...input, authority: grant }), /authority-grant-already-used/);
  });

  it('a retry with the same (even expired) grant replays before A-1: one approval, no second number (S6)', async () => {
    const { input, grant } = await cancellationWithGrant('ac', 'bc');
    await recordCorrection(db, deps(), { ...input, authority: grant });
    const after = await counts();
    const later = deps({ now: () => new Date(FIXED_NOW.getTime() + 3_600_000) });
    const retry = await recordCorrection(db, later, { ...input, authority: grant });
    expect(retry.replayed).toBe(true);
    expect(await counts()).toEqual(after);
  });

  it('a correction refused by policy leaves no approval behind and no number gap', async () => {
    const sale = await sell(db, aTwoLineSale({ eventId: eventId('ad') }));
    await correct(db, aPartialRefund(sale, eventId('bd'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n }]));
    const input = aFullCancellation(sale, eventId('be'));
    const grant = await correctionGrant(db, input);
    await refusedWithNothingWritten(() => recordCorrection(db, deps(), { ...input, authority: grant }), /full-cancellation-after-prior-correction/);
    const [spent] = await db.query('SELECT 1 FROM journal_event WHERE event_id = $1', [grant.grantId]);
    expect(spent).toBeUndefined();
  });

  it('a void spends a sale.void grant; a self-approval is flagged in the payload (§4.4)', async () => {
    // The manager signed in on register B, requesting and approving their own void.
    const input = aSale({ eventId: eventId('af'), voidTransaction: true, employeeId: FIXTURE_MANAGER.id, empId: FIXTURE_MANAGER.empId, cashRegisterId: ID.registerB });
    const grant = await grantFor(db, {
      companyId: ID.company, cashRegisterId: ID.registerB, requesterEmployeeId: FIXTURE_MANAGER.id,
      action: 'sale.void', forEventId: input.eventId, bind: {},
    });
    expect(grant.selfApproved).toBe(true);
    const result = await finaliseSale(db, deps(), { ...input, authority: grant });
    expect(result.payload.voidTransaction).toBe(true);
    const [event] = await db.query<{ employee_id: string; payload: { selfApproved: boolean; action: string } }>(
      'SELECT employee_id, payload FROM journal_event WHERE event_id = $1',
      [grant.grantId],
    );
    expect(event).toMatchObject({ employee_id: FIXTURE_MANAGER.id, payload: { selfApproved: true, action: 'sale.void' } });
  });

  it('no PIN in any journal event', async () => {
    const { input, grant } = await cancellationWithGrant('a0', 'b0');
    await recordCorrection(db, deps(), { ...input, authority: grant });
    const rows = await db.query<{ t: string }>('SELECT payload::text AS t FROM journal_event');
    expect(rows.length).toBeGreaterThan(2);
    for (const { t } of rows) expect(t).not.toContain(AUTHORITY_PIN);
  });
});

describe('U-A5b · the two spends write the same approval event (core A-1 vs manage.ts spendInTx)', () => {
  const COLUMNS = 'event_type, schema_version, saft_event_type, saft_predefined_basic_id, employee_id, company_id, location_id, cash_register_id, occurred_at, payload';
  type Row = Record<string, unknown> & { payload: Record<string, unknown> };
  const approval = async (grantId: string): Promise<Row> =>
    (await db.query<Row>(`SELECT ${COLUMNS} FROM journal_event WHERE event_id = $1`, [grantId]))[0]!;

  it('every column agrees field by field, and the payload has the same keys and value types', async () => {
    const { input, grant: coreGrant } = await cancellationWithGrant('c1', 'c2');
    await recordCorrection(db, deps(), { ...input, authority: coreGrant });
    const core = await approval(coreGrant.grantId);

    const subject = '018f7b00-0004-7000-8000-0000000000d1';
    await db.query(`INSERT INTO employee (id, company_id, emp_id, first_name, sur_name) VALUES ($1, $2, '4242', 'Test', 'Fratraadt')`, [subject, ID.company]);
    const manageEventId = eventId('c3');
    const grant = await grantFor(db, {
      companyId: ID.company, cashRegisterId: ID.register, requesterEmployeeId: input.employeeId, action: 'staff.manage',
      forEventId: manageEventId, bind: { change: 'deactivated', subjectEmployeeId: subject },
    });
    const { sessions } = await operatorFor(db, ID.company, ID.register, input.employeeId);
    await deactivateEmployeeAt(db, { sessions }, { companyId: ID.company, employeeId: subject, eventId: manageEventId, authority: grant, now: FIXED_NOW });
    const manage = await approval(grant.grantId);

    for (const column of ['event_type', 'schema_version', 'saft_event_type', 'saft_predefined_basic_id', 'employee_id', 'company_id', 'location_id', 'cash_register_id']) {
      expect(manage[column], column).toEqual(core[column]);
    }
    expect((manage['occurred_at'] as Date).getTime()).toBe(FIXED_NOW.getTime());
    expect((core['occurred_at'] as Date).getTime()).toBe(FIXED_NOW.getTime());
    const shape = (payload: Record<string, unknown>) => Object.fromEntries(Object.entries(payload).map(([k, v]) => [k, typeof v]).sort());
    expect(shape(manage.payload)).toEqual(shape(core.payload));
    expect(manage.payload).toMatchObject({ action: 'staff.manage', forEventId: manageEventId, selfApproved: false });
    expect(core.payload).toMatchObject({ action: 'correction.full_cancellation', selfApproved: false });
  });
});
