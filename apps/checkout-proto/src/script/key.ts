// DISCOVERY.md §3: the script key and the block → sequence rule (AC-P7, AC-P14).
import type { LineChoice, TenderId } from '../catalogue/types';
import raw from './key.json' with { type: 'json' };

export type OrderKind = 'typical' | 'inject-before' | 'inject-after';

export interface ExpectedLine {
  itemId: string;
  qty: number;
  choices: LineChoice;
}

export interface ScriptOrder {
  label: string;
  kind: OrderKind;
  expected: { tender: TenderId; lines: ExpectedLine[] };
  expectedTotalOre: number;
  changed?: { lines: ExpectedLine[]; expectedTotalOre: number };
}

export interface ScriptKey {
  scriptId: string;
  catalogueVersion: string;
  sequences: { block1: string[]; block2: string[] };
  orders: ScriptOrder[];
}

export const SCRIPT_KEY: ScriptKey = raw as ScriptKey;

export type Block = 0 | 1 | 2;
export type Variant = 'A' | 'B';

/** Block 0 is unscored practice and has no sequence. */
export function sequenceForBlock(block: Block, key: ScriptKey = SCRIPT_KEY): string[] {
  if (block === 1) return [...key.sequences.block1];
  if (block === 2) return [...key.sequences.block2];
  return [];
}

export const PARTICIPANT_CODE = /^P\d{2}$/;

export function isValidParticipantCode(code: string): boolean {
  return PARTICIPANT_CODE.test(code);
}

/**
 * §4.4 counterbalancing: odd code → A in block 1, B in block 2; even code → the reverse.
 * Block 0 (practice) runs on whichever variant the next scored block uses, so it returns null.
 */
export function counterbalancedVariant(code: string, block: Block): Variant | null {
  if (!isValidParticipantCode(code) || block === 0) return null;
  const odd = Number(code.slice(1)) % 2 === 1;
  if (block === 1) return odd ? 'A' : 'B';
  return odd ? 'B' : 'A';
}
