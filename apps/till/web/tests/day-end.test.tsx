// U-D12 — the day-end screens in jsdom against the in-browser fake (PLAN §U-D12): the entry points on the
// till screen, the blind count (NO expected figure anywhere in the DOM), the variance/reason/confirm flow,
// the X and Z screens with the provisional banner, and every SPEC 5.1 err.* rendering (each refusal shows
// the server's messageDa — the fake answers with the same Danish strings the server sends, AC-Z.49).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiErrorDto, TillApi } from '../../shared/api';
import { createFakeTillApi, type FakeOptions } from '../src/api/fake';
import { COPY } from '../src/copy';
import { DayEnd } from '../src/day-end/DayEnd';
import { Till } from '../src/ui/Till';
import { TEST_VIEW } from './view';

afterEach(cleanup);

const tap = async (el: Element) => act(async () => void fireEvent.click(el));
const fill = async (el: Element, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));
const errText = () => screen.getByTestId('dayend-error').textContent;
/** jsdom has no jest-dom matchers: plain assertions. */
const visible = async (id: string): Promise<HTMLElement> => {
  const el = await screen.findByTestId(id);
  expect(el).toBeTruthy();
  return el;
};
const text = (id: string): string => screen.getByTestId(id).textContent ?? '';
const shows = async (id: string, t: string): Promise<void> => {
  const el = await screen.findByTestId(id);
  expect(el.textContent ?? '').toContain(t);
};
const openDrawer = async (api: TillApi, float = '100000') => api.openDrawer({ floatMinor: float });
const sellCashCola = async (api: TillApi) => {
  await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 }); // 28,00
  return api.finalise((await api.order()).orderId, { method: 'cash' });
};
/** A TillApi that refuses one method with a wire-shaped { code, messageDa }. */
const refuse = (base: TillApi, method: keyof TillApi, code: string, messageDa: string): TillApi => ({
  ...base,
  [method]: () => Promise.reject({ code, messageDa } as ApiErrorDto),
});

describe('U-D12 · entry points and the full close-day flow (fake)', () => {
  it('the till screen offers "Åbn kasse" / "X-rapport" / "Luk dagen" (SPEC 5.1)', async () => {
    render(<Till api={createFakeTillApi(TEST_VIEW)} operator={{ employeeId: 'e-1', displayName: 'Anna D.', role: 'staff' }} />);
    await screen.findByRole('navigation', { name: 'Kategorier' });
    expect(text('dayend-open')).toContain('Åbn kasse');
    expect(text('dayend-x')).toContain('X-rapport');
    expect(text('dayend-close')).toContain('Luk dagen');
  });

  it('AC-Z.48 shape: open 1 000,00 → cash 28,00 → blind count 1 000,00 → variance −28,00 → reason required → reason → Z screen with the provisional banner', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await openDrawer(api);
    await sellCashCola(api); // expected cash = 1 028,00
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);

    // The blind count screen: NO expected figure anywhere in the DOM.
    await visible('de-count');
    expect(document.body.textContent).not.toContain(COPY.deExpected);
    expect(document.body.textContent).not.toContain('1.028,00');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));

    // The variance screen: Forventet / Optalt / Difference, only from the count route's response.
    await visible('de-variance');
    expect(text('de-expected')).toContain('1.028,00 kr');
    expect(text('de-counted')).toContain('1.000,00 kr');
    expect(text('de-diff')).toContain('-28,00 kr');

    // Confirm without a reason → err.reasonRequired (the server's messageDa) → the reason picker.
    await tap(screen.getByTestId('de-confirm'));
    await shows('dayend-error', COPY.deErr.reasonRequired);
    await visible('de-reason');
    expect(text('de-reason-COUNT_ERROR')).toContain('Fejl i optælling');
    expect(text('de-reason-CHANGE_GIVEN')).toContain('Forkert byttepenge givet');
    expect(text('de-reason-TENDER_MISKEYED')).toContain('Forkert betalingsmiddel slået ind');
    expect(text('de-reason-PETTY_CASH')).toContain('Kontanter taget fra kassen (udlæg)');
    expect(text('de-reason-OTHER')).toContain('Anden årsag');
    expect(text('de-reason-UNKNOWN')).toContain('Ukendt årsag');
    await tap(screen.getByTestId('de-reason-OTHER'));
    await tap(screen.getByTestId('de-confirm'));

    // The Z screen: number, provisional banner, tenders.
    await visible('de-z');
    expect(text('de-report-nr')).toContain('Z-nr. 1');
    expect(text('de-provisional')).toContain('Foreløbig – afventer rådgivers bekræftelse');
    expect(screen.getByTestId('de-tenders')).toBeTruthy();
  });

  it('the count screen renders no expected figure: neither the DOM nor any pre-count API answer carries one', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    const stateSpy = vi.spyOn(api, 'drawerState');
    const countSpy = vi.spyOn(api, 'submitCount');
    await openDrawer(api);
    await sellCashCola(api);
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    // The only state read answers { open } alone (AC-Z.54 / D-755) — no figures.
    const st = await api.drawerState();
    expect(Object.keys(st)).toEqual(['open']);
    expect(st.open).toBe(true);
    expect(stateSpy).toHaveBeenCalled();
    expect(countSpy).not.toHaveBeenCalled(); // no count yet → no figure has been requested or shown
    expect(document.body.textContent).not.toContain('Forventet');
    expect(document.body.textContent).not.toContain('1.028,00');
    expect(document.body.textContent).not.toContain('102800');
  });

  it('the X screen: X-nr, provisional banner, tenders (generated on entry)', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await openDrawer(api);
    await sellCashCola(api);
    render(<DayEnd api={api} start="x" onDone={() => undefined} />);
    await visible('de-x-report');
    expect(text('de-report-nr')).toContain('X-nr. 1');
    expect(text('de-provisional')).toContain('Foreløbig – afventer rådgivers bekræftelse');
    expect(screen.queryByTestId('de-open-orders')).toBeNull(); // nothing open: no block
  });

  it('a stored report shows its open orders, their value and what is already paid on them', async () => {
    const base = createFakeTillApi(TEST_VIEW);
    const api: TillApi = { ...base, report: async (id) => { const r = await base.report(id); return { ...r, payload: { ...(r.payload as object), openOrders: { count: 2, openValueMinor: '16000', takenLegsMinor: '5000' } } }; } };
    render(<DayEnd api={api} start="x" onDone={() => undefined} />);
    await visible('de-open-orders');
    expect(text('de-open-orders')).toContain('Åbne ordrer (2)');
    expect(text('de-open-orders')).toContain('160,00 kr');
    expect(text('de-open-orders')).toContain('Allerede betalt på åbne ordrer');
    expect(text('de-open-orders')).toContain('50,00 kr');
  });
});

describe('U-D12 · each SPEC 5.1 err.* renders the server messageDa (AC-Z.49)', () => {
  it('err.drawerOpen: a second open is refused with "Kassen er allerede åben."', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await openDrawer(api);
    render(<DayEnd api={api} start="open" onDone={() => undefined} />);
    await fill(screen.getByTestId('de-float'), '500');
    await tap(screen.getByTestId('de-open-submit'));
    await shows('dayend-error', 'Kassen er allerede åben.');
  });

  it('err.notCash: a float of 0,30 is refused with "Beløbet skal gå op i 50 øre."', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    render(<DayEnd api={api} start="open" onDone={() => undefined} />);
    await fill(screen.getByTestId('de-float'), '0,30');
    await tap(screen.getByTestId('de-open-submit'));
    await shows('dayend-error', 'Beløbet skal gå op i 50 øre.');
  });

  it('err.drawerNotOpen: count with no open session → "Kassen er ikke åben."', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));
    await shows('dayend-error', 'Kassen er ikke åben.');
  });

  it('err.countRequired: a close answered COUNT_REQUIRED routes back to the count screen with the message (D-908)', async () => {
    const base = createFakeTillApi(TEST_VIEW);
    await openDrawer(base);
    await sellCashCola(base);
    const api = refuse(base, 'confirmClose', 'COUNT_REQUIRED', COPY.deErr.countRequired);
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));
    await screen.findByTestId('de-variance');
    await tap(screen.getByTestId('de-confirm'));
    await shows('dayend-error', 'Tæl kassen, før dagen lukkes.');
    await visible('de-count'); // routed back to the count step
  });

  it('err.countStale: the confirm refused count-stale shows the message and returns to the count screen', async () => {
    const base = createFakeTillApi(TEST_VIEW);
    await openDrawer(base);
    const api = refuse(base, 'confirmClose', 'COUNT_STALE', COPY.deErr.countStale);
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));
    await screen.findByTestId('de-variance');
    await tap(screen.getByTestId('de-confirm'));
    await shows('dayend-error', 'Kassebeholdningen har ændret sig siden optællingen. Tæl igen.');
    await visible('de-count');
  });

  it('err.reasonNotApplicable: rendered from the server messageDa', async () => {
    const base = createFakeTillApi(TEST_VIEW);
    await openDrawer(base);
    const api = refuse(base, 'confirmClose', 'REASON_NOT_APPLICABLE', COPY.deErr.reasonNotApplicable);
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));
    await screen.findByTestId('de-variance');
    await tap(screen.getByTestId('de-confirm'));
    await shows('dayend-error', 'Der er ingen difference, så der skal ikke vælges en årsag.');
  });

  it('err.countExhausted: after 20 counts the next is refused "Der er talt 20 gange. Bekræft den seneste optælling."', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await openDrawer(api);
    for (let i = 0; i < 20; i++) expect((await api.submitCount({ countedMinor: '0' })).attempt).toBe(i + 1);
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));
    await shows('dayend-error', 'Der er talt 20 gange. Bekræft den seneste optælling.');
  });

  it('err.drawerState: a wedged register shows the support message with NO retry loop (one call only)', async () => {
    const opts: FakeOptions = { drawerWedged: true };
    const api = createFakeTillApi(TEST_VIEW, opts);
    const countSpy = vi.spyOn(api, 'submitCount');
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));
    await shows('dayend-error', 'Kassens tilstand kan ikke læses. Kontakt support.');
    expect(countSpy).toHaveBeenCalledTimes(1); // shown once, never re-sent by the UI
    await visible('de-count'); // still on the count screen, no loop
  });

  it('err.activeOrder: the Z refusal says what to do with the active order (D-914)', async () => {
    const api = createFakeTillApi(TEST_VIEW);
    await openDrawer(api);
    await api.addLine({ productId: 'p-cola', variantId: 'v-cola', optionIds: [], quantity: 1 }); // open order, never finalised
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000'); // expected = the float exactly
    await tap(screen.getByTestId('de-count-submit'));
    await screen.findByTestId('de-variance');
    expect(text('de-diff')).toContain('0,00 kr');
    await tap(screen.getByTestId('de-confirm')); // the close succeeds; the Z is refused
    await shows('dayend-error', 'Afslut eller ryd den aktive ordre før dagsafslutning.');
  });

  it('err.countFirst: a Z answered DRAWER_OPEN renders "Tæl kassen før Z-rapporten."', async () => {
    const base = createFakeTillApi(TEST_VIEW);
    await openDrawer(base);
    const api = refuse(base, 'generateZ', 'DRAWER_OPEN', COPY.deErr.countFirst);
    render(<DayEnd api={api} start="close" onDone={() => undefined} />);
    await screen.findByTestId('de-count');
    await fill(screen.getByTestId('de-count-input'), '1000');
    await tap(screen.getByTestId('de-count-submit'));
    await screen.findByTestId('de-variance');
    await tap(screen.getByTestId('de-confirm'));
    await shows('dayend-error', 'Tæl kassen før Z-rapporten.');
  });
});

describe('U-D12 · the F-6 binding on the checkout (D-854): "Åbn kasse" is offered only after a drawer-state read', () => {
  const sellCashViaUi = async () => {
    await tap(screen.getAllByTestId('tile').find((t) => t.textContent?.includes('Cola'))!);
    await tap(screen.getByTestId('tender-cash'));
    await tap(screen.getByTestId('cash-exact'));
    await tap(screen.getByTestId('commit'));
  };

  it('a cash finalise refused DRAWER_NOT_OPEN shows the server messageDa and, once GET /api/drawer answers { open: false }, offers "Åbn kasse"', async () => {
    const base = createFakeTillApi(TEST_VIEW);
    const api: TillApi = {
      ...base,
      finalise: () => Promise.reject({ code: 'DRAWER_NOT_OPEN', messageDa: COPY.deErr.cashNeedsDrawer } as ApiErrorDto),
      drawerState: () => Promise.resolve({ open: false }),
    };
    render(<Till api={api} />);
    await screen.findByRole('navigation', { name: 'Kategorier' });
    await sellCashViaUi();
    await visible('dayend-offer');
    expect(screen.getByTestId('dayend-offer').textContent).toContain('Åbn kassen før kontant betaling.');
    expect(text('offer-open-drawer')).toContain('Åbn kasse');
    await tap(screen.getByTestId('offer-open-drawer'));
    await visible('de-open');
  });

  it('when the drawer-state read itself fails (the wedged register), the message is shown with NO "Åbn kasse" offer — never on the code alone', async () => {
    const base = createFakeTillApi(TEST_VIEW);
    const api: TillApi = {
      ...base,
      finalise: () => Promise.reject({ code: 'DRAWER_NOT_OPEN', messageDa: COPY.deErr.drawerState } as ApiErrorDto),
      drawerState: () => Promise.reject({ code: 'DRAWER_STATE_INCONSISTENT', messageDa: COPY.deErr.drawerState } as ApiErrorDto),
    };
    render(<Till api={api} />);
    await screen.findByRole('navigation', { name: 'Kategorier' });
    await sellCashViaUi();
    await screen.findByText(COPY.deErr.drawerState); // the toast carries the server text
    await new Promise((r) => setTimeout(r, 50)); // let the failed state read settle
    expect(screen.queryByTestId('dayend-offer')).toBeNull();
  });
});
