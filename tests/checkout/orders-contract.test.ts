/**
 * U-T0 · the open-order contract stub (PLAN §4): the seven candidate payload asserts refuse unknown,
 * missing and wrong-typed keys, `sale.tender_taken` admits no field that could hold card data and never
 * CASH_ROUNDING (AC-20), and the pure helpers (`isOwnLine`, `lowersLineValue`) follow the frozen rules
 * (D-742/D-745, D-716). Pure unit test: no DB.
 */
import { describe, expect, it } from 'vitest';

import {
  assertSaleLineAddedV2,
  assertSaleLineChangedV1,
  assertSaleLineRemovedV1,
  assertSaleParkedV1,
  assertSalePartDeclaredV1,
  assertSaleResumedV1,
  assertSaleTenderTakenV1,
  OPEN_ORDER_EVENT_TYPE,
  type SaleLineAddedV2,
  type SaleTenderTakenV1,
} from '../../src/checkout/events';
import { isOwnLine, lowersLineValue, OPEN_ORDER_LABELS_DEFAULT, SPLIT_WAYS_MAX, SPLIT_WAYS_MIN, type OpenLine, type OpenOrder } from '../../src/checkout/orders';
import { STANDARD_RATE } from '../core/finalise-fixture';

const UUID = '018f7b00-0004-7000-8000-0000000000c1';
const UUID2 = '018f7b00-0004-7000-8000-0000000000c2';

const lineV2 = (over: Partial<SaleLineAddedV2> = {}): SaleLineAddedV2 => ({
  orderId: UUID,
  orderLineId: UUID2,
  productId: 'P-TEST',
  variantId: 'V-TEST',
  artId: 'COFFEE',
  artGroupId: 'AG-1',
  description: 'Kaffe, stor',
  qnt: '2.000000',
  orderSeq: 1,
  unitPriceInclMinor: '3500',
  lineAmntInMinor: '7000',
  lineAmntExMinor: '5600',
  taxRule: STANDARD_RATE,
  options: [{
    optionId: 'O1', groupId: 'G1', artId: 'EXTRA', description: 'Ekstra',
    deltaInclMinor: '500', lineAmntInMinor: '1000', lineAmntExMinor: '800',
  }],
  ...over,
});

const refuses = (fn: () => unknown, fragment: string): void => {
  expect(fn, fragment).toThrow(TypeError);
  try {
    fn();
  } catch (e) {
    expect(String((e as Error).message)).toContain(fragment);
  }
};

describe('U-T0 · AC-20/AC-29: the seven candidate payload asserts are strict', () => {
  it('sale.line_added v2: v1 fields + artGroupId + options[].groupId + orderSeq; unknown/missing/wrong keys refused', () => {
    const good = lineV2();
    expect(assertSaleLineAddedV2(good)).toEqual(good);
    refuses(() => assertSaleLineAddedV2({ ...good, pan: '4111' }), 'unknown keys');            // AC-20 half: no card data
    refuses(() => assertSaleLineAddedV2({ ...good, cardData: 'x' }), 'unknown keys');
    const { orderSeq, ...noSeq } = good;
    refuses(() => assertSaleLineAddedV2(noSeq), 'orderSeq is missing');
    refuses(() => assertSaleLineAddedV2(lineV2({ orderSeq: 0 })), 'integer ≥ 1');
    refuses(() => assertSaleLineAddedV2(lineV2({ orderSeq: 1.5 })), 'integer ≥ 1');
    refuses(() => assertSaleLineAddedV2(lineV2({ qnt: '2' })), 'qnt');
    refuses(() => assertSaleLineAddedV2(lineV2({ lineAmntInMinor: 7000 as unknown as string })), 'lineAmntInMinor'); // text, never a JSON number
    const broken = { ...lineV2(), options: [{ optionId: 'O1', artId: 'EXTRA', description: 'Ekstra', deltaInclMinor: '500', lineAmntInMinor: '1000', lineAmntExMinor: '800' }] };
    refuses(() => assertSaleLineAddedV2(broken), 'groupId is missing');
  });

  it('sale.line_changed: the line snapshot is the v2 shape WITHOUT orderId/orderSeq', () => {
    const { orderId, orderSeq, ...snap } = lineV2();
    const good = { orderId: UUID, orderSeq: 2, qntBefore: '2.000000', lineAmntInBeforeMinor: '7000', line: snap };
    expect(assertSaleLineChangedV1(good)).toEqual(good);
    refuses(() => assertSaleLineChangedV1({ ...good, orderSeq: 0 }), 'integer ≥ 1');
    refuses(() => assertSaleLineChangedV1({ ...good, line: { ...snap, orderId: UUID } }), 'unknown keys'); // snapshot carries no orderId
    refuses(() => assertSaleLineChangedV1({ ...good, line: { ...snap, orderSeq: 2 } }), 'unknown keys');
    refuses(() => assertSaleLineChangedV1({ ...good, lineAmntInBeforeMinor: 7000 as unknown as string }), 'lineAmntInBeforeMinor');
  });

  it('sale.line_removed / sale.parked / sale.resumed: strict keys, orderSeq ≥ 1, amounts text', () => {
    const removed = { orderId: UUID, orderSeq: 3, orderLineId: UUID2, description: 'Kaffe, stor', qnt: '1.000000', lineAmntInMinor: '3500', lineAmntExMinor: '2800' };
    expect(assertSaleLineRemovedV1(removed)).toEqual(removed);
    refuses(() => assertSaleLineRemovedV1({ ...removed, extra: 1 }), 'unknown keys');
    refuses(() => assertSaleLineRemovedV1({ ...removed, qnt: '1.0' }), 'qnt');

    const parked = { orderId: UUID, orderSeq: 4, label: '4' };
    expect(assertSaleParkedV1(parked)).toEqual(parked);
    refuses(() => assertSaleParkedV1({ ...parked, label: '' }), 'label');
    refuses(() => assertSaleParkedV1({ orderId: UUID, orderSeq: 4 }), 'label is missing');

    const resumed = { orderId: UUID, orderSeq: 5 };
    expect(assertSaleResumedV1(resumed)).toEqual(resumed);
    refuses(() => assertSaleResumedV1({ ...resumed, label: '4' }), 'unknown keys');
  });

  it('sale.part_declared: partKey and saleEventId are UUIDs, lines carry qnt text', () => {
    const good = {
      orderId: UUID, orderSeq: 6, partKey: UUID2, saleEventId: '018f7b00-0004-7000-8000-0000000000c3',
      lines: [{ orderLineId: UUID2, qnt: '1.000000' }],
    };
    expect(assertSalePartDeclaredV1(good)).toEqual(good);
    refuses(() => assertSalePartDeclaredV1({ ...good, partKey: 'not-a-uuid' }), 'partKey');
    refuses(() => assertSalePartDeclaredV1({ ...good, lines: [{ orderLineId: UUID2, qnt: 1 as unknown as string }] }), 'qnt');
    refuses(() => assertSalePartDeclaredV1({ ...good, lines: [{ orderLineId: UUID2 }] }), 'qnt is missing');
  });

  it('sale.tender_taken (AC-20): exactly seven keys, paymentType a closed set, no card-data field exists', () => {
    const good: SaleTenderTakenV1 = {
      orderId: UUID, orderSeq: 7, saleEventId: UUID2, legId: '018f7b00-0004-7000-8000-0000000000c4',
      paymentType: 'CARD_MANUAL', amountMinor: '500',
    };
    expect(assertSaleTenderTakenV1(good)).toEqual(good);
    // never CASH_ROUNDING: rounding exists only on the closing leg
    refuses(() => assertSaleTenderTakenV1({ ...good, paymentType: 'CASH_ROUNDING' as never }), 'paymentType');
    // no field can hold card data: every extra key is refused, and the seven keys are all it has
    for (const cardKey of ['pan', 'cardNumber', 'expiry', 'cvv', 'reference', 'digitalPaymentRef']) {
      refuses(() => assertSaleTenderTakenV1({ ...good, [cardKey]: 'x' }), 'unknown keys');
    }
    refuses(() => assertSaleTenderTakenV1({ ...good, amountMinor: 500 as unknown as string }), 'amountMinor');
    refuses(() => assertSaleTenderTakenV1({ ...good, legId: 'leg-1' }), 'legId');
    expect(Object.keys(assertSaleTenderTakenV1(good)).sort()).toEqual(
      ['amountMinor', 'legId', 'orderId', 'orderSeq', 'paymentType', 'saleEventId'].sort(),
    );
  });

  it('the candidate names are the six new strings; sale.started/sale.line_added stay as they are', () => {
    expect(Object.values(OPEN_ORDER_EVENT_TYPE).sort()).toEqual(
      ['sale.line_changed', 'sale.line_removed', 'sale.parked', 'sale.part_declared', 'sale.resumed', 'sale.tender_taken'].sort(),
    );
  });
});

describe('U-T0 · pure helpers (frozen rules D-742/D-745, D-716, D-614)', () => {
  const order = (lastParkedSeq: number | null): OpenOrder => ({
    orderId: UUID, saleEventId: UUID as never, startedAt: new Date(0), label: null, parked: false,
    lastParkedSeq, seq: 5, lines: [], legs: [], parts: [], paidParts: [],
  });
  const line = (addedBy: string, addedSeq: number): OpenLine => ({
    orderLineId: UUID2, productId: 'P', variantId: 'V', artId: 'A', artGroupId: 'AG', description: 'd',
    unitPriceInclMinor: 100n, taxRule: STANDARD_RATE, options: [], quantity: 1,
    addedBy, addedSeq, declaredQuantity: 0,
  });

  it('isOwnLine: addedBy === operator && addedSeq > watermark && not before the last park; null watermark owns nothing', () => {
    const o = order(null);
    expect(isOwnLine(line('E1', 3), o, 'E1', 0)).toBe(true);      // order started this session: watermark 0
    expect(isOwnLine(line('E2', 3), o, 'E1', 0)).toBe(false);     // another employee's line
    expect(isOwnLine(line('E1', 2), o, 'E1', 2)).toBe(false);     // watermark set on sign-in/switch: seq ≤ watermark is foreign
    expect(isOwnLine(line('E1', 3), o, 'E1', null)).toBe(false);  // rebuilt order: pre-rebuild lines stay foreign (fail-closed)
    const parked = order(4);
    expect(isOwnLine(line('E1', 3), parked, 'E1', 0)).toBe(false); // line added before the last park is not own
    expect(isOwnLine(line('E1', 5), parked, 'E1', 0)).toBe(true);
  });

  it('lowersLineValue (D-716): a removal or a strictly smaller amount lowers the value', () => {
    expect(lowersLineValue(100n, null)).toBe(true);
    expect(lowersLineValue(100n, 99n)).toBe(true);
    expect(lowersLineValue(100n, 100n)).toBe(false);
    expect(lowersLineValue(100n, 101n)).toBe(false);
  });

  it('constants: default labels 1…20, split ways 2…6', () => {
    expect(OPEN_ORDER_LABELS_DEFAULT).toHaveLength(20);
    expect(OPEN_ORDER_LABELS_DEFAULT[0]).toBe('1');
    expect(OPEN_ORDER_LABELS_DEFAULT[19]).toBe('20');
    expect(SPLIT_WAYS_MIN).toBe(2);
    expect(SPLIT_WAYS_MAX).toBe(6);
  });
});
