/**
 * Mock transport for testing — U-H2, build unit for roadmap item 12.
 *
 * This transport captures all bytes sent via transferOut and makes them
 * available for inspection in tests. It simulates WebUSB's transferOut
 * without requiring actual hardware.
 */

/** A recorded transfer operation. */
export interface MockTransfer {
  endpoint: number;
  data: Uint8Array;
  timestamp: number;
}

/**
 * Mock transport that captures all transferOut calls.
 * Used in unit tests to verify exact byte sequences.
 */
export class MockTransport {
  private transfers: MockTransfer[] = [];

  /**
   * Capture a transferOut call.
   * @param endpointNumber The endpoint number.
   * @param data The data bytes to send.
   */
  async transferOut(endpointNumber: number, data: Uint8Array): Promise<void> {
    this.transfers.push({
      endpoint: endpointNumber,
      data: new Uint8Array(data),
      timestamp: Date.now(),
    });
  }

  /**
   * Get all recorded transfers.
   */
  getTransfers(): readonly MockTransfer[] {
    return [...this.transfers];
  }

  /**
   * Get the concatenated bytes of all transfers to a specific endpoint.
   */
  getBytesForEndpoint(endpointNumber: number): Uint8Array {
    const allBytes: number[] = [];
    for (const t of this.transfers) {
      if (t.endpoint === endpointNumber) {
        allBytes.push(...Array.from(t.data));
      }
    }
    return new Uint8Array(allBytes);
  }

  /**
   * Get the concatenated bytes of all transfers (all endpoints).
   */
  getAllBytes(): Uint8Array {
    const allBytes: number[] = [];
    for (const t of this.transfers) {
      allBytes.push(...Array.from(t.data));
    }
    return new Uint8Array(allBytes);
  }

  /**
   * Clear all recorded transfers.
   */
  clear(): void {
    this.transfers = [];
  }

  /**
   * Get the count of recorded transfers.
   */
  getTransferCount(): number {
    return this.transfers.length;
  }

  /**
   * Get the last transfer's data.
   */
  getLastTransfer(): MockTransfer | null {
    return this.transfers.length > 0 ? this.transfers[this.transfers.length - 1]! : null;
  }

}

/**
 * Create a new mock transport for testing.
 */
export function createMockTransport(): MockTransport {
  return new MockTransport();
}
