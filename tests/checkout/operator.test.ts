/**
 * U-A7a — checkout attribution from the operator (PLAN-AUTH-UNITS §4.1, SA-7; AUTH-DESIGN §3; D-477, D-690…).
 * Real PGlite, the real `signIn`, the real `attributionFrom`. ACs (1)–(6); AC (5) — a deactivated operator is
 * refused — is the session-ended cases below: U-A5b ends the employee's sessions on deactivation (D-516 gate),
 * so `attributionFrom` refuses with NOT_SIGNED_IN. The old D-516 F-1 fallback and its test file are removed.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { uuidv7 } from '../../src/checkout/ids';
import type { OperatorContext } from '../../src/staff';
import { closeAll, ID, LEG } from '../core/finalise-fixture';
import { count, countingPorts, harness, OPERATOR_EMP_ID, refusal, type Harness } from './checkout-fixture';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SECOND = { employeeId: '018f7b00-0004-7000-8000-0000000000b1', empId: '1003' } as const;
const CARD = { method: 'card-manual', confirmation: 'approved' } as const;

let h: Harness;
beforeEach(async () => {
  h = await harness();
}, 120_000);
afterAll(closeAll);

const signInSecond = (): Promise<OperatorContext> =>
  h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: SECOND.employeeId });

describe(`U-A7a · AC-2 the operator of THAT call is attributed [${LEG}]`, () => {
  it('A adds, B (a switch) adds and finalises: sale.started = A, B\'s line_added = B, header and payments = B', async () => {
    await h.kit.addEmployee({ companyId: ID.company, ...SECOND });
    const s = h.raw();
    const a = h.op;
    const first = await s.addLine(h.line('Cappuccino', ['Havre']), a);
    const b = await signInSecond();
    await refusal(s.addLine(h.line('Croissant'), a), 'NOT_SIGNED_IN');   // A was switched out
    await s.addLine(h.line('Croissant'), b);
    const out = await s.finalise(CARD, b);
    expect(out.status).toBe('finalised');
    const sale = out.order.sale!;

    const events = await h.db.query<{ event_type: string; employee_id: string }>(
      `SELECT event_type, employee_id FROM journal_event
        WHERE payload->>'orderId' = $1 OR event_id::text = (SELECT event_id::text FROM journal_transaction WHERE id::text = $2)
        ORDER BY occurred_at, event_id`, [first.orderId, sale.transactionId]);
    const byType = (t: string): string[] => events.filter((e) => e.event_type === t).map((e) => e.employee_id);
    expect(byType('sale.started')).toEqual([ID.employee]);
    expect(byType('sale.line_added')).toEqual([ID.employee, SECOND.employeeId]);
    expect(events.filter((e) => e.employee_id === SECOND.employeeId && e.event_type !== 'sale.line_added')).toHaveLength(1);   // the sale event itself
    const [tx] = await h.db.query<{ emp_id: string }>('SELECT emp_id FROM journal_transaction WHERE id::text = $1', [sale.transactionId]);
    expect(tx?.emp_id).toBe(SECOND.empId);
    const pays = await h.db.query<{ emp_id: string }>('SELECT emp_id FROM transaction_payment WHERE transaction_id::text = $1', [sale.transactionId]);
    expect(pays.length).toBeGreaterThan(0);
    expect(pays.every((p) => p.emp_id === SECOND.empId)).toBe(true);
  });

  it('one operator throughout: everything carries that operator (employee 1002)', async () => {
    const s = h.service();
    const o = await s.addLine(h.line('Croissant'));
    await s.clear();
    const rows = await h.db.query<{ employee_id: string }>("SELECT employee_id FROM journal_event WHERE payload->>'orderId' = $1", [o.orderId]);
    expect(rows.map((r) => r.employee_id)).toEqual([ID.employee, ID.employee, ID.employee]);   // started, line_added, discontinued
    expect(OPERATOR_EMP_ID).toBe('1002');
  });
});

describe(`U-A7a · AC-3 / AC-4 a dead operator is refused before anything is written or tendered [${LEG}]`, () => {
  async function everyMethodRefused(s: ReturnType<Harness['raw']>, dead: OperatorContext, lineId: string): Promise<void> {
    await refusal(s.addLine(h.line('Croissant'), dead), 'NOT_SIGNED_IN');
    await refusal(s.updateLine(lineId, { quantity: 2 }, dead), 'NOT_SIGNED_IN');
    await refusal(s.removeLine(lineId, dead), 'NOT_SIGNED_IN');
    await refusal(s.clear(dead), 'NOT_SIGNED_IN');
    await refusal(s.finalise(CARD, dead), 'NOT_SIGNED_IN');
    await refusal(s.finalise({ method: 'cash' }, dead), 'NOT_SIGNED_IN');
    await refusal(s.next(dead), 'NOT_SIGNED_IN');
    await refusal(s.takeLeg({ legId: uuidv7(), target: { kind: 'order' }, amount: { kind: 'amount', minor: 500n }, tender: CARD }, dead), 'NOT_SIGNED_IN');
  }

  it.each([
    ['switched out by another sign-in', async () => { await h.kit.addEmployee({ companyId: ID.company, ...SECOND }); await signInSecond(); }],
    ['idle past the company timeout', async () => { h.kit.advance(61); }],
    ['switched by the same employee signing in again', async () => { await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.employee }); }],
  ])('%s → NOT_SIGNED_IN on every method; no journal row, no number, no payment-port call', async (_label, kill) => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    const open = await s.addLine(h.line('Croissant'), h.op);
    const lineId = open.lines[0]!.orderLineId;
    const before = await h.snapshot();
    const transactions = await count(h.db, 'journal_transaction');
    await kill();
    const afterKill = await h.snapshot();   // a sign-in writes its own events: measure from here
    await everyMethodRefused(s, h.op, lineId);
    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(afterKill);
    expect(await count(h.db, 'journal_transaction')).toBe(transactions);
    expect(s.current().lines).toHaveLength(1);   // memory untouched too
    expect(before).not.toBe('');
  });

  it('a look-alike (an unminted copy of a real context) is NOT_SIGNED_IN on every method', async () => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    const open = await s.addLine(h.line('Croissant'), h.op);
    const before = await h.snapshot();
    await everyMethodRefused(s, { ...h.op } as OperatorContext, open.lines[0]!.orderLineId);
    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(before);
  });

  it('a look-alike (an unminted copy of a real context) is NOT_SIGNED_IN', async () => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    await s.addLine(h.line('Croissant'), h.op);
    const before = await h.snapshot();
    const lookAlike = { ...h.op } as OperatorContext;
    await refusal(s.addLine(h.line('Croissant'), lookAlike), 'NOT_SIGNED_IN');
    await refusal(s.finalise(CARD, lookAlike), 'NOT_SIGNED_IN');
    await refusal(s.finalise(CARD, undefined as unknown as OperatorContext), 'NOT_SIGNED_IN');
    expect(ports.calls).toEqual([]);
    expect(await h.snapshot()).toBe(before);
  });

  it('a context of another register is NOT_SIGNED_IN (the session is bound to its register)', async () => {
    await h.db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number) VALUES ($1, $2, $3, 'R-2', 'SN-R2')`,
      [ID.registerB, ID.company, ID.location]);
    const other = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.registerB, employeeId: ID.employee });
    const s = h.raw();
    await refusal(s.addLine(h.line('Croissant'), other), 'NOT_SIGNED_IN');
    expect(await count(h.db, "journal_event WHERE event_type LIKE 'sale.%'")).toBe(0);
  });

  it('AC-4: idle DURING an order is refused before the tender; a fresh sign-in then finalises the same order once', async () => {
    const ports = countingPorts();
    const s = h.raw({ payments: ports.payments });
    await s.addLine(h.line('Croissant'), h.op);
    h.kit.advance(61);
    const counter = await h.db.query('SELECT * FROM consecutive_number_counter ORDER BY 1');
    await refusal(s.finalise(CARD, h.op), 'NOT_SIGNED_IN');
    expect(ports.calls).toEqual([]);
    expect(await h.db.query('SELECT * FROM consecutive_number_counter ORDER BY 1')).toEqual(counter);
    expect(s.current().status).toBe('open');

    const again = await h.kit.signInAs({ companyId: ID.company, cashRegisterId: ID.register, employeeId: ID.employee });
    const out = await s.finalise(CARD, again);
    expect(out.status).toBe('finalised');
    expect(ports.calls).toEqual(['card-manual']);
  });

  it('a finalised order answers a replay only to a live operator (F3 does not bypass authorisation)', async () => {
    const s = h.raw();
    await s.addLine(h.line('Croissant'), h.op);
    await s.finalise(CARD, h.op);
    h.kit.advance(61);
    await refusal(s.finalise(CARD, h.op), 'NOT_SIGNED_IN');
  });
});

describe('U-A7a · AC-1 / AC-6 attribution has one source (source scans)', () => {
  const read = (dir: string, only: RegExp): { file: string; text: string }[] =>
    readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => only.test(f))
      .map((f) => ({ file: `${dir}/${f}`, text: readFileSync(join(ROOT, dir, f), 'utf8') }));

  /** Every `empId` / `employeeId` key written in `src/checkout`, with the identifier it is given. */
  function attributionWrites(file: string, text: string): { key: string; value: string }[] {
    const out: { key: string; value: string }[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isShorthandPropertyAssignment(n) && /^(empId|employeeId)$/.test(n.name.text)) out.push({ key: n.name.text, value: n.name.text });
      else if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && /^(empId|employeeId)$/.test(n.name.text)) out.push({ key: n.name.text, value: n.initializer.getText() });
      else if (ts.isPropertyAccessExpression(n) && /^(empId|employeeId)$/.test(n.name.text) && n.expression.getText() !== 'attribution') out.push({ key: n.name.text, value: n.getText() });
      ts.forEachChild(n, visit);
    };
    visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
    return out;
  }

  it('AC-1: in src/checkout every empId / employeeId written is a local taken from `operatorOf` (attributionFrom); TillContext has neither', () => {
    const files = read('src/checkout', /\.ts$/);
    const service = files.find((f) => f.file.endsWith('service.ts'))!;
    const writes = files.flatMap((f) => attributionWrites(f.file, f.text).map((w) => ({ ...w, file: f.file })));
    expect(writes.filter((w) => w.key === 'empId' && w.file.endsWith('service.ts')).map((w) => w.value)).toEqual(['empId']);
    expect(writes.filter((w) => w.key === 'employeeId' && w.file.endsWith('service.ts')).map((w) => w.value)).toEqual(['employeeId', 'employeeId']);
    // no member access like `ctx.empId`, `deps.x.employeeId`, `process.env…`
    // (src/checkout/correction.ts is the D-1180/D-1128 exception: its empId/employeeId are the RECORDING
    // operator's, taken from its own `attributionFrom` call — pinned separately below)
    const correction = files.find((f) => f.file.endsWith('checkout/correction.ts'))!;
    expect(writes.filter((w) => w.value.includes('.') && w.file !== correction.file)).toEqual([]);
    // those locals come from `operatorOf` and nowhere else; `attributionFrom` is called exactly once per service
    expect(service.text.match(/\{ employeeId, empId \} = await operatorOf\(/g)).toHaveLength(1);
    expect(service.text.match(/\{ employeeId \} = await operatorOf\(/g)?.length).toBeGreaterThanOrEqual(2);
    expect(correction.text.match(/attributionFrom\(deps\.sessions, operator,/g)).toHaveLength(1);
    expect(correction.text.match(/\{ employeeId, empId \} = attribution\;/g)).toHaveLength(1);
    expect(files.flatMap((f) => f.text.match(/\battributionFrom\(/g) ?? [])).toHaveLength(2);
    const ctxInterface = /export interface TillContext \{([^}]*)\}/.exec(service.text)![1]!.replace(/\/\/.*$/gm, '');
    expect(ctxInterface).not.toMatch(/empId|employeeId/);
    expect(service.text).not.toMatch(/process\.env|\bctx\.(empId|employeeId)\b/);
  });

  it('AC-6: no test under tests/checkout builds a context by hand (no employee in a TillContext literal, no OperatorContext cast, no brand forging)', () => {
    const offenders: string[] = [];
    for (const { file, text } of read('tests/checkout', /\.ts$/)) {
      if (file.endsWith('checkout/operator.test.ts')) continue;   // this file: the look-alike cases are deliberate and asserted refused
      if (/\bas (?:unknown as )?OperatorContext\b/.test(text)) offenders.push(`${file}: OperatorContext cast`);
      if (/\{\s*\}\s*as\s+(?:never|any)\b/.test(text) && !file.endsWith('tests/checkout/till-boot.test.ts')) offenders.push(`${file}: empty-object look-alike cast`);   // till-boot: one deliberate look-alike, asserted refused
      if (/:\s*TillContext\s*=\s*\{[^}]*\b(empId|employeeId)\b/.test(text)) offenders.push(`${file}: TillContext literal with an employee`);
      if (/\.\.\.(?:h\.)?CTX,\s*(empId|employeeId)/.test(text)) offenders.push(`${file}: CTX spread with an employee`);
      if (/new WeakSet|operatorContextBrand/.test(text)) offenders.push(`${file}: brand forging`);
      if (/createOperatorSessionRegistryWithClock/.test(text) && !file.endsWith('tests/support/operator.ts')) offenders.push(`${file}: private registry`);
    }
    expect(offenders).toEqual([]);
    // The scan is not vacuous: it catches a planted hand-built context.
    expect(/:\s*TillContext\s*=\s*\{[^}]*\bemployeeId\b/.test('const C: TillContext = { companyId: a, employeeId: b };')).toBe(true);
  });
});
