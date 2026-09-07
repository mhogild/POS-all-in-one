/**
 * VERIFIER'S OWN V-7 EXERCISE — temporary, for the Postgres 17 leg only.
 *
 * This file exists so the verifier's independent AC-3 round trip runs on REAL POSTGRES, not only
 * on PGlite. It deliberately imports NOTHING from `tests/receipt/fixture.ts`: a bug in a shared
 * helper would hide from the coder and the verifier alike. Every fixture, every INSERT and the
 * migration application are written here from scratch.
 *
 * DELETE THIS FILE AND ITS BRANCH. It is not part of U-5.
 */
import { describe, it, expect, afterAll } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDb, type Db, type DbDriver } from '../../src/db/port';
import { render, receiptText, receiptDigest, RENDERER_VERSION } from '../../src/receipt/render';
import {
  appendRenderedReceipt,
  readRenderedReceipt,
  readReceiptDigest,
  verifyStoredReceipt,
} from '../../src/receipt/store';

const drivers: DbDriver[] = [];
afterAll(async () => {
  while (drivers.length > 0) await drivers.pop()?.close();
});

const LEG = process.env['DATABASE_URL'] ? 'postgres' : 'pglite';

async function freshDb(): Promise<DbDriver> {
  const db = await createDb();
  drivers.push(db);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  const sql = readFileSync(
    join(process.cwd(), 'db', 'migrations', '0001_event_core.sql'),
    'utf8',
  );
  await db.query(sql);
  return db;
}

const uuid = () => randomUUID();
const hex = (u: Uint8Array) => Buffer.from(u).toString('hex');

/** My own source object. Not the unit's fixture. */
function source(over: Record<string, unknown> = {}): any {
  return {
    seller: { cvr: '31234567', name: 'Café Ørsted ApS', locationName: 'Nørrebro' },
    register: { registerId: '123.45678-A' },
    nr: '1042',
    transId: 'b3a0d2e1-0000-4000-8000-000000000001',
    transType: 'SALG',
    transDate: '2026-03-14',
    transTime: '09:41:05',
    empId: 'E-07',
    currency: 'DKK',
    amntTp: 'C',
    transAmntInMinor: 12500n,
    transAmntExMinor: 10000n,
    voidTransaction: false,
    signature: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9wcXJzdHV2d3h5ejAxMjM0NTY3ODk=',
    previousSignature: '0',
    lines: [
      {
        nr: '1', lineId: 'L1', lineType: 'salg', description: 'Filterkaffe stor ☕',
        amntTp: 'C', lineAmntInMinor: 5000n, lineAmntExMinor: 4000n, qnt: '2.000000',
        artId: 'ART-1', taxRule: { label: 'Moms 25%', rate: '25%', pct: 25, basisId: 'DK-STD' },
      },
      {
        nr: '2', lineId: 'L2', lineType: 'salg', description: 'Rugbrødsmad med æg',
        amntTp: 'C', lineAmntInMinor: 7500n, lineAmntExMinor: 6000n, qnt: '1.000000',
        artId: 'ART-2', taxRule: { label: 'Moms 25%', rate: '25%', pct: 25, basisId: 'DK-STD' },
      },
    ],
    payments: [
      { paymentType: '101', amountMinor: 5000n, empId: 'E-07', label: 'Kontant' },
      { paymentType: '102', amountMinor: 7500n, empId: 'E-07', digitalPaymentRef: 'MP-99887766' },
    ],
    ...over,
  };
}

async function seed(db: Db, src: any, digest: string | null) {
  const ids = {
    company: uuid(), location: uuid(), register: uuid(), key: uuid(),
    segment: uuid(), event: uuid(), tx: uuid(),
  };
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1,$2,$3)',
    [ids.company, src.seller.cvr, src.seller.name]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1,$2,$3)',
    [ids.location, ids.company, src.seller.locationName ?? 'Hovedbutik']);
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1,$2,$3,$4,$5)`,
    [ids.register, ids.company, ids.location, src.register.registerId, 'SN-0001']);
  await db.query(
    `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from)
     VALUES ($1,$2,$3,'v1','-----BEGIN CERTIFICATE-----x-----END CERTIFICATE-----', now())`,
    [ids.key, ids.company, ids.register]);
  await db.query(
    `INSERT INTO chain_segment (id, company_id, cash_register_id, signing_key_id, seed_signature, opened_at)
     VALUES ($1,$2,$3,$4,'0', now())`,
    [ids.segment, ids.company, ids.register, ids.key]);

  // Descriptions travel on the event payload — `transaction_line` has no description column
  // (D-44/D-53). This is the path U-4 will use on re-derivation, so it is the path tested.
  const payload = {
    lines: src.lines.map((l: any) => ({ nr: l.nr, description: l.description ?? null })),
    payments: src.payments.map((p: any) => ({ paymentType: p.paymentType, label: p.label ?? null })),
  };
  await db.query(
    `INSERT INTO journal_event
       (event_id, company_id, location_id, cash_register_id, event_type, occurred_at, payload, schema_version)
     VALUES ($1,$2,$3,$4,'sale.finalised', now(), $5, 1)`,
    [ids.event, ids.company, ids.location, ids.register, JSON.stringify(payload)]);

  await db.query(
    `INSERT INTO journal_transaction
       (id, event_id, company_id, cash_register_id, nr, trans_id, trans_type, trans_date, trans_time,
        emp_id, trans_amnt_in_minor, trans_amnt_ex_minor, currency, amnt_tp, void_transaction,
        training_id, signature, previous_signature, signed_message, signing_key_id, chain_segment_id,
        receipt_digest, finalised_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22, now())`,
    [ids.tx, ids.event, ids.company, ids.register, src.nr, src.transId, src.transType,
     src.transDate, src.transTime, src.empId, src.transAmntInMinor, src.transAmntExMinor,
     src.currency, src.amntTp, src.voidTransaction, src.trainingId ?? null,
     src.signature, src.previousSignature, 'signed|message|verbatim', ids.key, ids.segment, digest]);

  for (const l of src.lines) {
    await db.query(
      `INSERT INTO transaction_line
         (id, transaction_id, nr, line_id, line_type, line_amnt_in_minor, line_amnt_ex_minor,
          amnt_tp, art_id, qnt, tax_rule)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [uuid(), ids.tx, l.nr, l.lineId, l.lineType, l.lineAmntInMinor, l.lineAmntExMinor,
       l.amntTp, l.artId ?? null, l.qnt ?? null, JSON.stringify(l.taxRule)]);
  }
  for (const p of src.payments) {
    await db.query(
      `INSERT INTO transaction_payment
         (id, transaction_id, payment_type, amount_minor, emp_id, cur_code, exch_rt, digital_payment_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [uuid(), ids.tx, p.paymentType, p.amountMinor, p.empId, p.curCode ?? null,
       p.exchRt ?? null, p.digitalPaymentRef ?? null]);
  }
  return ids;
}

/** Rebuild the source ENTIRELY from the database, in a shuffled row order. */
async function rederive(db: Db, ids: any): Promise<any> {
  const [t] = await db.query<any>(
    `SELECT jt.*, c.cvr, c.name AS company_name, l.name AS location_name, cr.register_id, je.payload
       FROM journal_transaction jt
       JOIN company c ON c.id = jt.company_id
       JOIN cash_register cr ON cr.id = jt.cash_register_id
       JOIN location l ON l.id = cr.location_id
       JOIN journal_event je ON je.event_id = jt.event_id
      WHERE jt.id = $1`, [ids.tx]);
  const payload = typeof t.payload === 'string' ? JSON.parse(t.payload) : t.payload;
  const desc = new Map<string, string | null>((payload.lines ?? []).map((x: any) => [x.nr, x.description]));
  const lab = new Map<string, string | null>((payload.payments ?? []).map((x: any) => [x.paymentType, x.label]));

  const lines = await db.query<any>(
    'SELECT * FROM transaction_line WHERE transaction_id = $1 ORDER BY random()', [ids.tx]);
  const pays = await db.query<any>(
    'SELECT * FROM transaction_payment WHERE transaction_id = $1 ORDER BY random()', [ids.tx]);

  return {
    seller: { cvr: t.cvr, name: t.company_name, locationName: t.location_name },
    register: { registerId: t.register_id },
    nr: t.nr, transId: t.trans_id, transType: t.trans_type,
    transDate: t.trans_date, transTime: t.trans_time, empId: t.emp_id,
    currency: t.currency, amntTp: t.amnt_tp,
    transAmntInMinor: t.trans_amnt_in_minor, transAmntExMinor: t.trans_amnt_ex_minor,
    voidTransaction: t.void_transaction,
    trainingId: t.training_id, correctionKind: t.correction_kind, correctsTransactionNr: null,
    signature: t.signature, previousSignature: t.previous_signature,
    lines: lines.map((r) => ({
      nr: r.nr, lineId: r.line_id, lineType: r.line_type,
      description: desc.get(r.nr) ?? null, amntTp: r.amnt_tp,
      lineAmntInMinor: r.line_amnt_in_minor, lineAmntExMinor: r.line_amnt_ex_minor,
      qnt: r.qnt, artId: r.art_id,
      taxRule: typeof r.tax_rule === 'string' ? JSON.parse(r.tax_rule) : r.tax_rule,
    })),
    payments: pays.map((r) => ({
      paymentType: r.payment_type, amountMinor: r.amount_minor, empId: r.emp_id,
      curCode: r.cur_code, exchRt: r.exch_rt, digitalPaymentRef: r.digital_payment_ref,
      label: lab.get(r.payment_type) ?? null,
    })),
  };
}

describe(`VERIFIER V-7 (leg: ${LEG})`, () => {
  it('AC-3: a historical receipt re-derives BYTE-IDENTICALLY from the database after a rate change', async () => {
    const db = await freshDb();

    let RATE = { label: 'Moms 25%', rate: '25%', pct: 25, basisId: 'DK-STD' };
    const build = () => {
      const s = source();
      s.lines = s.lines.map((l: any) => ({ ...l, taxRule: JSON.parse(JSON.stringify(RATE)) }));
      return s;
    };

    const issued = build();
    const r1 = render(issued);
    const ids = await seed(db, issued, r1.digest);
    const appended = await appendRenderedReceipt(db, { id: uuid(), transactionId: ids.tx, rendered: r1 });
    expect(appended.inserted).toBe(true);

    // THE VAT-RATE CHANGE.
    RATE = { label: 'Moms 27%', rate: '27%', pct: 27, basisId: 'DK-STD' };
    expect(receiptText(render(build()).bytes)).toContain('Moms 27%');

    const stored = await readRenderedReceipt(db, ids.tx, RENDERER_VERSION);
    expect(stored).toBeDefined();
    console.log(
      `leg=${LEG} storedBytesCtor=${stored!.bytes.constructor.name} ` +
        `qntFromDb=${JSON.stringify((await rederive(db, ids)).lines[0].qnt)} ` +
        `dateFromDb=${JSON.stringify((await rederive(db, ids)).transDate)} ` +
        `timeFromDb=${JSON.stringify((await rederive(db, ids)).transTime)} ` +
        `ruleFromDb=${JSON.stringify((await rederive(db, ids)).lines[0].taxRule)}`,
    );

    // 25 independent re-derivations, each with a fresh shuffled row order.
    for (let i = 0; i < 25; i += 1) {
      const again = render(await rederive(db, ids));
      expect(hex(again.bytes), `re-derivation ${i}`).toBe(hex(stored!.bytes));
      expect(again.digest).toBe(await readReceiptDigest(db, ids.tx));
    }

    expect(receiptText(stored!.bytes)).toContain('Moms 25%');
    expect(receiptText(stored!.bytes)).not.toContain('Moms 27%');
    expect((await verifyStoredReceipt(db, ids.tx, RENDERER_VERSION)).intact).toBe(true);
  });

  it('AC-15/P-D5: the digest is SHA-256 lowercase hex of exactly the stored bytes', async () => {
    const db = await freshDb();
    const src = source();
    const r = render(src);
    const ids = await seed(db, src, r.digest);
    await appendRenderedReceipt(db, { id: uuid(), transactionId: ids.tx, rendered: r });
    const stored = await readRenderedReceipt(db, ids.tx, RENDERER_VERSION);

    expect(r.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(createHash('sha256').update(Buffer.from(stored!.bytes)).digest('hex')).toBe(r.digest);
    expect(receiptDigest(stored!.bytes)).toBe(r.digest);

    for (const bad of [r.digest.toUpperCase(), r.digest.slice(0, 63), `${r.digest}a`, 'z'.repeat(64)]) {
      await expect(
        db.query('UPDATE journal_transaction SET receipt_digest = $1 WHERE id = $2', [bad, ids.tx]),
      ).rejects.toThrow();
    }
    expect(await readReceiptDigest(db, ids.tx)).toBe(r.digest);
  });

  it('verifyStoredReceipt reports tampering rather than repairing it', async () => {
    const db = await freshDb();
    const src = source();
    const r = render(src);
    const ids = await seed(db, src, r.digest);
    await appendRenderedReceipt(db, { id: uuid(), transactionId: ids.tx, rendered: r });

    const tampered = Buffer.from(receiptText(r.bytes).replace('125,00', '925,00'), 'utf8');
    expect(tampered.length).toBe(r.bytes.length);
    await db.query('UPDATE rendered_receipt SET bytes = $1 WHERE transaction_id = $2', [tampered, ids.tx]);

    const v = await verifyStoredReceipt(db, ids.tx, RENDERER_VERSION);
    expect(v.intact).toBe(false);
    expect(v.journalDigest).toBe(r.digest);
    expect(v.storedDigest).toBe(createHash('sha256').update(tampered).digest('hex'));

    // Not repaired.
    const after = await readRenderedReceipt(db, ids.tx, RENDERER_VERSION);
    expect(hex(after!.bytes)).toBe(hex(new Uint8Array(tampered)));
    expect(await readReceiptDigest(db, ids.tx)).toBe(r.digest);

    // Cannot claim intact for something it did not compare.
    expect((await verifyStoredReceipt(db, ids.tx, 'no-such-version')).intact).toBe(false);
    expect((await verifyStoredReceipt(db, uuid(), RENDERER_VERSION)).intact).toBe(false);
  });
});
