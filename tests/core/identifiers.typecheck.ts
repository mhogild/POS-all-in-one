/**
 * **O-16** — the three identifiers are never interchangeable, proved at the COMPILER.
 *
 * ===========================================================================
 *  THIS FILE IS NOT RUN BY VITEST. IT IS RUN BY THE COMPILER.
 * ===========================================================================
 *
 * `vitest.config.ts` collects `tests/**\/*.test.ts` only, so nothing here executes.
 * `tsconfig.json` includes `tests/**\/*.ts`, so `npm run typecheck` — **the command and the scope
 * CI actually runs** — checks every line of it.
 *
 * Each `@ts-expect-error` asserts that the line under it DOES NOT COMPILE. If a brand were ever
 * dropped, or a parameter widened to `string`, the error would disappear, the directive would
 * become unused, and TypeScript reports an unused `@ts-expect-error` as an error of its own — so
 * the typecheck fails either way round.
 *
 * *** MUTATION TEST (D-51): delete any one `@ts-expect-error` below and `npm run typecheck` must
 *     fail with "Unused '@ts-expect-error' directive". ***
 *
 * ---------------------------------------------------------------------------
 *  WHY THIS IS THE ONE TYPE-LEVEL TEST U-4b OWES
 * ---------------------------------------------------------------------------
 *
 * `RESEARCH.md` §1 names collapsing `event_id` / `trans_id` / `nr` as **the single most likely
 * coder error in the whole item**, and D-11 brands all three for exactly that reason. U-4b is the
 * unit that would make it: `finaliseSale` takes an `EventId` and a `TransId` in adjacent fields,
 * uses the event id as the transaction id, and receives a `ConsecutiveNumber` from the allocator —
 * three 36-character strings that are all uuid-shaped or digit-shaped at runtime and would
 * interchange silently.
 *
 * A collapsed `nr` fails AC-2 the moment two registers interleave. A collapsed `transId` breaks
 * `UNIQUE (company_id, trans_id)` or, worse, does not. Neither is visible in a test fixture that
 * happens to use the same uuid for both, which is precisely what this repository's fixtures do.
 */
import type {
  ConsecutiveNumber,
  EventId,
  TransId,
} from '../../src/contract/types';
import type {
  FinalisedLineV1,
  FinalisedPaymentV1,
  TransactionPayloadV1,
} from '../../src/core/events';
import type { FinaliseSaleInput } from '../../src/core/finalise';

declare const eventId: EventId;
declare const transId: TransId;
declare const nr: ConsecutiveNumber;
declare const plain: string;

// ---------------------------------------------------------------------------
// 1. The three brands do not assign to one another, in ANY direction.
//    Six cross-assignments, six directives.
// ---------------------------------------------------------------------------

// @ts-expect-error an EventId is not a TransId
const a: TransId = eventId;
void a;

// @ts-expect-error a TransId is not an EventId
const b: EventId = transId;
void b;

// @ts-expect-error an EventId is not a ConsecutiveNumber
const c: ConsecutiveNumber = eventId;
void c;

// @ts-expect-error a ConsecutiveNumber is not an EventId
const d: EventId = nr;
void d;

// @ts-expect-error a TransId is not a ConsecutiveNumber
const e: ConsecutiveNumber = transId;
void e;

// @ts-expect-error a ConsecutiveNumber is not a TransId
const f: TransId = nr;
void f;

// ---------------------------------------------------------------------------
// 2. A bare string is none of them. The brand is only worth having if the ONE place a plain
//    string becomes an identifier is `asEventId` / `asTransId` / `asConsecutiveNumber`.
// ---------------------------------------------------------------------------

// @ts-expect-error a plain string is not an EventId
const g: EventId = plain;
void g;

// @ts-expect-error a plain string is not a TransId
const h: TransId = plain;
void h;

// @ts-expect-error a plain string is not a ConsecutiveNumber
const i: ConsecutiveNumber = plain;
void i;

// ---------------------------------------------------------------------------
// 3. `finaliseSale`'s own input. These two fields sit next to each other, hold uuid-shaped values,
//    and in every fixture in this repository they hold the SAME uuid — so a swap is invisible to a
//    runtime test and has to be caught here.
// ---------------------------------------------------------------------------

declare const sale: FinaliseSaleInput;

// @ts-expect-error FinaliseSaleInput.eventId is an EventId, and a TransId is not one
const swappedEventId: FinaliseSaleInput = { ...sale, eventId: transId };
void swappedEventId;

// @ts-expect-error FinaliseSaleInput.transId is a TransId, and an EventId is not one
const swappedTransId: FinaliseSaleInput = { ...sale, transId: eventId };
void swappedTransId;

// @ts-expect-error neither takes a bare string; `asEventId` is the one door in
const rawEventId: FinaliseSaleInput = { ...sale, eventId: plain };
void rawEventId;

// @ts-expect-error nor does `transId`
const rawTransId: FinaliseSaleInput = { ...sale, transId: plain };
void rawTransId;

// ---------------------------------------------------------------------------
// 4. The result, and the payload. `nr` comes back BRANDED so a caller cannot feed it somewhere a
//    transaction identity belongs, and the payload's amounts stay TEXT (§7 R-3, O-19's payload
//    half, which `money.typecheck.ts` routes here).
// ---------------------------------------------------------------------------

declare const payload: TransactionPayloadV1;
declare const line: FinalisedLineV1;
declare const tender: FinalisedPaymentV1;

// @ts-expect-error payload amounts are base-10 integer TEXT — `bigint` would make JSON.stringify throw
const payloadAmountAsBigint: TransactionPayloadV1 = { ...payload, transAmntInMinor: 12_500n };
void payloadAmountAsBigint;

// @ts-expect-error …and a `number` is a float in the middle of a money path (C7, CONTRACT §3.2)
const payloadAmountAsNumber: TransactionPayloadV1 = { ...payload, transAmntExMinor: 10_000 };
void payloadAmountAsNumber;

// @ts-expect-error a line amount is text too
const lineAmountAsNumber: FinalisedLineV1 = { ...line, lineAmntInMinor: 12_500 };
void lineAmountAsNumber;

// @ts-expect-error and so is a tender amount
const tenderAmountAsBigint: FinalisedPaymentV1 = { ...tender, amountMinor: 12_500n };
void tenderAmountAsBigint;

// @ts-expect-error `qnt` is SAF-T Amount6decimals as a STRING, never a number
const quantityAsNumber: FinalisedLineV1 = { ...line, qnt: 1.5 };
void quantityAsNumber;

// The payload's identifier fields are plain `string`, deliberately — a jsonb column round-trips
// text, and re-branding on the way out is `src/core/receipt-source.ts`'s single, visible job. So
// this DOES compile, and it is stated rather than left to look like an oversight:
const payloadIdsAreText: string = payload.nr;
void payloadIdsAreText;

// …but a branded value never leaks back in as a bare string where the contract wants a brand.
// @ts-expect-error `payload.nr` is a string, and ConsecutiveNumber is not assignable from one
const rebrandedWithoutTheDoor: ConsecutiveNumber = payload.nr;
void rebrandedWithoutTheDoor;
