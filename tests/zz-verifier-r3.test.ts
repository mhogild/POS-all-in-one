/**
 * VERIFIER'S OWN SMOKE, round 3 (head 8a28d99). Own seeding, own assertions, public API only.
 * Uncommitted; committed only to a throwaway CI branch.
 */
import { createHash } from 'node:crypto';
import { describe, it, expect, afterAll } from 'vitest';

import { migrate } from '../db/migrate';
import { resetPublicSchema } from './support/reset-schema';
import { createDb, type Db, type DbDriver } from '../src/db/port';
import {
  asEventId,
  asTransId,
  asPaymentType,
  type CurrencyCode,
  type EventId,
} from '../src/contract/types';
import {
  finaliseSale,
  FinaliseError,
  type FinaliseDeps,
  type FinalisationSigner,
  type FinaliseSaleInput,
} from '../src/core/finalise';
import { buildTaxRule } from '../src/core/tax';
import { createCounterAllocator } from '../src/numbering/counter-allocator';
import { DevKeySigningDriver, verifyAgainstCertificate } from '../src/signing/dev-key-driver';
import { DbSigningKeyStore, InMemoryPrivateKeyProvider } from '../src/signing/key-store';
import { generateDevKeyPair, DN, type DevKeyPair } from './signing/helpers/dev-certificates';
import { verifyStoredReceipt } from '../src/receipt/store';
import { walkChain } from '../src/signing/chain';

const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';
const IS_PG = LEG === 'Postgres';

const A = {
  company: '019200cc-0000-7000-8000-00000000a001',
  location: '019200cc-0000-7000-8000-00000000a002',
  r1: '019200cc-0000-7000-8000-00000000a003',
  r2: '019200cc-0000-7000-8000-00000000a004',
  emp: '019200cc-0000-7000-8000-00000000a005',
  key1: '019200cc-0000-7000-8000-00000000af01',
  key2: '019200cc-0000-7000-8000-00000000af02',
  cvr: '20304050',
  name: 'Alfa Kaffebar ApS',
  loc: 'Amagerbro',
  reg1: 'ALFA.001',
  reg2: 'ALFA.002',
  empId: '7001',
} as const;
const B = {
  company: '019200cc-0000-7000-8000-00000000b001',
  location: '019200cc-0000-7000-8000-00000000b002',
  r1: '019200cc-0000-7000-8000-00000000b003',
  r2: '019200cc-0000-7000-8000-00000000b004',
  emp: '019200cc-0000-7000-8000-00000000b005',
  key1: '019200cc-0000-7000-8000-00000000bf01',
  key2: '019200cc-0000-7000-8000-00000000bf02',
  cvr: '30405060',
  name: 'Bravo Bageri ApS',
  loc: 'Bispebjerg',
  reg1: 'BRAVO.001',
  reg2: 'BRAVO.002',
  empId: '8001',
} as const;
type T = typeof A | typeof B;

const DKK = 'DKK' as CurrencyCode;
const NOW = new Date('2026-06-01T12:00:00.000Z');
const KV = 'ver-1';
const keys = new InMemoryPrivateKeyProvider();

let certA: DevKeyPair | undefined;
const devCert = (): DevKeyPair => {
  certA ??= generateDevKeyPair({
    subject: [[DN.country, 'DK'], [DN.commonName, 'KEY-R3'], [DN.organizationIdentifier, '99887766']],
    serialNumber: 303,
  });
  return certA;
};

const TAX25 = buildTaxRule({ label: 'Moms 25%', rateBasisPoints: 2500n });

/** The CORRECT binding: one `DbSigningKeyStore` over `tx`, behind the driver AND behind `byId`. */
function goodSigner(clock: () => Date = () => NOW): (tx: Db) => FinalisationSigner {
  return (tx: Db): FinalisationSigner => {
    const store = new DbSigningKeyStore(tx, clock);
    const driver = new DevKeySigningDriver(store, keys);
    return {
      resolve: (c, r) => driver.resolve(c, r),
      sign: (c, r, m) => driver.sign(c, r, m),
      currentKeyId: (c, r) => driver.currentKeyId(c, r),
      byId: async (id) => {
        const rec = await store.byId(id);
        return { keyVersion: rec.keyVersion, certificatePem: rec.certificatePem };
      },
    };
  };
}

/**
 * The FORBIDDEN binding, built here on purpose: `resolve`/`sign`/`currentKeyId` over `tx`, but
 * `byId` over the DRIVER HANDLE. On a pool that is a different connection; on PGlite it is the one
 * connection an open transaction already holds.
 */
function hazardSigner(handle: Db, clock: () => Date = () => NOW): (tx: Db) => FinalisationSigner {
  const outside = new DbSigningKeyStore(handle, clock);
  return (tx: Db): FinalisationSigner => {
    const driver = new DevKeySigningDriver(new DbSigningKeyStore(tx, clock), keys);
    return {
      resolve: (c, r) => driver.resolve(c, r),
      sign: (c, r, m) => driver.sign(c, r, m),
      currentKeyId: (c, r) => driver.currentKeyId(c, r),
      byId: async (id) => {
        const rec = await outside.byId(id);
        return { keyVersion: rec.keyVersion, certificatePem: rec.certificatePem };
      },
    };
  };
}

function deps(over: Partial<FinaliseDeps> = {}): FinaliseDeps {
  return { allocator: createCounterAllocator(), signerFor: goodSigner(), now: () => NOW, ...over };
}

let seq = 0x3000;
const nextId = (): EventId =>
  asEventId(`019200cc-0000-7000-8000-0000000${(seq++).toString(16).padStart(5, '0')}`);

function aSale(t: T, register: string, over: Partial<FinaliseSaleInput> = {}): FinaliseSaleInput {
  const id = over.eventId ?? nextId();
  return {
    eventId: id,
    transId: asTransId(String(id)),
    companyId: t.company,
    cashRegisterId: register,
    employeeId: t.emp,
    empId: t.empId,
    occurredAt: new Date('2026-06-01T10:15:30.000Z'),
    currency: DKK,
    transAmntInMinor: 12_500n,
    transAmntExMinor: 10_000n,
    trainingId: false,
    voidTransaction: false,
    lines: [
      { nr: '1', lineId: 'L1', lineType: 'article', description: 'Kaffe, stor', lineAmntInMinor: 12_500n, lineAmntExMinor: 10_000n, qnt: '1.000000', artId: 'COFFEE', taxRule: TAX25 },
    ],
    payments: [
      { nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 12_500n, empId: t.empId, label: 'Kontant' },
    ],
    ...over,
  };
}

async function seedTenant(db: Db, t: T, opts: { readonly keyOnR1?: boolean } = {}): Promise<void> {
  const k = devCert();
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1,$2,$3)', [t.company, t.cvr, t.name]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1,$2,$3)', [t.location, t.company, t.loc]);
  for (const [id, rid, sn, keyId] of [
    [t.r1, t.reg1, 'SN1', t.key1],
    [t.r2, t.reg2, 'SN2', t.key2],
  ] as const) {
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, t.company, t.location, rid, sn],
    );
    keys.set(t.company, id, KV, k.privateKeyPem);
    if (id === t.r1 && opts.keyOnR1 === false) continue;
    await db.query(
      `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [keyId, t.company, id, KV, k.certificatePem, new Date('2024-01-01T00:00:00Z'), null],
    );
  }
  await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1,$2,$3)', [t.emp, t.company, t.empId]);
}

const open: DbDriver[] = [];
async function fresh(opts: { readonly keyOnR1?: boolean } = {}, track = true): Promise<DbDriver> {
  const db = await createDb();
  if (track) open.push(db);
  await resetPublicSchema(db);
  await migrate(db);
  await seedTenant(db, A, opts);
  await seedTenant(db, B);
  return db;
}
afterAll(async () => {
  while (open.length > 0) await open.pop()?.close();
});

const counter = async (db: Db, c: string): Promise<bigint | undefined> =>
  (await db.query<{ next_value: bigint }>('SELECT next_value FROM consecutive_number_counter WHERE company_id = $1', [c]))[0]
    ?.next_value;

// ===========================================================================================
describe(`[VERIFIER-R3 ${LEG}] 1 — the uppercase-UUID path`, () => {
  it('replays idempotently, keeps the payload in step with the columns, and still refuses cross-tenant', async () => {
    const db = await fresh();
    const d = deps();

    const lower = nextId();
    const UP = {
      eventId: asEventId(String(lower).toUpperCase()),
      transId: asTransId('019200CC-0000-7000-8000-00000000ABCD'), // UPPERCASE, and a SIGNED field
      companyId: A.company.toUpperCase(),
      cashRegisterId: A.r1.toUpperCase(),
      employeeId: A.emp.toUpperCase(),
    };
    expect(UP.eventId).toMatch(/[A-F]/); // the probe is genuinely uppercase

    const first = await finaliseSale(db, d, aSale(A, UP.cashRegisterId, UP));
    expect(first.replayed).toBe(false);
    expect(first.nr).toBe('1');

    // --- the columns hold the CANONICAL lowercase form -------------------------------------
    const [row] = await db.query<{
      id: string; event_id: string; company_id: string; cash_register_id: string;
      trans_id: string; signed_message: string; signature: string; nr: string;
      payload_transaction_id: string; payload_event_id: string; employee_id: string | null;
    }>(
      `SELECT t.id, t.event_id, t.company_id, t.cash_register_id, t.trans_id, t.signed_message,
              t.signature, t.nr, e.employee_id,
              e.payload->>'transactionId' AS payload_transaction_id,
              e.payload->>'eventId'       AS payload_event_id
         FROM journal_transaction t JOIN journal_event e ON e.event_id = t.event_id
        WHERE t.event_id = $1`,
      [String(lower)],
    );
    expect(row, 'the row is found by the LOWERCASE event id').toBeDefined();
    for (const [what, v] of [
      ['id', row!.id], ['event_id', row!.event_id], ['company_id', row!.company_id],
      ['cash_register_id', row!.cash_register_id], ['employee_id', row!.employee_id!],
      ['payload.transactionId', row!.payload_transaction_id],
      ['payload.eventId', row!.payload_event_id],
    ] as const) {
      expect(v, `${what} must be canonical lowercase`).toBe(v.toLowerCase());
    }
    // the jsonb payload agrees IN CASE with the uuid columns — the whole point
    expect(row!.payload_transaction_id).toBe(row!.id);
    expect(row!.payload_event_id).toBe(row!.event_id);

    // --- but transId is a SIGNED field and must be signed VERBATIM, uppercase and all -------
    expect(row!.trans_id).toBe(String(UP.transId));
    expect(row!.signed_message.split(';')[2]).toBe(String(UP.transId));
    expect(row!.signed_message.split(';')[2]).toMatch(/[A-F]/);

    // --- THE REGRESSION PATH: the same sale submitted again --------------------------------
    const cBefore = await counter(db, A.company);
    const replay = await finaliseSale(db, d, aSale(A, UP.cashRegisterId, UP));
    expect(replay.replayed, 'an uppercase-uuid retry must REPLAY, not be refused').toBe(true);
    expect(replay.nr).toBe(first.nr);
    expect(replay.signature).toBe(first.signature);
    expect(replay.transactionId).toBe(first.transactionId);
    expect(await counter(db, A.company), 'no number burnt').toBe(cBefore);

    // ...and a lowercase retry of the same sale replays too (the two spellings are one sale)
    const replayLower = await finaliseSale(db, d, aSale(A, A.r1, { ...UP, eventId: lower }));
    expect(replayLower.replayed).toBe(true);
    expect(replayLower.nr).toBe(first.nr);

    // --- the boundary is NOT weakened: B's eventId, submitted UPPERCASE by A ---------------
    const bSale = aSale(B, B.r1, { transId: asTransId('019200cc-0000-7000-8000-00000000bbb1') });
    const bResult = await finaliseSale(db, d, bSale);
    const aCount = await counter(db, A.company);
    let caught: unknown;
    try {
      await finaliseSale(db, d, aSale(A, A.r1, { eventId: asEventId(String(bSale.eventId).toUpperCase()) }));
    } catch (e) {
      caught = e;
    }
    expect(caught, "A submitting B's eventId in UPPERCASE must still be REFUSED").toBeInstanceOf(FinaliseError);
    expect((caught as FinaliseError).code).toBe('event-id-belongs-to-another-transaction');
    const surface = `${(caught as Error).message}\n${(caught as Error).stack}`;
    for (const needle of [bResult.signature, bResult.signedMessage, B.cvr, B.name, B.loc, String(bResult.transId)]) {
      expect(surface.includes(needle), 'nothing of B may leak').toBe(false);
    }
    expect(await counter(db, A.company), "A's counter unmoved").toBe(aCount);
    // eslint-disable-next-line no-console
    console.log(
      `[R3-1 ${LEG}] uppercase sale nr ${first.nr}: columns+payload canonical lowercase and in step; ` +
        `signed transId verbatim uppercase (${row!.signed_message.split(';')[2]}); ` +
        `uppercase retry REPLAYED, lowercase retry REPLAYED, cross-tenant uppercase REFUSED`,
    );
  });
});

// ===========================================================================================
describe(`[VERIFIER-R3 ${LEG}] 2 — the byId binding hazard`, () => {
  it('reports what the FORBIDDEN adapter does on this leg, and that the correct one works', async () => {
    // No signing key for A.r1 at seed time; the allocator installs it INSIDE the transaction, so
    // the row is uncommitted while `byId` runs.
    const db = await fresh({ keyOnR1: false }, false);
    const base = createCounterAllocator();
    const installing = {
      allocate: async (tx: Db, companyId: string) => {
        await tx.query(
          `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [A.key1, A.company, A.r1, KV, devCert().certificatePem, new Date('2024-01-01T00:00:00Z'), null],
        );
        return base.allocate(tx, companyId);
      },
    } as unknown as ReturnType<typeof createCounterAllocator>;

    const HANG_MS = 12_000;
    let outcome: string;
    const attempt = finaliseSale(db, deps({ allocator: installing, signerFor: hazardSigner(db) }), aSale(A, A.r1))
      .then(() => 'COMPLETED (no hazard observed)')
      .catch((e: unknown) => `THREW ${(e as Error).constructor.name}: ${String((e as Error).message).slice(0, 90)}`);
    outcome = await Promise.race([
      attempt,
      new Promise<string>((r) => setTimeout(() => r(`HUNG (no result in ${HANG_MS / 1000} s)`), HANG_MS)),
    ]);
    // eslint-disable-next-line no-console
    console.log(`[R3-2 ${LEG}] FORBIDDEN adapter (byId over the driver handle) -> ${outcome}`);

    if (IS_PG) {
      expect(outcome, 'the claim on record for Postgres is SigningKeyNotFoundError').toContain(
        'SigningKeyNotFoundError',
      );
    } else {
      expect(outcome, 'the claim on record for PGlite is a hang').toContain('HUNG');
    }
    if (!outcome.startsWith('HUNG')) await db.close();

    // --- and the CORRECT binding, same scenario, finalises and records a verifiable key ----
    const db2 = await fresh({ keyOnR1: false });
    const base2 = createCounterAllocator();
    const installing2 = {
      allocate: async (tx: Db, companyId: string) => {
        await tx.query(
          `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
           VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING`,
          [A.key1, A.company, A.r1, KV, devCert().certificatePem, new Date('2024-01-01T00:00:00Z'), null],
        );
        return base2.allocate(tx, companyId);
      },
    } as unknown as ReturnType<typeof createCounterAllocator>;
    const r = await finaliseSale(db2, deps({ allocator: installing2, signerFor: goodSigner() }), aSale(A, A.r1));
    const [ok] = await db2.query<{ signature: string; signed_message: string; certificate_pem: string; key_version: string }>(
      `SELECT t.signature, t.signed_message, k.certificate_pem, k.key_version
         FROM journal_transaction t JOIN signing_key k ON k.id = t.signing_key_id
        WHERE t.event_id = $1`,
      [r.eventId],
    );
    expect(verifyAgainstCertificate(ok!.signed_message, ok!.signature, ok!.certificate_pem)).toBe(true);
    // eslint-disable-next-line no-console
    console.log(
      `[R3-2 ${LEG}] CORRECT adapter (one store over tx) -> finalised nr ${r.nr}, ` +
        `recorded key_version=${ok!.key_version}, its certificate verifies the signature`,
    );
  }, 60_000);
});

// ===========================================================================================
describe(`[VERIFIER-R3 ${LEG}] 3 — concurrency AT THIS HEAD`, () => {
  it('N simultaneous finalisations across two registers under one CVR', async () => {
    const db = await fresh();
    const d = deps();
    const N = 12;
    let inFlight = 0;
    let peak = 0;
    const spy = (inner: Db): Db => ({
      query: <X,>(sql: string, params?: unknown[]) => inner.query<X>(sql, params),
      transaction: <X,>(fn: (tx: Db) => Promise<X>) =>
        inner.transaction(async (tx) => {
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          try {
            return await fn(spy(tx));
          } finally {
            inFlight -= 1;
          }
        }),
    });

    const results = await Promise.all(
      Array.from({ length: N }, (_, i) => finaliseSale(spy(db), d, aSale(A, i % 2 === 0 ? A.r1 : A.r2))),
    );
    expect(results.map((r) => Number(r.nr)).sort((a, b) => a - b)).toEqual(
      Array.from({ length: N }, (_, i) => i + 1),
    );
    expect(new Set(results.map((r) => r.signature)).size, 'no duplicate signature').toBe(N);
    const dbNrs = await db.query<{ nr: string }>(
      'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint',
      [A.company],
    );
    expect(dbNrs.map((x) => Number(x.nr))).toEqual(Array.from({ length: N }, (_, i) => i + 1));
    for (const reg of [A.r1, A.r2]) {
      const walk = await walkChain(db, A.company, reg);
      expect(walk.segments.flatMap((s) => s.defects)).toEqual([]);
      expect(walk.intact).toBe(true);
      expect(walk.segments.length, 'exactly ONE chain segment per register').toBe(1);
      expect(walk.transactionCount).toBe(N / 2);
    }
    const segs = await db.query<{ n: bigint }>(
      'SELECT count(*)::bigint AS n FROM chain_segment WHERE company_id = $1',
      [A.company],
    );
    expect(Number(segs[0]!.n), 'two registers, two segments, no duplicate from the race').toBe(2);
    // eslint-disable-next-line no-console
    console.log(
      `[R3-3 ${LEG}] N=${N}, MEASURED PEAK CONCURRENCY = ${peak}` +
        (peak === 1 ? '  <<< 1 means NOTHING was proven about concurrency' : '') +
        `; nr 1..${N} gap-free, 2 segments, both chains intact`,
    );
    if (IS_PG) expect(peak).toBeGreaterThan(1);
  }, 120_000);
});

// ===========================================================================================
describe(`[VERIFIER-R3 ${LEG}] 4 — no regression at this head`, () => {
  it('a real sale, asserted from the database', async () => {
    const db = await fresh();
    const input = aSale(A, A.r1, {
      transAmntInMinor: 17_500n,
      transAmntExMinor: 14_000n,
      lines: [
        { nr: '1', lineId: 'L1', lineType: 'article', description: 'Kaffe, stor', lineAmntInMinor: 12_500n, lineAmntExMinor: 10_000n, qnt: '1.000000', artId: 'COFFEE', taxRule: TAX25 },
        { nr: '2', lineId: 'L2', lineType: 'article', description: 'Kanelsnegl', lineAmntInMinor: 5_000n, lineAmntExMinor: 4_000n, qnt: '2.000000', artId: 'BUN', taxRule: TAX25 },
      ],
      payments: [
        { nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 10_000n, empId: A.empId, label: 'Kontant' },
        { nr: '2', paymentType: asPaymentType('102'), saftPredefinedBasicId: '12002', amountMinor: 7_500n, empId: A.empId, label: 'Dankort' },
      ],
    });
    await finaliseSale(db, deps(), input);
    const [row] = await db.query<{ id: string; nr: string; receipt_digest: string; receipt_renderer_version: string; previous_signature: string }>(
      'SELECT id, nr, receipt_digest, receipt_renderer_version, previous_signature FROM journal_transaction WHERE event_id = $1',
      [input.eventId],
    );
    expect([row!.nr, row!.previous_signature]).toEqual(['1', '0']);
    const [rr] = await db.query<{ bytes: Uint8Array; renderer_version: string }>(
      'SELECT bytes, renderer_version FROM rendered_receipt WHERE transaction_id = $1',
      [row!.id],
    );
    expect(createHash('sha256').update(rr!.bytes).digest('hex')).toBe(row!.receipt_digest);
    expect(rr!.renderer_version).toBe(row!.receipt_renderer_version);
    expect((await verifyStoredReceipt(db, row!.id)).status).toBe('intact');
    const c = await db.query<{ n: bigint }>('SELECT count(*)::bigint AS n FROM transaction_line WHERE transaction_id = $1', [row!.id]);
    const p = await db.query<{ n: bigint }>('SELECT count(*)::bigint AS n FROM transaction_payment WHERE transaction_id = $1', [row!.id]);
    expect([Number(c[0]!.n), Number(p[0]!.n)]).toEqual([2, 2]);
    // eslint-disable-next-line no-console
    console.log(`[R3-4 ${LEG}] real sale intact: nr 1, prev '0', ${rr!.bytes.length}B receipt, digest agrees`);
  });

  it('nothing is consumed on failure', async () => {
    const db = await fresh();
    const d = deps();
    const first = await finaliseSale(db, d, aSale(A, A.r1));
    expect(first.nr).toBe('1');
    const bads: Array<[string, FinaliseSaleInput]> = [
      ['invalid-signed-field', aSale(A, A.r1, { empId: '70;01' })],
      ['tender-sum-disagrees', aSale(A, A.r1, { payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 12_400n, empId: A.empId, label: 'Kontant' }] })],
      ['lines-do-not-sum', aSale(A, A.r1, { transAmntInMinor: 12_600n, payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 12_600n, empId: A.empId, label: 'Kontant' }] })],
      ['duplicate-trans-id', aSale(A, A.r1, { transId: first.transId })],
    ];
    for (const [name, bad] of bads) {
      const before = await counter(db, A.company);
      await expect(finaliseSale(db, d, bad), name).rejects.toThrow();
      for (const [t, col] of [['journal_event', 'event_id'], ['journal_transaction', 'event_id'], ['rendered_receipt', 'transaction_id']] as const) {
        const n = await db.query<{ n: bigint }>(`SELECT count(*)::bigint AS n FROM ${t} WHERE ${col} = $1`, [bad.eventId]);
        expect(Number(n[0]!.n), `${name}: ${t}`).toBe(0);
      }
      expect(await counter(db, A.company), `${name}: counter unmoved`).toBe(before);
    }
    for (const table of ['journal_event', 'journal_transaction', 'transaction_line', 'rendered_receipt']) {
      const boom = (inner: Db): Db => ({
        query: <X,>(sql: string, params?: unknown[]) => {
          if (new RegExp(`insert\\s+into\\s+${table}\\b`, 'i').test(sql)) throw new Error(`INJECTED ${table}`);
          return inner.query<X>(sql, params);
        },
        transaction: <X,>(fn: (tx: Db) => Promise<X>) => inner.transaction((tx) => fn(boom(tx))),
      });
      const bad = aSale(A, A.r1);
      await expect(finaliseSale(boom(db), d, bad)).rejects.toThrow(`INJECTED ${table}`);
      const n = await db.query<{ n: bigint }>('SELECT count(*)::bigint AS n FROM journal_transaction WHERE event_id = $1', [bad.eventId]);
      expect(Number(n[0]!.n)).toBe(0);
    }
    expect((await finaliseSale(db, d, aSale(A, A.r1))).nr).toBe('2');
    // eslint-disable-next-line no-console
    console.log(`[R3-4 ${LEG}] 4 external refusals + 4 injected aborts: no rows, no number burned, next sale nr 2`);
  });
});
