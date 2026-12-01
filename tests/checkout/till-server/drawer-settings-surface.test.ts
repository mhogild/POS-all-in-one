/**
 * Item 7, U-D8b: the `apps/` half of AC-Z.31/AC-Z.54 (D-699, D-901, D-931; PLAN §U-D8b).
 *  - AC-Z.54 type half: no request/response DTO in `apps/till/shared/` and no route handler names
 *    `requireDrawerSession` or `standardFloat`; the only place the option appears in `apps/till` is boot.ts's
 *    literal `requireDrawerSession: true` (flipped on by U-D12, D-670/D-711; no env var, argv flag or CLI — D-421 unchanged, no new route).
 *  - `ApiErrorDto.code` is the `CheckoutErrorCode` union, so it carries `DRAWER_NOT_OPEN`; server.ts maps it 409.
 *  - D-699: a confirm-close and a cash finalise issued together through ONE shared runner never interleave —
 *    the finalise either sees the open session or is refused `DRAWER_NOT_OPEN`; never a state inconsistency.
 * PGlite only (PG17-unproven). The till web app has its own package; its tests are not in CI (U-K4a).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import type { ApiErrorDto } from '../../../apps/till/shared/api';
import { toErrorReply } from '../../../apps/till/server/server';
import { CheckoutError } from '../../../src/checkout/errors';
import { createDrawerService } from '../../../src/drawer/service';
import type { OpenOrdersView, SerialRunner } from '../../../src/drawer/types';
import { closeAll, ID } from '../../core/finalise-fixture';
import { count, harness, type Harness } from '../checkout-fixture';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CASH = { method: 'cash' } as const;
const noOrders: OpenOrdersView = { count: 0, openValueMinor: 0n, takenLegsMinor: 0n, latestStartedOrderId: null, orders: [] };
const T0 = new Date('2026-06-01T08:00:00.000Z');

let h: Harness;
beforeEach(async () => { h = await harness(); }, 120_000);
afterAll(closeAll);

const sharedRunner = (): SerialRunner => {
  let chain: Promise<unknown> = Promise.resolve();
  return (fn) => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };
};

describe('U-D8b · AC-Z.54 surface scan (source of truth, not a re-read of tests)', () => {
  it('no DTO in apps/till/shared and no route handler names requireDrawerSession or standardFloat', () => {
    for (const f of ['apps/till/shared/api.ts', 'apps/till/shared/dto.ts', 'apps/till/server/routes.ts']) {
      const text = readFileSync(`${ROOT}${f}`, 'utf8');
      expect(text, f).not.toContain('requireDrawerSession');
      expect(text, f).not.toContain('standardFloat');
    }
    // boot.ts is the ONLY apps/till file that names the option, and only as the literal `true`
    // (U-D12 flipped it on, D-670/D-711; still no env var, argv flag or CLI — AC-Z.54)
    const boot = readFileSync(`${ROOT}apps/till/server/boot.ts`, 'utf8');
    expect(boot).toContain('requireDrawerSession: true');
    expect(boot.replace('requireDrawerSession: true', '')).not.toContain('requireDrawerSession');   // every occurrence is the literal `true`
    // U-D11 passes the host option as the literal `null` (not configured, D-658); no other value may appear (AC-Z.54)
    expect(boot).toContain('standardFloatMinor: null');
    expect(boot.replace('standardFloatMinor: null', '')).not.toContain('standardFloatMinor');
    // U-A4b (D-1128) owns the ONE correction route; U-D11/U-D13 (7-A = A) own the day-end + download routes in their own modules
    const routes = readFileSync(`${ROOT}apps/till/server/routes.ts`, 'utf8');
    expect(routes).toMatch(/\/api\/drawer/);
    expect(routes.match(/\/api\/corrections/g)).toHaveLength(1);
    expect(routes).not.toMatch(/\/api\/(void|refund|discount)/);
    for (const f of ['apps/till/server/routes/day-end.ts', 'apps/till/server/routes/z-download.ts']) {
      const r = readFileSync(`${ROOT}${f}`, 'utf8');
      expect(r, f).not.toMatch(/\/api\/(correction|void|refund|discount)/);
      expect(r, f).not.toContain('requireDrawerSession');
      expect(r, f).not.toContain('standardFloat');
    }
    expect(readFileSync(`${ROOT}apps/till/server/routes/day-end.ts`, 'utf8')).toMatch(/\/api\/drawer/);
  });

  it("ApiErrorDto.code carries DRAWER_NOT_OPEN: 'DRAWER_NOT_OPEN' is a CheckoutErrorCode (row 65) and a legal code value", () => {
    // type-level pin: the code union includes the U-D8 code (a compile error here fails typecheck)
    type Pin = 'DRAWER_NOT_OPEN' extends import('../../../src/checkout/errors').CheckoutErrorCode ? true : never;
    const pin: Pin = true;
    expect(pin).toBe(true);
    const dto: ApiErrorDto = { code: 'DRAWER_NOT_OPEN', messageDa: 'Åbn kassen før kontant betaling.' };
    expect(dto.code).toBe('DRAWER_NOT_OPEN');
  });

  it('server.ts maps DRAWER_NOT_OPEN to 409 with the error\'s own Danish text (D-436 (3))', () => {
    const reply = toErrorReply(new CheckoutError('DRAWER_NOT_OPEN', 'Åbn kassen før kontant betaling.', 'detail'));
    expect(reply.status).toBe(409);
    expect(reply.body).toEqual({ code: 'DRAWER_NOT_OPEN', messageDa: 'Åbn kassen før kontant betaling.' });
  });
});

describe('U-D8b · D-699 shared runner: a close and a cash finalise never interleave', () => {
  it('together through one runner the finalise either finalises (session was open) or is refused DRAWER_NOT_OPEN — never a state fault', async () => {
    const serial = sharedRunner();
    const drawer = createDrawerService({
      companyId: ID.company, cashRegisterId: ID.register, db: h.db, sessions: h.kit.registry, locationId: ID.location,
      clock: () => T0, standardFloatMinor: null, openOrders: async () => noOrders, serial,
    });
    const s = h.service({ requireDrawerSession: true, serial });
    await drawer.openDrawer(h.op, { floatMinor: 80000n });
    await s.addLine(h.line('Croissant'));
    const probe = await drawer.submitCount(h.op, { countedMinor: 0n });
    await drawer.submitCount(h.op, { countedMinor: probe.expectedMinor });
    const [closeRes, finRes] = await Promise.allSettled([drawer.confirmClose(h.op, {}), s.finalise(CASH)]);
    expect(closeRes.status).toBe('fulfilled');                       // the close always lands
    if (finRes.status === 'fulfilled') {
      expect((finRes.value as { status: string }).status).toBe('finalised');   // finalise ran while the session was open
      expect(await count(h.db, 'journal_transaction')).toBe(1);
    } else {
      expect(finRes.reason).toBeInstanceOf(CheckoutError);            // close ran first: the gate refuses cash
      expect((finRes.reason as CheckoutError).code).toBe('DRAWER_NOT_OPEN');
      expect((finRes.reason as CheckoutError).messageDa).toBe('Åbn kassen før kontant betaling.');
      expect(await count(h.db, 'journal_transaction')).toBe(0);       // the refusal journalled nothing
    }
    expect(await count(h.db, `journal_event WHERE event_type = 'drawer.closed'`)).toBe(1);
  });
});
