/**
 * VERIFIER'S OWN SMOKE, round 2 (head c0effbb). Own seeding, own assertions, public API only.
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

const LEG = process.env['DATABASE_URL'] === undefined ? 'PGlite' : 'Postgres';

// --- TWO tenants, each with two registers -----------------------------------------------------
const A = {
  company: '019200bb-0000-7000-8000-00000000a001',
  location: '019200bb-0000-7000-8000-00000000a002',
  r1: '019200bb-0000-7000-8000-00000000a003',
  r2: '019200bb-0000-7000-8000-00000000a004',
  emp: '019200bb-0000-7000-8000-00000000a005',
  cvr: '20304050',
  name: 'Alfa Kaffebar ApS',
  loc: 'Amagerbro',
  reg1: 'ALFA.001',
  reg2: 'ALFA.002',
  empId: '7001',
} as const;
const B = {
  company: '019200bb-0000-7000-8000-00000000b001',
  location: '019200bb-0000-7000-8000-00000000b002',
  r1: '019200bb-0000-7000-8000-00000000b003',
  r2: '019200bb-0000-7000-8000-00000000b004',
  emp: '019200bb-0000-7000-8000-00000000b005',
  cvr: '30405060',
  name: 'Bravo Bageri ApS',
  loc: 'Bispebjerg',
  reg1: 'BRAVO.001',
  reg2: 'BRAVO.002',
  empId: '8001',
} as const;

const DKK = 'DKK' as CurrencyCode;
const NOW = new Date('2026-06-01T12:00:00.000Z');
const KV = 'ver-1';
const keys = new InMemoryPrivateKeyProvider();

let certA: DevKeyPair | undefined;
let certB: DevKeyPair | undefined;
const keyFor = (which: 'A' | 'B'): DevKeyPair => {
  if (which === 'A') {
    certA ??= generateDevKeyPair({
      subject: [[DN.country, 'DK'], [DN.commonName, 'KEY-A'], [DN.organizationIdentifier, '99887766']],
      serialNumber: 101,
    });
    return certA;
  }
  certB ??= generateDevKeyPair({
    subject: [[DN.country, 'DK'], [DN.commonName, 'KEY-B'], [DN.organizationIdentifier, '99887755']],
    serialNumber: 102,
  });
  return certB;
};

const TAX25 = buildTaxRule({ label: 'Moms 25%', rateBasisPoints: 2500n });
const TAX0 = buildTaxRule({ label: 'Moms 0%', rateBasisPoints: 0n });

/**
 * My OWN composition of the signer. `DevKeySigningDriver` (U-2) does not expose `byId`, so the
 * `FinalisationSigner` U-4b now requires is assembled here from ONE `DbSigningKeyStore` bound to
 * `tx` — the same property the fixture relies on, reproduced independently rather than imported.
 */
function signerFor(clock: () => Date): (tx: Db) => FinalisationSigner {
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

function deps(over: Partial<FinaliseDeps> = {}): FinaliseDeps {
  return {
    allocator: createCounterAllocator(),
    signerFor: signerFor(() => NOW),
    now: () => NOW,
    ...over,
  };
}

let seq = 0x2000;
const nextId = (): EventId =>
  asEventId(`019200bb-0000-7000-8000-0000000${(seq++).toString(16).padStart(5, '0')}`);

type T = typeof A | typeof B;

/** One line, 125,00 incl / 100,00 excl at 25 %, one cash tender. */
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
    ],
    payments: [
      {
        nr: '1',
        paymentType: asPaymentType('101'),
        saftPredefinedBasicId: '12001',
        amountMinor: 12_500n,
        empId: t.empId,
        label: 'Kontant',
      },
    ],
    ...over,
  };
}

async function seedTenant(db: Db, t: T, which: 'A' | 'B'): Promise<void> {
  const k = keyFor(which);
  await db.query('INSERT INTO company (id, cvr, name) VALUES ($1,$2,$3)', [t.company, t.cvr, t.name]);
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1,$2,$3)', [
    t.location,
    t.company,
    t.loc,
  ]);
  let keyOrdinal = 0;
  for (const [id, rid, sn] of [
    [t.r1, t.reg1, `${which}-SN1`],
    [t.r2, t.reg2, `${which}-SN2`],
  ] as const) {
    keyOrdinal += 1;
    await db.query(
      `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, t.company, t.location, rid, sn],
    );
    await db.query(
      `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        `019200bb-0000-7000-8000-00000000${which === 'A' ? 'a' : 'b'}f0${keyOrdinal}`,
        t.company,
        id,
        KV,
        k.certificatePem,
        new Date('2024-01-01T00:00:00Z'),
        null,
      ],
    );
    keys.set(t.company, id, KV, k.privateKeyPem);
  }
  await db.query('INSERT INTO employee (id, company_id, emp_id) VALUES ($1,$2,$3)', [
    t.emp,
    t.company,
    t.empId,
  ]);
}

const open: DbDriver[] = [];
async function fresh(): Promise<DbDriver> {
  const db = await createDb();
  open.push(db);
  await resetPublicSchema(db);
  await migrate(db);
  await seedTenant(db, A, 'A');
  await seedTenant(db, B, 'B');
  return db;
}
afterAll(async () => {
  while (open.length > 0) await open.pop()?.close();
});

/** Everything a caller could see of a thrown error, flattened for leak-scanning. */
function errorSurface(e: unknown): string {
  const err = e as Error & Record<string, unknown>;
  const own: Record<string, unknown> = {};
  for (const k of Object.getOwnPropertyNames(err)) own[k] = (err as never)[k];
  return [err.message ?? '', err.stack ?? '', JSON.stringify(own, (_k, v) =>
    typeof v === 'bigint' ? String(v) : v instanceof Uint8Array ? `<${v.length}B>` : v,
  )].join('\n');
}

const counter = async (db: Db, companyId: string): Promise<bigint | undefined> =>
  (
    await db.query<{ next_value: bigint }>(
      'SELECT next_value FROM consecutive_number_counter WHERE company_id = $1',
      [companyId],
    )
  )[0]?.next_value;

const snapshot = async (db: Db, eventId: string): Promise<string> =>
  JSON.stringify(
    await db.query(
      `SELECT id, company_id, cash_register_id, nr, trans_id, signature, previous_signature,
              signed_message, signing_key_id, chain_segment_id, receipt_digest
         FROM journal_transaction WHERE event_id = $1`,
      [eventId],
    ),
    (_k, v) => (typeof v === 'bigint' ? String(v) : v),
  );

// ============================================================================================
describe(`[VERIFIER-R2 ${LEG}] 1 — the tenant boundary`, () => {
  it('refuses a cross-tenant eventId, leaks nothing, alters nothing, and still replays legitimately', async () => {
    const db = await fresh();
    const d = deps();

    // B records a real sale. A WARM-UP first, so B's `previousSignature` is a real signature and
    // not the literal '0' — a one-character needle would match any text and prove nothing.
    await finaliseSale(db, d, aSale(B, B.r1));
    // B's transId is a DISTINCT uuid from its eventId. The refusal legitimately echoes the
    // eventId the CALLER submitted (that is the caller's own value, not B's secret), so reusing one
    // uuid for both would make every needle match that echo and prove nothing.
    const bSale = aSale(B, B.r1, { transId: asTransId('019200bb-0000-7000-8000-00000000bbb1') });
    const bResult = await finaliseSale(db, d, bSale);
    const bBefore = await snapshot(db, bSale.eventId);
    const bReceipt = (
      await db.query<{ bytes: Uint8Array }>(
        'SELECT bytes FROM rendered_receipt WHERE transaction_id = $1',
        [bResult.transactionId],
      )
    )[0]!.bytes;
    const bReceiptText = Buffer.from(bReceipt).toString('utf8');

    // A submits a sale carrying B's eventId.
    const aCounterBefore = await counter(db, A.company);
    let caught: unknown;
    try {
      await finaliseSale(db, d, aSale(A, A.r1, { eventId: bSale.eventId }));
    } catch (e) {
      caught = e;
    }
    expect(caught, 'cross-tenant submission must be REFUSED').toBeDefined();
    const surface = errorSurface(caught);
    expect((caught as { code?: string }).code ?? (caught as Error).message).toContain(
      'event-id-belongs-to-another-transaction',
    );

    // --- the leak scan: nothing of B's may appear anywhere on the error --------------------
    const forbidden: Array<[string, string]> = [
      ["B's signature", bResult.signature],
      ["B's previousSignature", bResult.previousSignature],
      ["B's signed message", bResult.signedMessage],
      ["B's CVR", B.cvr],
      ["B's company name", B.name],
      ["B's location name", B.loc],
      ["B's register id", B.reg1],
      ["B's transId", String(bResult.transId)],
      ["B's signing key id", bResult.signingKeyId],
      ["B's chain segment id", bResult.chainSegmentId],
      ["B's receipt digest", bResult.receipt!.digest],
      ["A's CVR", A.cvr],
      ["A's company name", A.name],
      ["A's location name", A.loc],
    ];
    for (const [what, needle] of forbidden) {
      expect(needle.length, `${what}: the needle must be long enough to mean something`).toBeGreaterThan(5);
      expect(surface.includes(needle), `${what} must NOT appear on the error`).toBe(false);
    }
    for (const line of bReceiptText.split('\n').map((l) => l.trim()).filter((l) => l.length > 6)) {
      expect(surface.includes(line), `a receipt line must not leak: ${line}`).toBe(false);
    }
    expect((caught as { receipt?: unknown }).receipt).toBeUndefined();
    expect((caught as { payload?: unknown }).payload).toBeUndefined();

    // --- nothing of B's changed, and A wrote nothing and burned nothing --------------------
    expect(await snapshot(db, bSale.eventId), "B's row is untouched").toBe(bBefore);
    expect(await counter(db, A.company), "A's counter unmoved").toBe(aCounterBefore);
    const aRows = await db.query<{ n: bigint }>(
      'SELECT count(*)::bigint AS n FROM journal_transaction WHERE company_id = $1',
      [A.company],
    );
    expect(Number(aRows[0]!.n)).toBe(0);
    expect((await verifyStoredReceipt(db, bResult.transactionId)).status).toBe('intact');

    // --- the SAME company, a DIFFERENT register -------------------------------------------
    const aSale1 = aSale(A, A.r1);
    const a1 = await finaliseSale(db, d, aSale1);
    const aBefore = await snapshot(db, aSale1.eventId);
    const cBefore = await counter(db, A.company);
    let caught2: unknown;
    try {
      await finaliseSale(db, d, aSale(A, A.r2, { eventId: aSale1.eventId }));
    } catch (e) {
      caught2 = e;
    }
    expect(caught2, 'same company, other register, same eventId must be REFUSED').toBeDefined();
    expect(errorSurface(caught2)).not.toContain(a1.signature);
    expect(await snapshot(db, aSale1.eventId)).toBe(aBefore);
    expect(await counter(db, A.company)).toBe(cBefore);

    // --- the LEGITIMATE retry: same company, same register, same eventId -------------------
    const replay = await finaliseSale(db, d, aSale(A, A.r1, { eventId: aSale1.eventId }));
    expect(replay.replayed).toBe(true);
    expect(replay.nr).toBe(a1.nr);
    expect(replay.signature).toBe(a1.signature);
    expect(replay.transactionId).toBe(a1.transactionId);
    expect(await counter(db, A.company), 'a legitimate retry burns no number').toBe(cBefore);
    expect(await snapshot(db, aSale1.eventId)).toBe(aBefore);

    // eslint-disable-next-line no-console
    console.log(
      `[R2-1 ${LEG}] cross-tenant REFUSED, ${forbidden.length} leak probes + ` +
        `${bReceiptText.split('\n').filter((l) => l.trim().length > 6).length} receipt lines clean; ` +
        `cross-register REFUSED; legitimate replay returned nr ${replay.nr} and burned nothing`,
    );
  });
});

// ============================================================================================
describe(`[VERIFIER-R2 ${LEG}] 2 — Σ lines = the signed header`, () => {
  it('refuses each side independently, before allocation', async () => {
    const db = await fresh();
    const d = deps();
    await finaliseSale(db, d, aSale(A, A.r1)); // nr 1

    const cases: Array<[string, Partial<FinaliseSaleInput>, string]> = [
      ['inclusive only', { transAmntInMinor: 12_600n }, 'lines.inclusive'],
      ['exclusive only', { transAmntExMinor: 9_900n }, 'lines.exclusive'],
    ];
    for (const [name, over, field] of cases) {
      const before = await counter(db, A.company);
      const bad = aSale(A, A.r1, {
        ...over,
        payments: [
          {
            nr: '1',
            paymentType: asPaymentType('101'),
            saftPredefinedBasicId: '12001',
            amountMinor: (over.transAmntInMinor ?? 12_500n) as bigint,
            empId: A.empId,
            label: 'Kontant',
          },
        ],
      });
      let e: unknown;
      try {
        await finaliseSale(db, d, bad);
      } catch (err) {
        e = err;
      }
      expect(e, `${name} must be refused`).toBeDefined();
      expect(errorSurface(e)).toContain(field);
      expect(await counter(db, A.company), `${name}: refused BEFORE allocation`).toBe(before);
      const n = await db.query<{ n: bigint }>(
        'SELECT count(*)::bigint AS n FROM journal_transaction WHERE event_id = $1',
        [bad.eventId],
      );
      expect(Number(n[0]!.n)).toBe(0);
      // eslint-disable-next-line no-console
      console.log(`[R2-2 ${LEG}] ${name}: refused on ${field}, counter unmoved`);
    }
    expect((await finaliseSale(db, d, aSale(A, A.r1))).nr).toBe('2');
  });

  it('ACCEPTS the legitimate Danish sales exact equality might have wrongly refused', async () => {
    const db = await fresh();
    const d = deps();
    const accepted: string[] = [];

    // (a) 50 x 9,99 incl at 25 %, derived AT LINE LEVEL (CONTRACT 7.11's worked example)
    await finaliseSale(
      db,
      d,
      aSale(A, A.r1, {
        transAmntInMinor: 49_950n,
        transAmntExMinor: 39_960n,
        lines: [
          {
            nr: '1',
            lineId: 'L1',
            lineType: 'article',
            description: 'Rundstykke',
            lineAmntInMinor: 49_950n,
            lineAmntExMinor: 39_960n,
            qnt: '50.000000',
            artId: 'BUN',
            taxRule: TAX25,
          },
        ],
        payments: [
          {
            nr: '1',
            paymentType: asPaymentType('101'),
            saftPredefinedBasicId: '12001',
            amountMinor: 49_950n,
            empId: A.empId,
            label: 'Kontant',
          },
        ],
      }),
    );
    accepted.push('50 x 9,99 at 25 % derived at line level');

    // (b) MIXED VAT: 25 % coffee + 0 % newspaper (DK zero-rated)
    await finaliseSale(
      db,
      d,
      aSale(A, A.r1, {
        transAmntInMinor: 17_500n,
        transAmntExMinor: 15_000n,
        lines: [
          {
            nr: '1',
            lineId: 'L1',
            lineType: 'article',
            description: 'Kaffe',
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
            description: 'Avis',
            lineAmntInMinor: 5_000n,
            lineAmntExMinor: 5_000n,
            qnt: '1.000000',
            artId: 'NEWS',
            taxRule: TAX0,
          },
        ],
        payments: [
          {
            nr: '1',
            paymentType: asPaymentType('101'),
            saftPredefinedBasicId: '12001',
            amountMinor: 17_500n,
            empId: A.empId,
            label: 'Kontant',
          },
        ],
      }),
    );
    accepted.push('mixed 25 % + 0 % VAT');

    // (c) CASH ROUNDING DOWN as its own tender (CONTRACT §7.8: never an adjustment to a line).
    //     Goods 100,01 -> 100,00 payable in cash; the 0,01 is an `afrunding` tender.
    await finaliseSale(
      db,
      d,
      aSale(A, A.r1, {
        transAmntInMinor: 10_001n,
        transAmntExMinor: 8_001n,
        lines: [
          {
            nr: '1',
            lineId: 'L1',
            lineType: 'article',
            description: 'Kurv',
            lineAmntInMinor: 10_001n,
            lineAmntExMinor: 8_001n,
            qnt: '1.000000',
            artId: 'BASKET',
            taxRule: TAX25,
          },
        ],
        payments: [
          {
            nr: '1',
            paymentType: asPaymentType('101'),
            saftPredefinedBasicId: '12001',
            amountMinor: 10_000n,
            empId: A.empId,
            label: 'Kontant',
          },
          {
            nr: '2',
            paymentType: asPaymentType('199'),
            saftPredefinedBasicId: '12999',
            amountMinor: 1n,
            empId: A.empId,
            label: 'Afrunding',
          },
        ],
      }),
    );
    accepted.push('cash rounding DOWN as its own afrunding tender');

    // (d) an odd-price line whose exclusive amount is not exact: 3 x 3,33 = 9,99 incl at 25 %
    await finaliseSale(
      db,
      d,
      aSale(A, A.r1, {
        transAmntInMinor: 999n,
        transAmntExMinor: 799n,
        lines: [
          {
            nr: '1',
            lineId: 'L1',
            lineType: 'article',
            description: 'Bolsje',
            lineAmntInMinor: 999n,
            lineAmntExMinor: 799n,
            qnt: '3.000000',
            artId: 'SWEET',
            taxRule: TAX25,
          },
        ],
        payments: [
          {
            nr: '1',
            paymentType: asPaymentType('101'),
            saftPredefinedBasicId: '12001',
            amountMinor: 999n,
            empId: A.empId,
            label: 'Kontant',
          },
        ],
      }),
    );
    accepted.push('3 x 3,33 incl at 25 % (inexact exclusive, rounds to 7,99)');

    const nrs = await db.query<{ nr: string }>(
      'SELECT nr FROM journal_transaction WHERE company_id = $1 ORDER BY nr::bigint',
      [A.company],
    );
    expect(nrs.map((x) => x.nr)).toEqual(['1', '2', '3', '4']);
    // eslint-disable-next-line no-console
    console.log(`[R2-2 ${LEG}] ACCEPTED: ${accepted.join(' | ')}`);
  });

  it('PROBE — cash rounding UP, where the customer pays more than the header', async () => {
    const db = await fresh();
    const d = deps();
    // Goods 99,99; DK cash rounds the payable to 100,00. The 0,01 gain is not expressible as a
    // non-negative tender against a 99,99 header. Recorded as a probe, not asserted either way.
    let e: unknown;
    try {
      await finaliseSale(
        db,
        d,
        aSale(A, A.r1, {
          transAmntInMinor: 9_999n,
          transAmntExMinor: 7_999n,
          lines: [
            {
              nr: '1',
              lineId: 'L1',
              lineType: 'article',
              description: 'Kurv',
              lineAmntInMinor: 9_999n,
              lineAmntExMinor: 7_999n,
              qnt: '1.000000',
              artId: 'BASKET',
              taxRule: TAX25,
            },
          ],
          payments: [
            {
              nr: '1',
              paymentType: asPaymentType('101'),
              saftPredefinedBasicId: '12001',
              amountMinor: 10_000n,
              empId: A.empId,
              label: 'Kontant',
            },
          ],
        }),
      );
    } catch (err) {
      e = err;
    }
    // eslint-disable-next-line no-console
    console.log(
      `[R2-2-PROBE ${LEG}] cash-rounded-UP tender (100,00 cash on a 99,99 header): ` +
        (e === undefined
          ? 'ACCEPTED'
          : `REFUSED — ${String((e as Error).message).split('\n')[0]!.slice(0, 120)}`),
    );
    // And the encoding that DOES work: round the payable into the header as a rounding LINE.
    const ok = await finaliseSale(
      db,
      d,
      aSale(A, A.r1, {
        transAmntInMinor: 10_000n,
        transAmntExMinor: 8_000n,
        lines: [
          {
            nr: '1',
            lineId: 'L1',
            lineType: 'article',
            description: 'Kurv',
            lineAmntInMinor: 9_999n,
            lineAmntExMinor: 7_999n,
            qnt: '1.000000',
            artId: 'BASKET',
            taxRule: TAX25,
          },
          {
            nr: '2',
            lineId: 'L2',
            lineType: 'rounding',
            description: 'Afrunding',
            lineAmntInMinor: 1n,
            lineAmntExMinor: 1n,
            qnt: '1.000000',
            artId: 'ROUND',
            taxRule: TAX0,
          },
        ],
        payments: [
          {
            nr: '1',
            paymentType: asPaymentType('101'),
            saftPredefinedBasicId: '12001',
            amountMinor: 10_000n,
            empId: A.empId,
            label: 'Kontant',
          },
        ],
      }),
    );
    expect(ok.nr).toBeDefined();
    // eslint-disable-next-line no-console
    console.log(`[R2-2-PROBE ${LEG}] the same sale as a 0 % rounding LINE: ACCEPTED (nr ${ok.nr})`);
  });
});

// ============================================================================================
describe(`[VERIFIER-R2 ${LEG}] 3 — the recorded key is the key that signed`, () => {
  it('holds under an overlapping window that expires mid-finalisation, on a strictly increasing clock', async () => {
    const results: string[] = [];
    // The clock advances on EVERY read, so `currentKeyId` and `sign` never see the same instant.
    for (const stepMs of [1, 400, 900, 1100, 2000]) {
      const db = await fresh();
      const oldKey = keyFor('A'); // unbounded, valid_from 2024-01-01 (seeded)
      const newKey = keyFor('B'); // a DIFFERENT key pair, bounded, expiring mid-finalisation
      const newId = '019200bb-0000-7000-8000-0000000000e1';
      await db.query(
        `INSERT INTO signing_key (id, company_id, cash_register_id, key_version, certificate_pem, valid_from, valid_to)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          newId,
          A.company,
          A.r1,
          'ver-2',
          newKey.certificatePem,
          new Date('2026-01-01T00:00:00Z'),
          new Date('2026-06-01T12:00:01.000Z'), // expires 1 s into the finalisation
        ],
      );
      keys.set(A.company, A.r1, 'ver-2', newKey.privateKeyPem);
      void oldKey;

      let t = NOW.getTime();
      const tick = (): Date => {
        t += stepMs;
        return new Date(t);
      };
      const d = deps({ signerFor: signerFor(tick) });

      let outcome: string;
      try {
        const r = await finaliseSale(db, d, aSale(A, A.r1));
        // THE INVARIANT: whatever key the row names, its certificate must verify the signature.
        const [row] = await db.query<{ signature: string; signed_message: string; certificate_pem: string; key_version: string }>(
          `SELECT t.signature, t.signed_message, k.certificate_pem, k.key_version
             FROM journal_transaction t JOIN signing_key k ON k.id = t.signing_key_id
            WHERE t.event_id = $1`,
          [r.eventId],
        );
        expect(row, 'the recorded key must exist').toBeDefined();
        expect(
          verifyAgainstCertificate(row!.signed_message, row!.signature, row!.certificate_pem),
          `step ${stepMs}ms: the RECORDED key must verify the signature`,
        ).toBe(true);
        outcome = `accepted, recorded key_version=${row!.key_version} and it verifies`;
      } catch (e) {
        // A CRASH IS NOT A REFUSAL. Only a FinaliseError is a decision the unit made.
        expect(
          e,
          `step ${stepMs}ms: must fail as a FinaliseError, not a crash: ${String((e as Error).message)}`,
        ).toBeInstanceOf(FinaliseError);
        outcome = `refused (${(e as FinaliseError).code}) — ${String((e as Error).message).split('.')[0]!.slice(0, 70)}`;
        // a refusal must leave nothing behind
        const n = await db.query<{ n: bigint }>(
          'SELECT count(*)::bigint AS n FROM journal_transaction WHERE company_id = $1',
          [A.company],
        );
        expect(Number(n[0]!.n)).toBe(0);
      }
      results.push(`step ${String(stepMs).padStart(4)}ms -> ${outcome}`);
    }
    // eslint-disable-next-line no-console
    console.log(`[R2-3 ${LEG}] overlapping-window sweep\n  ` + results.join('\n  '));
  });
});

// ============================================================================================
describe(`[VERIFIER-R2 ${LEG}] 4 — no regression at this head`, () => {
  it('a real sale, asserted from the database (r1 check 1, unchanged)', async () => {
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
      `SELECT id, nr, receipt_digest, receipt_renderer_version, previous_signature
         FROM journal_transaction WHERE event_id = $1`,
      [input.eventId],
    );
    expect(row!.nr).toBe('1');
    expect(row!.previous_signature).toBe('0');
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
    console.log(`[R2-4 ${LEG}] real sale intact: nr 1, prev '0', ${rr!.bytes.length}B receipt, digest agrees`);
  });

  it('nothing is consumed on failure (r1 check 3, unchanged)', async () => {
    const db = await fresh();
    const d = deps();
    const first = await finaliseSale(db, d, aSale(A, A.r1));
    expect(first.nr).toBe('1');

    const bads: Array<[string, FinaliseSaleInput]> = [
      ['invalid-signed-field', aSale(A, A.r1, { empId: '70;01' })],
      ['tender-sum-disagrees', aSale(A, A.r1, { payments: [{ nr: '1', paymentType: asPaymentType('101'), saftPredefinedBasicId: '12001', amountMinor: 12_400n, empId: A.empId, label: 'Kontant' }] })],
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

    // and the injected late-stage aborts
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
    console.log(`[R2-4 ${LEG}] 3 external refusals + 4 injected aborts: no rows, no number burned, next sale nr 2`);
  });
});
