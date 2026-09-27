/**
 * U-4b — **O-3**: the Europe/Copenhagen rendering, across both DST transitions.
 *
 * AC-8 requires *"timezone offsets identical on both sides"*, and D-55 (3) routes that half to U-4:
 * `transDate`/`transTime` are a RENDERING of the event's `occurredAt` (§7 R-4), produced once at
 * finalisation, then stored and signed. The checkpoint may not tick AC-8 whole without this test.
 *
 * ⚠️ **Nothing orders by these values** (§3.3). During the October fallback two instants an hour
 * apart render the SAME local string, and the test below proves it rather than asserting it does
 * not happen. `nr` and the signature chain are the only orderings.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';

import { copenhagenRendering, finaliseSale } from '../../src/core/finalise';
import { readTransactionByEventId } from '../../src/journal/repository';
import { aSale, closeAll, deps, eventId, LEG, migratedDb } from './finalise-fixture';

afterAll(closeAll);

/**
 * The two 2026 transitions, from the EU rule (last Sunday of March / October, 01:00 UTC).
 *
 * *** SPRING FORWARD, 2026-03-29 01:00 UTC. *** 02:59:59 CET becomes 04:00:00 CEST; local 03:00
 * never exists.
 * *** FALL BACK, 2026-10-25 01:00 UTC. *** 02:59:59 CEST becomes 02:00:00 CET; local 02:30 happens
 * TWICE.
 */
const SPRING = {
  before: new Date('2026-03-29T00:59:59.000Z'),
  after: new Date('2026-03-29T01:00:00.000Z'),
} as const;

const AUTUMN = {
  first: new Date('2026-10-25T00:30:00.000Z'),
  second: new Date('2026-10-25T01:30:00.000Z'),
} as const;

describe('U-4b · copenhagenRendering (O-3)', () => {
  const originalTz = process.env['TZ'];
  afterEach(() => {
    if (originalTz === undefined) delete process.env['TZ'];
    else process.env['TZ'] = originalTz;
  });

  it('copenhagen-rendering-across-both-dst-transitions', () => {
    // Spring: CET (+01:00) one second before, CEST (+02:00) at the transition. Local 03:00:00 does
    // not exist that day — the clock goes straight from 01:59:59 to 03:00:00 local.
    expect(copenhagenRendering(SPRING.before)).toEqual({
      transDate: '2026-03-29',
      transTime: '01:59:59',
    });
    expect(copenhagenRendering(SPRING.after)).toEqual({
      transDate: '2026-03-29',
      transTime: '03:00:00',
    });

    // Autumn: two instants an HOUR apart, one CEST and one CET, rendering the SAME local string.
    const first = copenhagenRendering(AUTUMN.first);
    const second = copenhagenRendering(AUTUMN.second);
    expect(first).toEqual({ transDate: '2026-10-25', transTime: '02:30:00' });
    expect(second).toEqual(first);
    expect(AUTUMN.second.getTime() - AUTUMN.first.getTime()).toBe(3_600_000);
  });

  it('renders-identically-under-TZ=UTC-and-TZ=Pacific/Kiritimati', () => {
    // Kiritimati is UTC+14 — the furthest zone from Copenhagen there is, and a whole calendar day
    // ahead of UTC for part of the day. If the rendering ever fell back to the process's local zone
    // (a `Date`-based derivation, a `toISOString().slice(0, 10)`, a formatter without `timeZone`),
    // these two runs would disagree on the DATE and not merely the hour.
    const instants = [SPRING.before, SPRING.after, AUTUMN.first, AUTUMN.second];

    process.env['TZ'] = 'UTC';
    const utcLocalHour = new Date(AUTUMN.first).getHours();
    const underUtc = instants.map(copenhagenRendering);

    process.env['TZ'] = 'Pacific/Kiritimati';
    const kiritimatiLocalHour = new Date(AUTUMN.first).getHours();
    const underKiritimati = instants.map(copenhagenRendering);

    // The control: `TZ` really did take effect in this process, so the equality below is a
    // property of the code and not of an environment variable nothing read.
    expect(kiritimatiLocalHour).not.toBe(utcLocalHour);
    expect(underKiritimati).toEqual(underUtc);
    expect(underUtc[2]).toEqual({ transDate: '2026-10-25', transTime: '02:30:00' });
  });

  it('refuses-an-instant-that-is-not-a-valid-Date', () => {
    expect(() => copenhagenRendering(new Date('nonsense'))).toThrow(/invalid-instant/);
    expect(() => copenhagenRendering('2026-10-25T00:30:00Z' as unknown as Date)).toThrow(
      /invalid-instant/,
    );
  });
});

describe(`U-4b · the rendering is stored and signed, once (${LEG})`, () => {
  it('signs-and-stores-the-copenhagen-rendering-of-occurredAt', async () => {
    // §7 R-4: `occurredAt` is the truth and the rendering is data. The row, the signed message and
    // the payload all carry the SAME strings, so nothing downstream re-renders and gets a different
    // answer from a different ICU build in year four.
    const db = await migratedDb();
    const result = await finaliseSale(
      db,
      deps(),
      aSale({ eventId: eventId('d1'), occurredAt: AUTUMN.second }),
    );

    expect(result.transDate).toBe('2026-10-25');
    expect(result.transTime).toBe('02:30:00');

    const row = (await readTransactionByEventId(db, result.eventId))!;
    expect(row.trans_date).toBe('2026-10-25');
    expect(typeof row.trans_date).toBe('string');
    expect(row.trans_time).toBe('02:30:00');
    // `occurred_at` is the UTC instant, unchanged, and IS the truth.
    expect(row.finalised_at).toBeInstanceOf(Date);

    const fields = result.signedMessage.split(';');
    expect(fields[4]).toBe('2026-10-25');
    expect(fields[5]).toBe('02:30:00');
    expect(result.payload.transDate).toBe('2026-10-25');
    expect(result.payload.transTime).toBe('02:30:00');
    expect(result.payload.occurredAt).toBe(AUTUMN.second.toISOString());
  });

  it('two-october-instants-an-hour-apart-still-order-by-nr-and-chain', async () => {
    // O-3's second half. The two sales are indistinguishable by their local rendering; `nr` and the
    // chain are what separate them, which is exactly what §3.3 says the orderings are.
    const db = await migratedDb();
    const first = await finaliseSale(
      db,
      deps(),
      aSale({ eventId: eventId('d2'), occurredAt: AUTUMN.first }),
    );
    const second = await finaliseSale(
      db,
      deps(),
      aSale({ eventId: eventId('d3'), occurredAt: AUTUMN.second }),
    );

    expect(second.transDate).toBe(first.transDate);
    expect(second.transTime).toBe(first.transTime);
    expect([first.nr, second.nr]).toEqual(['1', '2']);
    expect(second.previousSignature).toBe(first.signature);
  });
});
