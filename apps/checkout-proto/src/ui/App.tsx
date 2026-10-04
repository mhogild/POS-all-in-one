import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPersister, downloadJson, exportStoredLog, hasUnexportedLog } from '../log/storage';
import type { DeviceInfo, TapZone } from '../log/types';
import { sequenceForBlock } from '../script/key';
import { TillEngine } from '../till/engine';
import { EndedScreen, StartScreen, parseStartParams, type StartChoice } from './StartScreen';
import { Till } from './Till';

/** §6.1 device: viewport, dpr, touch, platform — never the browser identification string (AC-P13, D-a18). */
function deviceInfo(): DeviceInfo {
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    dpr: window.devicePixelRatio,
    touch: navigator.maxTouchPoints > 0,
    platform: navigator.platform,
  };
}

type Screen = { kind: 'start' } | { kind: 'till'; engine: TillEngine } | { kind: 'ended'; engine: TillEngine };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'start' });
  const [canRecover, setCanRecover] = useState(() => hasUnexportedLog());
  const initial = useMemo(() => parseStartParams(window.location.search), []);
  const persister = useMemo(() => createPersister(), []);
  const engine = screen.kind === 'start' ? null : screen.engine;

  // Every raw pointerdown is a `tap` (§6.2). Capture phase, so it is logged before any handler.
  useEffect(() => {
    if (!engine || screen.kind !== 'till') return;
    const onDown = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      const zone = (el?.closest('[data-log-zone]')?.getAttribute('data-log-zone') ?? 'other') as TapZone;
      const id = el?.closest('[data-log-id]')?.getAttribute('data-log-id') ?? 'none';
      engine.tap(zone, id, e.clientX, e.clientY);
    };
    document.addEventListener('pointerdown', onDown, { capture: true });
    return () => document.removeEventListener('pointerdown', onDown, { capture: true });
  }, [engine, screen.kind]);

  useEffect(() => {
    const onHide = () => persister.flush();
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [persister]);

  const start = useCallback(
    (c: StartChoice) => {
      const e = new TillEngine(
        {
          appVersion: __APP_VERSION__,
          participantCode: c.participantCode,
          variant: c.variant,
          block: c.block,
          sequence: sequenceForBlock(c.block),
          device: deviceInfo(),
          startedAtIso: new Date().toISOString(),
        },
        { now: () => performance.now(), persist: (log) => persister.persist(log) },
      );
      setScreen({ kind: 'till', engine: e });
    },
    [persister],
  );

  const exportNow = useCallback(() => {
    if (!engine) return;
    const { filename, json } = engine.exportLog();
    persister.flush();
    downloadJson(filename, json);
  }, [engine, persister]);

  const end = useCallback(() => {
    if (!engine) return;
    engine.endSession();
    persister.flush();
    setScreen({ kind: 'ended', engine });
  }, [engine, persister]);

  if (screen.kind === 'till') return <Till engine={screen.engine} onExport={exportNow} onEnd={end} />;
  if (screen.kind === 'ended') {
    return (
      <EndedScreen
        onExport={exportNow}
        onNew={() => {
          setCanRecover(hasUnexportedLog());
          setScreen({ kind: 'start' });
        }}
      />
    );
  }
  return (
    <StartScreen
      initial={initial}
      canRecover={canRecover}
      onRecover={() => {
        exportStoredLog();
        setCanRecover(false);
      }}
      onStart={start}
    />
  );
}
