import { describe, expect, it } from 'vitest';
import { MENU } from '../src/catalogue/menu';
import { basketTotalOre, indexCatalogue } from '../src/catalogue/pricing';
import { SCRIPT_KEY, counterbalancedVariant, isValidParticipantCode, sequenceForBlock } from '../src/script/key';
import { parseStartParams } from '../src/ui/StartScreen';

const idx = indexCatalogue(MENU);
const total = (lines: { itemId: string; qty: number; choices: Record<string, string[]> }[]) =>
  basketTotalOre(
    idx,
    lines.map((l, i) => ({ ...l, lineId: `k${i}` })),
  );

describe('AC-P14 script key', () => {
  it('ships all 12 orders and both sequences of §3', () => {
    expect(SCRIPT_KEY.scriptId).toBe('counter-12/v1');
    expect(SCRIPT_KEY.catalogueVersion).toBe(MENU.version);
    expect(SCRIPT_KEY.orders.map((o) => o.label)).toEqual(['O1', 'O2', 'O3', 'O4', 'E1', 'O5', 'O6', 'O7', 'O8', 'E2', 'O9', 'O10']);
    expect(SCRIPT_KEY.sequences.block1).toEqual(['O1', 'O2', 'O3', 'O4', 'E1', 'O5', 'O6', 'O7', 'O8', 'E2', 'O9', 'O10']);
    expect(SCRIPT_KEY.sequences.block2).toEqual(['O6', 'O3', 'O9', 'O1', 'O10', 'O2', 'O8', 'O5', 'O7', 'O4']);
    const kinds = new Map(SCRIPT_KEY.orders.map((o) => [o.label, o.kind]));
    expect(kinds.get('E1')).toBe('inject-before');
    expect(kinds.get('E2')).toBe('inject-after');
    expect([...kinds.values()].filter((k) => k === 'typical')).toHaveLength(10);
  });

  it('every expectedTotalOre recomputed from the catalogue equals §3 (O1 4500 ... O10 18600)', () => {
    const SECTION_3 = new Map([
      ['O1', 4500],
      ['O2', 6200],
      ['O3', 8900],
      ['O4', 6000],
      ['E1', 12400],
      ['O5', 10000],
      ['O6', 16300],
      ['O7', 10500],
      ['O8', 22100],
      ['E2', 7700],
      ['O9', 11700],
      ['O10', 18600],
    ]);
    for (const o of SCRIPT_KEY.orders) {
      expect(total(o.expected.lines), o.label).toBe(SECTION_3.get(o.label));
      expect(o.expectedTotalOre, o.label).toBe(SECTION_3.get(o.label));
    }
    const e2 = SCRIPT_KEY.orders.find((o) => o.label === 'E2');
    expect(e2?.changed).toBeDefined();
    expect(total(e2!.changed!.lines)).toBe(8100);
    expect(e2!.changed!.expectedTotalOre).toBe(8100);
  });

  it('tender mix is Kort x6, MobilePay x4, Kontant x2', () => {
    const count = (t: string) => SCRIPT_KEY.orders.filter((o) => o.expected.tender === t).length;
    expect([count('card'), count('mobilepay'), count('cash')]).toEqual([6, 4, 2]);
  });
});

describe('AC-P7 block -> sequence, counterbalancing, URL prefill', () => {
  it('block sets the sequence; block 0 has none', () => {
    expect(sequenceForBlock(1)).toEqual(SCRIPT_KEY.sequences.block1);
    expect(sequenceForBlock(2)).toEqual(SCRIPT_KEY.sequences.block2);
    expect(sequenceForBlock(0)).toEqual([]);
  });
  it('odd codes do A then B; even codes B then A; practice has no schedule', () => {
    expect([counterbalancedVariant('P01', 1), counterbalancedVariant('P01', 2)]).toEqual(['A', 'B']);
    expect([counterbalancedVariant('P04', 1), counterbalancedVariant('P04', 2)]).toEqual(['B', 'A']);
    expect(counterbalancedVariant('P03', 0)).toBeNull();
    expect(counterbalancedVariant('X1', 1)).toBeNull();
  });
  it('parses ?p=&v=&b= and ignores anything invalid', () => {
    expect(parseStartParams('?p=P03&v=B&b=1')).toEqual({ participantCode: 'P03', variant: 'B', block: 1 });
    expect(parseStartParams('?p=p07&v=a&b=2')).toEqual({ participantCode: 'P07', variant: 'A', block: 2 });
    expect(parseStartParams('?p=Anna&v=C&b=9')).toEqual({});
  });
});

describe('AC-P13 participant code', () => {
  it('accepts only ^P\\d{2}$', () => {
    for (const ok of ['P01', 'P99', 'P00']) expect(isValidParticipantCode(ok)).toBe(true);
    for (const bad of ['', 'P1', 'P001', 'p01', 'A01', 'P0a', ' P01', 'Anna']) expect(isValidParticipantCode(bad)).toBe(false);
  });
});
