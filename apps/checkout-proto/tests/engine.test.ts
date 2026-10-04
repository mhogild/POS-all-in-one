import { describe, expect, it } from 'vitest';
import { COPY } from '../src/copy';
import { FIRST_SALE_NO } from '../src/till/engine';
import { makeEngine, ofType, types } from './fixtures';

describe('AC-P5 variant A: configure, then commit', () => {
  it('an item without groups adds one line at once; the column stays empty', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('cola');
    expect(engine.state.lines).toHaveLength(1);
    expect(engine.state.sheet).toBeNull();
    expect(types(log)).toContain('line.added');
  });

  it('an item with groups opens the sheet with defaults preselected; Tilføj commits (O2 in 6 taps)', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('latte');
    expect(engine.state.sheet).toMatchObject({ mode: 'add', itemId: 'latte', qty: 1, choices: { size_milk: ['lille'], milk: ['sodmaelk'] } });
    expect(engine.state.lines).toHaveLength(0);
    expect(engine.sheetUnitOre).toBe(4700);
    engine.sheetToggle('size_milk', 'stor');
    engine.sheetToggle('milk', 'havre');
    expect(engine.sheetUnitOre).toBe(6200);
    engine.sheetCommit();
    engine.selectTender('mobilepay');
    engine.finalise();
    const sale = ofType(log, 'sale.finalised')[0]!;
    expect(sale.totalOre).toBe(6200);
    expect(sale.lines[0]!.choices).toEqual({ size_milk: ['stor'], milk: ['havre'] });
    expect(ofType(log, 'sheet.closed').map((e) => e.result)).toEqual(['added']);
  });

  it('items with only optional groups still open the sheet (no fast path, D-a5)', () => {
    const { engine } = makeEngine('A');
    engine.tapTile('croissant');
    expect(engine.state.sheet?.itemId).toBe('croissant');
    expect(engine.state.lines).toHaveLength(0);
  });

  it('grid and tabs are inert while the sheet is open', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('latte');
    engine.tapTile('cola');
    engine.selectCategory('kolde');
    expect(engine.state.category).toBe('kaffe');
    expect(ofType(log, 'tap.blocked')).toEqual([
      expect.objectContaining({ zone: 'grid', reason: 'sheet-open' }),
      expect.objectContaining({ zone: 'tabs', reason: 'sheet-open' }),
    ]);
    expect(engine.state.lines).toHaveLength(0);
  });

  it('Annullér discards; qty stepper is 1..20 and multiplies the price', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('latte');
    engine.sheetCancel();
    expect(engine.state.sheet).toBeNull();
    expect(engine.state.lines).toHaveLength(0);
    engine.tapTile('kakao'); // the engine does not care which tab is shown
    engine.sheetQty(-1);
    expect(engine.state.sheet?.qty).toBe(1);
    engine.sheetQty(1);
    engine.sheetQty(1);
    expect(engine.sheetTotalOre).toBe(3 * 4500);
    for (let i = 0; i < 30; i++) engine.sheetQty(1);
    expect(engine.state.sheet?.qty).toBe(20);
    expect(ofType(log, 'sheet.qty_changed')[0]).toMatchObject({ from: 1, to: 2 });
  });

  it('editing a line: tap opens it with its choices; Gem logs line.updated; Fjern linje removes', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('latte');
    engine.sheetCommit();
    const id = engine.state.lines[0]!.lineId;
    engine.tapLine(id);
    expect(engine.state.sheet).toMatchObject({ mode: 'edit', lineId: id });
    engine.sheetToggle('milk', 'soja');
    engine.sheetQty(1);
    engine.sheetCommit();
    expect(engine.state.lines[0]).toMatchObject({ qty: 2, choices: { size_milk: ['lille'], milk: ['soja'] } });
    const upd = ofType(log, 'line.updated')[0]!;
    expect(upd.before.lineTotalOre).toBe(4700);
    expect(upd.after.lineTotalOre).toBe(2 * 5200);
    engine.tapLine(id);
    engine.sheetRemove();
    expect(engine.state.lines).toHaveLength(0);
    expect(ofType(log, 'line.removed')).toHaveLength(1);
    expect(ofType(log, 'sheet.closed').map((e) => e.result)).toEqual(['added', 'saved', 'removed']);
  });

  it('no line merging: two taps on Cola make two lines', () => {
    const { engine } = makeEngine('A');
    engine.tapTile('cola');
    engine.tapTile('cola');
    expect(engine.state.lines).toHaveLength(2);
  });

  it('rejects a tap at maxSelect with option.rejected_max and a shake', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('earlgrey');
    engine.sheetToggle('tea_add', 'honning');
    engine.sheetToggle('tea_add', 'citron');
    engine.sheetToggle('tea_add', 'maelk');
    engine.tapTile('earlgrey'); // blocked (sheet open)
    expect(engine.state.sheet?.choices['tea_add']).toHaveLength(3);
    engine.sheetCancel();
    engine.tapTile('icedlatte');
    engine.sheetToggle('syrup', 'vanilje');
    engine.sheetToggle('syrup', 'karamel');
    engine.sheetToggle('syrup', 'hasselnod');
    expect(ofType(log, 'option.rejected_max')).toEqual([expect.objectContaining({ groupId: 'syrup', optionId: 'hasselnod' })]);
    expect(engine.state.shake).toMatchObject({ groupId: 'syrup', optionId: 'hasselnod' });
  });
});

describe('AC-P6 variant B: commit, then modify', () => {
  it('a segment adds instantly with that variant and auto-selects the new line (O2 in 4 taps)', () => {
    const { engine, log } = makeEngine('B');
    engine.tapTile('latte', 'segment', 'stor');
    expect(engine.state.lines).toHaveLength(1);
    const line = engine.state.lines[0]!;
    expect(line.choices).toEqual({ size_milk: ['stor'], milk: ['sodmaelk'] });
    expect(engine.state.selectedLineId).toBe(line.lineId);
    engine.railToggle('milk', 'havre');
    expect(engine.state.lines[0]!.choices['milk']).toEqual(['havre']);
    engine.selectTender('mobilepay');
    engine.finalise();
    expect(ofType(log, 'sale.finalised')[0]!.totalOre).toBe(6200);
    expect(ofType(log, 'line.option_toggled')[0]).toMatchObject({ groupId: 'milk', optionId: 'havre', selected: true, line: { unitPriceOre: 6200 } });
  });

  it('the upper tile area adds the default variant; plain tiles add with defaults', () => {
    const { engine } = makeEngine('B');
    engine.tapTile('cappuccino', 'tile');
    engine.tapTile('kanelsnegl', 'tile');
    expect(engine.state.lines.map((l) => l.choices)).toEqual([{ size_milk: ['lille'], milk: ['sodmaelk'] }, {}]);
    expect(engine.state.selectedLineId).toBe(engine.state.lines[1]!.lineId);
  });

  it('O6: two lattes with different milk — Lille twice, then Soja on the selected second line', () => {
    const { engine } = makeEngine('B');
    engine.tapTile('latte', 'segment', 'lille');
    engine.tapTile('latte', 'segment', 'lille');
    engine.railToggle('milk', 'soja');
    expect(engine.state.lines.map((l) => l.choices['milk'])).toEqual([['sodmaelk'], ['soja']]);
  });

  it('size can be changed after the add; the grid stays active', () => {
    const { engine } = makeEngine('B');
    engine.tapTile('cappuccino', 'segment', 'lille');
    engine.railToggle('size_milk', 'stor');
    engine.selectCategory('bagvaerk');
    engine.tapTile('tebirkes');
    expect(engine.state.lines.map((l) => l.itemId)).toEqual(['cappuccino', 'tebirkes']);
    expect(engine.totalOre).toBe(5500 + 2200);
  });

  it('rail qty and Fjern linje work; tapping the selected line deselects, another line selects', () => {
    const { engine, log } = makeEngine('B');
    engine.tapTile('brownie');
    engine.railQty(1);
    expect(engine.state.lines[0]!.qty).toBe(2);
    engine.railQty(-1);
    engine.railQty(-1);
    expect(engine.state.lines[0]!.qty).toBe(1);
    expect(ofType(log, 'line.qty_changed').map((e) => [e.from, e.to])).toEqual([
      [1, 2],
      [2, 1],
    ]);
    engine.tapTile('cola');
    const [a, b] = engine.state.lines;
    engine.tapLine(b!.lineId);
    expect(engine.state.selectedLineId).toBeNull();
    engine.tapLine(a!.lineId);
    expect(engine.state.selectedLineId).toBe(a!.lineId);
    engine.railRemove();
    expect(engine.state.lines.map((l) => l.itemId)).toEqual(['cola']);
    expect(engine.state.selectedLineId).toBeNull();
    expect(types(log)).toEqual(expect.arrayContaining(['line.selected', 'line.deselected', 'line.removed']));
  });
});

describe('AC-P8 finalisation (§5)', () => {
  it('no tender is preselected; button labels follow §5.1 exactly', () => {
    const { engine } = makeEngine('A');
    expect(engine.state.tender).toBeNull();
    expect(engine.commit).toEqual({ kind: 'empty', label: 'Afslut salg' });
    engine.tapTile('kanelsnegl');
    expect(engine.commit).toEqual({ kind: 'no-tender', label: 'Vælg betaling' });
    engine.selectTender('cash');
    expect(engine.commit).toEqual({ kind: 'ready', label: 'Afslut salg · 30,00 kr' });
    engine.selectTender('cash'); // tapping it again deselects it
    expect(engine.state.tender).toBeNull();
  });

  it('a tap while disabled logs finalise.blocked with the reason', () => {
    const { engine, log } = makeEngine('B');
    engine.finalise();
    engine.tapTile('cola');
    engine.finalise();
    expect(ofType(log, 'finalise.blocked').map((e) => e.reason)).toEqual(['empty', 'no-tender']);
    expect(engine.state.finalised).toBeNull();
  });

  it('finalises immediately with Salg nr. 1001, 1002, ... and locks grid, tabs and lines', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('cola');
    engine.selectTender('card');
    engine.finalise();
    expect(engine.state.finalised).toEqual({ saleNo: FIRST_SALE_NO, tender: 'card', totalOre: 2800 });
    engine.tapTile('vand');
    expect(engine.state.toast?.text).toBe('Salget er afsluttet. Tryk “Næste ordre” for at starte en ny.');
    engine.selectCategory('kage');
    engine.tapLine(engine.state.lines[0]!.lineId);
    expect(engine.state.toast?.text).toBe('Salg nr. 1001 er registreret og kan ikke ændres.');
    engine.selectTender('cash');
    engine.clearBasket();
    expect(engine.state.lines).toHaveLength(1);
    expect(engine.state.tender).toBe('card');
    expect(engine.state.category).toBe('kaffe');
    expect(ofType(log, 'tap.blocked')).toEqual([
      expect.objectContaining({ zone: 'grid', reason: 'finalised' }),
      expect.objectContaining({ zone: 'tabs', reason: 'finalised' }),
      expect.objectContaining({ zone: 'basket-line', reason: 'finalised' }),
    ]);
    expect(ofType(log, 'toast.shown').map((e) => e.id)).toEqual(['finalised-grid', 'finalised-grid', 'finalised-line']);
    // No auto-advance: still locked until Næste ordre.
    expect(engine.state.finalised).not.toBeNull();
    engine.nextOrder();
    expect(engine.state.finalised).toBeNull();
    expect(engine.state.lines).toHaveLength(0);
    expect(engine.state.orderLabel).toBe('O2');
    engine.selectCategory('kolde');
    engine.tapTile('vand');
    engine.selectTender('mobilepay');
    engine.finalise();
    expect(engine.state.finalised?.saleNo).toBe(1002);
  });

  it('Næste ordre reselects Kaffe and advances the label through the block-1 sequence', () => {
    const { engine, log } = makeEngine('B');
    const seen: (string | null)[] = [engine.state.orderLabel];
    for (let i = 0; i < 13; i++) {
      engine.selectCategory('kolde');
      engine.tapTile('vand');
      engine.selectTender('card');
      engine.finalise();
      engine.nextOrder();
      expect(engine.state.category).toBe('kaffe');
      seen.push(engine.state.orderLabel);
    }
    expect(seen.slice(0, 13)).toEqual(['O1', 'O2', 'O3', 'O4', 'E1', 'O5', 'O6', 'O7', 'O8', 'E2', 'O9', 'O10', null]);
    expect(ofType(log, 'order.started').map((e) => e.trigger)).toEqual(['session-start', ...Array(13).fill('next-button')]);
  });

  it('facilitator ◀ ▶ relabels the current interval and logs facilitator.label_set', () => {
    const { engine, log } = makeEngine('A');
    engine.relabel(1);
    engine.relabel(1);
    engine.relabel(-1);
    expect(engine.state.orderLabel).toBe('O2');
    expect(ofType(log, 'facilitator.label_set').map((e) => [e.from, e.to])).toEqual([
      ['O1', 'O2'],
      ['O2', 'O3'],
      ['O3', 'O2'],
    ]);
    engine.relabel(-1);
    engine.relabel(-1); // clamps at the first label
    expect(engine.state.orderLabel).toBe('O1');
  });

  it('A: the open sheet also blocks tender, Ryd ordre and Afslut so a half-configured item cannot be lost', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('cola');
    engine.selectTender('card');
    engine.tapTile('latte');
    engine.finalise();
    engine.clearBasket();
    engine.selectTender('cash');
    expect(engine.state.finalised).toBeNull();
    expect(engine.state.tender).toBe('card');
    expect(ofType(log, 'tap.blocked').map((e) => e.zone)).toEqual(['finalise', 'basket', 'tender']);
  });

  it('A: a tap blocked by the open sheet is never silent — toast + pulse on every blocked zone', () => {
    const { engine, log } = makeEngine('A');
    engine.tapTile('cola');
    const line = engine.state.lines[0]!.lineId;
    engine.tapTile('latte'); // sheet open
    expect(engine.state.nudge).toBe(0);
    engine.tapTile('espresso');
    expect(engine.state.toast).toMatchObject({ id: 'sheet-open', text: 'Tryk Tilføj eller Annullér først.' });
    expect(engine.state.nudge).toBe(1);
    engine.selectCategory('kage');
    engine.tapLine(line);
    engine.selectTender('card');
    engine.finalise();
    engine.clearBasket();
    expect(engine.state.nudge).toBe(6);
    expect(ofType(log, 'toast.shown').map((e) => e.id)).toEqual(Array(6).fill('sheet-open'));
    expect(ofType(log, 'tap.blocked').map((e) => e.zone)).toEqual(['grid', 'tabs', 'basket-line', 'tender', 'finalise', 'basket']);
    expect(COPY.toastSheetOpen).toBe('Tryk Tilføj eller Annullér først.');
    // Nothing else changed: the sheet is still open on the latte, the basket still holds the cola.
    expect(engine.state.sheet?.itemId).toBe('latte');
    expect(engine.state.lines.map((l) => l.itemId)).toEqual(['cola']);
  });

  it('A: the nudge counter resets whenever a sheet opens (add or edit), so pulses never carry over', () => {
    const { engine } = makeEngine('A');
    engine.tapTile('latte');
    engine.tapTile('cola');
    expect(engine.state.nudge).toBe(1);
    engine.sheetCancel();
    expect(engine.state.nudge).toBe(1); // irrelevant while no sheet is shown
    engine.tapTile('mocha');
    expect(engine.state.nudge).toBe(0);
    engine.sheetCommit();
    engine.tapLine(engine.state.lines[0]!.lineId);
    expect(engine.state.sheet?.mode).toBe('edit');
    expect(engine.state.nudge).toBe(0);
    engine.selectTender('card');
    expect(engine.state.nudge).toBe(1);
  });
});

describe('AC-P9 void mock (§5.4): UI only', () => {
  it('opens and closes, logs dwell, and changes no sale state', () => {
    const { engine, log, clock } = makeEngine('A');
    engine.tapTile('cola');
    engine.selectTender('card');
    engine.finalise();
    const before = JSON.stringify({ lines: engine.state.lines, finalised: engine.state.finalised, tender: engine.state.tender });
    engine.openVoid();
    expect(engine.state.voidOpen).toBe(true);
    clock.advance(4000);
    engine.closeVoid();
    expect(engine.state.voidOpen).toBe(false);
    expect(JSON.stringify({ lines: engine.state.lines, finalised: engine.state.finalised, tender: engine.state.tender })).toBe(before);
    expect(ofType(log, 'voidmock.opened')[0]).toMatchObject({ saleNo: 1001 });
    expect(ofType(log, 'voidmock.closed')[0]!.dwellMs).toBeGreaterThanOrEqual(4000);
    expect(COPY.voidBadge).toBe('PROTOTYPE · IKKE FORBUNDET');
  });

  it('cannot open before finalisation', () => {
    const { engine } = makeEngine('B');
    engine.openVoid();
    expect(engine.state.voidOpen).toBe(false);
  });
});

describe('basket', () => {
  it('Ryd ordre empties an unfinalised basket without confirmation and logs the lines', () => {
    const { engine, log } = makeEngine('B');
    engine.tapTile('cola');
    engine.tapTile('vand');
    engine.selectTender('card');
    engine.clearBasket();
    expect(engine.state.lines).toEqual([]);
    expect(engine.state.tender).toBeNull();
    expect(ofType(log, 'basket.cleared')[0]!.lines.map((l) => l.itemId)).toEqual(['cola', 'vand']);
  });
});
