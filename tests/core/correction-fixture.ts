/**
 * Fixtures for U-4d's correction tests. Not a test file — `vitest.config.ts` collects `*.test.ts`.
 *
 * ⚠️ *** EVERY TRANSACTION HERE GOES THROUGH THE PUBLIC API. *** A sale is `finaliseSale`; a
 * correction is `recordCorrection`. Nothing in this file assembles a row, mints an `nr`, signs a
 * message or writes a `'D'` line by hand, and that is the whole point of **D-106**: before U-4d,
 * `amntTp = 'D'` was unreachable except from a coder's own fixture, so "`D` subtracts" rested on the
 * fixture rather than on the product. U-4c's `recordCorrection` in `tests/acceptance/replay.test.ts`
 * is a **replay fixture** and enforces no policy (D-104 #7); this is not that.
 *
 * Builds on `tests/core/finalise-fixture.ts` (U-4b) for the dimension graph, the in-memory keys and
 * the `signerFor(tx)` factory. Both legs, same file; **the Postgres leg is the proof** (D-91).
 */
import { asPaymentType, asTransId, type EventId, type MinorUnits } from '../../src/contract/types';
import type { Db, DbDriver } from '../../src/db/port';
import type { RecordCorrectionInput } from '../../src/core/correction';
import { recordCorrection } from '../../src/core/correction';
import { finaliseSale, type FinalisationResult, type FinaliseSaleInput } from '../../src/core/finalise';
import { buildTaxRule } from '../../src/core/tax';
import { grantFor } from '../support/authority';

import { aSale, deps, DKK, eventId, ID, STANDARD_RATE } from './finalise-fixture';

export { LEG, closeAll, migratedDb, eventId, ID, DKK, STANDARD_RATE, aSale } from './finalise-fixture';

/** 12,5 % — the second Danish-shaped rate, for the rate-change test (AC-3 through a refund). */
export const REDUCED_RATE = buildTaxRule({ label: 'Moms 12,5%', rateBasisPoints: 1250n });

/**
 * A two-line sale, 200,00 kr inclusive, paid by card. Line amounts derived AT LINE LEVEL (§7.11).
 *
 * * line 1 `lineId: 'L-COFFEE'` — 125,00 incl / 100,00 ex at 25 %
 * * line 2 `lineId: 'L-BUN'`    —  75,00 incl /  60,00 ex at 25 %
 */
export function aTwoLineSale(overrides: Partial<FinaliseSaleInput> = {}): FinaliseSaleInput {
  return aSale({
    lines: [
      {
        nr: '1',
        lineId: 'L-COFFEE',
        lineType: 'article',
        description: 'Kaffe, stor',
        lineAmntInMinor: 12_500n as MinorUnits,
        lineAmntExMinor: 10_000n as MinorUnits,
        qnt: '1.000000',
        artId: 'COFFEE',
        taxRule: STANDARD_RATE,
      },
      {
        nr: '2',
        lineId: 'L-BUN',
        lineType: 'article',
        description: 'Kanelsnegl',
        lineAmntInMinor: 7_500n as MinorUnits,
        lineAmntExMinor: 6_000n as MinorUnits,
        qnt: '1.000000',
        artId: 'BUN',
        taxRule: STANDARD_RATE,
      },
    ],
    transAmntInMinor: 20_000n as MinorUnits,
    transAmntExMinor: 16_000n as MinorUnits,
    payments: [
      {
        nr: '1',
        paymentType: asPaymentType('201'),
        amountMinor: 20_000n as MinorUnits,
        empId: '1002',
        label: 'Dankort',
      },
    ],
    ...overrides,
  });
}

/** A cash refund tender for `amount`. Free in kind (§7 R-11) — deliberately NOT the sale's card. */
export function cashRefund(amount: bigint): RecordCorrectionInput['payments'] {
  return [
    {
      nr: '1',
      paymentType: asPaymentType('101'),
      amountMinor: amount as MinorUnits,
      empId: '1002',
      label: 'Kontant retur',
    },
  ];
}

/** A full cancellation of `original`. No lines, no header — both are the original's. */
export function aFullCancellation(
  original: FinalisationResult,
  id: EventId,
  overrides: Partial<RecordCorrectionInput> = {},
): RecordCorrectionInput {
  return {
    eventId: id,
    transId: asTransId(String(id)),
    companyId: ID.company,
    cashRegisterId: ID.register,
    employeeId: ID.employee,
    empId: '1002',
    occurredAt: new Date('2026-06-01T11:00:00.000Z'),
    currency: DKK,
    correctsTransactionId: original.transactionId,
    correctionKind: 'full_cancellation',
    trainingId: false,
    voidTransaction: false,
    payments: cashRefund(BigInt(original.payload.transAmntInMinor)),
    ...overrides,
  };
}

/** A partial refund naming the original lines it reverses by their `lineId`. */
export function aPartialRefund(
  original: FinalisationResult,
  id: EventId,
  lines: readonly { lineId: string; inMinor: bigint; exMinor: bigint; qnt?: string }[],
  overrides: Partial<RecordCorrectionInput> = {},
): RecordCorrectionInput {
  const totalIn = lines.reduce((sum, line) => sum + line.inMinor, 0n);
  const totalEx = lines.reduce((sum, line) => sum + line.exMinor, 0n);
  return {
    eventId: id,
    transId: asTransId(String(id)),
    companyId: ID.company,
    cashRegisterId: ID.register,
    employeeId: ID.employee,
    empId: '1002',
    occurredAt: new Date('2026-06-01T11:30:00.000Z'),
    currency: DKK,
    correctsTransactionId: original.transactionId,
    correctionKind: 'partial_refund',
    trainingId: false,
    voidTransaction: false,
    lines: lines.map((line, index) => ({
      nr: String(index + 1),
      correctsLineId: line.lineId,
      lineAmntInMinor: line.inMinor as MinorUnits,
      lineAmntExMinor: line.exMinor as MinorUnits,
      ...(line.qnt === undefined ? {} : { qnt: line.qnt }),
    })),
    transAmntInMinor: totalIn as MinorUnits,
    transAmntExMinor: totalEx as MinorUnits,
    payments: cashRefund(totalIn),
    ...overrides,
  };
}

/**
 * Sell through the public API. A VOID gets a genuine `sale.void` grant first (U-A4a), minted on
 * `authorityDb` — pass the unwrapped handle when `db` is a statement recorder.
 */
export async function sell(db: Db, input: FinaliseSaleInput, authorityDb: Db = db): Promise<FinalisationResult> {
  const authority =
    input.authority ?? (input.voidTransaction ? await saleVoidGrant(authorityDb, input) : undefined);
  return finaliseSale(db, deps(), authority === undefined ? input : { ...input, authority });
}

/** Correct through the public API, with a genuine grant minted on `authorityDb` unless one is given. */
export async function correct(
  db: DbDriver,
  input: RecordCorrectionInput,
  authorityDb: Db = db,
): Promise<FinalisationResult> {
  const authority = input.authority ?? (await correctionGrant(authorityDb, input));
  return recordCorrection(db, deps(), { ...input, authority });
}

/** A genuine grant for exactly this correction (U-A4a): action, event, bind, company, register, requester. */
export function correctionGrant(db: Db, input: RecordCorrectionInput, now?: Date) {
  return grantFor(db, {
    companyId: input.companyId,
    cashRegisterId: input.cashRegisterId,
    requesterEmployeeId: input.employeeId ?? ID.employee,
    action: `correction.${input.correctionKind}`,
    forEventId: input.eventId,
    bind: { correctsTransactionId: input.correctsTransactionId },
    ...(now === undefined ? {} : { now }),
  });
}

/** A genuine `sale.void` grant for exactly this sale (U-A4a). */
export function saleVoidGrant(db: Db, input: FinaliseSaleInput) {
  return grantFor(db, {
    companyId: input.companyId,
    cashRegisterId: input.cashRegisterId,
    requesterEmployeeId: input.employeeId ?? ID.employee,
    action: 'sale.void',
    forEventId: input.eventId,
    bind: {},
  });
}

export { deps, eventId as correctionEventId };
