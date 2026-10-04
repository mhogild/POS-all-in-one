/**
 * TEST-ONLY — a REAL signed journal for the SAF-T export tests (U-2d, PLAN §U-2d acceptance). Not a test file.
 *
 * Every transaction goes through the public API — `finaliseSale` for a sale, `recordCorrection` for
 * the correction — with 2b's in-memory dev-certificate keys (`tests/core/finalise-fixture.ts`). No
 * row is assembled, signed or numbered by hand here; the only direct INSERTs are the dimension rows
 * 2b's `seed` does not cover (a second location and register, with its signing key).
 *
 * Shape (PLAN §U-2d): 2 registers on 2 locations, ≥ 2 transactions each, one currency (DKK), every
 * line with `artId` and `qnt`, every event on a register (`finaliseSale` / `recordCorrection` always
 * set `cash_register_id`), plus one partial refund. The second location's name carries æ, ø and å so
 * the UTF-8 assertion has all three to check; the first is 2b's `Nørrebro` / `Café Nordstjernen`.
 *
 * `saft_predefined_basic_id` on the payment rows (J-4): with `paymentPredefined: true` every tender
 * carries `12001` — TEST DATA, written through the finaliser's own input field, never a production
 * default. With `false` it is NULL on every row, which is what production writes today (O-20); the
 * production-gaps test uses that.
 *
 * The dev certificate (`devKey()`) is valid 2024-01-01 … 2034-01-01, which covers every `transDate`
 * here (2026-06-01) — D-206(b): otherwise v1.0.9 adds `CERTIFICATE_NOT_VALID_YET`.
 */
import { asPaymentType, type MinorUnits } from '../../../src/contract/types';
import type { FinalisationResult, FinaliseSaleInput } from '../../../src/core/finalise';
import type { DbDriver } from '../../../src/db/port';
import type { SaftExportRequest } from '../../../src/export/types';
import { aPartialRefund, correct, sell } from '../../core/correction-fixture';
import { aSale, devKey, eventId, ID, installSigningKey, KEY_VERSION, migratedDb, STANDARD_RATE } from '../../core/finalise-fixture';

export const LOCATION_B = {
  id: '018f7b00-0004-7000-8000-0000000000b2',
  name: 'Ærø Fællesbageri, Gårdbutik Århus Ø',
} as const;
export const REGISTER_B = {
  id: '018f7b00-0004-7000-8000-0000000000b3',
  registerId: '123.45678-B',
  signingKeyId: '018f7b00-0004-7000-8000-0000000000b5',
} as const;

/** The export window and the injected clock for the header and file name. */
export const REQUEST: SaftExportRequest = {
  companyId: ID.company,
  fromDate: '2026-06-01',
  toDate: '2026-06-30',
  createdAt: new Date('2026-07-01T10:00:00.000Z'),
};

/** The keys the TEST-ONLY master data must cover for this journal. */
export const MASTER_KEYS = {
  locationIds: [ID.location, LOCATION_B.id],
  empIds: ['1002'],
  artIds: ['BUN', 'COFFEE'],
  lineTypes: ['article'],
  paymentTypes: ['101'],
  vatCodes: ['VAT2500'],
} as const;

export interface SignedJournal {
  readonly db: DbDriver;
  readonly sales: readonly FinalisationResult[];
  readonly correction: FinalisationResult;
}

const coffee = {
  lineType: 'article',
  description: 'Kaffe, stor',
  lineAmntInMinor: 12_500n as MinorUnits,
  lineAmntExMinor: 10_000n as MinorUnits,
  qnt: '1.000000',
  artId: 'COFFEE',
  taxRule: STANDARD_RATE,
};
const bun = {
  lineType: 'article',
  description: 'Kanelsnegl',
  lineAmntInMinor: 7_500n as MinorUnits,
  lineAmntExMinor: 6_000n as MinorUnits,
  qnt: '1.000000',
  artId: 'BUN',
  taxRule: STANDARD_RATE,
};

function cash(amount: bigint, paymentPredefined: boolean): FinaliseSaleInput['payments'] {
  return [
    {
      nr: '1',
      paymentType: asPaymentType('101'),
      saftPredefinedBasicId: paymentPredefined ? '12001' : null,
      amountMinor: amount as MinorUnits,
      empId: '1002',
      label: 'Kontant',
    },
  ];
}

function oneCoffee(suffix: string, cashRegisterId: string, at: string, paymentPredefined: boolean): FinaliseSaleInput {
  return aSale({
    eventId: eventId(suffix),
    cashRegisterId,
    occurredAt: new Date(at),
    lines: [{ nr: '1', lineId: 'L1', ...coffee }],
    transAmntInMinor: 12_500n as MinorUnits,
    transAmntExMinor: 10_000n as MinorUnits,
    payments: cash(12_500n, paymentPredefined),
  });
}

function coffeeAndBun(suffix: string, cashRegisterId: string, at: string, paymentPredefined: boolean): FinaliseSaleInput {
  return aSale({
    eventId: eventId(suffix),
    cashRegisterId,
    occurredAt: new Date(at),
    lines: [
      { nr: '1', lineId: 'L-COFFEE', ...coffee },
      { nr: '2', lineId: 'L-BUN', ...bun },
    ],
    transAmntInMinor: 20_000n as MinorUnits,
    transAmntExMinor: 16_000n as MinorUnits,
    payments: cash(20_000n, paymentPredefined),
  });
}

/** Adds the second location and register (with its own dev-certificate key) that 2b's `seed` lacks. */
async function seedLocationB(db: DbDriver): Promise<void> {
  await db.query('INSERT INTO location (id, company_id, name) VALUES ($1, $2, $3)', [LOCATION_B.id, ID.company, LOCATION_B.name]);
  await db.query(
    `INSERT INTO cash_register (id, company_id, location_id, register_id, system_serial_number)
     VALUES ($1, $2, $3, $4, $5)`,
    [REGISTER_B.id, ID.company, LOCATION_B.id, REGISTER_B.registerId, 'SN-00B2'],
  );
  await installSigningKey(db, {
    id: REGISTER_B.signingKeyId,
    cashRegisterId: REGISTER_B.id,
    keyVersion: KEY_VERSION,
    key: devKey(),
    validFrom: '2024-01-01T00:00:00Z',
  });
}

/**
 * Register A: two sales and a partial refund of the second sale's bun.
 * Register B: two sales. All on 2026-06-01, in DKK, through the public API.
 */
export async function buildSignedJournal(options: { readonly paymentPredefined: boolean }): Promise<SignedJournal> {
  const p = options.paymentPredefined;
  const db = await migratedDb();
  await seedLocationB(db);

  const a1 = await sell(db, oneCoffee('a1', ID.register, '2026-06-01T08:00:00.000Z', p));
  const b1 = await sell(db, oneCoffee('b1', REGISTER_B.id, '2026-06-01T08:30:00.000Z', p));
  const a2 = await sell(db, coffeeAndBun('a2', ID.register, '2026-06-01T09:00:00.000Z', p));
  const b2 = await sell(db, coffeeAndBun('b2', REGISTER_B.id, '2026-06-01T09:30:00.000Z', p));

  const refund = aPartialRefund(a2, eventId('c1'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n, qnt: '1.000000' }]);
  const correction = await correct(db, {
    ...refund,
    payments: [{ ...cash(7_500n, p)[0]!, label: 'Kontant retur' }],
  });

  return { db, sales: [a1, b1, a2, b2], correction };
}
