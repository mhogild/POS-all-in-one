// DISCOVERY.md §6: an append-only, in-memory session log with strictly increasing `seq` and
// strictly monotonic `t` (AC-P10), and the KR1.1 first-tap bookkeeping of §6.3 (AC-P11).
import { FIRST_TAP_ZONES, LOG_SCHEMA, type DeviceInfo, type EventPayload, type LogEvent, type SessionLog } from './types';
import type { Block, Variant } from '../script/key';

export interface LoggerInit {
  appVersion: string;
  participantCode: string;
  variant: Variant;
  block: Block;
  sequence: string[];
  device: DeviceInfo;
  startedAtIso: string;
}

export interface LoggerDeps {
  /** Monotonic clock in ms, e.g. performance.now(). */
  now(): number;
  /** Called after every event with the whole log (the app writes it to localStorage). */
  persist?(log: SessionLog): void;
}

const round1 = (n: number): number => Math.round(n * 10) / 10;

export class SessionLogger {
  readonly log: SessionLog;
  private readonly t0: number;
  private lastT = -Infinity;
  private nextSeq = 0;
  /** Current interval's label (§6.3). Every event carries it. */
  orderLabel: string | null = null;
  /** `t` of the first qualifying tap since the interval opened or the last sale was finalised. */
  private firstTapT: number | null = null;
  /** Index in events of the current interval's order.started (-1 before the first one). */
  private intervalStart = -1;

  constructor(
    init: LoggerInit,
    private readonly deps: LoggerDeps,
  ) {
    this.t0 = deps.now();
    this.log = {
      schema: LOG_SCHEMA,
      appVersion: init.appVersion,
      scriptId: 'counter-12/v1',
      catalogueVersion: 'menu/v1',
      participantCode: init.participantCode,
      variant: init.variant,
      block: init.block,
      sequence: [...init.sequence],
      device: init.device,
      startedAtIso: init.startedAtIso,
      events: [],
      endedAtT: null,
    };
  }

  /** ms since t0, 1 decimal, strictly increasing even when the clock does not advance. */
  private tick(): number {
    let t = round1(this.deps.now() - this.t0);
    if (t <= this.lastT) t = round1(this.lastT + 0.1);
    this.lastT = t;
    return t;
  }

  emit(payload: EventPayload): LogEvent {
    const t = this.tick();
    let body: EventPayload = payload;

    if (payload.type === 'order.started') {
      this.firstTapT = null;
      this.intervalStart = this.log.events.length;
    } else if (payload.type === 'tap') {
      if (this.firstTapT === null && FIRST_TAP_ZONES.has(payload.zone)) this.firstTapT = t;
    } else if (payload.type === 'sale.finalised') {
      // A sale with no qualifying tap (only possible when driven programmatically) has zero duration.
      const first = this.firstTapT ?? t;
      body = { ...payload, firstTapT: first, durationMs: round1(t - first) };
      this.firstTapT = null;
    } else if (payload.type === 'session.ended') {
      this.log.endedAtT = t;
    }

    const event = { seq: this.nextSeq++, t, orderLabel: this.orderLabel, ...body } as LogEvent;
    this.log.events.push(event);
    this.deps.persist?.(this.log);
    return event;
  }

/**
   * §6.3: the facilitator re-labels the CURRENT interval (order.started → now). Every event already
   * logged in it takes the new label, so a sale finalised under the wrong label is fixed live. The
   * facilitator.label_set event that follows records from/to as the audit trail. The scorer applies
   * the same rule to logs (see effectiveLabels in score.ts), so engine and scorer always agree.
   */
  relabelCurrentInterval(label: string): void {
    this.orderLabel = label;
    if (this.intervalStart < 0) return;
    for (let i = this.intervalStart; i < this.log.events.length; i++) (this.log.events[i] as LogEvent).orderLabel = label;
  }

  get pendingFirstTapT(): number | null {
    return this.firstTapT;
  }

  now(): number {
    return round1(this.deps.now() - this.t0);
  }
}

/** §6.3 export filename: session-P03-A-b1-20261001T1012.json (local wall-clock time of the start). */
export function exportFilename(log: Pick<SessionLog, 'participantCode' | 'variant' | 'block' | 'startedAtIso'>): string {
  const d = new Date(log.startedAtIso);
  const p = (n: number) => n.toString().padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}T${p(d.getHours())}${p(d.getMinutes())}`;
  return `session-${log.participantCode}-${log.variant}-b${log.block}-${stamp}.json`;
}

/** True when the log has events after its last export (or was never exported). */
export function isUnexported(log: SessionLog): boolean {
  const last = log.events[log.events.length - 1];
  return last !== undefined && last.type !== 'log.exported';
}
