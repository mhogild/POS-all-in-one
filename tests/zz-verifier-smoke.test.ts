/**
 * VERIFIER'S OWN SMOKE. Not the coder's fixture, not the coder's assertions.
 *
 * Everything here seeds its own dimension graph, drives only the public API (`finaliseSale`,
 * `verifyStoredReceipt`, `walkChain`), and asserts from raw SQL against the database.
 *
 * Uncommitted on the verification worktree; committed only to a throwaway CI branch.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
import { finaliseSale, type FinaliseDeps, type FinaliseSaleInput } from '../src/core/finalise';
import { buildTaxRule } from '../src/core/tax';
import { createCounterAllocator } from '../src/numbering/counter-allocator';
import { DevKeySigningDriver } from '../src/signing/dev-key-driver';
import { verifyAgainstCertificate } from '../src/signing/dev-key-driver';
import { DbSigningKeyStore, InMemoryPrivateKeyProvider } from '../src/signing/key-store';
import { generateDevKeyPair, DN } from './signing/helpers/dev-certificates';
import { verifyStoredReceipt } from '../src/receipt/store';
import { walkChain } from '../src/signing/chain';
import { canonicalMessage } from '../src/format/canonical';

const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';
const IS_PG = LEG === 'Postgres';

// --- my own identities, deliberately different from the coder's fixture ---------------------
const V = {
  company: '019200aa-0000-7000-8000-00000000c001',
  location: '019200aa-0000-7000-8000-00000000c002',
  regA: '019200aa-0000-7000-8000-00000000c003',
  regB: '019200aa-0000-7000-8000-00000000c004',
  emp: '019200aa-0000-7000-8000-00000000c005',
  keyA: '019200aa-0000-7000-8000-00000000c006',
  keyB: '019200aa-0000-7000-8000-00000000c007',
} as const;
const CVR = '20304050';
const REG_A = 'VER.001-A';
const REG_B = 'VER.001-B';
const DKK = 'DKK' as CurrencyCode;
const NOW = new Date('2026-06-01T12:00:00.000Z');
const KV = 'ver-1';

const keys = new InMemoryPrivateKeyProvider();
let cert: { privateKeyPem: string; certificatePem: string } | undefined;
/**
 * The key is CACHED TO A FILE when `VERIFIER_KEY_FILE` is set, so two runs of this file in
 * different processes (different `TZ`) sign with the SAME key. Without that, the receipt renders a
 * different signature every run and a byte-for-byte comparison across processes proves nothing.
 */
function devCert() {
  if (cert !== undefined) return cert;
  const file = process.env['VERIFIER_KEY_FILE'];
  if (file !== undefined && existsSync(file)) {
    cert = JSON.parse(readFileSync(file, 'utf8')) as typeof cert;
    return cert!;
  }
  cert = generateDevKeyPair({
    subject: [
      [DN.country, 'DK'],
      [DN.organisation, 'Verifier Leverandoer ApS'],
      [DN.commonName, 'VERIFIER-KEY'],
      [DN.organizationIdentifier, '99887766'],
    ],
    serialNumber: 77,
  });
  if (file !== undefined) writeFileSync(file, JSON.stringify(cert), 'utf8');
  return cert;
}

const TAX25 = buildTaxRule({ label: 'Moms 25%', rateBasisPoints: 2500n });

function deps(over: Partial<FinaliseDeps> = {}): FinaliseDeps {
  return {
    allocator: createCounterAllocator(),
    signerFor: (tx: Db) => new DevKeySigningDriver(new DbSigningKeyStore(tx, () => NOW), keys),
    now: () => NOW,
    ...over,
  };
}

let seq = 0x1000;
const nextId = (): EventId =>
  asEventId(`019200aa-0000-7000-8000-0000000${(seq++).toString(16).padStart(5, '0')}`);

/** Two lines, two tenders. 175,00 kr incl., 140,00 kr excl., 25 % on both lines. */
function aSale(over: Partial<FinaliseSaleInput> = {}): FinaliseSaleInput {
  const id = over.eventId ?? nextId();
  return {
    eventId: id,
    transId: asTransId(String(id)),
    companyId: V.company,
    cashRegisterId: V.regA,
    employeeId: V.emp,
    empId: '7001',
    occurredAt: new Date('2026-06-01T10:15:30.000Z'),
    currency: DKK,
    transAmntInMinor: 17_500n,
    transAmntExMinor: 14_000n,
    trainingId: false,
    voidTransaction: false,
    lines: [
      {
        nr: '1',
        lineId: 'L1',
        lineType: 'article',
        description: 'Kaffe, stor',
        lineAmntInMinor: 12_500n,
        lineAmntExMinor: 10_000n,
        qnt: '1.000000',
        artId: 'COFFEE',
        taxRule: TAX25,
      },
      {
        nr: '2',
        lineId: 'L2',
        lineType: 'article',
        description: 'Kanelsnegl',
        lineAmntInMinor: 5_000n,
        lineAmntExMinor: 4_000n,
        qnt: '2.000000',
        artId: 'BUN',
        taxRule: TAX25,
      },
    ],
    payments: [
      {
        nr: '1',
        paymentType: asPaymentType('101'),
        saftPredefinedBasicId: '12001',
        amountMinor: 10_000n,
        empId: '7001',
        label: 'Kontant',
      },
      {
        nr: '2',
        paymentType: asPaymentType('102'),
        saftPredefinedBasicId: '12002',
        amountMinor: 7_500n,
        empId: '7001',
        label: 'Dankort',
      },
    ],
    ...over,
  };
}

async function seedInto(db: Db): Promise<void> {
  const k = devCert();
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1, $2, $3)', [
    V.company,
    CVR,
    'Verifier Cafe',
  ]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [
    V.location,
    V.company,
    'Verifikation',
  ]);
  for (const [id, rid, sn] of [
    [V.regA, REG_A, 'VSN-A'],
    [V.regB, REG_B, 'VSN-B'],
  ] as const) {
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, V.company, V.location, rid, sn],
    );
  }
  await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1,$2,$3)', [
    V.emp,
    V.company,
    '7001',
  ]);
  for (const [kid, reg] of [
    [V.keyA, V.regA],
    [V.keyB, V.regB],
  ] as const) {
    await db.query(
      `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [kid, V.company, reg, KV, k.certificatePem, new Date('2024-01-01T00:00:00Z'), null],
    );
    keys.set(V.company, reg, KV, k.privateKeyPem);
  }
}

const open: DbDriver[] = [];
async function fresh(): Promise<DbDriver> {
  const db = await createDb();
  open.push(db);
  await resetPublicSchema(db);
  await migrate(db);
  await seedInto(db);
  return db;
}

afterAll(async () => {
  while (open.length > 0) await open.pop()?.close();
});

const sha256hex = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

// =============================================================================================
describe(`[VERIFIER ${LEG}] C1 — a real sale, end to end, asserted from the database`, () => {
  it('writes the journal row, the receipt, digest agreement, nr 1 and prev_signature 0', async () => {
    const db = await fresh();
    const input = aSale();
    const r = await finaliseSale(db, deps(), input);

    const [row] = await db.query<{
      id: string;
      nr: string;
      receipt_digest: string | null;
      receipt_renderer_version: string | null;
      previous_signature: string;
      signature: string;
      signed_message: string;
      trans_date: string;
      trans_time: string;
      trans_amnt_in_minor: bigint;
      trans_amnt_ex_minor: bigint;
    }>(
      `SELECT id, nr, receipt_digest, receipt_renderer_version, previous_signature, signature,
              signed_message, to_char(trans_date,'YYYY-MM-DD') AS trans_date,
              to_char(trans_time,'HH24:MI:SS') AS trans_time,
              trans_amnt_in_minor, trans_amnt_ex_minor
         FROM journal_transaction WHERE event_id = $1`,
      [input.eventId],
    );
    expect(row, 'journal_transaction row exists').toBeDefined();
    expect(row!.nr).toBe('1');
    expect(row!.previous_signature).toBe('0');
    expect(row!.receipt_digest).toBeTruthy();
    expect(row!.receipt_renderer_version).toBeTruthy();
    expect(row!.trans_amnt_in_minor).toBe(17_500n);
    expect(row!.trans_amnt_ex_minor).toBe(14_000n);

    const [rr] = await db.query<{ bytes: Uint8Array; renderer_version: string; content_type: string }>(
      'SELECT bytes, renderer_version, content_type FROM rendered_receipt WHERE transaction_id = $1',
      [row!.id],
    );
    expect(rr, 'rendered_receipt row exists').toBeDefined();
    expect(rr!.renderer_version).toBe(row!.receipt_renderer_version);
    expect(sha256hex(rr!.bytes)).toBe(row!.receipt_digest);

    const integrity = await verifyStoredReceipt(db, row!.id);
    expect(integrity.status).toBe('intact');
    expect(integrity.intact).toBe(true);

    const lines = await db.query<{ n: bigint }>(
      'SELECT count(*)::bigint AS n FROM transaction_line WHERE transaction_id = $1',
      [row!.id],
    );
    const tenders = await db.query<{ n: bigint }>(
      'SELECT count(*)::bigint AS n FROM transaction_payment WHERE transaction_id = $1',
      [row!.id],
    );
    expect(Number(lines[0]!.n)).toBe(2);
    expect(Number(tenders[0]!.n)).toBe(2);
    expect(r.nr).toBe('1');

    const text = Buffer.from(rr!.bytes).toString('utf8');
    // eslint-disable-next-line no-console
    console.log(`\n[C1 ${LEG}] receipt ${rr!.bytes.length}B digest=${row!.receipt_digest!.slice(0, 16)}…\n` +
      text.split('\n').slice(0, 6).join('\n'));
  });
});

// =============================================================================================
describe(`[VERIFIER ${LEG}] C2 — chain and series across two registers under one CVR`, () => {
  it('walks both chains unbroken and shows one gap-free nr series per CVR', async () => {
    const db = await fresh();
    const d = deps();
    const order = [V.regA, V.regB, V.regA, V.regB, V.regB, V.regA, V.regA, V.regB];
    for (const reg of order) {
      await finaliseSale(db, d, aSale({ cashRegisterId: reg }));
    }

    const nrs = await db.query<{ nr: string }>(
      'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint',
      [V.company],
    );
    expect(nrs.map((x) => x.nr)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);

    for (const [name, reg] of [
      ['A', V.regA],
      ['B', V.regB],
    ] as const) {
      const walk = await walkChain(db, V.company, reg);
      const defects = walk.segments.flatMap((s) => s.defects);
      expect(defects, `register ${name} defects`).toEqual([]);
      expect(walk.intact, `register ${name} intact`).toBe(true);
      expect(walk.segments.length).toBe(1);
      const links = walk.segments[0]!.links;
      expect(links.length).toBe(order.filter((r) => r === reg).length);
      expect(links[0]!.previousSignature).toBe('0');
      for (let i = 1; i < links.length; i++) {
        expect(links[i]!.previousSignature).toBe(links[i - 1]!.signature);
      }
      // eslint-disable-next-line no-console
      console.log(`[C2 ${LEG}] register ${name}: ${links.length} links, nrs ${links.map((l) => l.nr).join(',')}`);
    }
  });
});

// =============================================================================================
describe(`[VERIFIER ${LEG}] C3 — nothing is consumed on failure`, () => {
  it('leaves no rows and burns no number, at every stage reachable from outside', async () => {
    const db = await fresh();
    const d = deps();

    const first = await finaliseSale(db, d, aSale());
    expect(first.nr).toBe('1');

    const failures: Array<[string, FinaliseSaleInput]> = [
      // (a) an invalid SIGNED field — a ';' would re-partition the canonical message
      ['invalid-signed-field', aSale({ empId: '70;01' })],
      // (b) an unrenderable line — a VAT rate no receipt can render
      [
        'unrenderable-line',
        aSale({
          lines: [
            {
              nr: '1',
              lineId: 'L1',
              lineType: 'article',
              description: 'Umulig moms',
              lineAmntInMinor: 17_500n,
              lineAmntExMinor: 14_000n,
              qnt: '1.000000',
              artId: 'X',
              taxRule: buildTaxRule({ label: 'Moms 1,2345%', rateBasisPoints: 123n }),
            },
          ],
        }),
      ],
      // (c) tenders that disagree with the header
      [
        'tender-sum-disagrees',
        aSale({
          payments: [
            {
              nr: '1',
              paymentType: asPaymentType('101'),
              saftPredefinedBasicId: '12001',
              amountMinor: 17_400n,
              empId: '7001',
              label: 'Kontant',
            },
          ],
        }),
      ],
      // (d) a POST-ALLOCATION failure: a transId already used under this CVR
      ['duplicate-trans-id', aSale({ transId: first.transId })],
    ];

    for (const [name, bad] of failures) {
      const before = await db.query<{ next_value: bigint }>(
        'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
        [V.company],
      );
      let threw: unknown;
      try {
        await finaliseSale(db, d, bad);
      } catch (e) {
        threw = e;
      }
      expect(threw, `${name} must throw`).toBeDefined();

      const tx = await db.query<{ n: bigint }>(
        'SELECT count(*)::bigint AS n FROM journal_transaction WHERE event_id = $1',
        [bad.eventId],
      );
      const ev = await db.query<{ n: bigint }>(
        'SELECT count(*)::bigint AS n FROM journal_event WHERE event_id = $1',
        [bad.eventId],
      );
      const rr = await db.query<{ n: bigint }>(
        'SELECT count(*)::bigint AS n FROM rendered_receipt WHERE transaction_id = $1',
        [bad.eventId],
      );
      expect(Number(tx[0]!.n), `${name}: no journal_transaction`).toBe(0);
      expect(Number(ev[0]!.n), `${name}: no journal_event`).toBe(0);
      expect(Number(rr[0]!.n), `${name}: no rendered_receipt`).toBe(0);

      const after = await db.query<{ next_value: bigint }>(
        'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
        [V.company],
      );
      expect(after[0]?.next_value, `${name}: counter unmoved`).toBe(before[0]?.next_value);
      // eslint-disable-next-line no-console
      console.log(
        `[C3 ${LEG}] ${name}: refused with ${(threw as Error).constructor.name}: ` +
          `${String((threw as Error).message).split('\n')[0]!.slice(0, 110)}`,
      );
    }

    // the next good sale takes the number the failed ones would have had
    const next = await finaliseSale(db, d, aSale());
    expect(next.nr).toBe('2');
    const all = await db.query<{ nr: string }>(
      'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint',
      [V.company],
    );
    expect(all.map((x) => x.nr)).toEqual(['1', '2']);
  });

  it('rolls back whole at EVERY late append stage, injected through the Db port', async () => {
    const db = await fresh();
    const d = deps();
    await finaliseSale(db, d, aSale());

    // The Db is an injected port, so a stage-precise failure is reachable from outside without
    // touching the unit's code. These are the stages a bad input cannot reach.
    const stages = ['journal_event', 'journal_transaction', 'transaction_line', 'rendered_receipt'];
    for (const table of stages) {
      const boom = (inner: Db): Db => ({
        query: <T,>(sql: string, params?: unknown[]) => {
          if (new RegExp(`insert\\s+into\\s+${table}\\b`, 'i').test(sql)) {
            throw new Error(`INJECTED at INSERT INTO ${table}`);
          }
          return inner.query<T>(sql, params);
        },
        transaction: <T,>(fn: (tx: Db) => Promise<T>) => inner.transaction((tx) => fn(boom(tx))),
      });
      const bad = aSale();
      await expect(finaliseSale(boom(db), d, bad)).rejects.toThrow(`INJECTED at INSERT INTO ${table}`);

      for (const [t, col] of [
        ['journal_event', 'event_id'],
        ['journal_transaction', 'event_id'],
      ] as const) {
        const n = await db.query<{ n: bigint }>(
          `SELECT count(*)::bigint AS n FROM ${t} WHERE ${col} = $1`,
          [bad.eventId],
        );
        expect(Number(n[0]!.n), `${table}: ${t} must be empty`).toBe(0);
      }
      const rr = await db.query<{ n: bigint }>(
        'SELECT count(*)::bigint AS n FROM rendered_receipt WHERE transaction_id = $1',
        [bad.eventId],
      );
      expect(Number(rr[0]!.n)).toBe(0);
    }

    const after = await finaliseSale(db, d, aSale());
    expect(after.nr, 'four post-allocation failures burned no number').toBe('2');
    // eslint-disable-next-line no-console
    console.log(
      `[C3b ${LEG}] injected failure at 4 late stages (${stages.join(', ')}); ` +
        'every one rolled back whole and the next sale took nr 2',
    );
  });
});

// =============================================================================================
describe(`[VERIFIER ${LEG}] C4 — no UPDATE on a journal path, digest written at INSERT`, () => {
  it('issues no mutating statement against a protected table and carries the digest in the INSERT', async () => {
    const db = await fresh();
    const seen: Array<{ sql: string; params: unknown[] }> = [];
    const spy = (inner: Db): Db => ({
      query: <T,>(sql: string, params?: unknown[]) => {
        seen.push({ sql, params: params ?? [] });
        return inner.query<T>(sql, params);
      },
      transaction: <T,>(fn: (tx: Db) => Promise<T>) => inner.transaction((tx) => fn(spy(tx))),
    });

    const input = aSale();
    const r = await finaliseSale(spy(db), deps(), input);

    const PROTECTED = [
      'journal_event',
      'journal_transaction',
      'transaction_line',
      'transaction_payment',
      'rendered_receipt',
    ];
    const mutations = seen.filter(({ sql }) =>
      PROTECTED.some((t) =>
        new RegExp(`\\b(update|delete\\s+from|truncate)\\s+(only\\s+)?${t}\\b`, 'i').test(sql),
      ),
    );
    expect(mutations.map((m) => m.sql.replace(/\s+/g, ' ').slice(0, 90))).toEqual([]);

    const journalInsert = seen.find(({ sql }) => /insert\s+into\s+journal_transaction/i.test(sql));
    expect(journalInsert, 'a journal_transaction INSERT was issued').toBeDefined();
    expect(journalInsert!.sql).toMatch(/receipt_digest/i);
    expect(journalInsert!.sql).toMatch(/receipt_renderer_version/i);
    const digest = r.receipt!.digest;
    expect(
      journalInsert!.params.includes(digest),
      'the digest is a parameter of the INSERT itself',
    ).toBe(true);

    // ...and the digest sat on the row from its very first read
    const [row] = await db.query<{ receipt_digest: string }>(
      'SELECT receipt_digest FROM journal_transaction WHERE event_id = $1',
      [input.eventId],
    );
    expect(row!.receipt_digest).toBe(digest);
    // eslint-disable-next-line no-console
    console.log(
      `[C4 ${LEG}] ${seen.length} statements, 0 mutations on 5 protected tables; ` +
        `digest is param #${journalInsert!.params.indexOf(digest) + 1} of the journal INSERT`,
    );
  });
});

// =============================================================================================
describe(`[VERIFIER ${LEG}] C5 — the signed bytes are what the authority expects`, () => {
  it('re-derives the canonical message from the stored row and verifies against the recorded cert', async () => {
    const db = await fresh();
    const input = aSale();
    await finaliseSale(db, deps(), input);

    const [row] = await db.query<{
      previous_signature: string;
      nr: string;
      trans_id: string;
      trans_type: string;
      trans_date: string;
      trans_time: string;
      emp_id: string;
      trans_amnt_in_minor: bigint;
      trans_amnt_ex_minor: bigint;
      register_id: string;
      cvr: string;
      signature: string;
      signed_message: string;
      certificate_pem: string;
    }>(
      `SELECT t.previous_signature, t.nr, t.trans_id, t.trans_type,
              to_char(t.trans_date,'YYYY-MM-DD') AS trans_date,
              to_char(t.trans_time,'HH24:MI:SS') AS trans_time,
              t.emp_id, t.trans_amnt_in_minor, t.trans_amnt_ex_minor,
              r.register_id, c.cvr, t.signature, t.signed_message, k.certificate_pem
         FROM journal_transaction t
         JOIN cash_register r ON r.id = t.cash_register_id
         JOIN company c       ON c.id = t.company_id
         JOIN signing_key k   ON k.id = t.signing_key_id
        WHERE t.event_id = $1`,
      [input.eventId],
    );
    expect(row).toBeDefined();

    const rederived = canonicalMessage({
      previousSignature: row!.previous_signature,
      nr: row!.nr as never,
      transId: row!.trans_id as never,
      transType: row!.trans_type as never,
      transDate: row!.trans_date,
      transTime: row!.trans_time,
      empId: row!.emp_id,
      transAmntIn: row!.trans_amnt_in_minor,
      transAmntEx: row!.trans_amnt_ex_minor,
      registerId: row!.register_id,
      companyIdent: row!.cvr,
    });
    expect(rederived).toBe(row!.signed_message);

    // the ELEVEN fields, in CONTRACT §6/§7.2's order, from the stored string alone
    const fields = row!.signed_message.split(';');
    expect(fields.length).toBe(11);
    expect(fields).toEqual([
      '0',
      '1',
      row!.trans_id,
      row!.trans_type,
      '2026-06-01',
      '12:15:30',
      '7001',
      '175.00',
      '140.00',
      REG_A,
      CVR,
    ]);
    // field 11 is the CAFE's CVR, never the certificate's organizationIdentifier (AC-10)
    expect(fields[10]).toBe(CVR);
    expect(fields[10]).not.toBe('99887766');

    expect(verifyAgainstCertificate(row!.signed_message, row!.signature, row!.certificate_pem)).toBe(
      true,
    );
    // and a single flipped byte must NOT verify
    expect(
      verifyAgainstCertificate(row!.signed_message + ' ', row!.signature, row!.certificate_pem),
    ).toBe(false);
    // eslint-disable-next-line no-console
    console.log(`[C5 ${LEG}] signed message: ${row!.signed_message.slice(0, 60)}… (11 fields, verifies)`);
  });
});

// =============================================================================================
describe(`[VERIFIER ${LEG}] C6 — concurrency`, () => {
  it(
    'N simultaneous finalisations across two registers: gap-free, unbroken, no duplicate',
    async () => {
      const db = await fresh();
      const d = deps();
      const N = 12;

      let inFlight = 0;
      let peak = 0;
      const spy = (inner: Db): Db => ({
        query: <T,>(sql: string, params?: unknown[]) => inner.query<T>(sql, params),
        transaction: <T,>(fn: (tx: Db) => Promise<T>) =>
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

      const inputs = Array.from({ length: N }, (_, i) =>
        aSale({ cashRegisterId: i % 2 === 0 ? V.regA : V.regB }),
      );
      const results = await Promise.all(inputs.map((s) => finaliseSale(spy(db), d, s)));

      const nrs = results.map((r) => Number(r.nr)).sort((a, b) => a - b);
      expect(nrs).toEqual(Array.from({ length: N }, (_, i) => i + 1));
      expect(new Set(results.map((r) => r.signature)).size).toBe(N);

      const dbNrs = await db.query<{ nr: string }>(
        'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint',
        [V.company],
      );
      expect(dbNrs.map((x) => Number(x.nr))).toEqual(Array.from({ length: N }, (_, i) => i + 1));

      for (const reg of [V.regA, V.regB]) {
        const walk = await walkChain(db, V.company, reg);
        expect(walk.segments.flatMap((s) => s.defects)).toEqual([]);
        expect(walk.intact).toBe(true);
        expect(walk.segments.length).toBe(1);
        expect(walk.transactionCount).toBe(N / 2);
      }
      // eslint-disable-next-line no-console
      console.log(
        `[C6 ${LEG}] N=${N}, MEASURED PEAK CONCURRENCY = ${peak}` +
          (peak === 1 ? '  <<< 1 means NOTHING was proven about concurrency' : ''),
      );
      if (IS_PG) expect(peak, 'Postgres must genuinely overlap').toBeGreaterThan(1);
    },
    120_000,
  );
});

// =============================================================================================
describe(`[VERIFIER ${LEG}] C7 — time`, () => {
  const cph = (d: Date): { date: string; time: string } => {
    const f = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Europe/Copenhagen',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const [date, time] = f.format(d).split(' ');
    return { date: date!, time: time! };
  };

  it('renders the Copenhagen instant across both Danish DST transitions, TZ-independently', async () => {
    const db = await fresh();
    const d = deps();
    const instants = [
      new Date('2026-03-29T00:59:59Z'), // 01:59:59 CET, last second before spring forward
      new Date('2026-03-29T01:00:00Z'), // 03:00:00 CEST
      new Date('2026-10-25T00:59:59Z'), // 02:59:59 CEST, last second before fall back
      new Date('2026-10-25T01:00:00Z'), // 02:00:00 CET  (wall clock repeats)
      new Date('2026-10-25T00:30:00Z'), // 02:30:00 CEST — the ambiguous hour, first pass
      new Date('2026-10-25T01:30:00Z'), // 02:30:00 CET  — the ambiguous hour, second pass
    ];
    const rendered: string[] = [];
    for (const occurredAt of instants) {
      const input = aSale({ occurredAt });
      const r = await finaliseSale(db, d, input);
      const want = cph(occurredAt);
      expect([r.transDate, r.transTime], `rendering of ${occurredAt.toISOString()}`).toEqual([
        want.date,
        want.time,
      ]);
      const [row] = await db.query<{ trans_date: string; trans_time: string; signed_message: string }>(
        `SELECT to_char(trans_date,'YYYY-MM-DD') AS trans_date,
                to_char(trans_time,'HH24:MI:SS') AS trans_time, signed_message
           FROM journal_transaction WHERE event_id = $1`,
        [input.eventId],
      );
      expect(row!.trans_date).toBe(want.date);
      expect(row!.trans_time).toBe(want.time);
      const f = row!.signed_message.split(';');
      expect([f[4], f[5]]).toEqual([want.date, want.time]);
      rendered.push(`${occurredAt.toISOString()} -> ${want.date} ${want.time}`);
    }
    // eslint-disable-next-line no-console
    console.log(`[C7 ${LEG}] TZ=${process.env['TZ'] ?? '(host default)'}\n  ` + rendered.join('\n  '));
  });

  it('produces a TZ-INVARIANT signed message and receipt digest for a fixed instant', async () => {
    const db = await fresh();
    const input = aSale({
      eventId: asEventId('019200aa-0000-7000-8000-0000000000dd'),
      occurredAt: new Date('2026-10-25T00:30:00Z'),
    });
    const r = await finaliseSale(db, deps(), input);
    const [rr] = await db.query<{ bytes: Uint8Array }>(
      'SELECT bytes FROM rendered_receipt WHERE transaction_id = $1',
      [r.transactionId],
    );
    // Printed so two runs under different TZ can be compared byte for byte.
    // eslint-disable-next-line no-console
    console.log(
      `[C7-INVARIANT ${LEG}] TZ=${process.env['TZ'] ?? '(host default)'} ` +
        `procOffset=${-new Date('2026-10-25T00:30:00Z').getTimezoneOffset()}min ` +
        `msg=${createHash('sha256').update(r.signedMessage).digest('hex')} ` +
        `receipt=${sha256hex(rr!.bytes)} rendered=${r.transDate}T${r.transTime}`,
    );
    expect(r.transDate).toBe('2026-10-25');
    expect(r.transTime).toBe('02:30:00');
  });
});
