import { describe, expect, it } from 'vitest';
import { SessionLogger, exportFilename, isUnexported } from '../src/log/logger';
import { FIRST_TAP_ZONES, LOG_SCHEMA } from '../src/log/types';
import { fakeClock, init, makeEngine, ofType } from './fixtures';

describe('AC-P10 the logger', () => {
  it('keeps seq strictly increasing and t strictly monotonic even on a stuck clock', () => {
    const clock = fakeClock(0.01);
    const logger = new SessionLogger(init('A'), { now: clock.now });
    for (let i = 0; i < 50; i++) logger.emit({ type: 'tap', zone: 'grid', targetId: 'x', x: 1, y: 1 });
    clock.stuck = true;
    for (let i = 0; i < 50; i++) logger.emit({ type: 'tap', zone: 'grid', targetId: 'x', x: 1, y: 1 });
    clock.stuck = false;
    clock.advance(5);
    logger.emit({ type: 'session.ended' });
    const ev = logger.log.events;
    for (let i = 1; i < ev.length; i++) {
      expect(ev[i]!.seq).toBe(ev[i - 1]!.seq + 1);
      expect(ev[i]!.t).toBeGreaterThan(ev[i - 1]!.t);
      expect(Math.round(ev[i]!.t * 10) / 10).toBe(ev[i]!.t); // 1 decimal
    }
    expect(ev[0]!.seq).toBe(0);
    expect(logger.log.endedAtT).toBe(ev[ev.length - 1]!.t);
  });

  it('persists after every event and stamps the current orderLabel', () => {
    const persisted: number[] = [];
    const logger = new SessionLogger(init('B'), { now: fakeClock().now, persist: (l) => persisted.push(l.events.length) });
    logger.orderLabel = 'O4';
    logger.emit({ type: 'category.selected', categoryId: 'kaffe' });
    logger.emit({ type: 'tender.selected', tender: 'card', previous: null });
    expect(persisted).toEqual([1, 2]);
    expect(logger.log.events.map((e) => e.orderLabel)).toEqual(['O4', 'O4']);
  });

  it('every pointerdown the UI reports becomes a tap with zone, targetId and integer coordinates', () => {
    const { engine, log } = makeEngine('A');
    engine.tap('grid', 'tile:latte', 402.6, 260.2);
    const tap = ofType(log, 'tap')[0]!;
    expect(tap).toMatchObject({ type: 'tap', zone: 'grid', targetId: 'tile:latte', x: 403, y: 260, orderLabel: 'O1' });
  });
});

describe('§6.3 re-label rewrites the current interval and is persisted', () => {
  it('rewrites from the interval’s order.started onwards, not earlier intervals, and persists the result', () => {
    const snapshots: string[] = [];
    const logger = new SessionLogger(init('A'), { now: fakeClock().now, persist: (l) => snapshots.push(JSON.stringify(l)) });
    logger.orderLabel = 'O1';
    logger.emit({ type: 'session.started' });
    logger.emit({ type: 'order.started', trigger: 'session-start' });
    logger.emit({ type: 'tile.tapped', itemId: 'cola', target: 'tile' });
    logger.orderLabel = 'O2';
    logger.emit({ type: 'order.started', trigger: 'next-button' });
    logger.emit({ type: 'tile.tapped', itemId: 'vand', target: 'tile' });
    logger.relabelCurrentInterval('O3');
    logger.emit({ type: 'facilitator.label_set', from: 'O2', to: 'O3' });
    expect(logger.log.events.map((e) => e.orderLabel)).toEqual(['O1', 'O1', 'O1', 'O3', 'O3', 'O3']);
    const persisted = JSON.parse(snapshots.at(-1)!) as typeof logger.log;
    expect(persisted.events.map((e) => e.orderLabel)).toEqual(['O1', 'O1', 'O1', 'O3', 'O3', 'O3']);
  });
});

describe('AC-P11 firstTapT and durationMs (§6.3)', () => {
  it('excludes facilitator, next and modal taps; durationMs = sale.t - firstTapT', () => {
    const { engine, log, clock } = makeEngine('B');
    engine.tap('facilitator', 'fac:next', 0, 0);
    engine.tap('modal', 'void:close', 0, 0);
    engine.tap('next', 'next', 0, 0);
    engine.tap('other', 'none', 0, 0);
    expect(engine.logger.pendingFirstTapT).toBeNull();
    clock.advance(1000);
    engine.tap('grid', 'tile:cappuccino:seg:lille', 10, 10);
    const first = ofType(log, 'tap').at(-1)!.t;
    engine.tapTile('cappuccino', 'segment', 'lille');
    engine.tap('tender', 'tender:card', 0, 0);
    engine.selectTender('card');
    clock.advance(2000);
    engine.tap('finalise', 'finalise', 0, 0);
    engine.finalise();
    const sale = ofType(log, 'sale.finalised')[0]!;
    expect(sale.firstTapT).toBe(first);
    expect(sale.durationMs).toBe(Math.round((sale.t - first) * 10) / 10);
    expect(sale.durationMs).toBeGreaterThan(2000);
  });

  it('every qualifying zone opens the interval', () => {
    for (const zone of ['tabs', 'grid', 'column', 'basket', 'tender', 'finalise'] as const) {
      expect(FIRST_TAP_ZONES.has(zone)).toBe(true);
    }
    for (const zone of ['next', 'facilitator', 'modal', 'other'] as const) expect(FIRST_TAP_ZONES.has(zone)).toBe(false);
  });

  it('a new interval (Næste ordre) resets the first tap', () => {
    const { engine, log } = makeEngine('A');
    engine.tap('grid', 'tile:cola', 0, 0);
    engine.tapTile('cola');
    engine.selectTender('cash');
    engine.finalise();
    engine.tap('grid', 'tile:cola', 0, 0); // blocked tap on the locked sale
    engine.tap('next', 'next', 0, 0);
    engine.nextOrder();
    expect(engine.logger.pendingFirstTapT).toBeNull();
    engine.tap('tabs', 'tab:kolde', 0, 0);
    const t = ofType(log, 'tap').at(-1)!.t;
    engine.tapTile('cola');
    engine.selectTender('card');
    engine.finalise();
    expect(ofType(log, 'sale.finalised')[1]!.firstTapT).toBe(t);
  });

  it('several sales in one interval each start after the previous finalisation', () => {
    const { engine, log } = makeEngine('A');
    engine.tap('grid', 'a', 0, 0);
    engine.tapTile('cola');
    engine.selectTender('cash');
    engine.finalise();
    engine.tap('next', 'next', 0, 0);
    engine.nextOrder();
    engine.relabel(-1); // facilitator re-labels the new interval back to O1 (an E2-style re-ring)
    engine.tap('grid', 'b', 0, 0);
    const second = ofType(log, 'tap').at(-1)!.t;
    engine.tapTile('vand');
    engine.selectTender('card');
    engine.finalise();
    const sales = ofType(log, 'sale.finalised');
    expect(sales.map((s) => s.orderLabel)).toEqual(['O1', 'O1']);
    expect(sales[1]!.firstTapT).toBe(second);
  });
});

describe('AC-P12 / AC-P13 envelope', () => {
  it('has the §6.1 shape, no userAgent and no participant field other than the code', () => {
    const { engine, log } = makeEngine('A');
    engine.endSession();
    expect(log.schema).toBe(LOG_SCHEMA);
    expect(Object.keys(log).sort()).toEqual(
      ['appVersion', 'block', 'catalogueVersion', 'device', 'endedAtT', 'events', 'participantCode', 'scriptId', 'sequence', 'startedAtIso', 'schema', 'variant'].sort(),
    );
    expect(Object.keys(log.device).sort()).toEqual(['dpr', 'platform', 'touch', 'viewport']);
    expect(JSON.stringify(log)).not.toMatch(/userAgent/i);
    expect(log.participantCode).toMatch(/^P\d{2}$/);
  });

  it('names the export file as §6.3 and tracks whether the log was exported', () => {
    const { engine, log } = makeEngine('A');
    const start = new Date(log.startedAtIso);
    const p = (n: number) => String(n).padStart(2, '0');
    const stamp = `${start.getFullYear()}${p(start.getMonth() + 1)}${p(start.getDate())}T${p(start.getHours())}${p(start.getMinutes())}`;
    expect(exportFilename(log)).toBe(`session-P01-A-b1-${stamp}.json`);
    expect(exportFilename(log)).toMatch(/^session-P\d{2}-[AB]-b[012]-\d{8}T\d{4}\.json$/);
    expect(isUnexported(log)).toBe(true);
    const out = engine.exportLog();
    expect(isUnexported(log)).toBe(false);
    expect(JSON.parse(out.json).events.at(-1).type).toBe('log.exported');
  });
});
