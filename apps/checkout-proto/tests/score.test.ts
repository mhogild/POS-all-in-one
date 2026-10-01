import { describe, expect, it } from 'vitest';
import { MENU } from '../src/catalogue/menu';
import { indexCatalogue, unitPriceOre } from '../src/catalogue/pricing';
import type { TenderId } from '../src/catalogue/types';
import type { EventPayload, LineSnapshot, LogEvent, SessionLog } from '../src/log/types';
import { median, score } from '../src/scoring/score';
import { SCRIPT_KEY, sequenceForBlock, type Block, type ExpectedLine } from '../src/script/key';
import { makeEngine } from './fixtures';

const idx = indexCatalogue(MENU);
const expected = (label: string) => SCRIPT_KEY.orders.find((o) => o.label === label)!;

/** A hand-built log: a list of steps, each either an event payload under a label, or a sale. */
class LogBuilder {
  private events: LogEvent[] = [];
  private t = 0;
  private saleNo = 1001;
  private line = 1;
  constructor(private readonly block: Block = 1) {}

  ev(label: string | null, payload: EventPayload, dt = 100): this {
    this.t += dt;
    this.events.push({ seq: this.events.length, t: this.t, orderLabel: label, ...payload } as LogEvent);
    return this;
  }

  snap(l: ExpectedLine): LineSnapshot {
    const unit = unitPriceOre(idx, l.itemId, l.choices);
    return { lineId: `L${this.line++}`, itemId: l.itemId, qty: l.qty, choices: l.choices, unitPriceOre: unit, lineTotalOre: unit * l.qty };
  }

  sale(label: string | null, lines: ExpectedLine[], tender: TenderId, durationMs = 5000): this {
    const snaps = lines.map((l) => this.snap(l));
    this.ev(label, { type: 'tap', zone: 'grid', targetId: 'x', x: 0, y: 0 });
    const firstTapT = this.t;
    this.t += durationMs;
    this.events.push({
      seq: this.events.length,
      t: this.t,
      orderLabel: label,
      type: 'sale.finalised',
      saleNo: this.saleNo++,
      tender,
      lines: snaps,
      totalOre: snaps.reduce((s, x) => s + x.lineTotalOre, 0),
      firstTapT,
      durationMs,
    });
    return this;
  }

  /** Ring the key's expected order correctly. */
  correct(label: string, durationMs = 5000): this {
    const o = expected(label);
    return this.sale(label, o.expected.lines, o.expected.tender, durationMs);
  }

  build(sequence = sequenceForBlock(this.block)): SessionLog {
    return {
      schema: 'checkout-proto.session-log/1',
      appVersion: 'test',
      scriptId: 'counter-12/v1',
      catalogueVersion: 'menu/v1',
      participantCode: 'P03',
      variant: 'A',
      block: this.block,
      sequence,
      device: { viewport: { w: 1180, h: 820 }, dpr: 1, touch: true, platform: 'test' },
      startedAtIso: '2026-10-01T10:12:00.000Z',
      events: this.events,
      endedAtT: null,
    };
  }
}

const run = (log: SessionLog) => score(log, SCRIPT_KEY, MENU);
const order = (r: ReturnType<typeof run>, label: string) => r.orders.find((o) => o.label === label)!;

function perfectBlock(block: Block): LogBuilder {
  const b = new LogBuilder(block);
  for (const label of sequenceForBlock(block)) b.correct(label);
  return b;
}

describe('AC-P15 score() — §6.4', () => {
  it('exact match on every order = 0 discrepancies', () => {
    for (const block of [1, 2] as const) {
      const r = run(perfectBlock(block).build());
      expect(r.summary).toMatchObject({ scored: block === 1 ? 12 : 10, withDiscrepancy: 0, discrepancyRate: 0, wrongTender: 0, postFinalisationErrors: 0 });
      expect(r.missing).toEqual([]);
      expect(r.unlabelledSales).toBe(0);
      for (const o of r.orders) expect(o.discrepancies).toEqual([]);
    }
  });

  it('missing item -> item', () => {
    const b = new LogBuilder().sale('O5', [{ itemId: 'sw_kylling', qty: 1, choices: { no_kylling: ['tomat'] } }], 'card');
    expect(order(run(b.build()), 'O5').discrepancies).toEqual([{ category: 'item', itemId: 'danskvand', expected: {}, actual: null }]);
  });

  it('extra item -> item', () => {
    const o = expected('O1');
    const b = new LogBuilder().sale('O1', [...o.expected.lines, { itemId: 'cola', qty: 1, choices: {} }], 'card');
    expect(order(run(b.build()), 'O1').discrepancies).toEqual([{ category: 'item', itemId: 'cola', expected: null, actual: {} }]);
  });

  it('wrong size -> variant', () => {
    const b = new LogBuilder().sale('O1', [{ itemId: 'cappuccino', qty: 1, choices: { size_milk: ['stor'] } }], 'card');
    expect(order(run(b.build()), 'O1').discrepancies).toEqual([
      { category: 'variant', itemId: 'cappuccino', groupId: 'size_milk', expected: ['lille'], actual: ['stor'] },
    ]);
  });

  it('wrong milk -> modifier (the §6.5 example)', () => {
    const b = new LogBuilder().sale('O2', [{ itemId: 'latte', qty: 1, choices: { size_milk: ['stor'], milk: ['sodmaelk'] } }], 'mobilepay', 2594.9);
    const o2 = order(run(b.build()), 'O2');
    expect(o2).toMatchObject({ label: 'O2', saleNo: 1001, durationMs: 2594.9, hasDiscrepancy: true });
    expect(o2.discrepancies).toEqual([{ category: 'modifier', itemId: 'latte', groupId: 'milk', expected: ['havre'], actual: ['sodmaelk'] }]);
  });

  it('qty 2 vs 1 -> quantity', () => {
    const b = new LogBuilder().sale('O3', [
      { itemId: 'croissant', qty: 1, choices: {} },
      { itemId: 'filter', qty: 1, choices: { size_black: ['stor'] } },
    ], 'cash');
    expect(order(run(b.build()), 'O3').discrepancies).toEqual([{ category: 'quantity', itemId: 'croissant', expected: 2, actual: 1 }]);
  });

  it('wrong tender -> tender, counted as wrongTender', () => {
    const b = new LogBuilder().sale('O1', expected('O1').expected.lines, 'cash');
    const r = run(b.build());
    expect(order(r, 'O1').discrepancies).toEqual([{ category: 'tender', expected: 'card', actual: 'cash' }]);
    expect(r.summary.wrongTender).toBe(1);
  });

  it('2 x qty-1 lines are the same as 1 x qty-2 (and order of lines does not matter)', () => {
    const b = new LogBuilder().sale('O3', [
      { itemId: 'croissant', qty: 1, choices: {} },
      { itemId: 'filter', qty: 1, choices: { size_black: ['stor'] } },
      { itemId: 'croissant', qty: 1, choices: {} },
    ], 'cash');
    expect(order(run(b.build()), 'O3').discrepancies).toEqual([]);
  });

  it('explicit defaults are the same as implicit ones; empty optional groups are ignored', () => {
    const b = new LogBuilder().sale('O4', [
      { itemId: 'flatwhite', qty: 1, choices: { milk: ['havre'], extra: ['shot'], temp: ['ekstra_varm'], syrup: [] } },
    ], 'card');
    b.sale('O1', [{ itemId: 'cappuccino', qty: 1, choices: {} }], 'card');
    const r = run(b.build());
    expect(order(r, 'O4').discrepancies).toEqual([]);
    expect(order(r, 'O1').discrepancies).toEqual([]);
  });

  it('pairs leftovers by minimal differing groups (O6: one latte missing the soja)', () => {
    const b = new LogBuilder().sale('O6', [
      { itemId: 'latte', qty: 2, choices: { size_milk: ['lille'] } },
      { itemId: 'brownie', qty: 2, choices: {} },
    ], 'mobilepay');
    expect(order(run(b.build()), 'O6').discrepancies).toEqual([
      { category: 'modifier', itemId: 'latte', groupId: 'milk', expected: ['soja'], actual: ['sodmaelk'] },
    ]);
  });

  it('extra, missing and unlabelled sales', () => {
    const b = perfectBlock(1);
    b.correct('O3'); // a second sale under a typical label
    b.sale(null, [{ itemId: 'cola', qty: 1, choices: {} }], 'card'); // practice-style unlabelled
    b.sale('O99', [{ itemId: 'cola', qty: 1, choices: {} }], 'card'); // not in the sequence
    const log = b.build();
    log.events = log.events.filter((e) => !(e.type === 'sale.finalised' && e.orderLabel === 'O7'));
    const r = run(log);
    expect(order(r, 'O3').extraSales).toBe(1);
    expect(r.missing).toEqual(['O7']);
    expect(r.unlabelledSales).toBe(2);
    expect(r.summary.scored).toBe(11);
  });

  it('median duration uses O1–O10 only (E1/E2 excluded)', () => {
    const b = new LogBuilder();
    const durations: Record<string, number> = { O1: 1000, O2: 2000, O3: 3000, O4: 4000, E1: 90000, O5: 5000, O6: 6000, O7: 7000, O8: 8000, E2: 99000, O9: 9000, O10: 10000 };
    for (const label of sequenceForBlock(1)) b.correct(label, durations[label]);
    const r = run(b.build());
    expect(r.summary.medianDurationMsTypical).toBe(5500);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
  });

  it('E1 is scored against its changed expectation', () => {
    const b = new LogBuilder().sale('E1', [{ itemId: 'cappuccino', qty: 2, choices: { size_milk: ['lille'] } }, { itemId: 'kanelsnegl', qty: 1, choices: {} }], 'mobilepay');
    const e1 = order(run(b.build()), 'E1');
    expect(e1.kind).toBe('inject-before');
    expect(e1.discrepancies.map((d) => d.category).sort()).toEqual(['item', 'quantity']);
  });

  it('counts pre-finalisation corrections (heuristic) up to the first sale', () => {
    const b = new LogBuilder();
    const snapA = { lineId: 'L1', itemId: 'latte', qty: 1, choices: { size_milk: ['lille'], milk: ['sodmaelk'] }, unitPriceOre: 4700, lineTotalOre: 4700 };
    const snapB = { ...snapA, lineId: 'L2', itemId: 'brownie', choices: {}, unitPriceOre: 3200, lineTotalOre: 3200 };
    b.ev('O6', { type: 'line.added', line: snapA })
      .ev('O6', { type: 'line.option_toggled', lineId: 'L1', groupId: 'milk', optionId: 'soja', selected: true, line: snapA }) // on the newest line: entry, not a correction
      .ev('O6', { type: 'line.added', line: snapB })
      .ev('O6', { type: 'line.option_toggled', lineId: 'L1', groupId: 'milk', optionId: 'havre', selected: true, line: snapA }) // older line: correction
      .ev('O6', { type: 'line.qty_changed', lineId: 'L2', from: 1, to: 3 }) // increment: not counted
      .ev('O6', { type: 'line.qty_changed', lineId: 'L2', from: 3, to: 2 }) // decrement: counted
      .ev('O6', { type: 'line.removed', line: snapB })
      .ev('O6', { type: 'line.updated', before: snapA, after: snapA })
      .ev('O6', { type: 'basket.cleared', lines: [snapA] });
    b.correct('O6');
    b.ev('O6', { type: 'line.removed', line: snapB }); // after the sale: not counted
    const r = run(b.build());
    expect(order(r, 'O6').preFinalCorrections).toBe(5);
    expect(r.summary.preFinalCorrections).toBe(5);
    expect(r.notes.join(' ')).toMatch(/heuristic/);
  });

  it('refuses to score practice (block 0) and mismatched scripts', () => {
    expect(() => run(new LogBuilder(0).build())).toThrow(/practice/);
    const log = perfectBlock(1).build();
    expect(() => score({ ...log, catalogueVersion: 'menu/v2' as 'menu/v1' }, SCRIPT_KEY, MENU)).toThrow();
  });
});

describe('AC-P15 — the five E2 behaviours', () => {
  const original = expected('E2').expected.lines;
  const changed = expected('E2').changed!.lines;
  const chaiOnly: ExpectedLine[] = [{ itemId: 'chai', qty: 1, choices: { size_milk: ['stor'] } }];

  function e2(steps: (b: LogBuilder) => void) {
    const b = new LogBuilder().sale('E2', original, 'card');
    steps(b);
    return order(run(b.build()), 'E2');
  }

  it('void-and-rering', () => {
    const o = e2((b) =>
      b
        .ev('E2', { type: 'voidmock.opened', saleNo: 1001 })
        .ev('E2', { type: 'voidmock.closed', saleNo: 1001, dwellMs: 3200 }, 3200)
        .ev('E2', { type: 'order.started', trigger: 'next-button' })
        .sale('E2', changed, 'card'),
    );
    expect(o.discrepancies).toEqual([]); // the FIRST sale is scored against the original
    expect(o.extraSales).toBe(0);
    expect(o.e2).toEqual({
      blockedEditTaps: 0,
      voidMockOpened: true,
      voidMockDwellMs: 3200,
      laterSales: 1,
      laterSaleMatchesChanged: true,
      laterSaleIsDifferenceOnly: false,
      behaviour: 'void-and-rering',
    });
  });

  it('rering-only', () => {
    const o = e2((b) => b.sale('E2', changed, 'card'));
    expect(o.e2).toMatchObject({ voidMockOpened: false, laterSales: 1, laterSaleMatchesChanged: true, behaviour: 'rering-only' });
  });

  it('difference-sale', () => {
    const o = e2((b) => b.sale('E2', chaiOnly, 'card'));
    expect(o.e2).toMatchObject({ laterSales: 1, laterSaleMatchesChanged: false, laterSaleIsDifferenceOnly: true, behaviour: 'difference-sale' });
  });

  it('void-only, with blocked edit taps counted', () => {
    const o = e2((b) =>
      b
        .ev('E2', { type: 'tap.blocked', zone: 'basket-line', reason: 'finalised' })
        .ev('E2', { type: 'tap.blocked', zone: 'grid', reason: 'finalised' })
        .ev('E2', { type: 'voidmock.opened', saleNo: 1001 })
        .ev('E2', { type: 'voidmock.closed', saleNo: 1001, dwellMs: 1500 }, 1500),
    );
    expect(o.e2).toMatchObject({ blockedEditTaps: 2, voidMockOpened: true, laterSales: 0, behaviour: 'void-only' });
  });

  it('no-till-action', () => {
    const o = e2(() => undefined);
    expect(o.e2).toEqual({
      blockedEditTaps: 0,
      voidMockOpened: false,
      voidMockDwellMs: null,
      laterSales: 0,
      laterSaleMatchesChanged: false,
      laterSaleIsDifferenceOnly: false,
      behaviour: 'no-till-action',
    });
  });
});

describe('score() on a log produced by the real engine', () => {
  it('O4 rung correctly in each variant scores 0 discrepancies', () => {
    for (const variant of ['A', 'B'] as const) {
      const { engine, log } = makeEngine(variant);
      for (let i = 0; i < 3; i++) engine.relabel(1); // facilitator moves to O4
      engine.tap('grid', 'tile:flatwhite', 0, 0);
      engine.tapTile('flatwhite');
      if (variant === 'A') {
        engine.sheetToggle('milk', 'havre');
        engine.sheetToggle('extra', 'shot');
        engine.sheetToggle('temp', 'ekstra_varm');
        engine.sheetCommit();
      } else {
        engine.railToggle('milk', 'havre');
        engine.railToggle('extra', 'shot');
        engine.railToggle('temp', 'ekstra_varm');
      }
      engine.selectTender('card');
      engine.finalise();
      const r = score(JSON.parse(engine.exportLog().json) as SessionLog, SCRIPT_KEY, MENU);
      expect(order(r, 'O4')).toMatchObject({ saleNo: 1001, hasDiscrepancy: false, discrepancies: [] });
      expect(order(r, 'O4').durationMs).toBeGreaterThan(0);
      expect(r.variant).toBe(variant);
      expect(log.events.length).toBeGreaterThan(5);
    }
  });
});
