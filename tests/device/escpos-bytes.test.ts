/**
 * Byte-pinned ESC/POS tests — U-H2, build unit for roadmap item 12.
 *
 * These tests verify that the ESC/POS driver emits the EXACT byte sequences
 * specified in PLAN §U-H2 and RESEARCH §2:
 *   - Initialize: ESC @ = 0x1B 0x40
 *   - Line feed: LF = 0x0A (for UTF-8 lines)
 *   - Full cut: GS V 66 0 = 0x1D 0x56 0x42 0x00
 *   - Drawer kick: ESC p 0 25 250 = 0x1B 0x70 0x00 0x19 0xFA
 *
 * Order: one transferOut per command group.
 */

import { describe, expect, it } from 'vitest';
import { createESCPOSDriver, ESCPOSDriver } from '../../src/device/drivers/escpos';
import { createMockTransport } from '../../src/device/drivers/mock-transport';

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

describe('ESC/POS byte sequences', () => {
  describe('print command', () => {
    it('should emit ESC @ (1B 40) for initialization', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.print('Test');

      const bytes = mockTransport.getAllBytes();
      // First two bytes should be ESC @
      expect(bytes[0]).toBe(ESC);
      expect(bytes[1]).toBe(0x40);
    });

    it('should emit UTF-8 text with LF (0A) line feeds', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.print('Hello\nWorld');

      const bytes = mockTransport.getAllBytes();
      // "Hello" = 5 bytes, then LF
      expect(bytes[7]).toBe(LF);
      // "World" = 5 bytes, then LF
      expect(bytes[13]).toBe(LF);
    });

    it('should emit full cut GS V 66 0 (1D 56 42 00) at the end', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.print('Test');

      const bytes = mockTransport.getAllBytes();
      const len = bytes.length;
      expect(bytes[len - 4]).toBe(GS);
      expect(bytes[len - 3]).toBe(0x56); // V
      expect(bytes[len - 2]).toBe(0x42); // 66
      expect(bytes[len - 1]).toBe(0x00); // 0
    });

    it('should use one transferOut per command group for print', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.print('Line 1\nLine 2\nLine 3');

      // Should be exactly 1 transfer for the entire print command group
      expect(mockTransport.getTransferCount()).toBe(1);
    });

    it('should handle known receipt text correctly', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      const receiptText = 'KAFFE\n20,00 DKK\nMoms 25%';
      await driver.print(receiptText);

      const bytes = mockTransport.getAllBytes();
      
      // ESC @ at start
      expect(bytes[0]).toBe(ESC);
      expect(bytes[1]).toBe(0x40);
      
      // Verify all three lines are present in UTF-8 encoding
      // "KAFFE" = K A F F E
      const kaffePosition = 2; // After ESC @
      expect(String.fromCharCode(...bytes.slice(kaffePosition, kaffePosition + 5))).toBe('KAFFE');
      
      // Check that LF bytes appear after each line
      const lfPositions = [];
      for (let i = 0; i < bytes.length; i++) {
        if (bytes[i] === LF) {
          lfPositions.push(i);
        }
      }
      
      // Should have 3 LF bytes (one after each line)
      expect(lfPositions).toHaveLength(3);
      
      // Full cut at end (GS V 66 0)
      const len = bytes.length;
      expect(bytes[len - 4]).toBe(GS);
      expect(bytes[len - 3]).toBe(0x56);
      expect(bytes[len - 2]).toBe(0x42);
      expect(bytes[len - 1]).toBe(0x00);
    });
  });

  describe('drawer kick command', () => {
    it('should emit ESC p 0 25 250 (1B 70 00 19 FA)', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.openDrawer();

      const bytes = mockTransport.getAllBytes();
      // ESC p 0 25 250 = 1B 70 00 19 FA
      expect(bytes[0]).toBe(ESC);
      expect(bytes[1]).toBe(0x70); // p
      expect(bytes[2]).toBe(0x00); // 0
      expect(bytes[3]).toBe(0x19); // 25
      expect(bytes[4]).toBe(0xfa); // 250
    });

    it('should use one transferOut for drawer kick', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.openDrawer();

      expect(mockTransport.getTransferCount()).toBe(1);
    });

    it('should emit exact 5 bytes for drawer kick', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.openDrawer();

      const bytes = mockTransport.getAllBytes();
      expect(bytes.length).toBe(5);
    });
  });

  describe('print + drawer kick sequence', () => {
    it('should use separate transferOut calls for print and drawer kick', async () => {
      const mockTransport = createMockTransport();
      const driver = ESCPOSDriver.withMock(mockTransport);

      await driver.print('Test');
      await driver.openDrawer();

      // Should be 2 separate transfers (one for each command group)
      expect(mockTransport.getTransferCount()).toBe(2);
    });
  });
});
