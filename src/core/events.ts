/**
 * The `sale.finalised` / `correction.recorded` **payload, version 1** — item 2b, sub-unit **U-4b**.
 * `U4-BRIEF.md` §7 **R-3**, obligations **O-20** and **O-32**.
 *
 * ===========================================================================
 *  WHY THE PAYLOAD IS LOAD-BEARING AND NOT A CONVENIENCE BLOB
 * ===========================================================================
 *
 * `journal_event.payload` is `jsonb`, and D-44 refused to pin its shape in prose. This file is that
 * shape pinned by a TYPE and a RUNTIME VALIDATOR, and `docs/CONTRACT.md` §7.7 publishes it to
 * callers. Three separate obligations rest on it:
 *
 *  * **§7 R-3 / O-32 — a historical receipt must re-derive from IMMUTABLE data.** The seller name,
 *    the location name and `registerID` live on `company`, `location` and `cash_register`, which
 *    are mutable dimension rows: a café renames its Nørrebro shop and a receipt re-derived from a
 *    join silently changes its bytes and its digest. So the payload carries a **snapshot** of that
 *    context, taken inside the finalisation transaction, and `src/core/receipt-source.ts` rebuilds
 *    the receipt from the snapshot and never from a join.
 *  * **AC-2 — replay.** The payload is what `src/core/replay.ts` (U-4c) reads. The journal COLUMNS
 *    stay the SAF-T source; a test asserts the two agree rather than trusting that they do.
 *  * **§7 R-5 — renderer drift.** `receiptDigest` and `receiptRendererVersion` travel WITH the
 *    payload, so a replay can refuse to re-render under a renderer that would produce other bytes.
 *
 * ---------------------------------------------------------------------------
 *  AMOUNTS ARE BASE-10 INTEGER **STRINGS**, AND THAT IS NOT A STYLE CHOICE
 * ---------------------------------------------------------------------------
 *
 * `JSON.stringify` THROWS on a `bigint`, and a JSON `number` is an IEEE-754 double — the one thing
 * CONTRACT §3.2 / C7 forbids at every layer. Base-10 integer text is exact, JSON-plain, and
 * round-trips through `jsonb` unchanged. `src/core/money.ts` owns both directions
 * (`minorUnitsToText` / `minorUnitsFromText`), so there is no second parser here.
 *
 * ---------------------------------------------------------------------------
 *  VERSION 1 IS CLOSED. A RICHER PAYLOAD IS VERSION 2, NEVER AN EDIT
 * ---------------------------------------------------------------------------
 *
 * The rows carrying version 1 are append-only and must keep meaning what they meant in year five.
 * {@link assertTransactionPayloadV1} therefore REFUSES an unknown key rather than carrying it: a
 * key this module cannot account for is a key it cannot promise to reproduce. That is the same rule
 * `assertTaxRuleV1` is under, for the same reason.
 *
 * ⚠️ **NFC.** Every text field here is already NFC by the time it is built: **D-85** normalises
 * caller text at finalisation ingress (I-1), before numbering and before signing. This module does
 * not normalise and must not — normalising in two places is how the two places drift.
 */
import type { AmountType, CorrectionKind } from '../contract/types';
import { describeValue } from './money';
import { assertTaxRuleV1, type TaxRuleV1 } from './tax';

/**
 * The version WRITTEN today, carried INSIDE the payload, and the value written to
 * `journal_event.schema_version`.
 *
 * The two are deliberately the same number: a reader holding only the row can tell which validator
 * to run without parsing the `jsonb` first.
 *
 * **Version 2** (item 4, U-K6, contract 1.19.0; D-161, D-414) is version 1 plus two OPTIONAL keys per
 * line, `artGroupId` and `ppu`. Nothing else differs. Version 1 is still READ: every event written
 * before it validates and replays unchanged ({@link assertTransactionPayload}), and a version-1
 * payload carrying either new key is refused, because version 1 is closed.
 */
export const TRANSACTION_PAYLOAD_SCHEMA_VERSION = 2;

/** Every payload version this module reads. Version 1 is closed to writers, never unreadable. */
export const TRANSACTION_PAYLOAD_SCHEMA_VERSIONS = [1, 2] as const;

export type TransactionPayloadSchemaVersion = (typeof TRANSACTION_PAYLOAD_SCHEMA_VERSIONS)[number];

/** A refusal of a payload. Thrown at ingress (before a number is drawn) and again on read-back. */
export class PayloadError extends Error {
  constructor(
    readonly field: string,
    readonly detail: string,
  ) {
    super(`${field} ${detail}`);
    this.name = 'PayloadError';
  }
}

/**
 * Length bounds, mirroring the columns the payload's values are also written to.
 *
 * Mirrored, never tightened: a value the payload refuses but the schema accepts would make a lawful
 * sale unfinalisable, and a value the payload accepts but the schema refuses would fail AFTER the
 * receipt had been rendered. `sellerName` and `locationName` have no column bound at all
 * (`company.name` / `location.name` are unbounded `text`), and take the receipt's own 200 — the
 * same number `src/receipt/render.ts` caps them at, so the payload cannot hold a name the receipt
 * could not print.
 */
const MAX = {
  id: 36,
  nr: 36,
  transType: 36,
  transDate: 10,
  transTime: 8,
  empId: 36,
  currency: 3,
  registerId: 100,
  cvr: 8,
  sellerName: 200,
  locationName: 200,
  lineId: 36,
  lineType: 36,
  description: 255,
  artId: 36,
  artGroupId: 36,
  qnt: 40,
  paymentType: 36,
  saftPredefinedBasicId: 9,
  signature: 999,
  paymentRef: 999,
  paymentLabel: 200,
  signedMessage: 4096,
} as const;

/** `0002` §9's CHECK, character for character (D-92). `[0-9]`, not `\d`, to match the SQL exactly. */
const CANONICAL_NR = /^[1-9][0-9]*$/;
/** SAF-T `Amount6decimals` as `numeric(24,6)` renders it. A STRING, never a number (C7). */
const QUANTITY_TEXT = /^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,6})?$/;
/**
 * `numeric(24,6)`: at most 18 digits before the point. ONE constant for the bound — finalise's I-2
 * imports it from here (B-batch-10); `qnt` is deliberately not capped (D-441).
 */
export const AMOUNT6_MAX_INTEGER_DIGITS = 18;
/** `0011`'s CHECK on `transaction_line.art_group_id`, mirroring `0005`'s on the category (D-161). */
const ART_GROUP_ID_TEXT = /^G[0-9a-f]{32}$/;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const TIME_TEXT = /^\d{2}:\d{2}:\d{2}$/;
const CVR_TEXT = /^\d{8}$/;
const CURRENCY_TEXT = /^[A-Z]{3}$/;
const MAGNITUDE_TEXT = /^(?:0|[1-9][0-9]*)$/;
/** An ISO-8601 UTC instant with milliseconds — exactly what `Date.prototype.toISOString` emits. */
const INSTANT_TEXT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// ---------------------------------------------------------------------------
// The shape.
// ---------------------------------------------------------------------------

/**
 * **§7 R-3 / O-32.** The receipt context as it stood AT FINALISATION — a snapshot, never a join.
 *
 * Every field here comes off a row a café can edit tomorrow. That is the whole reason it is copied
 * into an append-only event instead of being looked up when a receipt is re-derived.
 */
export interface ReceiptContextV1 {
  /** `company.cvr`. The CAFÉ's — never the identity in our certificate (AC-10). */
  readonly cvr: string;
  /** `company.name`. */
  readonly sellerName: string;
  /** `location.name`, when the register has one. Omitted entirely when it does not. */
  readonly locationName?: string;
  /** `cash_register.register_id` — SAF-T `registerID`, one of the 11 signed fields. */
  readonly registerId: string;
}

/** One `transaction_line`, as the payload carries it. Amounts are base-10 integer magnitudes. */
export interface FinalisedLineV1 {
  /** `'1'…'n'`, canonical (D-92). The ordering key for both the receipt and the journal read. */
  readonly nr: string;
  readonly lineId: string;
  readonly lineType: string;
  /** R-03's statement of the nature of the goods. Omitted when the caller had none (§3.6). */
  readonly description?: string;
  readonly amntTp: AmountType;
  readonly lineAmntInMinor: string;
  readonly lineAmntExMinor: string;
  readonly qnt?: string;
  readonly artId?: string;
  /** THE RULE AS APPLIED, ON THE LINE (AC-3). Validated by `src/core/tax.ts`, not re-parsed here. */
  readonly taxRule: TaxRuleV1;
}

/**
 * One `transaction_line` in payload **version 2**: version 1 plus two optional SAF-T keys (U-K6).
 * Absent means absent, exactly as in version 1 — never `null`, never `''`.
 */
export interface FinalisedLineV2 extends FinalisedLineV1 {
  /**
   * SAF-T `ctLine/artGroupID` — a POINTER to a `basics` row of `basicType` 04 (D-161), `'G'` + 32
   * lowercase hex. Present on a variant line priced from the catalogue; absent on an option line.
   */
  readonly artGroupId?: string;
  /**
   * SAF-T `ctLine/ppu`, `Amount6decimals` as TEXT — the VAT-INCLUSIVE unit price as sold (D-414): the
   * variant's unit price, or the option's delta. So `lineAmntIn = ppu × qnt`.
   */
  readonly ppu?: string;
}

/** One `transaction_payment`, as the payload carries it. */
export interface FinalisedPaymentV1 {
  /** The tender's ordinal in the SAF-T `payment` sequence, and the replay conflict key (D-21). */
  readonly nr: string;
  /** SAF-T `paymentType` — the supplier's own `basicID`, a POINTER. NOT a `12xxx` code (§4.2). */
  readonly paymentType: string;
  readonly saftPredefinedBasicId?: string;
  readonly amountMinor: string;
  readonly empId: string;
  readonly curCode?: string;
  readonly exchRt?: string;
  readonly digitalPaymentRef?: string;
  /** A human label for the tender. Never inferred from `paymentType` (U-6 owns that mapping). */
  readonly label?: string;
}

/**
 * Everything the payload carries EXCEPT the receipt digest and the renderer version.
 *
 * ⚠️ This split is not tidiness — it is the frozen finalisation order made type-safe. The receipt is
 * rendered from the payload (step 4) and the digest only exists AFTER that, so the value passed to
 * `render` cannot carry its own digest. `src/core/receipt-source.ts` takes this type, so it is
 * usable both at finalisation (before the digest exists) and on re-derivation (where the full
 * payload is structurally assignable to it).
 */
export interface TransactionPayloadCoreV1 {
  readonly schemaVersion: 1;
  /** `journal_transaction.id`. U-4b uses the event id (see `src/core/finalise.ts`). */
  readonly transactionId: string;
  /** THE DEDUP KEY (§2). Client-minted, and what makes replay idempotent. */
  readonly eventId: string;
  readonly transId: string;
  /** SERVER-minted at finalisation. *** READ FROM HERE ON REPLAY, NEVER RE-ALLOCATED. *** */
  readonly nr: string;
  readonly transType: string;
  /** Europe/Copenhagen rendering of `occurredAt`, produced ONCE at finalisation (§7 R-4). */
  readonly transDate: string;
  readonly transTime: string;
  /** The UTC instant, and the truth (§3.3). ISO-8601 with milliseconds. */
  readonly occurredAt: string;
  readonly empId: string;
  readonly currency: string;
  readonly amntTp: AmountType;
  readonly transAmntInMinor: string;
  readonly transAmntExMinor: string;
  readonly voidTransaction: boolean;
  readonly trainingId: boolean;
  /** C-05, a PRODUCT decision. Never describable as a compliance requirement (§7.3). */
  readonly correctionKind?: CorrectionKind;
  readonly correctsTransactionId?: string;
  /** The corrected transaction's `nr`, as a DISPLAY value — the renderer does not read. */
  readonly correctsTransactionNr?: string;
  readonly signature: string;
  readonly previousSignature: string;
  /** Persisted VERBATIM (P-D8), so the signature stays re-verifiable without our formatter. */
  readonly signedMessage: string;
  readonly signingKeyId: string;
  readonly chainSegmentId: string;
  readonly receiptContext: ReceiptContextV1;
  readonly lines: readonly FinalisedLineV1[];
  readonly payments: readonly FinalisedPaymentV1[];
}

/** The payload as it is written to `journal_event.payload` — the core plus the receipt's identity. */
export interface TransactionPayloadV1 extends TransactionPayloadCoreV1 {
  /** SHA-256 (lowercase hex) of the rendered bytes. NOT covered by the OCES3 signature (§7.2). */
  readonly receiptDigest: string;
  /** The `RENDERER_VERSION` that digest belongs to (D-76). §7 R-5 makes replay check it. */
  readonly receiptRendererVersion: string;
}

/** Version 2's core: version 1's, with {@link FinalisedLineV2} lines. Nothing else differs. */
export interface TransactionPayloadCoreV2
  extends Omit<TransactionPayloadCoreV1, 'schemaVersion' | 'lines'> {
  readonly schemaVersion: 2;
  readonly lines: readonly FinalisedLineV2[];
}

/** Version 2 as written to `journal_event.payload` — what finalisation writes since U-K6. */
export interface TransactionPayloadV2 extends TransactionPayloadCoreV2 {
  readonly receiptDigest: string;
  readonly receiptRendererVersion: string;
}

/** Any readable core. `schemaVersion` discriminates. */
export type TransactionPayloadCore = TransactionPayloadCoreV1 | TransactionPayloadCoreV2;

/** Any readable payload — what replay and a read-back hold. `schemaVersion` discriminates. */
export type TransactionPayload = TransactionPayloadV1 | TransactionPayloadV2;

// ---------------------------------------------------------------------------
// The validator. Runs on write AND on replay (§7 R-3).
// ---------------------------------------------------------------------------

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new PayloadError(field, `is ${describeValue(value)}, not an object.`);
  }
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') {
    throw new PayloadError(field, `is ${describeValue(value)}, not a string.`);
  }
  if (value.length === 0) throw new PayloadError(field, 'is empty.');
  const length = [...value].length;
  if (length > max) {
    throw new PayloadError(field, `is ${String(length)} characters; the limit is ${String(max)}.`);
  }
  return value;
}

/**
 * An optional string. **Absent and `undefined` are the same thing; `null` and `''` are NOT accepted.**
 *
 * V-7 finding F-A and U-5's `optionalText` between them make the case: a key whose value is
 * explicitly `undefined` is present in memory and gone after a `jsonb` round trip, and a `null`
 * read back as "present" inverted a training flag on a real receipt. So the payload admits exactly
 * one spelling of absence — the key is not there — and {@link assertTransactionPayloadV1} emits
 * only that spelling.
 */
function optionalText(value: unknown, field: string, max: number): string | undefined {
  if (value === undefined) return undefined;
  if (value === null) {
    throw new PayloadError(
      field,
      'is null. An absent optional is an ABSENT KEY in payload v1, never null and never "": a ' +
        'null read back from jsonb is indistinguishable from a value, which is how a training ' +
        'flag once inverted itself on a valid sale.',
    );
  }
  return text(value, field, max);
}

function matches(value: unknown, field: string, max: number, pattern: RegExp, shape: string): string {
  const out = text(value, field, max);
  if (!pattern.test(out)) {
    throw new PayloadError(field, `is ${JSON.stringify(out)}; expected ${shape}.`);
  }
  return out;
}

/** A mandatory SAF-T `Flag`. Not coerced and not defaulted (N-1) — `'false'`, `0` and `null` throw. */
function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new PayloadError(field, `is ${describeValue(value)}, not a boolean.`);
  }
  return value;
}

function amntTp(value: unknown, field: string): AmountType {
  if (value !== 'C' && value !== 'D') {
    throw new PayloadError(field, `is ${describeValue(value)}; expected 'C' or 'D'.`);
  }
  return value;
}

/** Refuses any key the payload's version does not know. A richer payload is a new version, never an edit. */
function assertNoUnknownKeys(
  row: Record<string, unknown>,
  known: readonly string[],
  field: string,
  version: TransactionPayloadSchemaVersion,
): void {
  const allowed = new Set(known);
  for (const key of Object.keys(row)) {
    if (!allowed.has(key)) {
      throw new PayloadError(
        `${field}.${key}`,
        `is not part of transaction payload version ${String(version)}. A richer payload is a new ` +
          `version, never an edit to version ${String(version)} — the events carrying it are append-only.`,
      );
    }
  }
}

const LINE_KEYS = [
  'nr',
  'lineId',
  'lineType',
  'description',
  'amntTp',
  'lineAmntInMinor',
  'lineAmntExMinor',
  'qnt',
  'artId',
  'taxRule',
] as const;

/** Version 2 = version 1's line keys plus exactly these two (U-K6). */
const LINE_KEYS_V2 = [...LINE_KEYS, 'artGroupId', 'ppu'] as const;

const PAYMENT_KEYS = [
  'nr',
  'paymentType',
  'saftPredefinedBasicId',
  'amountMinor',
  'empId',
  'curCode',
  'exchRt',
  'digitalPaymentRef',
  'label',
] as const;

const CONTEXT_KEYS = ['cvr', 'sellerName', 'locationName', 'registerId'] as const;

const CORE_KEYS = [
  'schemaVersion',
  'transactionId',
  'eventId',
  'transId',
  'nr',
  'transType',
  'transDate',
  'transTime',
  'occurredAt',
  'empId',
  'currency',
  'amntTp',
  'transAmntInMinor',
  'transAmntExMinor',
  'voidTransaction',
  'trainingId',
  'correctionKind',
  'correctsTransactionId',
  'correctsTransactionNr',
  'signature',
  'previousSignature',
  'signedMessage',
  'signingKeyId',
  'chainSegmentId',
  'receiptContext',
  'lines',
  'payments',
] as const;

const FULL_KEYS = [...CORE_KEYS, 'receiptDigest', 'receiptRendererVersion'] as const;

/** Assigns `key` only when `value` is present, so the payload never carries an `undefined` key. */
function put(target: Record<string, unknown>, key: string, value: string | undefined): void {
  if (value !== undefined) target[key] = value;
}

function receiptContext(
  value: unknown,
  field: string,
  version: TransactionPayloadSchemaVersion,
): ReceiptContextV1 {
  const row = object(value, field);
  assertNoUnknownKeys(row, CONTEXT_KEYS, field, version);
  const out: Record<string, unknown> = {
    cvr: matches(row['cvr'], `${field}.cvr`, MAX.cvr, CVR_TEXT, 'exactly 8 digits'),
    sellerName: text(row['sellerName'], `${field}.sellerName`, MAX.sellerName),
    registerId: text(row['registerId'], `${field}.registerId`, MAX.registerId),
  };
  put(out, 'locationName', optionalText(row['locationName'], `${field}.locationName`, MAX.locationName));
  return out as unknown as ReceiptContextV1;
}

function line(value: unknown, field: string, version: TransactionPayloadSchemaVersion): FinalisedLineV2 {
  const row = object(value, field);
  assertNoUnknownKeys(row, version === 1 ? LINE_KEYS : LINE_KEYS_V2, field, version);
  const out: Record<string, unknown> = {
    nr: matches(row['nr'], `${field}.nr`, MAX.nr, CANONICAL_NR, 'a positive decimal with no leading zero (D-92)'),
    lineId: text(row['lineId'], `${field}.lineId`, MAX.lineId),
    lineType: text(row['lineType'], `${field}.lineType`, MAX.lineType),
    amntTp: amntTp(row['amntTp'], `${field}.amntTp`),
    lineAmntInMinor: matches(
      row['lineAmntInMinor'],
      `${field}.lineAmntInMinor`,
      MAX.signature,
      MAGNITUDE_TEXT,
      'a base-10 integer magnitude',
    ),
    lineAmntExMinor: matches(
      row['lineAmntExMinor'],
      `${field}.lineAmntExMinor`,
      MAX.signature,
      MAGNITUDE_TEXT,
      'a base-10 integer magnitude',
    ),
    // Delegated, deliberately: `src/core/tax.ts` is the ONE validator for a tax rule, and it
    // already refuses an unknown key, a non-JSON-plain value and an unrenderable rate.
    taxRule: assertTaxRuleV1(row['taxRule'], `${field}.taxRule`),
  };
  put(out, 'description', optionalText(row['description'], `${field}.description`, MAX.description));
  put(out, 'artId', optionalText(row['artId'], `${field}.artId`, MAX.artId));
  const qnt = optionalText(row['qnt'], `${field}.qnt`, MAX.qnt);
  if (qnt !== undefined && !QUANTITY_TEXT.test(qnt)) {
    throw new PayloadError(
      `${field}.qnt`,
      `is ${JSON.stringify(qnt)}; expected SAF-T Amount6decimals as TEXT (numeric(24,6)), never a number.`,
    );
  }
  put(out, 'qnt', qnt);
  if (version === 2) {
    // Mirrored from `0011`'s CHECKs, never tightened (see MAX): a value refused here but accepted by
    // the column would make a lawful sale unfinalisable, and the reverse would fail after the render.
    const artGroupId = optionalText(row['artGroupId'], `${field}.artGroupId`, MAX.artGroupId);
    if (artGroupId !== undefined && !ART_GROUP_ID_TEXT.test(artGroupId)) {
      throw new PayloadError(
        `${field}.artGroupId`,
        `is ${JSON.stringify(artGroupId)}; expected 'G' + 32 lowercase hex, a pointer to a basics ` +
          'row of basicType 04 (D-161).',
      );
    }
    put(out, 'artGroupId', artGroupId);
    const ppu = optionalText(row['ppu'], `${field}.ppu`, MAX.qnt);
    if (ppu !== undefined && !QUANTITY_TEXT.test(ppu)) {
      throw new PayloadError(
        `${field}.ppu`,
        `is ${JSON.stringify(ppu)}; expected SAF-T Amount6decimals as TEXT (numeric(24,6)), never a number.`,
      );
    }
    // The column is numeric(24,6): at most 18 digits before the point. Finalise ingress already
    // refuses more (I-2); this closes the same gap for a hand-built event read back through here
    // (B-K6, D-441), where it would otherwise only fail at INSERT. Mirrors the column, never tightens it.
    if (ppu !== undefined && ppu.split('.')[0]!.length > AMOUNT6_MAX_INTEGER_DIGITS) {
      throw new PayloadError(
        `${field}.ppu`,
        `is ${JSON.stringify(ppu)}; numeric(24,6) holds at most ${String(AMOUNT6_MAX_INTEGER_DIGITS)} digits before the point.`,
      );
    }
    put(out, 'ppu', ppu);
  }
  return out as unknown as FinalisedLineV2;
}

function payment(
  value: unknown,
  field: string,
  version: TransactionPayloadSchemaVersion,
): FinalisedPaymentV1 {
  const row = object(value, field);
  assertNoUnknownKeys(row, PAYMENT_KEYS, field, version);
  const out: Record<string, unknown> = {
    nr: matches(row['nr'], `${field}.nr`, MAX.nr, CANONICAL_NR, 'a positive decimal with no leading zero (D-92)'),
    paymentType: text(row['paymentType'], `${field}.paymentType`, MAX.paymentType),
    amountMinor: matches(
      row['amountMinor'],
      `${field}.amountMinor`,
      MAX.signature,
      MAGNITUDE_TEXT,
      'a base-10 integer magnitude',
    ),
    empId: text(row['empId'], `${field}.empId`, MAX.empId),
  };
  put(
    out,
    'saftPredefinedBasicId',
    optionalText(row['saftPredefinedBasicId'], `${field}.saftPredefinedBasicId`, MAX.saftPredefinedBasicId),
  );
  const curCode = optionalText(row['curCode'], `${field}.curCode`, MAX.currency);
  if (curCode !== undefined && !CURRENCY_TEXT.test(curCode)) {
    throw new PayloadError(`${field}.curCode`, `is ${JSON.stringify(curCode)}; expected ISO 4217 (3 upper-case letters).`);
  }
  put(out, 'curCode', curCode);
  const exchRt = optionalText(row['exchRt'], `${field}.exchRt`, MAX.qnt);
  if (exchRt !== undefined && !QUANTITY_TEXT.test(exchRt)) {
    throw new PayloadError(`${field}.exchRt`, `is ${JSON.stringify(exchRt)}; expected Amount6decimals as TEXT.`);
  }
  put(out, 'exchRt', exchRt);
  put(out, 'digitalPaymentRef', optionalText(row['digitalPaymentRef'], `${field}.digitalPaymentRef`, MAX.paymentRef));
  put(out, 'label', optionalText(row['label'], `${field}.label`, MAX.paymentLabel));
  return out as unknown as FinalisedPaymentV1;
}

function array(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new PayloadError(field, `is ${describeValue(value)}, not an array.`);
  }
  return value;
}

/**
 * Refuses two entries sharing an `nr`, and refuses a sequence that is not `'1'…'n'`.
 *
 * ⚠️ **The contiguity half is U-4b's own rule and is stated as one** (see `docs/CONTRACT.md` §7.7).
 * `UNIQUE (transaction_id, nr)` gives uniqueness; nothing in SAF-T or in the schema requires the
 * sequence to start at 1 or to have no holes. §3 **O-12** says lines and tenders are *"minted
 * `'1'…'n'`"*, and this is what makes that a checked fact rather than a description of a
 * well-behaved caller. A hole in a `ctLine` sequence is not detectably wrong downstream — the XSD
 * types `nr` as a free `IdentificationString36` — so it is refused here, at ingress, before a
 * consecutive number is drawn.
 */
function assertMintedOneToN(items: readonly { readonly nr: string }[], field: string): void {
  const seen = new Set<string>();
  for (const [index, item] of items.entries()) {
    if (seen.has(item.nr)) {
      throw new PayloadError(
        `${field}[${String(index)}].nr`,
        `is ${JSON.stringify(item.nr)}, which is already used; UNIQUE (transaction_id, nr) would ` +
          'refuse it, and a tie has no order.',
      );
    }
    seen.add(item.nr);
  }
  for (let expected = 1; expected <= items.length; expected += 1) {
    if (!seen.has(String(expected))) {
      throw new PayloadError(
        field,
        `is missing nr '${String(expected)}'. Lines and tenders are minted '1'…'n' with no hole ` +
          `(O-12); got ${JSON.stringify([...seen].sort())}.`,
      );
    }
  }
}

/**
 * The version gate. `accepted` is the set the calling validator reads: the `…V1` validators read
 * version 1 only (they pin the closed shape), the unversioned ones read every version in
 * {@link TRANSACTION_PAYLOAD_SCHEMA_VERSIONS}.
 */
function versionOf(
  row: Record<string, unknown>,
  field: string,
  accepted: readonly TransactionPayloadSchemaVersion[],
): TransactionPayloadSchemaVersion {
  const value = row['schemaVersion'];
  const found = accepted.find((v) => v === value);
  if (found === undefined) {
    throw new PayloadError(
      `${field}.schemaVersion`,
      `is ${describeValue(value)}; this validator reads version ` +
        `${accepted.map(String).join(' or ')} only.`,
    );
  }
  return found;
}

function coreInto(
  row: Record<string, unknown>,
  field: string,
  version: TransactionPayloadSchemaVersion,
): Record<string, unknown> {
  const lines = array(row['lines'], `${field}.lines`).map((item, index) =>
    line(item, `${field}.lines[${String(index)}]`, version),
  );
  const payments = array(row['payments'], `${field}.payments`).map((item, index) =>
    payment(item, `${field}.payments[${String(index)}]`, version),
  );
  assertMintedOneToN(lines, `${field}.lines`);
  assertMintedOneToN(payments, `${field}.payments`);

  const correctionKind = row['correctionKind'];
  if (
    correctionKind !== undefined &&
    correctionKind !== 'full_cancellation' &&
    correctionKind !== 'partial_refund'
  ) {
    throw new PayloadError(
      `${field}.correctionKind`,
      `is ${describeValue(correctionKind)}; expected 'full_cancellation' or 'partial_refund'.`,
    );
  }
  const correctsTransactionId = optionalText(
    row['correctsTransactionId'],
    `${field}.correctsTransactionId`,
    MAX.id,
  );
  // `0001`'s `CHECK ((corrects_transaction_id IS NULL) = (correction_kind IS NULL))`, one layer up.
  // C-04 needs both to tell a full cancellation from a partial refund, so one without the other is
  // not a state this payload can describe.
  if ((correctionKind === undefined) !== (correctsTransactionId === undefined)) {
    throw new PayloadError(
      `${field}.correctionKind`,
      'and correctsTransactionId are present or absent together, never one without the other.',
    );
  }

  const out: Record<string, unknown> = {
    schemaVersion: version,
    transactionId: text(row['transactionId'], `${field}.transactionId`, MAX.id),
    eventId: text(row['eventId'], `${field}.eventId`, MAX.id),
    transId: text(row['transId'], `${field}.transId`, MAX.id),
    nr: matches(row['nr'], `${field}.nr`, MAX.nr, CANONICAL_NR, 'a positive decimal with no leading zero (D-92)'),
    transType: text(row['transType'], `${field}.transType`, MAX.transType),
    transDate: matches(row['transDate'], `${field}.transDate`, MAX.transDate, DATE_TEXT, 'YYYY-MM-DD'),
    transTime: matches(row['transTime'], `${field}.transTime`, MAX.transTime, TIME_TEXT, 'hh:mm:ss'),
    occurredAt: matches(
      row['occurredAt'],
      `${field}.occurredAt`,
      MAX.signature,
      INSTANT_TEXT,
      'an ISO-8601 UTC instant with milliseconds',
    ),
    empId: text(row['empId'], `${field}.empId`, MAX.empId),
    currency: matches(row['currency'], `${field}.currency`, MAX.currency, CURRENCY_TEXT, 'ISO 4217'),
    amntTp: amntTp(row['amntTp'], `${field}.amntTp`),
    transAmntInMinor: matches(
      row['transAmntInMinor'],
      `${field}.transAmntInMinor`,
      MAX.signature,
      MAGNITUDE_TEXT,
      'a base-10 integer magnitude',
    ),
    transAmntExMinor: matches(
      row['transAmntExMinor'],
      `${field}.transAmntExMinor`,
      MAX.signature,
      MAGNITUDE_TEXT,
      'a base-10 integer magnitude',
    ),
    voidTransaction: flag(row['voidTransaction'], `${field}.voidTransaction`),
    trainingId: flag(row['trainingId'], `${field}.trainingId`),
    signature: text(row['signature'], `${field}.signature`, MAX.signature),
    previousSignature: text(row['previousSignature'], `${field}.previousSignature`, MAX.signature),
    signedMessage: text(row['signedMessage'], `${field}.signedMessage`, MAX.signedMessage),
    signingKeyId: text(row['signingKeyId'], `${field}.signingKeyId`, MAX.id),
    chainSegmentId: text(row['chainSegmentId'], `${field}.chainSegmentId`, MAX.id),
    receiptContext: receiptContext(row['receiptContext'], `${field}.receiptContext`, version),
    lines,
    payments,
  };
  if (correctionKind !== undefined) out['correctionKind'] = correctionKind;
  put(out, 'correctsTransactionId', correctsTransactionId);
  put(out, 'correctsTransactionNr', optionalText(row['correctsTransactionNr'], `${field}.correctsTransactionNr`, MAX.nr));
  return out;
}

/**
 * The read-back validator — the one that runs on a value that came out of `journal_event.payload`,
 * off the wire, or out of the finalisation path itself.
 *
 * Validated on write **and** on replay (§7 R-3). Writing it and never reading it back would leave
 * the shape pinned only by the writer, which is the situation D-44 refused.
 */
export function assertTransactionPayload(value: unknown, field = 'payload'): TransactionPayload {
  return full(value, field, TRANSACTION_PAYLOAD_SCHEMA_VERSIONS) as unknown as TransactionPayload;
}

/**
 * {@link assertTransactionPayload}, held to **version 1 only** — the closed shape. A version-2
 * payload is refused at `schemaVersion`. For fixtures and tests that pin version 1; every reader of
 * the journal uses the unversioned validator, because the journal holds both.
 */
export function assertTransactionPayloadV1(value: unknown, field = 'payload'): TransactionPayloadV1 {
  return full(value, field, [1]) as unknown as TransactionPayloadV1;
}

function full(
  value: unknown,
  field: string,
  accepted: readonly TransactionPayloadSchemaVersion[],
): Record<string, unknown> {
  const row = object(value, field);
  const version = versionOf(row, field, accepted);
  assertNoUnknownKeys(row, FULL_KEYS, field, version);
  const out = coreInto(row, field, version);
  out['receiptDigest'] = matches(
    row['receiptDigest'],
    `${field}.receiptDigest`,
    64,
    /^[0-9a-f]{64}$/,
    "SHA-256 as 64 lowercase hex characters (journal_transaction.receipt_digest's own CHECK)",
  );
  out['receiptRendererVersion'] = text(
    row['receiptRendererVersion'],
    `${field}.receiptRendererVersion`,
    MAX.signature,
  );
  return out;
}

/**
 * The same validator, for the value that is handed to `render` — before the digest exists.
 *
 * It is not a weaker check: it is the identical field-by-field pass, minus two keys that cannot yet
 * have values. Finalisation runs this at step 4 and
 * {@link assertTransactionPayloadV1} at step 5a, so the payload that is rendered and the payload
 * that is written are both validated rather than one standing in for the other.
 */
export function assertTransactionPayloadCore(value: unknown, field = 'payload'): TransactionPayloadCore {
  return core(value, field, TRANSACTION_PAYLOAD_SCHEMA_VERSIONS) as unknown as TransactionPayloadCore;
}

/** {@link assertTransactionPayloadCore}, held to version 1 only (see {@link assertTransactionPayloadV1}). */
export function assertTransactionPayloadCoreV1(
  value: unknown,
  field = 'payload',
): TransactionPayloadCoreV1 {
  return core(value, field, [1]) as unknown as TransactionPayloadCoreV1;
}

function core(
  value: unknown,
  field: string,
  accepted: readonly TransactionPayloadSchemaVersion[],
): Record<string, unknown> {
  const row = object(value, field);
  const version = versionOf(row, field, accepted);
  assertNoUnknownKeys(row, CORE_KEYS, field, version);
  return coreInto(row, field, version);
}
