// U-K4b in jsdom: no tender preselected (D-a11), cash rounding and change (D-402/D-403), manual card
// approve/decline (AC-6, F4), the locked state until "Næste ordre" (D-a12), the receipt, a double tap
// (AC-7), the R-6 copy, and the scoped no-void scan (D-425).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { TillApi } from '../../shared/api';
import { createFakeTillApi } from '../src/api/fake';
import { NEXT_GUARD_MS } from '../src/ui/Final';
import { Till } from '../src/ui/Till';
import { TEST_VIEW } from './view';

afterEach(cleanup);

async function mount(api: TillApi = createFakeTillApi(TEST_VIEW)) {
  render(<Till api={api} />);
  await screen.findByRole('navigation', { name: 'Kategorier' });
}
const tap = async (el: Element) => act(async () => void fireEvent.click(el));
const id = (t: string) => screen.getByTestId(t);
const tile = (name: string) => screen.getAllByTestId('tile').find((t) => t.textContent?.includes(name))!;
const toast = () => document.querySelector('.toast')?.textContent;
const disabled = (el: Element) => el.getAttribute('aria-disabled') === 'true';
// "Næste ordre" ignores activation for NEXT_GUARD_MS after it mounts (verifier: double tap).
const armed = async () => act(() => new Promise((r) => setTimeout(r, NEXT_GUARD_MS + 50)));
const type = async (el: Element, value: string) => act(async () => void fireEvent.change(el, { target: { value } }));

describe('tender', () => {
  it('nothing is preselected; Afslut stays disabled until a tender is chosen and complete', async () => {
    await mount();
    expect(disabled(id('commit'))).toBe(true);
    await tap(tile('Kage'));
    expect(id('commit').textContent).toBe('Vælg betaling');
    expect(screen.getAllByRole('button', { pressed: true })).toHaveLength(1); // only the category tab
    await tap(id('tender-cash'));
    expect(disabled(id('commit'))).toBe(true);
    await type(id('cash-given'), '12,5x');
    expect(id('cash-given').getAttribute('aria-invalid')).toBe('true');
    expect(disabled(id('commit'))).toBe(true);
    await tap(id('cash-exact'));
    expect(disabled(id('commit'))).toBe(false);
    expect(id('commit').textContent).toBe('Afslut salg · 27,00 kr'); // cash collects the rounded-down amount
  });

  it('cash rounds down to 50 øre, shows the change, then locks with the receipt', async () => {
    await mount();
    await tap(tile('Kage'));
    await tap(id('tender-cash'));
    expect(id('payable').textContent).toBe('27,00 kr');
    expect(within(id('cash-panel')).getByText('Afrunding')).toBeTruthy();
    await type(id('cash-given'), '50');
    await tap(id('commit'));
    expect(id('final-head').textContent).toContain('Salg nr. 1');
    expect(id('change').textContent).toBe('23,00 kr');
    expect(id('final-block').textContent).toContain('Betalt: Kontant');
    const receipt = id('receipt').textContent!;
    expect(receipt).toContain('Café Prøve');
    expect(receipt).toContain('CVR 12345678');
    expect(receipt).toMatch(/Kontant \(CASH\) +27,00/);
    expect(receipt).toMatch(/Afrunding \(CASH_ROUNDING\) +0,25/);
    expect(receipt).not.toContain('50,00'); // given and change are never on the receipt (D-403)
    expect(receipt).not.toContain('TRÆNING');
  });

  it('too little cash is refused with the service text and nothing locks', async () => {
    await mount();
    await tap(tile('Kage'));
    await tap(id('tender-cash'));
    await type(id('cash-given'), '20');
    await tap(id('commit'));
    expect(toast()).toBe('Det modtagne beløb er mindre end beløbet til betaling.');
    expect(screen.queryByTestId('final-head')).toBeNull();
  });

  it('card: one checkbox and nothing to type into (F4); decline leaves the order open; approve locks', async () => {
    await mount();
    await tap(tile('Cola'));
    await tap(id('tender-card'));
    const panel = id('card-panel');
    expect([...panel.querySelectorAll('input')].map((i) => i.type)).toEqual(['checkbox']);
    expect(panel.querySelectorAll('textarea, [contenteditable]')).toHaveLength(0);
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(0); // D-a10: no modal
    expect(disabled(id('commit'))).toBe(true);
    await tap(id('card-declined'));
    expect(toast()).toBe('Kortbetalingen blev afvist.');
    expect(screen.queryByTestId('final-head')).toBeNull();
    await tap(id('card-approved'));
    expect(disabled(id('commit'))).toBe(false);
    await tap(id('commit'));
    expect(id('final-block').textContent).toContain('Betalt: Kort');
    // Too wide for one 40-column row: the label wraps and the amount goes right-aligned below, as render.ts does.
    expect(id('receipt').textContent).toMatch(/Kort \(ekstern terminal\) \(CARD_MANUAL\)\n +28,00/);
    expect(screen.queryByTestId('change')).toBeNull();
  });

  it('a FINALISE_REFUSED after card approval says to reverse the payment; the order stays open (R-6)', async () => {
    const fake = createFakeTillApi(TEST_VIEW);
    await mount({ ...fake, finalise: () => Promise.reject({ code: 'FINALISE_REFUSED', messageDa: 'x' }) });
    await tap(tile('Cola'));
    await tap(id('tender-card'));
    await tap(id('card-approved'));
    await tap(id('commit'));
    expect(toast()).toBe('Salget er ikke gennemført. Tilbagefør betalingen på terminalen, eller prøv igen.');
    expect(screen.getAllByTestId('basket-line')).toHaveLength(1);
    expect(screen.queryByTestId('final-head')).toBeNull();
  });

  it('a double tap on Afslut makes one sale (AC-7)', async () => {
    await mount(createFakeTillApi(TEST_VIEW, { latencyMs: 300 }));
    await tap(tile('Cola'));
    await act(() => new Promise((r) => setTimeout(r, 400)));
    await tap(id('tender-cash'));
    await tap(id('cash-exact'));
    await tap(id('commit'));
    await tap(id('commit'));
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(id('final-head').textContent).toContain('Salg nr. 1');
    await armed();
    await tap(id('next'));
    await act(() => new Promise((r) => setTimeout(r, 400)));
    await tap(tile('Cola'));
    await act(() => new Promise((r) => setTimeout(r, 400)));
    await tap(id('tender-cash'));
    await tap(id('cash-exact'));
    await tap(id('commit'));
    await act(() => new Promise((r) => setTimeout(r, 400)));
    expect(id('final-head').textContent).toContain('Salg nr. 2'); // the double tap did not use up a number
  });
});

describe('the locked state', () => {
  async function sold() {
    await mount();
    await tap(tile('Cola'));
    await tap(id('tender-cash'));
    await tap(id('cash-exact'));
    await tap(id('commit'));
  }

  it('a tap on a tile or a line changes nothing and says why, until Næste ordre', async () => {
    await sold();
    await tap(tile('Kage'));
    expect(toast()).toBe('Salget er afsluttet. Tryk “Næste ordre” for at starte en ny.');
    await tap(screen.getByTestId('basket-line'));
    expect(toast()).toBe('Salg nr. 1 er registreret og kan ikke ændres.');
    expect(screen.getAllByTestId('basket-line')).toHaveLength(1);
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(id('locked-msg').textContent).toBe('Registreret — kan ikke ændres.');
    await armed();
    await tap(id('next'));
    expect(screen.queryByTestId('basket-line')).toBeNull();
    expect(disabled(id('commit'))).toBe(true);
    expect(id('commit').textContent).toBe('Afslut salg');
  });

  it('review 4: focus moves to Næste ordre on lock, and to the first tile after it', async () => {
    await sold();
    expect(document.activeElement).toBe(id('next'));
    await armed();
    await tap(id('next'));
    expect(document.activeElement).toBe(screen.getAllByTestId('tile')[0]);
  });

  it('verifier: Næste ordre ignores activation for a guard window after it mounts', async () => {
    await sold();
    const next = id('next');
    expect(document.activeElement).toBe(next); // focus still lands on it (review 4)
    expect(disabled(next)).toBe(true);
    expect(next.hasAttribute('disabled')).toBe(false); // aria-disabled, so it stays focusable
    expect(id('live').textContent).toContain('Registreret — kan ikke ændres.'); // lock announced
    await tap(next); // the second tap of a double tap on Afslut lands here (Enter/Space click too: e2e)
    await act(() => new Promise((r) => setTimeout(r, NEXT_GUARD_MS - 300)));
    await tap(next);
    expect(id('final-head').textContent).toContain('Salg nr. 1');
    expect(screen.getAllByTestId('basket-line')).toHaveLength(1);
    expect(id('receipt')).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 350)));
    expect(disabled(next)).toBe(false);
    await tap(next);
    expect(screen.queryByTestId('final-head')).toBeNull();
    expect(document.activeElement).toBe(screen.getAllByTestId('tile')[0]);
  });

  it('review 5: one persistent live region announces the lock, with the change for cash', async () => {
    await mount();
    const live = id('live');
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(live.textContent).toBe('');
    await tap(tile('Kage'));
    await tap(id('tender-cash'));
    await type(id('cash-given'), '50');
    await tap(id('commit'));
    expect(id('live')).toBe(live); // the same node, never remounted
    expect(live.textContent).toBe('Registreret — kan ikke ændres. Byttepenge 23,00 kr');
    await armed();
    await tap(id('next'));
    expect(live.textContent).toBe('');
    await tap(tile('Cola'));
    await tap(id('tender-card'));
    await tap(id('card-approved'));
    await tap(id('commit'));
    expect(live.textContent).toBe('Registreret — kan ikke ændres.'); // card: no change
  });

  it('review 6: "Kort afvist" is blocked while the sheet is open', async () => {
    await mount();
    await tap(tile('Cola'));
    await tap(id('tender-card'));
    await tap(tile('Latte')); // opens the sheet
    expect(disabled(id('card-declined'))).toBe(true);
    await tap(id('card-declined'));
    expect(toast()).toBe('Tryk Tilføj eller Annullér først.');
    expect(screen.getByTestId('sheet')).toBeTruthy();
  });

  it('D-425: no void, refund, return or discount wording in the locked state or the tender panel', async () => {
    const bad = /annull|refus|retur|rabat|void/i;
    const scan = (root: Element) =>
      [root, ...root.querySelectorAll('*')].filter((el) => {
        const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
        return bad.test(own) || bad.test(el.getAttribute('aria-label') ?? '') || bad.test(el.getAttribute('title') ?? '');
      }).map((el) => el.outerHTML.slice(0, 80));
    await mount();
    await tap(tile('Cola'));
    await tap(id('tender-card'));
    expect(scan(id('tender-panel'))).toEqual([]);
    await tap(id('tender-cash'));
    await tap(id('cash-exact'));
    await tap(id('commit'));
    expect(scan(document.body)).toEqual([]); // the whole page, locked
  });
});
