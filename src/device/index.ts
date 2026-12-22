/**
 * Device port module — U-H2, build unit for roadmap item 12.
 *
 * Public barrel for the device port. Only named exports, never export *.
 * This module is client-side only and must NEVER be imported by server code.
 *
 * The import-boundary test (tests/device/import-boundary.test.ts) enforces that
 * only apps/till/web imports src/device, and that apps/till/server and other
 * src/ modules do NOT.
 */

// Types
export type { DevicePort, DeviceAvailability, PairedDevice } from './types';

// Drivers
export type { BrowserPrintDriver } from './drivers/browser-print';
export { createBrowserPrintDriver } from './drivers/browser-print';
export type { ESCPOSDriver } from './drivers/escpos';
export { createESCPOSDriver, ESCPOS_ENDPOINT } from './drivers/escpos';

// Transport for testing
export type { MockTransfer, MockTransport } from './drivers/mock-transport';
export { createMockTransport } from './drivers/mock-transport';
