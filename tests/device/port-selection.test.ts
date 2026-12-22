/**
 * Port selection tests — U-H2, build unit for roadmap item 12.
 *
 * Tests for DevicePort interface implementation and driver selection logic.
 */

import { describe, expect, it } from 'vitest';
import type { DevicePort, PairedDevice } from '../../src/device/types';
import { createESCPOSDriver, ESCPOSDriver } from '../../src/device/drivers/escpos';
import { createBrowserPrintDriver, BrowserPrintDriver } from '../../src/device/drivers/browser-print';

describe('Port selection', () => {
  describe('ESCPOSDriver', () => {
    it('should implement DevicePort interface with all required methods', () => {
      const driver: DevicePort = createESCPOSDriver();

      expect(typeof driver.print).toBe('function');
      expect(typeof driver.openDrawer).toBe('function');
      expect(typeof driver.available).toBe('function');
      expect(typeof driver.listPaired).toBe('function');
      expect(typeof driver.requestPrinter).toBe('function');
    });

    it('should have setDevice method for setting active device', () => {
      const driver = createESCPOSDriver() as any; // Access internal method
      expect(typeof driver.setDevice).toBe('function');
    });

    it('should allow setting a mock device', () => {
      const driver = createESCPOSDriver();
      const mockDevice = {
        serialNumber: 'MOCK_001',
        productName: 'Mock Printer',
        vendorId: 0x1234,
        productId: 0x5678,
        transferOut: async (_endpoint: number, _data: Uint8Array): Promise<void> => {},
      };

      (driver as any).setDevice(mockDevice);
      // If setDevice works, no error is thrown
    });
  });

  describe('BrowserPrintDriver', () => {
    it('should implement DevicePort interface with all required methods', () => {
      const driver: DevicePort = createBrowserPrintDriver();

      expect(typeof driver.print).toBe('function');
      expect(typeof driver.openDrawer).toBe('function');
      expect(typeof driver.available).toBe('function');
      expect(typeof driver.listPaired).toBe('function');
      expect(typeof driver.requestPrinter).toBe('function');
    });

    it('should always report usb: false for availability', async () => {
      const driver = createBrowserPrintDriver();
      const availability = await driver.available();
      expect(availability.usb).toBe(false);
    });

    it('should always return empty array for listPaired', async () => {
      const driver = createBrowserPrintDriver();
      const devices = await driver.listPaired();
      expect(devices).toEqual([]);
    });

    it('should always return null for requestPrinter', async () => {
      const driver = createBrowserPrintDriver();
      const device = await driver.requestPrinter();
      expect(device).toBeNull();
    });

    it('openDrawer should resolve without error (no-op)', async () => {
      const driver = createBrowserPrintDriver();
      await expect(driver.openDrawer()).resolves.toBeUndefined();
    });

    it('print should resolve without error', async () => {
      const driver = createBrowserPrintDriver();
      await expect(driver.print('Test receipt')).resolves.toBeUndefined();
    });
  });

  describe('Driver factories', () => {
    it('createESCPOSDriver should return a DevicePort', () => {
      const driver = createESCPOSDriver();
      expect(driver).toBeInstanceOf(ESCPOSDriver);
    });

    it('createBrowserPrintDriver should return a DevicePort', () => {
      const driver = createBrowserPrintDriver();
      expect(driver).toBeInstanceOf(BrowserPrintDriver);
    });
  });
});
