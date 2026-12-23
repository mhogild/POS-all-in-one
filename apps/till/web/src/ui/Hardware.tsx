// U-H4 (item 12, desktop shell + hardware): the "Hardware" settings screen (SPEC AC-D.7, PLAN §U-H4).
// Lists paired USB/serial devices via the device port, offers "Vælg USB-printer" (one per-origin grant,
// re-grantable), and the "Udskriv via browser" / "Udskriv via USB-printer" choice persisted in
// localStorage only — no server state, no secret. Danish strings in COPY.hardware. Touch targets ≥ 44 px.
import { useEffect, useState } from 'react';
import type { PairedDevice } from '../../../../../src/device';
import { getDevicePort, getPrintChoice, setPrintChoice, type PrintDriverChoice } from '../device-port';
import { COPY } from '../copy';

export function Hardware({ onClose }: { onClose: () => void }) {
  const [devices, setDevices] = useState<readonly PairedDevice[] | null>(null);
  const [choice, setChoice] = useState<PrintDriverChoice>(getPrintChoice());
  const [err, setErr] = useState<string | null>(null);

  const refresh = (): void => {
    void getDevicePort()
      .listPaired()
      .then((d) => {
        setDevices(d);
        setErr(null);
      })
      .catch(() => {
        setDevices([]);
        setErr(COPY.hardware.loadFailed);
      });
  };

  useEffect(refresh, []);

  const pick = (c: PrintDriverChoice): void => {
    setChoice(c);
    setPrintChoice(c);
  };

  const requestPrinter = (): void => {
    void getDevicePort()
      .requestPrinter()
      .then((d) => {
        if (d !== null) pick('usb'); // a granted printer implies the USB choice
        refresh();
      })
      .catch(() => setErr(COPY.hardware.loadFailed));
  };

  return (
    <div className="hardware" role="dialog" aria-modal="true" aria-labelledby="hardware-title">
      <header className="hardware-header">
        <h1 id="hardware-title" data-testid="hardware-title">{COPY.hardware.title}</h1>
        <button
          type="button"
          className="btn secondary"
          onClick={onClose}
          style={{ minHeight: '44px', minWidth: '44px' }}
          data-testid="hardware-close"
        >
          {COPY.deBack}
        </button>
      </header>

      <main>
        {err !== null && (
          <div role="alert" data-testid="hardware-error">{err}</div>
        )}

        <section aria-label={COPY.hardware.devicesLabel}>
          <h2>{COPY.hardware.devicesLabel}</h2>
          {devices === null ? (
            <p data-testid="hardware-loading">{COPY.hardware.loading}</p>
          ) : devices.length === 0 ? (
            <p data-testid="hardware-devices-empty">{COPY.hardware.noDevices}</p>
          ) : (
            <ul className="hardware-list" data-testid="hardware-devices">
              {devices.map((d) => (
                <li key={d.id} data-testid={`hardware-device-${d.id}`}>
                  {d.name} ({d.kind === 'usb' ? 'USB' : 'seriel'})
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="btn secondary"
            style={{ minHeight: '44px' }}
            data-testid="hardware-choose-printer"
            onClick={requestPrinter}
          >
            {COPY.hardware.choosePrinter}
          </button>
        </section>

        <section aria-label={COPY.hardware.printLabel}>
          <h2>{COPY.hardware.printLabel}</h2>
          <label style={{ minHeight: '44px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="radio"
              name="print-driver"
              checked={choice === 'browser'}
              onChange={() => pick('browser')}
              style={{ minHeight: '44px', minWidth: '44px' }}
              data-testid="print-driver-browser"
            />
            <span>{COPY.hardware.printBrowser}</span>
          </label>
          <label style={{ minHeight: '44px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <input
              type="radio"
              name="print-driver"
              checked={choice === 'usb'}
              onChange={() => pick('usb')}
              style={{ minHeight: '44px', minWidth: '44px' }}
              data-testid="print-driver-usb"
            />
            <span>{COPY.hardware.printUsb}</span>
          </label>
        </section>
      </main>
    </div>
  );
}
