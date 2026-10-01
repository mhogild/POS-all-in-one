/**
 * AC-6 — the signature chain, scoped per (company, cash register). Build unit U-2.
 *
 * The headline is the two-register test: a stream interleaved across two registers under ONE CVR
 * must produce TWO chains, each unbroken end to end, each seeded with the literal `0`. Interleaving
 * is the point — a chain scoped per company rather than per (company, register) passes a
 * single-register test and fails this one.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { migrate } from '../../db/migrate';
import { createDb, type DbDriver } from '../../src/db/port';
import { resetPublicSchema } from '../support/reset-schema';
import { asOwnerWithJournalTriggersDisabled } from '../support/journal-tamper';
import { CHAIN_HEAD_SEED } from '../../src/contract/types';
import { chainTipSignature, walkChain, walkSegment, type ChainLink } from '../../src/signing/chain';
import { InMemoryPrivateKeyProvider } from '../../src/signing/key-store';
import { sharedDevKeys } from './helpers/dev-certificates';
import { createRegister, createTenant, makeSigner, recordTransaction } from './helpers/journal-fixture';

const drivers: DbDriver[] = [];

async function migratedDb(): Promise<DbDriver> {
  const db = await createDb();
  drivers.push(db);
  // GUARDED (D-13, R-3): asks this connection what it is, and refuses unless it is PGlite,
  // its current_database() is a test database, or the opt-in is exactly 1. See
  // `tests/support/reset-schema.ts`.
  await resetPublicSchema(db);
  await migrate(db);
  return db;
}

afterEach(async () => {
  while (drivers.length > 0) await drivers.pop()?.close();
});

let keys: ReturnType<typeof sharedDevKeys>;
beforeAll(() => {
  keys = sharedDevKeys();
});

const CVR = '12345678';

describe('AC-6 — two registers, one CVR, both chains unbroken', () => {
  it('walks both chains end to end after an interleaved stream', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR });
    const registerOne = await createRegister(db, tenant, privateKeys, {
      registerId: '123.45678-A',
      keyPair: keys.tenantA,
      keyVersion: 'reg-1',
    });
    const registerTwo = await createRegister(db, tenant, privateKeys, {
      registerId: '123.45678-B',
      keyPair: keys.tenantB,
      keyVersion: 'reg-2',
    });
    const signer = makeSigner(db, privateKeys);

    // INTERLEAVED, and the consecutive number is a single series spanning both registers (AC-5's
    // scope), while the CHAINS are per register (AC-6's scope). The two scopes differ on purpose;
    // this stream is what makes a collapse of one into the other visible.
    const order: Array<[typeof registerOne, string]> = [
      [registerOne, '1'],
      [registerTwo, '2'],
      [registerOne, '3'],
      [registerOne, '4'],
      [registerTwo, '5'],
      [registerTwo, '6'],
    ];
    for (const [register, nr] of order) {
      await recordTransaction(db, signer, tenant, register, { nr });
    }

    const walkOne = await walkChain(db, tenant.companyId, registerOne.cashRegisterId);
    const walkTwo = await walkChain(db, tenant.companyId, registerTwo.cashRegisterId);

    expect(walkOne.intact).toBe(true);
    expect(walkTwo.intact).toBe(true);
    expect(walkOne.transactionCount).toBe(3);
    expect(walkTwo.transactionCount).toBe(3);

    // Each register's chain contains ONLY its own transactions, in chain order.
    expect(walkOne.segments[0]!.links.map((l) => l.nr)).toEqual(['1', '3', '4']);
    expect(walkTwo.segments[0]!.links.map((l) => l.nr)).toEqual(['2', '5', '6']);

    // Each head seeds with the literal one-character string `0`.
    for (const walk of [walkOne, walkTwo]) {
      const segment = walk.segments[0]!;
      expect(segment.seedSignature).toBe(CHAIN_HEAD_SEED);
      expect(segment.links[0]!.previousSignature).toBe('0');
      expect(segment.links[0]!.previousSignature).not.toBe('00');
    }

    // And every link points at its predecessor's signature — the property AC-6 actually states.
    for (const walk of [walkOne, walkTwo]) {
      const links = walk.segments[0]!.links;
      for (let i = 1; i < links.length; i += 1) {
        expect(links[i]!.previousSignature).toBe(links[i - 1]!.signature);
      }
    }
  });

  it('the two chains do not share a link, even under one company', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR });
    const one = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-1',
      keyPair: keys.tenantA,
      keyVersion: 'k1',
    });
    const two = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-2',
      keyPair: keys.tenantB,
      keyVersion: 'k2',
    });
    const signer = makeSigner(db, privateKeys);

    await recordTransaction(db, signer, tenant, one, { nr: '1' });
    await recordTransaction(db, signer, tenant, two, { nr: '2' });

    const walkOne = await walkChain(db, tenant.companyId, one.cashRegisterId);
    const walkTwo = await walkChain(db, tenant.companyId, two.cashRegisterId);

    // Register 2's first transaction seeds at '0' — it does NOT chain onto register 1's signature.
    expect(walkTwo.segments[0]!.links[0]!.previousSignature).toBe('0');
    expect(walkOne.segments[0]!.links[0]!.signature).not.toBe(
      walkTwo.segments[0]!.links[0]!.signature,
    );
  });

  it('the chain tip is read from the chain, not from nr or a timestamp', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-1',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);

    expect(await chainTipSignature(db, register.chainSegmentId)).toBe(CHAIN_HEAD_SEED);
    const first = await recordTransaction(db, signer, tenant, register, { nr: '1' });
    expect(await chainTipSignature(db, register.chainSegmentId)).toBe(first.signature);
    const second = await recordTransaction(db, signer, tenant, register, { nr: '2' });
    expect(await chainTipSignature(db, register.chainSegmentId)).toBe(second.signature);
  });

  it('survives the October DST fallback, where two instants render the same local string', async () => {
    // RESEARCH §4.1 / PLAN §4.2: 02:30 occurs twice on the fallback night. A walk that ordered by
    // trans_date/trans_time could not tell these two apart. Following signatures can.
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-1',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);

    const first = await recordTransaction(db, signer, tenant, register, {
      nr: '1',
      transDate: '2024-10-27',
      transTime: '02:30:00',
    });
    const second = await recordTransaction(db, signer, tenant, register, {
      nr: '2',
      transDate: '2024-10-27',
      transTime: '02:30:00', // the same local wall-clock string, an hour later
    });

    const walk = await walkChain(db, tenant.companyId, register.cashRegisterId);
    expect(walk.intact).toBe(true);
    expect(walk.segments[0]!.links.map((l) => l.transactionId)).toEqual([
      first.transactionId,
      second.transactionId,
    ]);
  });
});

describe('the walk detects a broken chain rather than reporting it sound', () => {
  const link = (over: Partial<ChainLink>): ChainLink => ({
    transactionId: randomUUID(),
    chainSegmentId: 'segment',
    nr: '1',
    transId: 'T1',
    transType: 'CASHSAL',
    transDate: '2024-01-29',
    transTime: '23:59:59',
    empId: '1003',
    transAmntInMinor: 125_000n,
    transAmntExMinor: 100_000n,
    registerId: 'REG-1',
    companyIdent: CVR,
    signature: 'SIG-1',
    previousSignature: '0',
    signedMessage: '',
    signingKeyId: 'key',
    certificatePem: '',
    ...over,
  });

  it('reports a missing head', () => {
    const walk = walkSegment('segment', '0', [link({ previousSignature: 'SOMETHING-ELSE' })]);
    expect(walk.intact).toBe(false);
    expect(walk.defects.map((d) => d.kind)).toContain('head_missing');
  });

  it('reports a fork — two transactions claiming the same predecessor', () => {
    const walk = walkSegment('segment', '0', [
      link({ signature: 'A', previousSignature: '0' }),
      link({ signature: 'B', previousSignature: '0' }),
    ]);
    expect(walk.intact).toBe(false);
    expect(walk.defects.map((d) => d.kind)).toContain('fork');
  });

  it('reports an orphan — a detached run the walk never reaches', () => {
    const walk = walkSegment('segment', '0', [
      link({ signature: 'A', previousSignature: '0' }),
      link({ signature: 'C', previousSignature: 'B' }), // B does not exist
    ]);
    expect(walk.intact).toBe(false);
    expect(walk.defects.map((d) => d.kind)).toContain('orphan');
  });

  it('reports a signed_message that does not re-derive from its own row (P-D8)', async () => {
    // P-D8 stores the message verbatim so a verifier in year four does not need our formatter.
    // That guarantee is worthless if the stored bytes and the columns may disagree.
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-1',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);
    const recorded = await recordTransaction(db, signer, tenant, register, { nr: '1' });

    expect((await walkChain(db, tenant.companyId, register.cashRegisterId)).intact).toBe(true);

    // Move the amount column WITHOUT re-signing — the drift P-D8 exists to make visible.
    // This is the table OWNER tampering: since O-4 unit 1 the database refuses this UPDATE, so the
    // test disables the two O-4 triggers by name first — what an owner or superuser can still do
    // today. The chain is what DETECTS an edit that got past the database.
    await asOwnerWithJournalTriggersDisabled(db, 'journal_transaction', () =>
      db.query(`UPDATE journal_transaction SET trans_amnt_in_minor = 999900 WHERE id = $1`, [
        recorded.transactionId,
      ]),
    );

    const walk = await walkChain(db, tenant.companyId, register.cashRegisterId);
    expect(walk.intact).toBe(false);
    expect(walk.segments[0]!.defects.map((d) => d.kind)).toContain('message_not_rederivable');
  });

  it('reports a signature that does not verify', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-1',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);
    const recorded = await recordTransaction(db, signer, tenant, register, { nr: '1' });

    // A valid-looking base64 signature of the right length that is simply not the right one.
    // Written as the table OWNER, past the O-4 triggers (see the drift test above); the chain
    // detects it.
    const forged = Buffer.alloc(384, 7).toString('base64');
    await asOwnerWithJournalTriggersDisabled(db, 'journal_transaction', () =>
      db.query(`UPDATE journal_transaction SET signature = $1 WHERE id = $2`, [
        forged,
        recorded.transactionId,
      ]),
    );

    const walk = await walkChain(db, tenant.companyId, register.cashRegisterId);
    expect(walk.intact).toBe(false);
    expect(walk.segments[0]!.defects.map((d) => d.kind)).toContain('signature_invalid');
  });
});

describe('the database refuses a fork even if application code tries', () => {
  it('rejects two transactions in one segment claiming the same predecessor', async () => {
    const db = await migratedDb();
    const privateKeys = new InMemoryPrivateKeyProvider();
    const tenant = await createTenant(db, { cvr: CVR });
    const register = await createRegister(db, tenant, privateKeys, {
      registerId: 'REG-1',
      keyPair: keys.tenantA,
    });
    const signer = makeSigner(db, privateKeys);
    await recordTransaction(db, signer, tenant, register, { nr: '1' });

    // Force a second transaction onto the same predecessor by pinning the chain tip by hand.
    // `UNIQUE (chain_segment_id, previous_signature)` is what must stop it.
    const forkedInsert = db.query(
      `INSERT INTO journal_event
         (event_id, company_id, location_id, cash_register_id, employee_id, event_type,
          occurred_at, payload, schema_version)
       VALUES ($1, $2, $3, $4, $5, 'sale.finalised', now(), '{}'::jsonb, 1)`,
      [randomUUID(), tenant.companyId, tenant.locationId, register.cashRegisterId, tenant.employeeId],
    );
    await forkedInsert;

    await expect(
      db.query(
        `INSERT INTO journal_transaction
           (id, event_id, company_id, cash_register_id, nr, trans_id, trans_type,
            trans_date, trans_time, emp_id, trans_amnt_in_minor, trans_amnt_ex_minor,
            currency, amnt_tp, training_id, signature, previous_signature, signed_message,
            signing_key_id, chain_segment_id, finalised_at)
         SELECT $1, e.event_id, $2, $3, '99', $4, 'CASHSAL', DATE '2024-01-29', TIME '23:59:59',
                '1003', 1, 1, 'DKK', 'C', false, 'FORKED-SIGNATURE', '0', 'x', $5, $6, now()
           FROM journal_event e
          WHERE e.company_id = $2
          ORDER BY e.recorded_at DESC
          LIMIT 1`,
        [
          randomUUID(),
          tenant.companyId,
          register.cashRegisterId,
          randomUUID(),
          register.signingKeyId,
          register.chainSegmentId,
        ],
      ),
    ).rejects.toThrow();
  });
});
