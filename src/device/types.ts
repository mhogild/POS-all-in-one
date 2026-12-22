/**
 * Device port interface — U-H2, build unit for roadmap item 12 (desktop shell + hardware).
 *
 * This module provides a unified device port for hardware operations: printing receipts
 * and opening the cash drawer. It supports multiple drivers (ESC/POS over WebUSB, browser print)
 * selected at runtime. The port is client-side only and must NEVER be imported by server code
 * (import-boundary test in tests/device/import-boundary.test.ts).
 */

/** A paired USB or serial device available for printing/drawer operations. */
export interface PairedDevice {
  /** Unique identifier for the device (USB: device serial number or similar). */
  id: string;
  /** Human-readable name of the device. */
  name: string;
  /** Device kind: 'usb' for WebUSB devices, 'serial' for WebSerial devices. */
  kind: 'usb' | 'serial';
}

/** Availability status for hardware features. */
export interface DeviceAvailability {
  /** True if WebUSB is available in this context (navigator.usb exists). */
  usb: boolean;
}

/**
 * The device port interface — the frozen contract from PLAN §U-H2.
 *
 * All hardware operations go through this port. Call sites must use the port,
 * never call drivers directly (import-boundary enforced).
 */
export interface DevicePort {
  /**
   * Print a receipt. The receiptText is plain text; the driver handles
   * formatting and byte encoding.
   */
  print(receiptText: string): Promise<void>;

  /**
   * Open the cash drawer. This is a no-op resolved promise for the browserPrint
   * driver (M1 behaviour). For ESC/POS, it sends the drawer kick command.
   */
  openDrawer(): Promise<void>;

  /**
   * Check which hardware interfaces are available.
   * Returns { usb: true } if WebUSB is available (secure context like 127.0.0.1 in Chromium).
   */
  available(): Promise<DeviceAvailability>;

  /**
   * List devices that have been paired/granted for this origin.
   * Returns USB devices via navigator.usb.getDevices() and serial ports via navigator.serial.getPorts().
   */
  listPaired(): Promise<PairedDevice[]>;

  /**
   * Request the user to select a printer device. Returns the selected device or null
   * if the user cancelled or no device is available.
   */
  requestPrinter(): Promise<PairedDevice | null>;
}
