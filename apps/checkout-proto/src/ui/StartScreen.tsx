// §4.4 start screen. URL params prefill the form; they never bypass it.
import { useState } from 'react';
import { COPY } from '../copy';
import { counterbalancedVariant, isValidParticipantCode, type Block, type Variant } from '../script/key';
import { Check } from './parts';

export interface StartChoice {
  participantCode: string;
  variant: Variant;
  block: Block;
}

export function parseStartParams(search: string): Partial<StartChoice> {
  const q = new URLSearchParams(search);
  const out: Partial<StartChoice> = {};
  const p = q.get('p')?.toUpperCase();
  if (p && isValidParticipantCode(p)) out.participantCode = p;
  const v = q.get('v')?.toUpperCase();
  if (v === 'A' || v === 'B') out.variant = v;
  const b = q.get('b');
  if (b === '0' || b === '1' || b === '2') out.block = Number(b) as Block;
  return out;
}

export function StartScreen({
  initial,
  canRecover,
  onRecover,
  onStart,
}: {
  initial: Partial<StartChoice>;
  canRecover: boolean;
  onRecover(): void;
  onStart(choice: StartChoice): void;
}) {
  const [code, setCode] = useState(initial.participantCode ?? '');
  const [block, setBlock] = useState<Block>(initial.block ?? 1);
  const [variant, setVariant] = useState<Variant | null>(initial.variant ?? null);
  const valid = isValidParticipantCode(code);
  const scheduled = counterbalancedVariant(code, block);
  const effective: Variant | null = variant ?? scheduled;
  const ready = valid && effective !== null;
  const v1 = counterbalancedVariant(code, 1);
  const v2 = counterbalancedVariant(code, 2);

  return (
    <main className="start">
      <form
        className="start-card"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && effective) onStart({ participantCode: code, variant: effective, block });
        }}
      >
        <div className="start-brand">
          <span className="brand-name">{COPY.tillName}</span>
          <span className="badge-proto">{COPY.prototypeBadge}</span>
        </div>
        <h1>{COPY.startTitle}</h1>

        {canRecover ? (
          <div className="recover" role="status">
            <p>
              <strong>{COPY.recoverTitle}</strong> {COPY.recoverWarn}
            </p>
            <button type="button" className="btn secondary" onClick={onRecover}>
              {COPY.recoverExport}
            </button>
          </div>
        ) : null}

        <label className="field">
          <span className="field-label">{COPY.participantCode}</span>
          <input
            className="code-input num"
            name="participantCode"
            value={code}
            maxLength={3}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            inputMode="text"
            pattern="P[0-9]{2}"
            aria-invalid={code.length > 0 && !valid}
            aria-describedby="code-help"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^P0-9]/g, '').slice(0, 3))}
          />
          <span id="code-help" className="field-help">
            {COPY.participantCodeHelp}
          </span>
        </label>

        <fieldset className="field">
          <legend className="field-label">{COPY.block}</legend>
          <div className="segmented">
            {([0, 1, 2] as Block[]).map((b) => (
              <button
                key={b}
                type="button"
                className={block === b ? 'on' : ''}
                aria-pressed={block === b}
                onClick={() => setBlock(b)}
              >
                {block === b ? <Check /> : null}
                {b === 0 ? COPY.block0 : b === 1 ? COPY.block1 : COPY.block2}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset className="field">
          <legend className="field-label">{COPY.variant}</legend>
          <div className="segmented">
            {(['A', 'B'] as Variant[]).map((v) => (
              <button
                key={v}
                type="button"
                className={effective === v ? 'on' : ''}
                aria-pressed={effective === v}
                onClick={() => setVariant(v)}
              >
                {effective === v ? <Check /> : null}
                {v === 'A' ? COPY.variantA : COPY.variantB}
              </button>
            ))}
          </div>
          {v1 && v2 ? (
            <span className="field-help">
              {COPY.schedule(v1, v2)}
              {scheduled && effective && scheduled !== effective ? <strong> {COPY.scheduleMismatch}</strong> : null}
            </span>
          ) : null}
        </fieldset>

        <button type="submit" className="btn primary xl" aria-disabled={!ready} disabled={!ready} data-testid="start">
          {COPY.start}
        </button>
      </form>
    </main>
  );
}

export function EndedScreen({ onExport, onNew }: { onExport(): void; onNew(): void }) {
  return (
    <main className="start">
      <div className="start-card">
        <h1>{COPY.endedTitle}</h1>
        <p className="field-help">{COPY.endedBody}</p>
        <button type="button" className="btn primary xl" onClick={onExport}>
          {COPY.exportLog}
        </button>
        <button type="button" className="btn secondary" onClick={onNew}>
          {COPY.newSession}
        </button>
      </div>
    </main>
  );
}
