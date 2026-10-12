// Variant A's sheet (D-401): axes, then modifier groups, then qty and Tilføj / Gem. Moved out of
// Till.tsx unchanged apart from the busy state (review S4) and the stable-key shake (review N1).
import { useEffect, useRef, type ReactNode } from 'react';
import { QUANTITY_MAX } from '../../../../../src/checkout/types';
import type { TillModifierGroupDto, TillProductDto } from '../../../shared/api';
import { COPY } from '../copy';
import { Stepper, breakable, formatDelta, formatKr } from './parts';
import * as S from './sheet-model';

export interface SheetProps {
  product: TillProductDto;
  state: S.SheetState;
  nudge: number;
  busy: boolean;
  shake: string | null;
  onChange(s: S.SheetState): void;
  onShake(optionId: string | null): void;
  onBlocked(text: string): void;
  onCancel(): void;
  onCommit(p: TillProductDto, s: S.SheetState): void;
  onRemove(s: S.SheetState): void;
}

export function Sheet({ product: p, state: s, nudge, busy, shake, onChange, onShake, onBlocked, onCancel, onCommit, onRemove }: SheetProps) {
  const headRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => headRef.current?.focus(), [s.productId, s.orderLineId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const unit = S.previewUnit(p, s);
  const block = S.blocker(p, s);
  const commit = () => {
    if (busy) return;
    if (block) onBlocked(block.messageDa);
    else onCommit(p, s);
  };
  const toggle = (g: TillModifierGroupDto, optionId: string) => {
    if (busy) return;
    const r = S.toggleOption(g, s, optionId);
    if (r.kind === 'changed') onChange(r.state);
    else if (r.kind === 'rejected-max') onShake(optionId);
  };

  return (
    <div className={`panel sheet${s.mode === 'edit' ? ' edit' : ''}`} role="region" aria-label={p.name} data-testid="sheet">
      <h2 className="panel-head" ref={headRef} tabIndex={-1}>
        <span className="panel-title">{p.name}</span>
        <span className="panel-price num" data-testid="sheet-price">{formatKr(s.mode === 'edit' ? unit * BigInt(s.quantity) : unit)}</span>
      </h2>
      <div className="panel-body">
        <div className="groups">
          {p.axes.map((axis, a) => (
            <ChipGroup key={axis.axisId} id={axis.axisId} label={axis.name} hint={null} missing={false}>
              {axis.values.map((v) => (
                <Chip
                  key={v.valueId}
                  on={s.axisValueIds[a] === v.valueId}
                  disabled={!S.axisValueEnabled(p, s, a, v.valueId)}
                  label={v.shortLabel ?? v.name}
                  delta=""
                  shaking={false}
                  onClick={() => !busy && onChange(S.pickAxisValue(p, s, a, v.valueId))}
                />
              ))}
            </ChipGroup>
          ))}
          {p.modifierGroups.map((g) => (
            <ChipGroup
              key={g.groupId}
              id={g.groupId}
              label={g.name}
              hint={g.select === 'multi' && g.max !== null && g.max < g.options.length ? COPY.maxHint(g.max) : null}
              missing={block?.groupId === g.groupId && g.required}
            >
              {g.options.map((o) => (
                <Chip
                  key={o.optionId}
                  on={(s.picked[g.groupId] ?? []).includes(o.optionId)}
                  disabled={!o.available}
                  removal={g.presentation === 'removal'}
                  label={o.shortLabel ?? o.name}
                  delta={formatDelta(o.deltaInclMinor)}
                  shaking={shake === o.optionId}
                  onShakeEnd={() => onShake(null)}
                  onClick={() => toggle(g, o.optionId)}
                />
              ))}
            </ChipGroup>
          ))}
        </div>
      </div>
      <div className="panel-foot">
        <Stepper
          value={s.quantity}
          min={1}
          max={QUANTITY_MAX}
          onDec={() => !busy && s.quantity > 1 && onChange({ ...s, quantity: s.quantity - 1 })}
          onInc={() => !busy && s.quantity < QUANTITY_MAX && onChange({ ...s, quantity: s.quantity + 1 })}
        />
        {s.mode === 'add' ? (
          <div className={`foot-row two${nudge > 0 ? ' nudge' : ''}`} key={`add-${nudge}`}>
            <button type="button" className="btn secondary" onClick={onCancel}>
              {COPY.cancel}
            </button>
            <button type="button" className="btn primary tall add" aria-disabled={block !== null || busy} data-testid="sheet-add" onClick={commit}>
              <span>
                {COPY.addPrefix} <span className="money num">{formatKr(unit * BigInt(s.quantity))}</span>
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className="foot-row one">
              <button type="button" className="btn destructive" aria-disabled={busy} data-testid="sheet-remove" onClick={() => !busy && onRemove(s)}>
                {COPY.removeLine}
              </button>
            </div>
            <div className={`foot-row halves${nudge > 0 ? ' nudge' : ''}`} key={`edit-${nudge}`}>
              <button type="button" className="btn secondary" onClick={onCancel}>
                {COPY.cancel}
              </button>
              <button type="button" className="btn primary tall" aria-disabled={block !== null || busy} data-testid="sheet-save" onClick={commit}>
                {COPY.save}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ChipGroup({ id, label, hint, missing, children }: { id: string; label: string; hint: string | null; missing: boolean; children: ReactNode }) {
  return (
    <section className={`group${missing ? ' missing' : ''}`} aria-labelledby={`h-${id}`}>
      <h3 id={`h-${id}`} className="group-head">
        {label}
        {hint ? <span className="group-max">{hint}</span> : null}
      </h3>
      <div className="chips">{children}</div>
    </section>
  );
}

/** The shake is a class toggled by state and cleared on animationend, so the chip (and focus) stays put. */
function Chip({ on, disabled, removal, label, delta, shaking, onShakeEnd, onClick }: {
  on: boolean; disabled: boolean; removal?: boolean; label: string; delta: string; shaking: boolean; onShakeEnd?(): void; onClick(): void;
}) {
  return (
    <button
      type="button"
      className={`chip${on ? ' on' : ''}${shaking ? ' shake' : ''}${removal ? ' removal' : ''}`}
      aria-pressed={on}
      aria-disabled={disabled}
      onAnimationEnd={shaking ? onShakeEnd : undefined}
      onClick={onClick}
    >
      {on ? <span className="chip-tick" aria-hidden="true">✓</span> : null}
      <span className="chip-label">{breakable(label)}</span>
      {delta ? <span className="chip-delta num">{delta} kr</span> : null}
    </button>
  );
}
