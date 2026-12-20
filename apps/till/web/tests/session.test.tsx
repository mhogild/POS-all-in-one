// U-A7c in jsdom (PLAN-AUTH-UNITS §4.3 AC 8, SA-6): the bearer is attached to same-origin /api/ paths only; the token is
// dropped on Lås, Skift, any 401 and the idle mirror; the digit buffer is cleared on submit, cancel and every refusal; a
// failed sign-in is never retried; nothing lands in web storage; the idle mirror sends no request. These tests are NOT in CI.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeTillApi } from '../src/api/fake';
import { createHttpTillApi } from '../src/api/http';
import { bearerHeaders, dropToken, hasToken, isSameOriginApiPath, onSignedOutByServer, setTokenForTest, signIn, signOut } from '../src/api/session';
import { PinPad } from '../src/ui/PinPad';
import { App } from '../src/ui/App';
import { TEST_VIEW } from './view';

const ANNA = '0b1c1f6a-0000-4000-8000-000000000001';
const BO = '0b1c1f6a-0000-4000-8000-000000000002';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const session = (id: string, name: string, idleSeconds = 60) => ({ token: `tok-${id}`, operator: { employeeId: id, displayName: name, role: 'staff' }, idleSeconds });

interface Call { url: string; method: string; auth: string | undefined; body: string | undefined }
/** A fake till server: routes by path; `signIn` decides the sign-in answer. */
function fakeServer(opts: { signIn?: (body: { employeeId: string; pin: string }) => Response; idleSeconds?: number } = {}) {
  const calls: Call[] = [];
  const impl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url: String(url), method: init?.method ?? 'GET', auth: headers['Authorization'], body: typeof init?.body === 'string' ? init.body : undefined });
    if (String(url) === '/api/staff/tiles') return json(200, { tiles: [{ employeeId: ANNA, displayName: 'Anna D.' }, { employeeId: BO, displayName: 'Bo D.' }] });
    if (String(url) === '/api/session/sign-in') {
      const b = JSON.parse(String(init!.body)) as { employeeId: string; pin: string };
      return opts.signIn ? opts.signIn(b) : b.pin === '4827' ? json(200, session(b.employeeId, b.employeeId === ANNA ? 'Anna D.' : 'Bo D.', opts.idleSeconds)) : json(401, { code: 'PIN_REJECTED', messageDa: 'x' });
    }
    if (String(url) === '/api/session/sign-out') return json(200, {});
    return json(401, { code: 'NOT_SIGNED_IN', messageDa: 'Log ind.' });
  });
  return { calls, impl: impl as unknown as typeof fetch };
}
const tapEl = async (el: Element) => act(async () => void fireEvent.click(el));
const digits = async (pin: string) => {
  for (const d of pin) await tapEl(screen.getByTestId(`pin-${d}`));
};
const dots = () => screen.getByTestId('pin-dots').getAttribute('aria-label');
async function toPad(name = 'Anna D.') {
  await tapEl((await screen.findAllByTestId('staff-tile')).find((t) => t.textContent?.includes(name))!);
}
const fakeApi = () => createFakeTillApi(TEST_VIEW, { empId: 'EMP-ANNA' });

beforeEach(() => dropToken());
afterEach(() => {
  cleanup();
  dropToken();
});

describe('bearer attachment (AC 8)', () => {
  it('goes only to same-origin /api/ paths', () => {
    setTokenForTest('abc');
    expect(bearerHeaders('/api/order')).toEqual({ Authorization: 'Bearer abc' });
    for (const p of ['https://evil.example/api/order', '//evil.example/api/order', '/assets/app.js', 'api/order', '/apix', '/']) {
      expect(isSameOriginApiPath(p), p).toBe(false);
      expect(bearerHeaders(p), p).toEqual({});
    }
    dropToken();
    expect(bearerHeaders('/api/order')).toEqual({});
  });

  it('http.ts sends the bearer on every call, and a 401 NOT_SIGNED_IN drops the token and notifies the app', async () => {
    const { calls, impl } = fakeServer();
    const api = createHttpTillApi(impl);
    setTokenForTest('abc');
    const heard = vi.fn();
    const off = onSignedOutByServer(heard);
    await expect(api.order()).rejects.toMatchObject({ code: 'NOT_SIGNED_IN' });
    expect(calls).toHaveLength(1); // a 401 is not retried
    expect(calls[0]!.auth).toBe('Bearer abc');
    expect(hasToken()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    off();
  });
});

describe('PinPad digit buffer', () => {
  const mount = (over: Partial<Parameters<typeof PinPad>[0]> = {}) => {
    const onSubmit = vi.fn();
    const onCancel = vi.fn();
    const r = render(<PinPad name="Anna D." disabled={false} busy={false} message={null} onSubmit={onSubmit} onCancel={onCancel} {...over} />);
    return { onSubmit, onCancel, ...r };
  };

  it('masks the digits, holds no input, caps at 6, and OK needs 4', async () => {
    const { onSubmit } = mount();
    expect(document.querySelectorAll('input')).toHaveLength(0);
    await digits('123');
    await tapEl(screen.getByTestId('pin-ok'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByTestId('pin-ok').getAttribute('aria-disabled')).toBe('true');
    await digits('45678');
    expect(dots()).toBe('6 cifre indtastet');
    expect(screen.getByTestId('pin-dots').textContent).toBe(''); // masked: the dots carry no digits
    await tapEl(screen.getByTestId('pin-ok'));
    expect(onSubmit).toHaveBeenCalledWith('123456');
  });

  it('is cleared on submit, on cancel and when disabled', async () => {
    const { onSubmit, onCancel, rerender } = mount();
    await digits('4827');
    await tapEl(screen.getByTestId('pin-ok'));
    expect(onSubmit).toHaveBeenCalledWith('4827');
    expect(dots()).toBe('Ingen cifre indtastet');
    await digits('12');
    await tapEl(screen.getByTestId('pin-cancel'));
    expect(onCancel).toHaveBeenCalled();
    expect(dots()).toBe('Ingen cifre indtastet');
    await digits('12');
    rerender(<PinPad name="Anna D." disabled busy={false} message={null} onSubmit={onSubmit} onCancel={onCancel} />);
    expect(dots()).toBe('Ingen cifre indtastet');
    await digits('9'); // ignored while disabled
    expect(dots()).toBe('Ingen cifre indtastet');
  });

  it('Enter submits even when a pad key has focus after a click (it does not press that key)', async () => {
    const { onSubmit } = mount();
    await digits('4827');
    const key = screen.getByTestId('pin-7');
    key.focus();
    await act(async () => void fireEvent.keyDown(key, { key: 'Enter' }));
    expect(onSubmit).toHaveBeenCalledWith('4827');
    expect(dots()).toBe('Ingen cifre indtastet'); // submitted, not a fifth digit
  });

  it('takes digits, Backspace, Enter and Escape from the keyboard', async () => {
    const { onSubmit, onCancel } = mount();
    for (const key of ['4', '8', '2', '7', '9', 'Backspace']) await act(async () => void fireEvent.keyDown(window, { key }));
    await act(async () => void fireEvent.keyDown(window, { key: 'Enter' }));
    expect(onSubmit).toHaveBeenCalledWith('4827');
    await act(async () => void fireEvent.keyDown(window, { key: 'Escape' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('App flow', () => {
  it('tiles -> wrong PIN (buffer cleared) -> right PIN -> the till with the operator, token held in memory only', async () => {
    const { calls, impl } = fakeServer();
    render(<App fetchImpl={impl} makeApi={fakeApi} />);
    await toPad();
    await digits('1111');
    await tapEl(screen.getByTestId('pin-ok'));
    await waitFor(() => expect(screen.getByTestId('pin-message').textContent).toBe('Forkert PIN'));
    expect(dots()).toBe('Ingen cifre indtastet');
    await digits('4827');
    await tapEl(screen.getByTestId('pin-ok'));
    expect((await screen.findByTestId('operator')).textContent).toBe('Anna D.');
    expect(hasToken()).toBe(true);
    expect(JSON.stringify({ ...localStorage })).toBe('{}');
    expect(JSON.stringify({ ...sessionStorage })).toBe('{}');
    expect(document.cookie).toBe('');
    // the PIN went out exactly twice, only in the sign-in body, with exactly two keys
    const signIns = calls.filter((c) => c.url === '/api/session/sign-in');
    expect(signIns.map((c) => Object.keys(JSON.parse(c.body!)).sort())).toEqual([['employeeId', 'pin'], ['employeeId', 'pin']]);
    expect(calls.filter((c) => c.url !== '/api/session/sign-in').every((c) => !(c.body ?? '').includes('4827'))).toBe(true);
    expect(calls.find((c) => c.url === '/api/staff/tiles')!.auth).toBeUndefined();
  });

  it('423 and 429 disable the pad with their messages; 429 re-enables itself', async () => {
    const until = new Date(Date.now() + 60_000).toISOString();
    let n = 0;
    const { impl } = fakeServer({ signIn: () => (++n === 1 ? json(429, { code: 'REGISTER_THROTTLED', messageDa: 'x', retryAfterMs: 150 }) : json(423, { code: 'EMPLOYEE_LOCKED', messageDa: 'x', lockedUntil: until })) });
    render(<App fetchImpl={impl} makeApi={fakeApi} />);
    await toPad();
    await digits('1111');
    await tapEl(screen.getByTestId('pin-ok'));
    await waitFor(() => expect(screen.getByTestId('pin-message').textContent).toBe('Vent et øjeblik'));
    expect(screen.getByTestId('pin-5').getAttribute('aria-disabled')).toBe('true');
    await waitFor(() => expect(screen.getByTestId('pin-5').getAttribute('aria-disabled')).toBeNull());
    await digits('1111');
    await tapEl(screen.getByTestId('pin-ok'));
    await waitFor(() => expect(screen.getByTestId('pin-message').textContent).toMatch(/^Låst til \d\d:\d\d$/));
    expect(screen.getByTestId('pin-5').getAttribute('aria-disabled')).toBe('true');
    await tapEl(screen.getByTestId('pin-cancel'));
    expect((await screen.findAllByTestId('staff-tile'))[0]!.textContent).toMatch(/Låst til \d\d:\d\d/);
  });

  it('a network failure is shown and never retried (SA-6 (2))', async () => {
    const impl = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url) === '/api/staff/tiles') return json(200, { tiles: [{ employeeId: ANNA, displayName: 'Anna D.' }] });
      throw new TypeError('Failed to fetch');
    });
    render(<App fetchImpl={impl as unknown as typeof fetch} makeApi={fakeApi} />);
    await toPad();
    await digits('4827');
    await tapEl(screen.getByTestId('pin-ok'));
    await waitFor(() => expect(screen.getByTestId('pin-message').textContent).toBe('Noget gik galt. Prøv igen.'));
    expect(impl.mock.calls.filter((c) => String(c[0]) === '/api/session/sign-in')).toHaveLength(1);
    expect(dots()).toBe('Ingen cifre indtastet');
    expect(hasToken()).toBe(false);
  });

  const signedIn = async (opts: Parameters<typeof fakeServer>[0] = {}) => {
    const s = fakeServer(opts);
    render(<App fetchImpl={s.impl} makeApi={fakeApi} />);
    await toPad();
    await digits('4827');
    await tapEl(screen.getByTestId('pin-ok'));
    await screen.findByTestId('operator');
    return s;
  };

  for (const shown of [true, false]) {
    it(`U-T4c: money to give back on a sold order (${shown ? 'sale shown' : 'sale not showable'}) is still on screen after Lås and a new sign-in`, async () => {
      const fake = fakeApi();
      const text = 'Giv kontantbeløbet tilbage.';
      let sold: Awaited<ReturnType<typeof fake.order>> | null = null;
      const api = { ...fake, order: async () => sold ?? fake.order(), finalise: async () => {
        const open = await fake.order();
        const r = await fake.finalise((await fake.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
        sold = shown ? { ...r.order, sale: { ...r.order.sale!, replayed: true }, noticeDa: text } : { ...open, noticeDa: text };
        if (!shown) return Promise.reject({ code: 'CHECK_PAYMENT', messageDa: text });
        return { ...r, order: sold } as typeof r;
      } };
      const makeApi = () => api;
      render(<App fetchImpl={fakeServer().impl} makeApi={makeApi} />);
      const enter = async () => {
        await toPad();
        await digits('4827');
        await tapEl(screen.getByTestId('pin-ok'));
        await screen.findByTestId('operator');
      };
      await enter();
      await tapEl((await screen.findAllByTestId('tile')).find((t) => t.textContent?.includes('Kage'))!);
      await tapEl(screen.getByTestId('tender-cash'));
      await tapEl(screen.getByTestId('cash-exact'));
      await tapEl(screen.getByTestId('commit'));
      expect(screen.getByTestId('payment-notice').textContent).toBe(text);
      await tapEl(screen.getByTestId('lock'));
      await screen.findByTestId('tiles-screen');
      await enter();
      expect((await screen.findByTestId('payment-notice')).textContent).toBe(text);
      expect(screen.queryByTestId('tender-panel')).toBeNull();   // nothing invites a second payment
    });
  }

  it('Skift medarbejder drops the token before the tiles show, with no request and no notice', async () => {
    const { calls } = await signedIn();
    const before = calls.length;
    await tapEl(screen.getByTestId('switch'));
    expect(screen.getByTestId('tiles-screen')).toBeTruthy();
    expect(hasToken()).toBe(false);
    expect(screen.getByTestId('signin-notice').textContent).toBe('');
    expect(calls.slice(before).map((c) => c.url)).toEqual(['/api/staff/tiles']);
  });

  it('Lås signs out on the server, then drops the token', async () => {
    const { calls } = await signedIn();
    await tapEl(screen.getByTestId('lock'));
    await screen.findByTestId('tiles-screen');
    const out = calls.find((c) => c.url === '/api/session/sign-out')!;
    expect(out.auth).toBe('Bearer tok-' + ANNA);
    expect(out.body).toBe('{}');
    expect(hasToken()).toBe(false);
  });

  it('Lås drops the token even when the sign-out call fails', async () => {
    setTokenForTest('abc');
    const impl = vi.fn(async () => {
      throw new TypeError('offline');
    });
    await signOut(impl as unknown as typeof fetch);
    expect(hasToken()).toBe(false);
  });

  it('a 401 NOT_SIGNED_IN from any call returns to the tiles with "Du er logget ud." and drops the token', async () => {
    const s = fakeServer();
    // the real http client against the fake server: /api/view answers 401
    render(<App fetchImpl={s.impl} />);
    await toPad();
    await digits('4827');
    await tapEl(screen.getByTestId('pin-ok'));
    await screen.findByTestId('tiles-screen');
    expect(screen.getByTestId('signin-notice').textContent).toBe('Du er logget ud.');
    expect(hasToken()).toBe(false);
  });

  it('the idle mirror returns to the tiles after idleSeconds and sends nothing', async () => {
    const { calls } = await signedIn({ idleSeconds: 0.15 });
    const before = calls.length;
    await screen.findByTestId('tiles-screen', undefined, { timeout: 2000 });
    expect(screen.getByTestId('signin-notice').textContent).toBe('Du er logget ud.');
    expect(hasToken()).toBe(false);
    expect(calls.slice(before).map((c) => c.url)).toEqual(['/api/staff/tiles']); // only the tile list the new screen loads
  });

  it('a touch resets the idle mirror', async () => {
    await signedIn({ idleSeconds: 0.4 });
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 150));
      await act(async () => void fireEvent.pointerDown(document.body));
    }
    expect(screen.queryByTestId('tiles-screen')).toBeNull();
    await screen.findByTestId('tiles-screen', undefined, { timeout: 2000 });
  });
});

describe('sign-in client', () => {
  it('a successful sign-in returns the operator and idle rule, not the token', async () => {
    const { impl } = fakeServer();
    const r = await signIn(ANNA, '4827', impl);
    expect(r).toEqual({ kind: 'ok', operator: { employeeId: ANNA, displayName: 'Anna D.', role: 'staff' }, idleSeconds: 60 });
    expect(JSON.stringify(r)).not.toContain('tok-');
    expect(hasToken()).toBe(true);
  });
});

describe('the fake receipt prints the empId', () => {
  it('Ekspedient is the signed-in employee empId, as the real receipt prints it (default stays the old fixture label)', async () => {
    const a = createFakeTillApi(TEST_VIEW, { empId: 'EMP-ANNA' });
    const p = TEST_VIEW.categories[0]!.products[0]!;
    await a.addLine({ productId: p.productId, variantId: p.variants[0]!.variantId, optionIds: [], quantity: 1 });
    const r = await a.finalise((await a.order()).orderId, { method: 'cash' });
    if (r.status !== 'finalised') throw new Error('declined');
    expect(r.order.sale!.receiptText).toContain(`${'Ekspedient'.padEnd(12)}EMP-ANNA`);
  });
});
