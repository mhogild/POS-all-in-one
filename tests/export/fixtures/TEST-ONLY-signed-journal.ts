/**
 * TEST-ONLY — a REAL signed journal for the SAF-T export tests (U-2d, PLAN §U-2d acceptance). Not a test file.
 *
 * Every transaction goes through the public API — `finaliseSale` for a sale, `recordCorrection` for
 * a correction — with 2b's in-memory dev-certificate keys (`tests/core/finalise-fixture.ts`). No row
 * is assembled, signed or numbered by hand here; the only direct INSERTs are the dimension rows 2b's
 * `seed` does not cover (a second location and register, with its signing key).
 *
 * Shape (PLAN §U-2d, verify round 1): 2 registers on 2 locations, ≥ 2 transactions each, one currency
 * (DKK), every line with `artId` and `qnt`, every event on a register. Tenders: cash (`101`), a card
 * (`201`) WITH a terminal reference, and one sale paid with both. Corrections: a partial refund on
 * register A and a full cancellation of the card sale on register B. The second location's name
 * carries æ ø å Æ Ø Å for the UTF-8 assertion; the first is 2b's `Nørrebro` / `Café Nordstjernen`.
 *
 * Payment `saft_predefined_basic_id` (J-4): with `paymentPredefined: true` cash carries `12001` and the
 * card `12002` — TEST DATA, written through the finaliser's own input field, never a production
 * default. With `false` it is NULL on every row, which is what production writes today (O-20).
 * `digital_payment_ref` on the card tenders is TEST DATA too (`TEST-ONLY-REF-…`).
 *
 * `buildHazardJournal` builds one-register journals that exercise v1.0.9's mandatory-if-available rules
 * the writer now reports as gaps or refusals (J-13): a card without a reference, a line without `qnt`,
 * a zero-total sale with no tender, and one terminal reference on two card sales. The finaliser
 * accepts every one of them today.
 *
 * Catalogue-backed variant (item 16 A-U-1, PLAN §6.2.3): `buildSignedJournal` takes an optional
 * `catalogue` hook. It runs on the same DB BEFORE the sales, creates the articles through the
 * catalogue's PUBLIC services (never an INSERT into a catalogue table), and returns the `artId`s the
 * coffee and bun lines carry instead of `COFFEE` / `BUN`. Without the hook every line is byte-identical
 * to what it was, so S-U-A's expectations (CAT ×2 `BUN`/`COFFEE`) do not move.
 *
 * The dev certificate (`devKey()`) is valid 2024-01-01 … 2034-01-01, which covers every `transDate`
 * here (2026-06-01) — D-206(b): otherwise v1.0.9 adds `CERTIFICATE_NOT_VALID_YET`.
 */
import { asPaymentType, type MinorUnits } from '../../../src/contract/types';
import type { FinalisationResult, FinaliseSaleInput } from '../../../src/core/finalise';
import type { DbDriver } from '../../../src/db/port';
import type { SaftExportRequest } from '../../../src/export/types';
import { aFullCancellation, aPartialRefund, correct, sell } from '../../core/correction-fixture';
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

/** The keys the TEST-ONLY master data must cover for these journals. */
export const MASTER_KEYS = {
  locationIds: [ID.location, LOCATION_B.id],
  empIds: ['1002', '9001'],
  artIds: ['BUN', 'COFFEE', 'FREE'],
  lineTypes: ['article'],
  paymentTypes: ['101', '201'],
  vatCodes: ['VAT2500'],
} as const;

export interface SignedJournal {
  readonly db: DbDriver;
  /** a1, b1, a2, b2 — in that order. */
  readonly sales: readonly FinalisationResult[];
  /** Partial refund of a2's bun (register A). */
  readonly correction: FinalisationResult;
  /** Full cancellation of b1, the card sale (register B). */
  readonly cancellation: FinalisationResult;
}

/** The `artId`s the coffee and bun lines carry. */
export interface JournalArtIds {
  readonly coffee: string;
  readonly bun: string;
}
const DEFAULT_ART_IDS: JournalArtIds = { coffee: 'COFFEE', bun: 'BUN' };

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

type Tender = FinaliseSaleInput['payments'][number];

function cash(nr: string, amount: bigint, predefined: boolean, real = false): Tender {
  return {
    nr,
    // `real`: the pointer the till actually writes (`PAYMENT_TYPE.cash`, D-413) instead of the
    // TEST-ONLY stand-in '101' — so the D-413 vocabulary (not `saft_basic`) describes the row.
    paymentType: asPaymentType(real ? 'CASH' : '101'),
    saftPredefinedBasicId: predefined ? '12001' : null,
    amountMinor: amount as MinorUnits,
    empId: '1002',
    label: 'Kontant',
  };
}

function cardTender(nr: string, amount: bigint, predefined: boolean, ref: string | null, real = false): Tender {
  return {
    nr,
    paymentType: asPaymentType(real ? 'CARD_MANUAL' : '201'),
    saftPredefinedBasicId: predefined ? '12002' : null,
    amountMinor: amount as MinorUnits,
    empId: '1002',
    digitalPaymentRef: ref,
    label: 'Dankort',
  };
}

function oneCoffee(
  suffix: string,
  cashRegisterId: string,
  at: string,
  payments: readonly Tender[],
  ids: JournalArtIds = DEFAULT_ART_IDS,
): FinaliseSaleInput {
  return aSale({
    eventId: eventId(suffix),
    cashRegisterId,
    occurredAt: new Date(at),
    lines: [{ nr: '1', lineId: 'L1', ...coffee, artId: ids.coffee }],
    transAmntInMinor: 12_500n as MinorUnits,
    transAmntExMinor: 10_000n as MinorUnits,
    payments,
  });
}

function coffeeAndBun(
  suffix: string,
  cashRegisterId: string,
  at: string,
  payments: readonly Tender[],
  ids: JournalArtIds = DEFAULT_ART_IDS,
): FinaliseSaleInput {
  return aSale({
    eventId: eventId(suffix),
    cashRegisterId,
    occurredAt: new Date(at),
    lines: [
      { nr: '1', lineId: 'L-COFFEE', ...coffee, artId: ids.coffee },
      { nr: '2', lineId: 'L-BUN', ...bun, artId: ids.bun },
    ],
    transAmntInMinor: 20_000n as MinorUnits,
    transAmntExMinor: 16_000n as MinorUnits,
    payments,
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
 * Register A: a1 (cash), a2 (cash + card, two tenders), then a partial refund of a2's bun (cash).
 * Register B: b1 (card with reference), b2 (cash), then a full cancellation of b1 (cash refund).
 * All on 2026-06-01, in DKK, through the public API.
 */
export async function buildSignedJournal(options: {
  readonly paymentPredefined: boolean;
  /** Creates catalogue articles through the public services before the sales; returns the lines' `artId`s. */
  readonly catalogue?: (db: DbDriver) => Promise<JournalArtIds>;
  /** Use the till's REAL payment pointers (CASH / CARD_MANUAL, D-413) instead of the '101'/'201' stand-ins. */
  readonly realTenders?: boolean;
}): Promise<SignedJournal> {
  const p = options.paymentPredefined;
  const real = options.realTenders ?? false;
  const db = await migratedDb();
  await seedLocationB(db);
  const ids = options.catalogue === undefined ? DEFAULT_ART_IDS : await options.catalogue(db);

  const a1 = await sell(db, oneCoffee('a1', ID.register, '2026-06-01T08:00:00.000Z', [cash('1', 12_500n, p, real)], ids));
  const b1 = await sell(
    db,
    oneCoffee('b1', REGISTER_B.id, '2026-06-01T08:30:00.000Z', [cardTender('1', 12_500n, p, 'TEST-ONLY-REF-b1', real)], ids),
  );
  const a2 = await sell(
    db,
    coffeeAndBun(
      'a2',
      ID.register,
      '2026-06-01T09:00:00.000Z',
      [cash('1', 10_000n, p, real), cardTender('2', 10_000n, p, 'TEST-ONLY-REF-a2', real)],
      ids,
    ),
  );
  const b2 = await sell(db, coffeeAndBun('b2', REGISTER_B.id, '2026-06-01T09:30:00.000Z', [cash('1', 20_000n, p, real)], ids));

  const refund = aPartialRefund(a2, eventId('c1'), [{ lineId: 'L-BUN', inMinor: 7_500n, exMinor: 6_000n, qnt: '1.000000' }]);
  const correction = await correct(db, { ...refund, payments: [{ ...cash('1', 7_500n, p, real), label: 'Kontant retur' }] });

  const cancel = aFullCancellation(b1, eventId('c2'), {
    cashRegisterId: REGISTER_B.id,
    occurredAt: new Date('2026-06-01T11:15:00.000Z'),
    payments: [{ ...cash('1', 12_500n, p, real), label: 'Kontant retur' }],
  });
  const cancellation = await correct(db, cancel);

  return { db, sales: [a1, b1, a2, b2], correction, cancellation };
}

export type Hazard =
  | 'card-without-ref' | 'line-without-qnt' | 'zero-total-no-tender' | 'duplicate-card-ref'
  /** P3-1 (AC-16.27, A6): nr 1 sale, nr 2 TRAINING sale, nr 3 sale — a hole once training is filtered out. */
  | 'training-sale-mid';

/** A one-register journal holding one v1.0.9 value-check hazard, through the public API (J-13). */
export async function buildHazardJournal(hazard: Hazard): Promise<DbDriver> {
  const db = await migratedDb();
  const at = '2026-06-01T08:00:00.000Z';
  switch (hazard) {
    case 'card-without-ref':
      await sell(db, oneCoffee('e1', ID.register, at, [cardTender('1', 12_500n, true, null)]));
      break;
    case 'line-without-qnt':
      await sell(
        db,
        aSale({
          eventId: eventId('e2'),
          occurredAt: new Date(at),
          lines: [{ nr: '1', lineId: 'L1', ...coffee, qnt: null }],
          payments: [cash('1', 12_500n, true)],
        }),
      );
      break;
    case 'zero-total-no-tender':
      await sell(
        db,
        aSale({
          eventId: eventId('e3'),
          occurredAt: new Date(at),
          lines: [
            {
              nr: '1',
              lineId: 'L1',
              ...coffee,
              description: 'Gratis smagsprøve',
              artId: 'FREE',
              lineAmntInMinor: 0n as MinorUnits,
              lineAmntExMinor: 0n as MinorUnits,
            },
          ],
          transAmntInMinor: 0n as MinorUnits,
          transAmntExMinor: 0n as MinorUnits,
          payments: [],
        }),
      );
      break;
    case 'duplicate-card-ref':
      await sell(db, oneCoffee('e4', ID.register, at, [cardTender('1', 12_500n, true, 'TEST-ONLY-REF-SAME')]));
      await sell(db, oneCoffee('e5', ID.register, '2026-06-01T08:10:00.000Z', [cardTender('1', 12_500n, true, 'TEST-ONLY-REF-SAME')]));
      break;
    case 'training-sale-mid':
      await sell(db, oneCoffee('e6', ID.register, at, [cash('1', 12_500n, true)]));
      await sell(db, { ...oneCoffee('e7', ID.register, '2026-06-01T08:10:00.000Z', [cash('1', 12_500n, true)]), trainingId: true });
      await sell(db, oneCoffee('e8', ID.register, '2026-06-01T08:20:00.000Z', [cash('1', 12_500n, true)]));
      break;
  }
  return db;
}
