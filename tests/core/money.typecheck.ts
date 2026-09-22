/**
 * **O-19, the type-level half** — PLAN §6 U-4 Verify: *"no float appears in any money path
 * (a type-level test)."*
 *
 * ===========================================================================
 *  THIS FILE IS NOT RUN BY VITEST. IT IS RUN BY THE COMPILER.
 * ===========================================================================
 *
 * `vitest.config.ts` collects `tests/**\/*.test.ts` only, so nothing here executes. `tsconfig.json`
 * includes `tests/**\/*.ts`, so `npm run typecheck` — the command and the scope CI actually runs —
 * checks every line of it.
 *
 * Each `@ts-expect-error` below asserts that the line under it DOES NOT COMPILE. If a money
 * parameter or a money-bearing contract field ever widened to accept a `number`, the error would
 * disappear, the directive would become unused, and TypeScript reports an unused
 * `@ts-expect-error` as an error of its own — so the typecheck fails either way round.
 *
 * *** MUTATION TEST (D-51): delete any one `@ts-expect-error` line below and
 *     `npm run typecheck` must fail with "Unused '@ts-expect-error' directive". ***
 *
 * What is covered: every exported function of `src/core/money.ts` that takes an amount, plus every
 * money-bearing field of the contract and of the journal inputs that exist today. The
 * `sale.finalised` **payload v1** fields are U-4b's (`src/core/events.ts`, which does not exist on
 * this branch); U-4b extends this file when it lands them, and the brief routes O-19's payload half
 * there with the rest of §7 R-3.
 */
import type {
  CanonicalTransactionFields,
  ConsecutiveNumber,
  CurrencyCode,
  MinorUnits,
  TransId,
} from '../../src/contract/types';
import type {
  JournalTransactionInput,
  TransactionLineInput,
  TransactionPaymentInput,
} from '../../src/journal/repository';
import type { ReceiptSource } from '../../src/receipt/render';
import {
  assertMinorUnits,
  assertTendersBalanceHeader,
  minorUnitsToText,
  sumMinorUnits,
  vatOfAmountPair,
} from '../../src/core/money';
import { buildTaxRule, deriveCtLineVat, type TaxedLine } from '../../src/core/tax';

// ---------------------------------------------------------------------------
// 1. The money type itself. `MinorUnits` is `bigint`; `number` is not assignable to it, and
//    TypeScript does not implicitly convert between the two in either direction.
// ---------------------------------------------------------------------------

// @ts-expect-error a number is not MinorUnits — this is the whole property, stated once
const notMoney: MinorUnits = 5000;
void notMoney;

// @ts-expect-error nor is a float, obviously, and nor is a numeric string
const notMoneyEither: MinorUnits = '5000';
void notMoneyEither;

// ---------------------------------------------------------------------------
// 2. Every exported money function of `src/core/money.ts`.
//    Note the SECOND argument in each call: these are `unknown`-typed validators by design, so the
//    compile error has to come from a typed position. `assertMinorUnits` and `minorUnitsFromText`
//    take `unknown` on purpose — they exist to police values the compiler has already lost sight
//    of — so their runtime refusal is asserted in `money.test.ts` instead, and what is asserted
//    here is that their RESULT cannot be used as a number.
// ---------------------------------------------------------------------------

// @ts-expect-error the validated result is a bigint and cannot be assigned to a number
const asNumber: number = assertMinorUnits(5000n, 'amount');
void asNumber;

// @ts-expect-error bigint and number cannot be mixed in arithmetic, so no float can creep into a sum
const mixed = assertMinorUnits(5000n, 'amount') + 1;
void mixed;

// @ts-expect-error minorUnitsToText returns text, never a number
const textAsNumber: number = minorUnitsToText(5000n, 'amount');
void textAsNumber;

// @ts-expect-error sumMinorUnits returns MinorUnits, not number
const sumAsNumber: number = sumMinorUnits([1n], 'payments');
void sumAsNumber;

// @ts-expect-error vatOfAmountPair returns MinorUnits, not number
const vatAsNumber: number = vatOfAmountPair(5000n, 4000n, 'line');
void vatAsNumber;

// @ts-expect-error assertTendersBalanceHeader returns MinorUnits, not number
const balanceAsNumber: number = assertTendersBalanceHeader([5000n], 5000n);
void balanceAsNumber;

// ---------------------------------------------------------------------------
// 3. Every money-bearing field of the frozen contract and of the journal write inputs.
//    These are the shapes U-4b fills in at finalisation, and each one is a place a `number` would
//    otherwise reach a five-year statutory record.
// ---------------------------------------------------------------------------

declare const nr: ConsecutiveNumber;
declare const transId: TransId;
declare const currency: CurrencyCode;

const canonical: CanonicalTransactionFields = {
  previousSignature: '0',
  nr,
  transId,
  transType: 'SALE',
  transDate: '2026-09-18',
  transTime: '12:00:00',
  empId: '1002',
  // @ts-expect-error CanonicalTransactionFields.transAmntIn is MinorUnits
  transAmntIn: 5000,
  transAmntEx: 4000n,
  registerId: '123.45678-A',
  companyIdent: '12345678',
};
void canonical;

const canonicalEx: CanonicalTransactionFields = {
  previousSignature: '0',
  nr,
  transId,
  transType: 'SALE',
  transDate: '2026-09-18',
  transTime: '12:00:00',
  empId: '1002',
  transAmntIn: 5000n,
  // @ts-expect-error CanonicalTransactionFields.transAmntEx is MinorUnits
  transAmntEx: 4000,
  registerId: '123.45678-A',
  companyIdent: '12345678',
};
void canonicalEx;

declare const transaction: JournalTransactionInput;

// @ts-expect-error journal_transaction.trans_amnt_in_minor is MinorUnits
const txIn: JournalTransactionInput = { ...transaction, transAmntInMinor: 5000 };
void txIn;

// @ts-expect-error journal_transaction.trans_amnt_ex_minor is MinorUnits
const txEx: JournalTransactionInput = { ...transaction, transAmntExMinor: 4000 };
void txEx;

declare const line: TransactionLineInput;

// @ts-expect-error transaction_line.line_amnt_in_minor is MinorUnits
const lineIn: TransactionLineInput = { ...line, lineAmntInMinor: 5000 };
void lineIn;

// @ts-expect-error transaction_line.line_amnt_ex_minor is MinorUnits
const lineEx: TransactionLineInput = { ...line, lineAmntExMinor: 4000 };
void lineEx;

declare const payment: TransactionPaymentInput;

// @ts-expect-error transaction_payment.amount_minor is MinorUnits
const tender: TransactionPaymentInput = { ...payment, amountMinor: 5000 };
void tender;

declare const receipt: ReceiptSource;

// @ts-expect-error ReceiptSource.transAmntInMinor is MinorUnits — the receipt is a money path too
const receiptIn: ReceiptSource = { ...receipt, transAmntInMinor: 5000 };
void receiptIn;

// @ts-expect-error ReceiptSource.transAmntExMinor is MinorUnits
const receiptEx: ReceiptSource = { ...receipt, transAmntExMinor: 4000 };
void receiptEx;

// `qnt` is SAF-T Amount6decimals, read out of `numeric(24,6)`. It is a STRING in both drivers
// (`PG_TYPE.NUMERIC`) and must never become a float either.
// @ts-expect-error transaction_line.qnt is a string, never a number
const quantity: TransactionLineInput = { ...line, qnt: 1.5 };
void quantity;

// ---------------------------------------------------------------------------
// 4. The tax rule. The rate is in the middle of the money path, so it gets the same treatment.
// ---------------------------------------------------------------------------

// @ts-expect-error buildTaxRule takes basis points as a bigint, never a number
const rateAsNumber = buildTaxRule({ label: 'Moms 25%', rateBasisPoints: 2500 });
void rateAsNumber;

const taxedLine: TaxedLine = {
  // @ts-expect-error TaxedLine amounts are MinorUnits
  lineAmntInMinor: 5000,
  lineAmntExMinor: 4000n,
  amntTp: 'C',
  taxRule: {},
};
void taxedLine;

declare const goodLine: TaxedLine;

// @ts-expect-error every derived ctLine/vat value is a string; none of them is a number
const vatAmountAsNumber: number = deriveCtLineVat(goodLine).vatAmnt;
void vatAmountAsNumber;
