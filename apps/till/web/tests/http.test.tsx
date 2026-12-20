// U-K5b in jsdom: the HTTP client (one Idempotency-Key per call, re-sent unchanged on a retry after a lost
// response; errors carry only { code, messageDa }), D-434 (B) "registered, receipt unavailable" with the
// till's own change, and D-432's own arming style for "Næste ordre".
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TillApi } from '../../shared/api';
import { createFakeTillApi } from '../src/api/fake';
import { createHttpTillApi } from '../src/api/http';
import { NEXT_GUARD_MS } from '../src/ui/Final';
import { Till } from '../src/ui/Till';
import { TEST_VIEW } from './view';

afterEach(cleanup);

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('createHttpTillApi', () => {
  it('a mutating call sends JSON with one Idempotency-Key, and a retry after a lost response re-sends the SAME key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let n = 0;
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), init: init! });
      if (++n === 1) throw new TypeError('Failed to fetch'); // the response was lost
      return ok({ orderId: 'o', status: 'open', lines: [], totalIncl: '0', sale: null });
    });
    const api = createHttpTillApi(fetchImpl as typeof fetch);
    await api.addLine({ productId: 'p', variantId: 'v', optionIds: [], quantity: 1 });
    expect(calls).toHaveLength(2);
    const keys = calls.map((c) => (c.init.headers as Record<string, string>)['Idempotency-Key']);
    expect(keys[0]).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    expect(keys[1]).toBe(keys[0]);
    expect(calls[0]!.url).toBe('/api/order/lines');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    await api.clear('o1');
    expect((calls[2]!.init.headers as Record<string, string>)['Idempotency-Key']).not.toBe(keys[0]); // a new call, a new key
  });

  it('the route paths are the server’s', async () => {
    const urls: string[] = [];
    const api = createHttpTillApi((async (u: RequestInfo | URL) => (urls.push(String(u)), ok({}))) as typeof fetch);
    await api.view(); await api.order(); await api.updateLine('l1', { quantity: 2 }); await api.removeLine('l1');
    await api.finalise('o1', { method: 'cash' }); await api.next();
    expect(urls).toEqual(['/api/view', '/api/order', '/api/order/lines/l1/update', '/api/order/lines/l1/remove', '/api/order/finalise', '/api/order/next']);
  });

  it('U-T9: finalise and clear name the order on screen; the open-order calls use the server’s paths and bodies, and a 202 leg resolves with its outcome', async () => {
    const sent: [string, string, unknown][] = [];
    const outcome = { status: 'approved-not-recorded', reasonDa: 'Giv kontantbeløbet tilbage.' };
    const api = createHttpTillApi((async (u: RequestInfo | URL, init?: RequestInit) => {
      sent.push([init!.method!, String(u), init!.body === undefined ? undefined : JSON.parse(init!.body as string)]);
      return String(u).endsWith('/legs') ? new Response(JSON.stringify(outcome), { status: 202 }) : ok({});
    }) as typeof fetch);
    await api.finalise('o1', { method: 'cash', given: '5000' }); await api.clear('o1');
    await api.openOrders(); await api.newOrder(); await api.park(); await api.park('7'); await api.resume('o2');
    const leg = { orderId: 'o1', legId: 'l1', target: { kind: 'order' }, amount: { kind: 'remaining' }, tender: { method: 'cash' } } as const;
    expect(await api.takeLeg(leg)).toEqual(outcome);
    expect(sent).toEqual([
      ['POST', '/api/order/finalise', { orderId: 'o1', tender: { method: 'cash', given: '5000' } }], ['POST', '/api/order/clear', { orderId: 'o1' }],
      ['GET', '/api/orders', undefined], ['POST', '/api/orders/new', {}], ['POST', '/api/orders/park', {}], ['POST', '/api/orders/park', { label: '7' }],
      ['POST', '/api/orders/o2/resume', {}], ['POST', '/api/order/legs', leg],
    ]);
  });

  it('a refusal rejects with exactly { code, messageDa }; anything else, or a dead network, with a generic Danish one', async () => {
    const refused = createHttpTillApi((async () => new Response(JSON.stringify({ code: 'ORDER_LOCKED', messageDa: 'Låst.', extra: 'x' }), { status: 409 })) as typeof fetch);
    await expect(refused.clear('o1')).rejects.toEqual({ code: 'ORDER_LOCKED', messageDa: 'Låst.' });
    const html = createHttpTillApi((async () => new Response('<h1>oops</h1>', { status: 500 })) as typeof fetch);
    await expect(html.order()).rejects.toEqual({ code: 'NETWORK', messageDa: 'Noget gik galt. Prøv igen.' });
    const dead = vi.fn(async () => { throw new TypeError('down'); });
    await expect(createHttpTillApi(dead as typeof fetch).order()).rejects.toEqual({ code: 'NETWORK', messageDa: 'Noget gik galt. Prøv igen.' });
    expect(dead).toHaveBeenCalledTimes(3);
  });
});

const tap = async (el: Element) => act(async () => void fireEvent.click(el));
const tile = (name: string) => screen.getAllByTestId('tile').find((t) => t.textContent?.includes(name))!;
async function mount(api: TillApi) {
  render(<Till api={api} />);
  await screen.findByRole('navigation', { name: 'Kategorier' });
}

describe('D-434 (B): recorded in the journal, receipt unavailable', () => {
  for (const code of ['RECEIPT_MISSING', 'ORDER_LOCKED']) {
    it(`${code} on finalise locks on "Salget er registreret …" with the till's own change, until Næste ordre`, async () => {
      const fake = createFakeTillApi(TEST_VIEW);
      const next = vi.fn(fake.next);
      await mount({ ...fake, finalise: () => Promise.reject({ code, messageDa: 'x' }), next: async () => (next(), fake.order()) });
      await tap(tile('Kage'));
      await tap(screen.getByTestId('tender-cash'));
      await act(async () => void fireEvent.change(screen.getByTestId('cash-given'), { target: { value: '50' } }));
      await tap(screen.getByTestId('commit'));
      expect(screen.getByTestId('recorded-msg').textContent).toBe('Salget er registreret — kvittering ikke tilgængelig — tryk Næste ordre');
      expect(screen.getByTestId('change').textContent).toBe('23,00 kr'); // 50 − 27,00 (rounded down)
      expect(document.querySelector('.toast')).toBeNull();
      expect(screen.queryByTestId('tender-panel')).toBeNull();
      await tap(tile('Kage'));
      expect(document.querySelector('.toast')?.textContent).toBe('Salget er afsluttet. Tryk “Næste ordre” for at starte en ny.');
      expect(screen.getAllByTestId('basket-line')).toHaveLength(1);
      await act(() => new Promise((r) => setTimeout(r, NEXT_GUARD_MS + 50)));
      await tap(screen.getByTestId('next'));
      expect(next).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('recorded-block')).toBeNull();
      expect(screen.getByTestId('tender-panel')).toBeTruthy();
    });
  }

  for (const shown of [true, false]) {
    it(`U-T4c: cash on an order already sold (${shown ? 'the sale shown' : 'CHECK_PAYMENT'}): the notice stays until Næste ordre, with no change and no "Betalt: Kontant"`, async () => {
      const fake = createFakeTillApi(TEST_VIEW);
      const text = 'Giv kontantbeløbet tilbage.';
      let sold = true;
      await mount({ ...fake, finalise: async () => {
        if (!sold) return fake.finalise((await fake.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
        sold = false;
        if (!shown) return Promise.reject({ code: 'CHECK_PAYMENT', messageDa: text });
        const r = await fake.finalise((await fake.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
        const sale = { ...r.order.sale!, replayed: true, change: '2300' };   // a lost answer: its change is still on the sale
        return { ...r, order: { ...r.order, sale, noticeDa: text } } as typeof r;
      }, next: shown ? fake.next : async () => fake.clear((await fake.order()).orderId) });
      const payCash = async () => {
        await tap(tile('Kage'));
        await tap(screen.getByTestId('tender-cash'));
        await act(async () => void fireEvent.change(screen.getByTestId('cash-given'), { target: { value: '50' } }));
        await tap(screen.getByTestId('commit'));
      };
      await payCash();
      expect(screen.getByTestId('payment-notice').textContent).toBe(text);
      expect(screen.getByTestId('payment-notice').getAttribute('role')).toBe('alert');
      expect(screen.queryByTestId('change')).toBeNull();
      expect(screen.queryByText('Betalt: Kontant')).toBeNull();
      expect(screen.queryByTestId('receipt') !== null).toBe(shown);
      await act(() => new Promise((r) => setTimeout(r, NEXT_GUARD_MS + 50)));
      expect(screen.getByTestId('payment-notice')).toBeTruthy();
      await tap(screen.getByTestId('next'));
      expect(screen.queryByTestId('payment-notice')).toBeNull();
      await payCash();                                   // the next sale carries nothing over
      expect(screen.queryByTestId('payment-notice')).toBeNull();
    });
  }

  it('U-T4c: a declined card on a sale already paid in cash does not say it was paid by card', async () => {
    const fake = createFakeTillApi(TEST_VIEW);
    await mount({ ...fake, finalise: async () => {
      const r = await fake.finalise((await fake.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
      return { ...r, order: { ...r.order, sale: { ...r.order.sale!, replayed: true } } } as typeof r;
    } });
    await tap(tile('Kage'));
    await tap(screen.getByTestId('tender-card'));
    await tap(screen.getByTestId('card-declined'));
    expect(screen.getByTestId('final-block')).toBeTruthy();
    expect(screen.queryByText(/^Betalt:/)).toBeNull();
  });

  it('card: the recorded state has no change row (R-6 FINALISE_REFUSED copy stays in tender.test)', async () => {
    const fake = createFakeTillApi(TEST_VIEW);
    await mount({ ...fake, finalise: () => Promise.reject({ code: 'RECEIPT_MISSING', messageDa: 'x' }) });
    await tap(tile('Kage'));
    await tap(screen.getByTestId('tender-card'));
    await tap(screen.getByTestId('card-approved'));
    await tap(screen.getByTestId('commit'));
    expect(screen.getByTestId('recorded-msg')).toBeTruthy();
    expect(screen.queryByTestId('change')).toBeNull();
  });
});

describe('U-T9: the server has another order open than the one on screen', () => {
  for (const how of ['finalise', 'clear'] as const) {
    it(`${how}: the text is shown, the screen changes to the order that is open, and nothing is locked or chosen`, async () => {
      const fake = createFakeTillApi(TEST_VIEW);
      await mount(fake);
      await tap(tile('Kage'));
      const old = (await fake.order()).orderId;
      await fake.clear(old);                                        // behind the screen's back: that order is gone …
      await fake.addLine({ productId: 'p-kage', variantId: 'v-kage', optionIds: [], quantity: 1 });
      await fake.finalise((await fake.order()).orderId, { method: 'card-manual', confirmation: 'approved' });
      const open = await fake.next();                               // … and another one is open
      expect(open.orderId).not.toBe(old);
      expect(screen.getAllByTestId('basket-line')).toHaveLength(1);
      if (how === 'finalise') {
        await tap(screen.getByTestId('tender-card'));
        await tap(screen.getByTestId('card-approved'));
        await tap(screen.getByTestId('commit'));
      } else {
        await tap(screen.getByTestId('clear'));
      }
      expect(await screen.findByText(/Ordren på skærmen er ikke længere den/)).toBeTruthy();
      // money may have been taken: the text stays over the till until staff confirm it; "Ryd ordre" only needs the toast
      expect(screen.queryByTestId('money-notice') !== null).toBe(how === 'finalise');
      if (how === 'finalise') {
        await tap(screen.getByTestId('money-notice-done'));
        expect(screen.queryByTestId('money-notice')).toBeNull();
      }
      await tap(tile('Kage'));   // a line again, so the tender shows
      expect(screen.queryByTestId('card-approved'), 'no tender is chosen').toBeNull();
      await tap(screen.getByTestId('clear'));
      expect(screen.queryAllByTestId('basket-line')).toHaveLength(0);
      expect(screen.queryByTestId('recorded-block')).toBeNull();
      expect(screen.queryByTestId('final-block')).toBeNull();
    });
  }
});

describe('D-432 polish', () => {
  it('"Næste ordre" carries its own arming style for the guard window, then the plain primary style', async () => {
    await mount(createFakeTillApi(TEST_VIEW));
    await tap(tile('Kage'));
    await tap(screen.getByTestId('tender-cash'));
    await tap(screen.getByTestId('cash-exact'));
    await tap(screen.getByTestId('commit'));
    const next = screen.getByTestId('next');
    expect(next.className).toContain('arming');
    expect(next.getAttribute('aria-disabled')).toBe('true');
    await act(() => new Promise((r) => setTimeout(r, NEXT_GUARD_MS + 50)));
    expect(next.className).not.toContain('arming');
    expect(next.getAttribute('aria-disabled')).toBe('false');
  });
});
