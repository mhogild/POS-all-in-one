// U-H4 (item 12, desktop shell + hardware): the till web's device-port selector (SPEC AC-D.7/AC-D.8,
// PLAN .planning/desktop-shell/PLAN.md §U-H4). Every hardware call site goes through getDevicePort() —
// never a driver directly (the import-boundary test allows only apps/till/web to import src/device).
//
// Driver choice persists in localStorage ONLY (AC-D.7: no server state, no secret). The e2e suite injects
// `window.__posDeviceMock = true` via addInitScript; when set, the port is an ESC/POS driver over a mock
// transport whose captured bytes the test reads back from `window.__posDeviceMockTransport`.
import {
  createBrowserPrintDriver,
  createESCPOSDriver,
  createMockTransport,
  type DevicePort,
  type MockTransport,
} from '../../../../src/device';
// The barrel exports ESCPOSDriver type-only; the e2e mock needs the class value (withMock).
import { ESCPOSDriver } from '../../../../src/device/drivers/escpos';

/** localStorage key for the print-driver choice (AC-D.7: PWA-local only). */
const PRINT_DRIVER_KEY = 'pos.printDriver';

export type PrintDriverChoice = 'browser' | 'usb';

declare global {
  interface Window {
    /** e2e hook: when true, getDevicePort() returns an ESC/POS driver over a mock transport. */
    __posDeviceMock?: boolean;
    /** e2e hook: the mock transport the port writes to, so tests can read the captured bytes. */
    __posDeviceMockTransport?: MockTransport;
  }
}

let port: DevicePort | null = null;

/** The current print-driver choice ('browser' unless the operator picked 'usb'). */
export function getPrintChoice(): PrintDriverChoice {
  try {
    return window.localStorage.getItem(PRINT_DRIVER_KEY) === 'usb' ? 'usb' : 'browser';
  } catch {
    return 'browser';
  }
}

/** Persist the choice (localStorage only) and re-select the port on the next getDevicePort() call. */
export function setPrintChoice(choice: PrintDriverChoice): void {
  try {
    window.localStorage.setItem(PRINT_DRIVER_KEY, choice);
  } catch {
    // storage unavailable (private mode etc.) — the in-memory choice below still applies this session
  }
  port = null;
}

function selectPort(): DevicePort {
  if (getPrintChoice() === 'usb' && typeof navigator !== 'undefined' && 'usb' in navigator) {
    return createESCPOSDriver();
  }
  return createBrowserPrintDriver(); // fallback always available (AC-D.8)
}

/**
 * The one device port for the till web. With `window.__posDeviceMock` set (e2e), returns an ESC/POS
 * driver over a fresh mock transport and publishes the transport for byte assertions.
 */
export function getDevicePort(): DevicePort {
  if (port) return port;
  if (typeof window !== 'undefined' && window.__posDeviceMock) {
    const mock = createMockTransport();
    window.__posDeviceMockTransport = mock;
    port = ESCPOSDriver.withMock(mock);
    return port;
  }
  port = selectPort();
  return port;
}
