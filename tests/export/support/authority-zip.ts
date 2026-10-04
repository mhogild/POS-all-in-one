/**
 * U-1 — read the authority's archives in `tools/authority/` without unpacking them to disk.
 *
 * `readFromZip` is a COPY of `tests/compliance/saft-sufficiency.test.ts:76-99` (PLAN.md §"U-1": the
 * original is not moved — that file is not this lane's), with ONE deliberate change: the original
 * treats `compressedSize === 0` as "the local header carries no size" and throws. In
 * `ufst-xml-validation-v109.zip` the very first entry is a directory (`ufst-xml-validation-v1.0.9/`,
 * stored, size 0, no data descriptor), as are `__init__.py` files, so the original cannot reach any
 * entry of that archive. Here only general-purpose flag bit 3 (data descriptor) means "no size";
 * a zero-size entry is simply empty. Anything else still throws rather than guessing.
 *
 * Nothing is vendored and `tools/authority/**` / `SHA256SUMS` are never written.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const authority = (name: string): URL => new URL(`../../../tools/authority/${name}`, import.meta.url);

export const SAFT_ZIP = authority('saf-t.zip');
export const V109_ZIP = authority('ufst-xml-validation-v109.zip');
export const SAMPLE_ZIP = authority('saf-t-sample-export.zip');

/** The repository root, for the Python harness (it reads the v1.0.9 zip itself). */
export const REPO_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** The sample's entry name — already in the v1.0.9 naming pattern. */
export const SAMPLE_FILE_NAME = 'SAF-T Cash Register_12345678_20240101010101_1_1.xml';

const V109_ROOT = 'ufst-xml-validation-v1.0.9/';

/** The w3.org URL `SAF-T.xsd` imports xmldsig from (XSD:9-10). Preloaded under exactly this name. */
export const XMLDSIG_URL = 'http://www.w3.org/TR/xmldsig-core/xmldsig-core-schema.xsd';

export function readFromZip(zipPath: URL, wanted: string): string {
  const zip = readFileSync(zipPath);
  let offset = 0;
  while (offset + 30 <= zip.length && zip.readUInt32LE(offset) === 0x04034b50) {
    const flags = zip.readUInt16LE(offset + 6);
    const method = zip.readUInt16LE(offset + 8);
    const compressedSize = zip.readUInt32LE(offset + 18);
    const nameLength = zip.readUInt16LE(offset + 26);
    const extraLength = zip.readUInt16LE(offset + 28);
    const name = zip.toString('utf8', offset + 30, offset + 30 + nameLength);
    const dataStart = offset + 30 + nameLength + extraLength;
    if ((flags & 0x08) !== 0) {
      throw new Error(`${name}: local header carries no size (data descriptor); cannot read`);
    }
    const data = zip.subarray(dataStart, dataStart + compressedSize);
    if (name === wanted) {
      if (method === 0) return data.toString('utf8');
      if (method === 8) return inflateRawSync(data).toString('utf8');
      throw new Error(`${name}: unsupported ZIP compression method ${method}`);
    }
    offset = dataStart + compressedSize;
  }
  throw new Error(`${wanted} not found in ${zipPath.pathname}`);
}

/** XSD v1.0.4, from `saf-t.zip`. */
export const readSaftXsd = (): string => readFromZip(SAFT_ZIP, 'SAF-T.xsd');

/** `xmldsig-core-schema.xsd`, from the v1.0.9 zip's `templates/`. */
export const readXmldsigXsd = (): string => readFromZip(V109_ZIP, `${V109_ROOT}templates/xmldsig-core-schema.xsd`);

/** The authority's sample export (the gate-A positive control). */
export const readAuthoritySample = (): string => readFromZip(SAMPLE_ZIP, SAMPLE_FILE_NAME);

/** Any file of the vendored v1.0.9, by its path below the archive's root folder. */
export const readV109File = (path: string): string => readFromZip(V109_ZIP, `${V109_ROOT}${path}`);
