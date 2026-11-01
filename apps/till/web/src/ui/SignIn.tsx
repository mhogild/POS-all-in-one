// U-A7c: the tile screen (PLAN-AUTH-UNITS §4.3, SA-6 (4)): one tile per employee from GET /api/staff/tiles, showing the
// displayName only. The notice ("Du er logget ud.") sits in a persistent live region so it is announced on arrival.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { StaffTileDto } from '../../../shared/api';
import { fetchTiles } from '../api/session';
import { COPY } from '../copy';

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; tiles: StaffTileDto[] };

export function SignIn({ notice, lockedUntil, fetchImpl, onPick }: {
  notice: string | null;
  /** employeeId -> a "Låst til HH:MM" text, learned from a 423 this page load. */
  lockedUntil: Readonly<Record<string, string>>;
  fetchImpl?: typeof fetch;
  onPick(tile: StaffTileDto): void;
}) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reload = useCallback(() => {
    setLoad({ kind: 'loading' });
    fetchTiles(fetchImpl).then(
      (tiles) => setLoad({ kind: 'ready', tiles }),
      () => setLoad({ kind: 'failed' }),
    );
  }, [fetchImpl]);
  useEffect(reload, [reload]);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <main className="signin" data-testid="tiles-screen">
      <h1 ref={headingRef} tabIndex={-1} className="signin-title">
        {COPY.signInTitle}
      </h1>
      <div className="signin-notice" role="status" data-testid="signin-notice">
        {notice ?? ''}
      </div>
      {load.kind === 'loading' ? <p role="status">{COPY.staffLoading}</p> : null}
      {load.kind === 'failed' ? (
        <div role="alert" className="signin-failed">
          <p>{COPY.staffFailed}</p>
          <button type="button" className="btn primary" onClick={reload}>
            {COPY.retry}
          </button>
        </div>
      ) : null}
      {load.kind === 'ready' && load.tiles.length === 0 ? <p role="status">{COPY.staffEmpty}</p> : null}
      {load.kind === 'ready' && load.tiles.length > 0 ? (
        <div className="staff-grid" role="group" aria-label={COPY.staffLabel}>
          {load.tiles.map((t) => (
            <button key={t.employeeId} type="button" className="staff-tile" data-testid="staff-tile" onClick={() => onPick(t)}>
              <span className="staff-name">{t.displayName}</span>
              {lockedUntil[t.employeeId] ? <span className="staff-lock">{lockedUntil[t.employeeId]}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </main>
  );
}
