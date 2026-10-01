// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COPY } from '../src/copy';
import { STORAGE_KEY, type SessionLog } from '../src/log/types';
import { TillEngine } from '../src/till/engine';
import { App } from '../src/ui/App';
import { StartScreen } from '../src/ui/StartScreen';
import { Till } from '../src/ui/Till';
import { fakeClock, init } from './fixtures';

(globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ = '0.1.0+test';

afterEach(() => cleanup());

function renderTill(variant: 'A' | 'B') {
  const engine = new TillEngine(init(variant), { now: fakeClock().now });
  const utils = render(<Till engine={engine} onExport={() => undefined} onEnd={() => undefined} />);
  return { engine, ...utils };
}

const commit = () => screen.getByTestId('commit');
const click = (el: HTMLElement) => act(() => fireEvent.click(el));
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('AC-P3 / AC-P8 Danish microcopy and the finalisation moment, rendered (variant A)', () => {
  it('builds O2 in A and shows §5.1 / §5.3 copy exactly', () => {
    const { container } = renderTill('A');
    expect(screen.getByText('Ny ordre')).toBeTruthy();
    expect(button('Ryd ordre')).toBeTruthy();
    expect(screen.getByText('Når salget er afsluttet, kan det ikke ændres.')).toBeTruthy();
    expect(commit().textContent).toBe('Afslut salg');
    expect(commit().getAttribute('aria-disabled')).toBe('true');
    for (const t of ['Kort', 'MobilePay', 'Kontant']) expect(button(t).getAttribute('aria-pressed')).toBe('false');

    click(screen.getByText('Caffe latte'));
    const sheet = container.querySelector('.sheet') as HTMLElement;
    expect(within(sheet).getByRole('heading', { level: 2 }).textContent).toBe('Caffe latte47,00 kr');
    expect(within(sheet).getByRole('button', { name: /Lille/ }).getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.grid')?.classList.contains('locked')).toBe(true);
    expect(container.querySelector('.tabs')?.classList.contains('locked')).toBe(true);
    click(within(sheet).getByRole('button', { name: /^Stor/ }));
    click(within(sheet).getByRole('button', { name: /^Havre/ }));
    expect(within(sheet).getByRole('button', { name: /Tilføj/ }).textContent?.replace(/\s+/g, ' ')).toBe('Tilføj · 62,00 kr');
    click(within(sheet).getByRole('button', { name: /Tilføj/ }));

    expect(container.querySelector('.sheet')).toBeNull();
    expect(screen.getByText('Stor · Havre')).toBeTruthy();
    expect(screen.getByTestId('total').textContent).toBe('62,00 kr');
    expect(commit().textContent).toBe('Vælg betaling');
    click(button('MobilePay'));
    expect(button(/MobilePay/).getAttribute('aria-pressed')).toBe('true');
    expect(button(/MobilePay/).textContent).toContain('✓');
    expect(commit().textContent).toBe('Afslut salg · 62,00 kr');
    click(commit());

    // No confirm dialog: finalised at once.
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('final-head').textContent).toContain('Salg nr. 1001');
    expect(screen.getByText('Registreret')).toBeTruthy();
    expect(screen.getByText('Betalt: MobilePay')).toBeTruthy();
    expect(screen.getByText('Registreret — kan ikke ændres.')).toBeTruthy();
    expect(
      screen.getByText('Salget er nummereret og gemt i kassens log. En fejl kan kun rettes ved at annullere salget, og det kræver en leder.'),
    ).toBeTruthy();
    // The locked message is a plain region: only the toast is a live region, so a screen reader
    // announces once, not twice.
    const lockedMsg = screen.getByTestId('locked-msg');
    expect(lockedMsg.getAttribute('role')).toBeNull();
    expect(lockedMsg.getAttribute('aria-live')).toBeNull();
    expect(lockedMsg.closest('[role="status"], [aria-live]')).toBeNull();
    expect(button('Næste ordre')).toBeTruthy();
    expect(button('Annullér salg (kræver leder)')).toBeTruthy();
    expect(container.querySelector('.grid')?.classList.contains('locked')).toBe(true);
    expect(screen.queryByText('Vælg betaling')).toBeNull();

    click(screen.getByText('Espresso'));
    expect(screen.getByText('Salget er afsluttet. Tryk “Næste ordre” for at starte en ny.')).toBeTruthy();
    click(screen.getAllByTestId('basket-line')[0]!);
    expect(screen.getByText('Salg nr. 1001 er registreret og kan ikke ændres.')).toBeTruthy();
  });

  it('money carries tabular numerals', () => {
    renderTill('A');
    expect(screen.getByTestId('total').classList.contains('num')).toBe(true);
    const css = readFileSync(join(process.cwd(), 'src', 'styles.css'), 'utf8');
    expect(css).toMatch(/\.num\s*\{[^}]*font-variant-numeric:\s*tabular-nums/);
  });
});

describe('AC-P9 the void mock, rendered', () => {
  it('shows the amber badge and exactly one button, Luk; the sale is unchanged after', () => {
    const { engine } = renderTill('B');
    click(screen.getByText('Espresso'));
    click(button('Kort'));
    click(commit());
    click(button('Annullér salg (kræver leder)'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('PROTOTYPE · IKKE FORBUNDET')).toBeTruthy();
    expect(within(dialog).getByText('Annullér salg nr. 1001')).toBeTruthy();
    expect(within(dialog).getByText('Dette er kun en prototype. Der sker intet med salget.')).toBeTruthy();
    expect(dialog.textContent).toContain(
      'I det rigtige system skal en leder godkende annulleringen med sin PIN-kode. Salg nr. 1001 bliver ikke slettet: der registreres en annulleringspost, som kan ses i kassens log og af revisor. Bagefter slår man det rigtige salg ind som et nyt salg.',
    );
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Luk']);
    expect(dialog.querySelectorAll('input, textarea, select')).toHaveLength(0);
    const before = JSON.stringify(engine.state.finalised);
    click(within(dialog).getByRole('button', { name: 'Luk' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(JSON.stringify(engine.state.finalised)).toBe(before);
    expect(screen.getByTestId('final-head').textContent).toContain('Salg nr. 1001');
  });
});

describe('heuristic-pass r1 polish, rendered', () => {
  it('A: a blocked tap shows the toast and pulses Tilføj / Annullér', () => {
    const { container } = renderTill('A');
    click(screen.getByText('Caffe latte'));
    expect(container.querySelector('.foot-row.nudge')).toBeNull();
    click(screen.getByText('Espresso'));
    expect(screen.getByText('Tryk Tilføj eller Annullér først.')).toBeTruthy();
    const row = container.querySelector('.foot-row.nudge') as HTMLElement;
    expect(row).toBeTruthy();
    expect(within(row).getByRole('button', { name: /Tilføj/ })).toBeTruthy();
    expect(within(row).getByRole('button', { name: 'Annullér' })).toBeTruthy();
  });

  it('A: the pulse belongs to the sheet it happened in — a later sheet never replays it (review r3 M-1)', () => {
    const { container } = renderTill('A');
    const nudged = () => container.querySelector('.foot-row.nudge');
    const addRow = () => container.querySelector('[data-log-id="sheet:add"]')!.closest('.foot-row')!;

    click(screen.getByText('Caffe latte'));
    click(screen.getByText('Espresso')); // blocked → pulse
    expect(nudged()).toBeTruthy();
    const firstPulse = addRow();
    click(screen.getByRole('button', { name: 'Annullér' }));
    expect(container.querySelector('.sheet')).toBeNull();

    click(screen.getByText('Flat white')); // a fresh add sheet: no pulse on mount
    expect(container.querySelector('.sheet')).toBeTruthy();
    expect(nudged()).toBeNull();
    click(screen.getByRole('button', { name: /Tilføj/ }));
    click(screen.getAllByTestId('basket-line')[0]!); // a fresh edit sheet: no pulse either
    expect(container.querySelector('[data-log-id="sheet:save"]')).toBeTruthy();
    expect(nudged()).toBeNull();
    click(button('Gem'));

    click(screen.getByText('Mocha'));
    expect(nudged()).toBeNull();
    click(screen.getByText('Espresso')); // blocked again → pulse again
    expect(nudged()).toBeTruthy();
    const second = addRow();
    click(screen.getByText('Espresso')); // and each further block re-triggers it (row remounts)
    expect(nudged()).toBeTruthy();
    expect(addRow()).not.toBe(second);
    expect(second).not.toBe(firstPulse);
  });

  it('A: the edit footer puts Fjern linje on its own row above Annullér / Gem', () => {
    const { container } = renderTill('A');
    click(screen.getByText('Caffe latte'));
    click(screen.getByRole('button', { name: /Tilføj/ }));
    click(screen.getAllByTestId('basket-line')[0]!);
    const rows = Array.from(container.querySelectorAll('.panel-foot .foot-row')).map((r) =>
      Array.from(r.querySelectorAll('button')).map((b) => b.textContent),
    );
    expect(rows).toEqual([['Fjern linje'], ['Annullér', 'Gem']]);
  });

  it('B: the rail names the line being edited, so two identical lattes are distinguishable (O6)', () => {
    renderTill('B');
    click(screen.getByRole('button', { name: 'Caffe latte, Lille, 47,00 kr' }));
    expect(screen.getByTestId('rail-title').textContent).toBe('Linje 1 · Caffe latte');
    click(screen.getByRole('button', { name: 'Caffe latte, Lille, 47,00 kr' }));
    expect(screen.getByTestId('rail-title').textContent).toBe('Linje 2 · Caffe latte');
    click(screen.getAllByTestId('basket-line')[0]!);
    expect(screen.getByTestId('rail-title').textContent).toBe('Linje 1 · Caffe latte');
    expect(screen.getByRole('region', { name: 'Linje 1 · Caffe latte' })).toBeTruthy();
  });

  it('the facilitator ◀ ▶ live only inside the ⋯ menu; the bar shows the label read-only', () => {
    const { engine, container } = renderTill('A');
    const bar = container.querySelector('.topbar') as HTMLElement;
    expect(bar.querySelector('[data-log-id="fac:next"]')).toBeNull();
    expect(screen.getByTestId('order-label').textContent).toBe('Ordre O1');
    click(screen.getByRole('button', { name: 'Mere' }));
    const menu = screen.getByRole('dialog', { name: 'Facilitatormenu' });
    click(within(menu).getByRole('button', { name: 'Ordrelabel frem' }));
    expect(engine.state.orderLabel).toBe('O2');
    expect(screen.getByTestId('order-label').textContent).toBe('Ordre O2');
    expect(within(menu).getByTestId('menu-order-label').textContent).toBe('Ordre O2');
    expect(menu.closest('[data-log-zone]')?.getAttribute('data-log-zone')).toBe('facilitator');
  });

  it('B: the default size segment is not drawn as selected; it carries only a small standard dot', () => {
    const { container } = renderTill('B');
    const segs = Array.from(container.querySelectorAll('[data-log-id^="tile:latte:seg:"]'));
    expect(segs.map((s) => s.className)).toEqual(['seg', 'seg']);
    expect(segs[0]!.querySelector('.seg-std')).toBeTruthy();
    expect(segs[1]!.querySelector('.seg-std')).toBeNull();
    expect(segs.every((s) => s.getAttribute('aria-pressed') === null)).toBe(true);
  });
});

describe('AC-P6 variant B, rendered', () => {
  it('segments add instantly, the new line is selected, the rail applies chips at once', () => {
    const { container } = renderTill('B');
    expect(screen.getByText('Tryk på en linje for at ændre den')).toBeTruthy();
    click(screen.getByRole('button', { name: 'Caffe latte, Stor, 57,00 kr' }));
    const line = screen.getAllByTestId('basket-line')[0]!;
    expect(line.getAttribute('aria-pressed')).toBe('true');
    expect(line.textContent).toContain('Stor');
    const rail = container.querySelector('.rail') as HTMLElement;
    click(within(rail).getByRole('button', { name: /^Havre/ }));
    expect(screen.getAllByTestId('basket-line')[0]!.textContent).toContain('Stor · Havre');
    expect(screen.getByTestId('total').textContent).toBe('62,00 kr');
    expect(container.querySelector('.grid')?.classList.contains('locked')).toBe(false);
    click(within(rail).getByRole('button', { name: 'Flere' }));
    expect(screen.getAllByTestId('basket-line')[0]!.textContent).toContain('2 ×');
    click(within(rail).getByRole('button', { name: 'Fjern linje' }));
    expect(screen.queryAllByTestId('basket-line')).toHaveLength(0);
  });
});

describe('AC-P13 start screen: the participant code is the only free-text field', () => {
  it('disables Start until the code matches ^P\\d{2}$ and prefills from the URL', () => {
    let started: unknown = null;
    render(<StartScreen initial={{ variant: 'B', block: 2 }} canRecover={false} onRecover={() => undefined} onStart={(c) => (started = c)} />);
    const input = screen.getByRole('textbox', { name: /Deltagerkode/ }) as HTMLInputElement;
    const start = screen.getByTestId('start') as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    act(() => fireEvent.change(input, { target: { value: 'Anna' } }));
    expect(input.value).toBe('');
    act(() => fireEvent.change(input, { target: { value: 'p1' } }));
    expect(start.disabled).toBe(true);
    act(() => fireEvent.change(input, { target: { value: 'p12' } }));
    expect(input.value).toBe('P12');
    expect(start.disabled).toBe(false);
    expect(button(/B/).getAttribute('aria-pressed')).toBe('true');
    act(() => fireEvent.click(start));
    expect(started).toEqual({ participantCode: 'P12', variant: 'B', block: 2 });
    expect(document.querySelectorAll('input, textarea, select, [contenteditable]')).toHaveLength(1);
  });

  it('the till has no inputs at all', () => {
    renderTill('A');
    click(screen.getByText('Caffe latte'));
    expect(document.querySelectorAll('input, textarea, select, [contenteditable]')).toHaveLength(0);
  });
});

describe('AC-P10 / AC-P12 the app logs every pointerdown and autosaves to localStorage', () => {
  beforeEach(() => localStorage.clear());

  it('logs taps with zone + targetId, persists, and offers recovery of an unexported log', async () => {
    window.history.replaceState(null, '', '/?p=P03&v=A&b=1');
    const { unmount } = render(<App />);
    expect(screen.queryByText(COPY.recoverExport)).toBeNull();
    act(() => fireEvent.click(screen.getByTestId('start')));
    const tile = screen.getByText('Espresso').closest('button') as HTMLElement;
    act(() => {
      fireEvent.pointerDown(tile, { clientX: 40, clientY: 50 });
      fireEvent.click(tile);
    });
    await act(() => new Promise((r) => setTimeout(r, 5)));
    const log = JSON.parse(localStorage.getItem(STORAGE_KEY) as string) as SessionLog;
    expect(log).toMatchObject({ participantCode: 'P03', variant: 'A', block: 1, sequence: expect.arrayContaining(['O1', 'E2']) });
    const taps = log.events.filter((e) => e.type === 'tap');
    expect(taps.at(-1)).toMatchObject({ zone: 'grid', targetId: 'tile:espresso', orderLabel: 'O1' });
    expect(log.events.map((e) => e.type)).toEqual(['session.started', 'order.started', 'tap', 'tile.tapped', 'sheet.opened']);
    unmount();

    render(<App />);
    expect(screen.getByText(COPY.recoverExport)).toBeTruthy();
  });
});
