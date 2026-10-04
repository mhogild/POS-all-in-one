/**
 * U-1 · Gate A — XSD v1.0.4 validation with xmllint-wasm (libxml2 compiled to wasm; no native code,
 * so Windows and Ubuntu run the same engine). PLAN.md §"U-1", RESEARCH.md §3 / §10.1.
 *
 * The schema is read out of `tools/authority/saf-t.zip` unmodified; its `xsd:import` of xmldsig is
 * satisfied by preloading the v1.0.9 zip's copy under the w3.org URL the import names, so nothing
 * is vendored, nothing is rewritten, and nothing is fetched (libxml2-wasm has no network).
 *
 * FAILS CLOSED: if the xmldsig schema cannot be located, xmllint exits with a schema-parse status
 * (not "invalid"), and `validateXML` rejects — so a broken harness throws instead of reporting
 * every document as valid or invalid for the wrong reason. Acceptance (3) tests exactly that.
 */
import { memoryPages, validateXML } from 'xmllint-wasm';

import { readSaftXsd, readXmldsigXsd, XMLDSIG_URL } from './authority-zip';

export interface XsdGateResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

let schemas: { readonly saft: string; readonly xmldsig: string } | undefined;
const loadSchemas = (): { readonly saft: string; readonly xmldsig: string } =>
  (schemas ??= { saft: readSaftXsd(), xmldsig: readXmldsigXsd() });

/**
 * The gate with its one knob exposed, for the fail-closed self-test. Production callers use
 * `validateSaftXsd`, which always preloads.
 */
export async function runXsdGate(xml: string, options: { readonly preloadXmldsig: boolean }): Promise<XsdGateResult> {
  const { saft, xmldsig } = loadSchemas();
  const result = await validateXML({
    xml: { fileName: 'export.xml', contents: xml },
    schema: { fileName: 'SAF-T.xsd', contents: saft },
    preload: options.preloadXmldsig ? { fileName: XMLDSIG_URL, contents: xmldsig } : [],
    // Room for real exports: 256 MiB ceiling (the default is 32 MiB). It is a test gate, not prod.
    maxMemoryPages: 256 * memoryPages.MiB,
  });
  const errors = result.errors.map((e) => e.rawMessage);
  if (!result.valid && errors.length === 0) {
    // Invalid with no diagnostics would make an unexplainable red; refuse to report it that way.
    throw new Error(`xmllint-wasm reported invalid with no errors; raw output: ${result.rawOutput}`);
  }
  return { valid: result.valid, errors };
}

/** Gate A. `valid` is true only when xmllint validated the document against XSD v1.0.4 + xmldsig. */
export function validateSaftXsd(xml: string): Promise<XsdGateResult> {
  return runXsdGate(xml, { preloadXmldsig: true });
}
