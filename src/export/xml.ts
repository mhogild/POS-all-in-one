/**
 * `serializeSaft` — PLAN §4.4. **U-2a stub: signature only.** Implemented by U-2e.
 *
 * Contract: streaming-capable through `XmlSink` (R3); emits children in XSD sequence order, omits
 * absent optionals, never writes an empty element (EMPTY_ELEMENT), checks length facets
 * (LENGTH_EXCEEDED).
 */
import type { SaftDocument } from './types';

// src/export/xml.ts — streaming-capable (R3); string sink is the only implementation now
export interface XmlSink { write(chunk: string): void }
export function serializeSaft(doc: SaftDocument, sink: XmlSink): void {
  void doc;
  void sink;
  throw new Error('serializeSaft: not implemented (U-2e)');
}
