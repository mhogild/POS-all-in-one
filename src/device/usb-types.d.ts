/**
 * Minimal ambient type declarations for WebUSB and WebSerial APIs.
 *
 * U-H2, build unit for roadmap item 12.
 *
 * DO NOT add @types/w3c-web-usb (rejected in D-1477/RESEARCH §2).
 * This file provides exactly the types we use, no more. This keeps the
 * security-critical surface under our control and pinned by our own tests.
 */

/**
 * The navigator.usb interface (WebUSB API).
 * https://wicg.github.io/webusb/
 */
declare interface NavigatorUSB {
  /** Returns a promise that resolves to an array of USBDevice objects for paired devices. */
  getDevices(): Promise<USBDevice[]>;
  /**
   * Requests a USB device from the user.
   * Returns a promise that resolves to the selected USBDevice.
   */
  requestDevice(options?: { filters?: USBDeviceFilter[] }): Promise<USBDevice>;
}

/**
 * The navigator.serial interface (WebSerial API).
 * https://web.dev/articles/serial
 */
declare interface NavigatorSerial {
  /** Returns a promise that resolves to an array of SerialPort objects for available serial ports. */
  getPorts(): Promise<SerialPort[]>;
  /**
   * Requests a serial port from the user.
   * Returns a promise that resolves to the selected SerialPort.
   */
  requestPort(options?: { filters?: SerialPortFilter[] }): Promise<SerialPort>;
}

/** WebUSB device filter. */
declare interface USBDeviceFilter {
  vendorId?: number;
  productId?: number;
  classCode?: number;
  subclassCode?: number;
  protocolCode?: number;
}

/** WebSerial port filter. */
declare interface SerialPortFilter {
  usbVendorId?: number;
  usbProductId?: number;
}

/** USB device interface. */
declare interface USBInterface {
  interfaceNumber: number;
  alternating: USBAlternateInterface;
  claimed: boolean;
  /** Opens the interface for exclusive access. */
  claim(): Promise<void>;
  /** Selects an alternate setting for this interface. */
  selectAlternateInterface(alternate: USBAlternateInterface): Promise<void>;
  /** Releases the interface. */
  releaseLock(): Promise<void>;
}

/** USB alternate interface. */
declare interface USBAlternateInterface {
  interfaceNumber: number;
  alternateSetting: number;
  interfaceClass: number;
  interfaceSubclass: number;
  interfaceProtocol: number;
  endpoints: USBEndpoint[];
}

/** USB endpoint. */
declare interface USBEndpoint {
  endpointNumber: number;
  direction: 'in' | 'out';
  type: 'bulk' | 'interrupt' | 'isochronous';
  packetSize: number;
}

/** USB device. */
declare interface USBDevice {
  /** Unique identifier for this device (serial number if available). */
  serialNumber: string | null;
  /** Human-readable product name. */
  productName: string | null;
  /** Vendor ID. */
  vendorId: number;
  /** Product ID. */
  productId: number;
  /** Opens the device for communication. */
  open(): Promise<USBDevice>;
  /** Closes the device. */
  close(): Promise<void>;
  /**
   * Selects a configuration for the device.
   * @param configurationValue The bConfigurationValue of the configuration to select.
   */
  selectConfiguration(configurationValue: number): Promise<void>;
  /**
   * Claims an interface for exclusive access.
   * @param interfaceNumber The index of the interface to claim.
   */
  claimInterface(interfaceNumber: number): Promise<void>;
  /**
   * Releases a claimed interface.
   * @param interfaceNumber The index of the interface to release.
   */
  releaseInterface(interfaceNumber: number): Promise<void>;
  /**
   * Gets the selected configuration.
   */
  getConfiguration(): { configurationValue: number };
  /**
   * Gets the selected alternate interface for a given interface number.
   */
  getInterface(interfaceNumber: number): Promise<USBInterface>;
  /**
   * Sends data to the device on a bulk or interrupt endpoint.
   * @param endpointNumber The endpoint number to send to.
   * @param data The data to send.
   */
  transferOut(endpointNumber: number, data: Uint8Array): Promise<void>;
}

/** Serial port. */
declare interface SerialPort {
  /** Unique identifier (platform-specific). */
  id: string;
  /** Human-readable name. */
  name: string;
  /** Opens the port for reading/writing. */
  open(options: SerialOpenOptions): Promise<void>;
  /** Closes the port. */
  close(): Promise<void>;
  /** Returns a ReadableStream for reading from the port. */
  readonly readable: ReadableStream<Uint8Array> | null;
  /** Returns a WritableStream for writing to the port. */
  readonly writable: WritableStream<Uint8Array> | null;
}

/** Options for opening a serial port. */
declare interface SerialOpenOptions {
  baudRate?: number;
  dataBits?: 5 | 6 | 7 | 8;
  stopBits?: 1 | 2;
  parity?: 'none' | 'even' | 'odd';
  flowControl?: 'none' | 'hardware' | 'software';
  bufferSize?: number;
}

/**
 * Extend the global Navigator interface with USB and Serial.
 * This is safe because we're only adding properties that don't exist in the DOM lib.
 */
declare global {
  interface Navigator {
    usb: NavigatorUSB | undefined;
    serial: NavigatorSerial | undefined;
  }
}
