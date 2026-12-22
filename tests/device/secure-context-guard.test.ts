/**
 * Secure-context guard tests — U-H2, build unit for roadmap item 12.
 *
 * Per PLAN §U-H2 and SPEC AC-D.6: the ESC/POS driver only initializes when
 * navigator.usb exists (i.e., on the 127.0.0.1 origin in Chromium).
 *
 * In jsdom (the test environment), navigator.usb is undefined by default,
 * so the guard should report unavailable.
 */

import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { createESCPOSDriver } from '../../src/device/drivers/escpos';
import { createBrowserPrintDriver } from '../../src/device/drivers/browser-print';

describe('Secure-context guard', () => {
  describe('without navigator.usb (jsdom default)', () => {
    it('ESCPOSDriver should report usb: false', async () => {
      const driver = createESCPOSDriver();
      const availability = await driver.available();
      expect(availability.usb).toBe(false);
    });

    it('BrowserPrintDriver should report usb: false', async () => {
      const driver = createBrowserPrintDriver();
      const availability = await driver.available();
      expect(availability.usb).toBe(false);
    });

    it('ESCPOSDriver listPaired should return empty array', async () => {
      const driver = createESCPOSDriver();
      const devices = await driver.listPaired();
      expect(devices).toEqual([]);
    });

    it('ESCPOSDriver requestPrinter should return null', async () => {
      const driver = createESCPOSDriver();
      const device = await driver.requestPrinter();
      expect(device).toBeNull();
    });
  });

  describe('with navigator.usb stubbed (simulated secure context)', () => {
    const originalNavigator = globalThis.navigator;

    beforeEach(() => {
      // Stub navigator.usb to simulate a secure context
      globalThis.navigator = { ...originalNavigator, usb: {} } as any;
    });

    afterEach(() => {
      globalThis.navigator = originalNavigator as any;
    });

    it('ESCPOSDriver should report usb: true', async () => {
      const driver = createESCPOSDriver();
      const availability = await driver.available();
      expect(availability.usb).toBe(true);
    });
  });

  describe('with full navigator.usb mock', () => {
    const originalNavigator = globalThis.navigator;

    beforeEach(() => {
      globalThis.navigator = {
        ...originalNavigator,
        usb: {
          getDevices: async () => [
            {
              serialNumber: 'TEST_001',
              productName: 'Test Printer',
              vendorId: 0x1234,
              productId: 0x5678,
              transferOut: async () => {},
            },
          ],
          requestDevice: async () => ({
            serialNumber: 'TEST_002',
            productName: 'Test Printer 2',
            vendorId: 0xabcd,
            productId: 0xef01,
            transferOut: async () => {},
          }),
        },
      } as any;
    });

    afterEach(() => {
      globalThis.navigator = originalNavigator as any;
    });

    it('ESCPOSDriver listPaired should return the mocked devices', async () => {
      const driver = createESCPOSDriver();
      const devices = await driver.listPaired();
      expect(devices).toHaveLength(1);
      expect(devices[0]!.id).toBe('TEST_001');
      expect(devices[0]!.name).toBe('Test Printer');
      expect(devices[0]!.kind).toBe('usb');
    });

    it('ESCPOSDriver requestPrinter should return the mocked device', async () => {
      const driver = createESCPOSDriver();
      const device = await driver.requestPrinter();
      expect(device).not.toBeNull();
      expect(device!.id).toBe('TEST_002');
      expect(device!.name).toBe('Test Printer 2');
    });
  });
});
