// Contract stub (PLAN §3, U-K1). Bodies land in the next commit.
import type { TillView } from '../catalogue/types';
import type { MinorUnits } from '../contract/types';
import type { FinaliseLineInput } from '../core/finalise';
import type { TaxRuleV1 } from '../core/tax';
import type { AddLineRequest, LineChange, OrderLine, OrderTotals } from './types';

const STUB = 'U-K1 contract stub: not implemented yet';

export function snapshotLine(_view: TillView, _req: AddLineRequest, _orderLineId: string): OrderLine { throw new Error(STUB); }
export function applyChange(_view: TillView, _line: OrderLine, _change: LineChange): OrderLine { throw new Error(STUB); }
export function exclusiveAtLineLevel(_inclMinor: MinorUnits, _rule: TaxRuleV1): MinorUnits { throw new Error(STUB); } // half-up, once
export function toFinaliseLines(_lines: readonly OrderLine[]): FinaliseLineInput[] { throw new Error(STUB); }
export function orderTotals(_lines: readonly OrderLine[]): OrderTotals { throw new Error(STUB); } // Σ of toFinaliseLines, exactly
