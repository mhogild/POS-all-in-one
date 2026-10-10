/**
 * Payload v1 → `ReceiptSource` — item 2b, sub-unit **U-4b**. `U4-BRIEF.md` §1.2, §7 **R-3**,
 * obligation **O-32**.
 *
 * ===========================================================================
 *  ONE MAPPING, USED BY ALL THREE CALLERS
 * ===========================================================================
 *
 * Finalisation (step 4), replay (U-4c) and AC-3 re-derivation all need to turn a
 * `sale.finalised` / `correction.recorded` payload into the value object `src/receipt/render.ts`
 * renders. Written three times it would be wrong three ways — V-7 finding **F-3** (the `null`
 * optional that printed a training banner on a valid sale) came from exactly that duplication. So
 * it is written once, here.
 *
 * ---------------------------------------------------------------------------
 *  THE PAYLOAD, NEVER A JOIN (O-32)
 * ---------------------------------------------------------------------------
 *
 * `seller.name`, `seller.locationName` and `register.registerId` come from
 * `payload.receiptContext` — the snapshot taken inside the finalisation transaction — and NOT from
 * `company` / `location` / `cash_register`, which are mutable. A café that renames its shop in year
 * three must not change the bytes of a receipt issued in year one, and re-deriving from a join is
 * precisely how that happens. `company-rename-does-not-change-rederived-receipt` proves it by
 * execution.
 *
 * ---------------------------------------------------------------------------
 *  WHAT THIS FUNCTION DOES NOT DO
 * ---------------------------------------------------------------------------
 *
 *  * **It does not validate.** `src/core/events.ts` did that, and `render`'s own sanitisation
 *    boundary does it again on the way in. A third opinion here would be a third place to drift.
 *  * **It does not touch the database.** `ReceiptSource` deliberately carries no `id`, no `eventId`
 *    and no handle (`render.ts:209-214`), and this function keeps it that way.
 *  * **It does not resolve `correctsTransactionNr`.** That is a display value the payload already
 *    carries, resolved once at finalisation by whoever wrote the correction (U-4d).
 */
import type { ConsecutiveNumber, CurrencyCode, TransId } from '../contract/types';
import type { ReceiptLine, ReceiptPayment, ReceiptSource } from '../receipt/render';
import type { FinalisedLineV1, FinalisedPaymentV1, TransactionPayloadCore } from './events';
import { minorUnitsFromText } from './money';

/**
 * Assigns `key` only when `value` is present.
 *
 * ⚠️ Not decoration. `render`'s boundary maps `null` and `''` to `undefined`, but its VAT grouping
 * key is built from the whole tax rule and its payment sort key from the whole tender, so an
 * explicitly-`undefined` key that survives into an object is a way for two renders of the same data
 * to disagree. Payload v1 spells absence as an absent key; this keeps that spelling.
 */
function put(target: Record<string, unknown>, key: string, value: string | undefined): void {
  if (value !== undefined) target[key] = value;
}

function receiptLine(line: FinalisedLineV1, index: number): ReceiptLine {
  const at = `payload.lines[${String(index)}]`;
  const out: Record<string, unknown> = {
    nr: line.nr,
    lineId: line.lineId,
    lineType: line.lineType,
    amntTp: line.amntTp,
    lineAmntInMinor: minorUnitsFromText(line.lineAmntInMinor, `${at}.lineAmntInMinor`),
    lineAmntExMinor: minorUnitsFromText(line.lineAmntExMinor, `${at}.lineAmntExMinor`),
    // OPAQUE to the renderer (AC-3): it reads `label` for display and carries the rest into the
    // VAT grouping key. Nothing here consults a rate table, and that is the whole mechanism.
    taxRule: line.taxRule,
  };
  put(out, 'description', line.description);
  put(out, 'qnt', line.qnt);
  put(out, 'artId', line.artId);
  // ⚠️ Payload v2's `artGroupId` and `ppu` (U-K6) are DELIBERATELY NOT PASSED. They are SAF-T export
  // fields, not receipt content, so a v1 and a v2 payload for the same sale render the same bytes and
  // `RENDERER_VERSION` does not move. `tests/core/payload-v2.test.ts` pins that.
  return out as unknown as ReceiptLine;
}

function receiptPayment(payment: FinalisedPaymentV1, index: number): ReceiptPayment {
  const at = `payload.payments[${String(index)}]`;
  const out: Record<string, unknown> = {
    nr: payment.nr,
    paymentType: payment.paymentType,
    amountMinor: minorUnitsFromText(payment.amountMinor, `${at}.amountMinor`),
    empId: payment.empId,
  };
  put(out, 'curCode', payment.curCode);
  put(out, 'exchRt', payment.exchRt);
  put(out, 'digitalPaymentRef', payment.digitalPaymentRef);
  put(out, 'label', payment.label);
  return out as unknown as ReceiptPayment;
}

/**
 * Builds the renderer's value object from a payload.
 *
 * Takes the **core** payload so that finalisation can call it at step 4, before the digest the full
 * payload carries exists. A full `TransactionPayload` (either version) is structurally assignable, so
 * replay and re-derivation pass their complete payload unchanged.
 */
export function receiptSourceFromPayload(payload: TransactionPayloadCore): ReceiptSource {
  const seller: Record<string, unknown> = {
    cvr: payload.receiptContext.cvr,
    name: payload.receiptContext.sellerName,
  };
  put(seller, 'locationName', payload.receiptContext.locationName);

  const out: Record<string, unknown> = {
    seller,
    register: { registerId: payload.receiptContext.registerId },
    nr: payload.nr as ConsecutiveNumber,
    transId: payload.transId as TransId,
    transType: payload.transType,
    transDate: payload.transDate,
    transTime: payload.transTime,
    empId: payload.empId,
    currency: payload.currency as CurrencyCode,
    amntTp: payload.amntTp,
    transAmntInMinor: minorUnitsFromText(payload.transAmntInMinor, 'payload.transAmntInMinor'),
    transAmntExMinor: minorUnitsFromText(payload.transAmntExMinor, 'payload.transAmntExMinor'),
    voidTransaction: payload.voidTransaction,
    trainingId: payload.trainingId,
    lines: payload.lines.map(receiptLine),
    payments: payload.payments.map(receiptPayment),
    signature: payload.signature,
    previousSignature: payload.previousSignature,
  };
  if (payload.correctionKind !== undefined) out['correctionKind'] = payload.correctionKind;
  put(out, 'correctsTransactionNr', payload.correctsTransactionNr);
  return out as unknown as ReceiptSource;
}
