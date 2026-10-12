// jsdom: the sheet disables sparse tuples, a required group with no default forces a tap, a tap
// blocked by the open sheet gives visible feedback, and lines can be edited and removed.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakeTillApi } from '../src/api/fake';
import { Till } from '../src/ui/Till';
import { TEST_VIEW } from './view';

afterEach(cleanup);

async function mount(latencyMs = 0) {
  render(<Till api={createFakeTillApi(TEST_VIEW, { latencyMs })} />);
  await screen.findByRole('navigation', { name: 'Kategorier' });
}
const tile = (name: string) => screen.getAllByTestId('tile').find((t) => t.textContent?.includes(name))!;
const sheet = () => within(screen.getByTestId('sheet'));
const chip = (name: string) => sheet().getByRole('button', { name: new RegExp(`^(✓)?${name}`) });
const tap = async (el: Element) => act(async () => void fireEvent.click(el));
const total = () => screen.getByTestId('total').textContent;

describe('Variant A sheet', () => {
  it('disables a sparse tuple and always names a real variant', async () => {
    await mount();
    await tap(tile('Iste'));
    expect(chip('Med is').getAttribute('aria-disabled')).toBe('false');
    await tap(chip('Stor'));
    expect(chip('Med is').getAttribute('aria-disabled')).toBe('true'); // Stor + Med is does not exist
    await tap(chip('Med is'));
    expect(chip('Med is').getAttribute('aria-pressed')).toBe('false');
    await tap(chip('Lille'));
    await tap(chip('Med is'));
    await tap(chip('Stor')); // re-resolves Is to the only Stor variant
    expect(chip('Uden is').getAttribute('aria-pressed')).toBe('true');
    await tap(sheet().getByTestId('sheet-add'));
    expect(screen.getByTestId('basket-line').textContent).toContain('Iste, Stor, Uden is');
    expect(total()).toBe('40,00 kr');
  });

  it('a required group with no default forces a tap before Tilføj', async () => {
    await mount();
    await tap(tile('Latte'));
    const add = sheet().getByTestId('sheet-add');
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(chip('Soja').getAttribute('aria-disabled')).toBe('true'); // unavailable option
    await tap(add);
    expect(document.querySelector('.toast')?.textContent).toBe('Vælg præcis ét tilvalg.');
    expect(screen.queryByTestId('basket-line')).toBeNull();
    await tap(chip('Havre'));
    expect(add.getAttribute('aria-disabled')).toBe('false');
    expect(add.textContent).toBe('Tilføj · 45,00 kr');
    await tap(add);
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(total()).toBe('45,00 kr');
  });

  it('a multi group at its max shakes instead of adding', async () => {
    await mount();
    await tap(tile('Latte'));
    await tap(chip('Shot'));
    await tap(chip('Vanilje'));
    await tap(chip('Karamel'));
    expect(chip('Karamel').getAttribute('aria-pressed')).toBe('false');
    expect(chip('Karamel').className).toContain('shake');
  });

  it('verifier: the edit sheet blocks with "Gem" wording and shows the line amount', async () => {
    await mount();
    await tap(tile('Cola'));
    await tap(screen.getByTestId('basket-line'));
    await tap(screen.getByTestId('qty-inc'));
    expect(screen.getByTestId('sheet-price').textContent).toBe('56,00 kr'); // 2 × 28,00, as the line will read
    await tap(tile('Iste'));
    expect(document.querySelector('.toast')?.textContent).toBe('Tryk Gem eller Annullér først.');
  });

  it('a tap blocked by the open sheet pulses the sheet buttons and says why (must-fix 2)', async () => {
    await mount();
    await tap(tile('Iste'));
    await tap(tile('Cola'));
    expect(document.querySelector('.toast')?.textContent).toBe('Tryk Tilføj eller Annullér først.');
    expect(screen.getByTestId('sheet-add').parentElement!.className).toContain('nudge');
    expect(screen.queryByTestId('basket-line')).toBeNull();
    await tap(screen.getByRole('button', { name: 'Annullér' }));
    await tap(tile('Cola'));
    expect(screen.getAllByTestId('basket-line')).toHaveLength(1);
  });
});

describe('basket', () => {
  it('edits quantity, removes a line, and clears the order', async () => {
    await mount();
    await tap(tile('Cola'));
    await tap(screen.getByTestId('basket-line'));
    await tap(screen.getByTestId('qty-inc'));
    await tap(screen.getByTestId('sheet-save'));
    expect(screen.getByTestId('basket-line').textContent).toContain('2 × Cola');
    expect(total()).toBe('56,00 kr');
    await tap(screen.getByTestId('basket-line'));
    await tap(screen.getByTestId('sheet-remove'));
    expect(screen.queryByTestId('basket-line')).toBeNull();
    await tap(tile('Cola'));
    await tap(tile('Cola'));
    await tap(screen.getByTestId('clear'));
    expect(total()).toBe('0,00 kr');
  });

  it('has no void, refund, discount or employee control (D-107 / item 5)', async () => {
    await mount();
    await tap(tile('Cola'));
    const labels = screen.getAllByRole('button').map((b) => `${b.textContent} ${b.getAttribute('aria-label') ?? ''}`);
    expect(labels.filter((l) => /annull|refus|retur|rabat|void|medarbejder|log ind/i.test(l))).toEqual([]);
  });

  it('S4: a commit that lands after Annullér does not close the sheet opened since', async () => {
    await mount(80);
    await tap(tile('Latte'));
    await tap(chip('Havre'));
    await tap(sheet().getByTestId('sheet-add'));
    expect(sheet().getByTestId('sheet-add').getAttribute('aria-disabled')).toBe('true'); // busy
    await tap(sheet().getByRole('button', { name: 'Annullér' }));
    await tap(tile('Iste'));
    expect(screen.getByTestId('sheet').getAttribute('aria-label')).toBe('Iste');
    await act(() => new Promise((r) => setTimeout(r, 150)));
    expect(screen.getByTestId('sheet').getAttribute('aria-label')).toBe('Iste'); // still open
    expect(screen.getByTestId('basket-line').textContent).toContain('Latte');
    expect(sheet().getByTestId('sheet-add').getAttribute('aria-disabled')).toBe('false'); // not busy any more
  });

  it('S5: closing the sheet returns focus to the tile or line that opened it', async () => {
    await mount();
    await tap(tile('Iste'));
    expect(document.activeElement?.tagName).toBe('H2'); // the sheet takes focus
    await tap(sheet().getByRole('button', { name: 'Annullér' }));
    expect(document.activeElement).toBe(tile('Iste'));
    await tap(tile('Cola'));
    await tap(screen.getByTestId('basket-line'));
    await tap(sheet().getByRole('button', { name: 'Annullér' }));
    expect(document.activeElement).toBe(screen.getByTestId('basket-line'));
  });

  it('S4: an edit during an in-flight add is ignored; the sheet closes and no duplicate is posted', async () => {
    await mount(600);
    await tap(tile('Latte'));
    await tap(chip('Havre'));
    await tap(sheet().getByTestId('sheet-add'));
    await tap(chip('Shot')); // busy: ignored
    await tap(screen.getByTestId('qty-inc')); // busy: ignored
    await tap(sheet().getByTestId('sheet-add')); // busy: ignored
    await act(() => new Promise((r) => setTimeout(r, 900)));
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(screen.getAllByTestId('basket-line')).toHaveLength(1);
    expect(total()).toBe('45,00 kr');
  });
});
