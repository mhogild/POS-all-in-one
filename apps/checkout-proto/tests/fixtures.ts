import type { LoggerInit } from '../src/log/logger';
import type { LogEvent, SessionLog } from '../src/log/types';
import { sequenceForBlock, type Block, type Variant } from '../src/script/key';
import { TillEngine } from '../src/till/engine';

/** A clock that advances `step` ms per read; `stuck` makes it return the same value. */
export function fakeClock(step = 100) {
  let t = 1000;
  const clock = {
    stuck: false,
    now: () => {
      if (!clock.stuck) t += step;
      return t;
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
  return clock;
}

export function init(variant: Variant, block: Block = 1, participantCode = 'P01'): LoggerInit {
  return {
    appVersion: '0.1.0+test',
    participantCode,
    variant,
    block,
    sequence: sequenceForBlock(block),
    device: { viewport: { w: 1180, h: 820 }, dpr: 2, touch: true, platform: 'test' },
    startedAtIso: '2026-10-01T10:12:00.000Z',
  };
}

export function makeEngine(variant: Variant, block: Block = 1) {
  const clock = fakeClock();
  const persisted: number[] = [];
  const engine = new TillEngine(init(variant, block), { now: clock.now, persist: (l) => persisted.push(l.events.length) });
  return { engine, clock, persisted, log: engine.logger.log };
}

export const types = (log: SessionLog): string[] => log.events.map((e) => e.type);

export function ofType<T extends LogEvent['type']>(log: SessionLog, type: T): Extract<LogEvent, { type: T }>[] {
  return log.events.filter((e) => e.type === type) as Extract<LogEvent, { type: T }>[];
}
