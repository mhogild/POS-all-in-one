/**
 * ESC/POS driver — U-H2, build unit for roadmap item 12.
 *
 * Implements the DevicePort interface using ESC/POS commands over WebUSB.
 * This is the hardware printer + drawer driver.
 *
 * Pinned byte sequences (from PLAN §U-H2 and RESEARCH §2):
 *   - Initialize: ESC @ = 0x1B 0x40
 *   - Line feed: LF = 0x0A (for UTF-8 lines)
 *   - Full cut: GS V 66 0 = 0x1D 0x56 0x42 0x00
 *   - Drawer kick: ESC p 0 25 250 = 0x1B 0x70 00 0x19 0xFA
 *
 * Order: one transferOut per command group (initialize+text+cut = one group,
 * drawer kick = one group).
 */
import type { DevicePort, DeviceAvailability, PairedDevice } from '../types';
import type { MockTransport } from './mock-transport';

/**
 * USB Device interface (subset used by this driver).
 * This mirrors the WebUSB API types from our ambient declaration.
 */
interface DriverUSBDevice {
  serialNumber: string | null;
  productName: string | null;
  vendorId: number;
  productId: number;
  transferOut(endpointNumber: number, data: Uint8Array): Promise<void>;
}

/**
 * Nav USB interface (subset used by this driver).
 */
interface DriverNavigatorUSB {
  getDevices(): Promise<DriverUSBDevice[]>;
  requestDevice(options?: { filters?: any[] }): Promise<DriverUSBDevice>;
}

/**
 * Get typed accessor for navigator.usb.
 * Returns null if not available (not in secure context or not supported).
 */
function getNavigatorUsb(): DriverNavigatorUSB | null {
  if (typeof navigator === 'undefined') {
    return null;
  }
  const usb = (navigator as { usb?: DriverNavigatorUSB }).usb;
  return usb ? usb : null;
}

/**
 * ESC/POS command bytes (pinned constants from PLAN).
 * These are the exact byte values for the ESC/POS protocol.
 */
const ESC = 0x1b; // Escape character
const GS = 0x1d; // Group separator
const LF = 0x0a; // Line feed

// Command bytes (pinned)
const INIT_CMD = new Uint8Array([ESC, 0x40]); // ESC @
const FULL_CUT_CMD = new Uint8Array([GS, 0x56, 0x42, 0x00]); // GS V 66 0
const DRAWER_KICK_CMD = new Uint8Array([ESC, 0x70, 0x00, 0x19, 0xfa]); // ESC p 0 25 250

/**
 * Endpoint number for bulk out transfers (standard for many thermal printers).
 * This is a common default; the actual endpoint may vary by device.
 */
const BULK_OUT_ENDPOINT = 2;

/**
 * ESCPOSDriver implements DevicePort using WebUSB for ESC/POS thermal printers.
 */
export class ESCPOSDriver implements DevicePort {
  private device: DriverUSBDevice | null = null;
  private endpoint: number;
  private mockTransport: MockTransport | null = null;

  /**
   * Create a new ESC/POS driver.
   * @param endpoint The bulk out endpoint number for the printer (defaults to 2).
   */
  constructor(endpoint: number = BULK_OUT_ENDPOINT) {
    this.endpoint = endpoint;
  }

  /**
   * Create an ESC/POS driver with a mock transport for testing.
   * @param mockTransport The mock transport to use for capturing bytes.
   */
  static withMock(mockTransport: MockTransport): ESCPOSDriver {
    const driver = new ESCPOSDriver(1); // endpoint 1 for mock
    driver.mockTransport = mockTransport;
    return driver;
  }

  /**
   * Check if WebUSB is available.
   */
  private isWebUsbAvailable(): boolean {
    return getNavigatorUsb() !== null;
  }

  /**
   * Get the actual transport (WebUSB or mock).
   */
  private getTransport(): { transferOut: (data: Uint8Array) => Promise<void> } {
    if (this.mockTransport) {
      return {
        transferOut: (data: Uint8Array) => this.mockTransport!.transferOut(1, data),
      };
    }
    if (!this.device) {
      throw new Error('ESC/POS driver: no device connected');
    }
    return {
      transferOut: (data: Uint8Array) => this.device!.transferOut(this.endpoint, data),
    };
  }

  /**
   * Set the active USB device.
   */
  setDevice(device: DriverUSBDevice | null): void {
    this.device = device;
    this.mockTransport = null;
  }

  /**
   * Check hardware availability.
   */
  async available(): Promise<DeviceAvailability> {
    return { usb: this.isWebUsbAvailable() };
  }

  /**
   * List paired USB devices.
   */
  async listPaired(): Promise<PairedDevice[]> {
    const usb = getNavigatorUsb();
    if (!usb) {
      return [];
    }

    try {
      const devices = await usb.getDevices();
      return devices.map((d) => ({
        id: d.serialNumber ?? `${d.vendorId}:${d.productId}`,
        name: d.productName ?? `USB Device ${d.vendorId}:${d.productId}`,
        kind: 'usb' as const,
      }));
    } catch {
      return [];
    }
  }

  /**
   * Request the user to select a printer device.
   */
  async requestPrinter(): Promise<PairedDevice | null> {
    const usb = getNavigatorUsb();
    if (!usb) {
      return null;
    }

    try {
      // Request any USB device (in production, filters would target specific printer vendors)
      const device = await usb.requestDevice({});
      return {
        id: device.serialNumber ?? `${device.vendorId}:${device.productId}`,
        name: device.productName ?? `USB Device ${device.vendorId}:${device.productId}`,
        kind: 'usb' as const,
      };
    } catch {
      return null;
    }
  }

  /**
   * Print a receipt using ESC/POS commands.
   *
   * The byte sequence (pinned):
   *   1. ESC @ (1B 40) - Initialize
   *   2. UTF-8 text lines, each followed by LF (0A)
   *   3. GS V 66 0 (1D 56 42 00) - Full cut
   *
   * One transferOut per command group.
   */
  async print(receiptText: string): Promise<void> {
    const transport = this.getTransport();

    // Build the complete command sequence
    const commands: number[] = [];

    // ESC @ - Initialize
    commands.push(...INIT_CMD);

    // UTF-8 text lines with LF (0A)
    const lines = receiptText.split('\n');
    for (const line of lines) {
      // Encode line as UTF-8
      const encoder = new TextEncoder();
      const lineBytes = encoder.encode(line);
      commands.push(...lineBytes);
      // Add LF after each line
      commands.push(LF);
    }

    // GS V 66 0 - Full cut
    commands.push(...FULL_CUT_CMD);

    // One transferOut for the entire command group
    const allBytes = new Uint8Array(commands);
    await transport.transferOut(allBytes);
  }

  /**
   * Open the cash drawer using ESC/POS command.
   *
   * The drawer kick command (pinned):
   *   ESC p 0 25 250 = 1B 70 00 19 FA
   *
   * This is sent via the printer's RJ11 pass-through (standard wiring).
   * One transferOut per command group.
   */
  async openDrawer(): Promise<void> {
    const transport = this.getTransport();

    // ESC p 0 25 250 drawer kick command
    // The command bytes are: 1B 70 00 19 FA
    await transport.transferOut(DRAWER_KICK_CMD);
  }
}

/**
 * Create a new ESC/POS driver.
 */
export function createESCPOSDriver(): DevicePort {
  return new ESCPOSDriver();
}

/**
 * Default ESC/POS endpoint for standard thermal printers.
 */
export const ESCPOS_ENDPOINT = BULK_OUT_ENDPOINT;
