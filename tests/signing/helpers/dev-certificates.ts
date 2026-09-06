/**
 * Test-only key and certificate material — build unit U-2.
 *
 * *** NOTHING HERE EVER TOUCHES THE FILESYSTEM. *** PLAN.md §6 U-2 and RESEARCH R-3: key material
 * is generated in test setup, in memory, or injected by environment variable — NEVER a fixture
 * file. `.gitignore` excludes `*.pem` and `*.key`, and `.claude/settings.json` denies agent reads
 * of any `.pem` path. Every key below dies with the process that made it.
 *
 * -------------------------------------------------------------------------------------
 * WHY THERE IS A DER ENCODER IN A TEST HELPER, AND WHY IT IS NOT A DEPENDENCY
 * -------------------------------------------------------------------------------------
 * AC-10 needs a real X.509 certificate whose SUBJECT IS NOT THE CAFÉ'S CVR, and the production
 * verification path (`publicKeyFromCertificate`) parses `certificate_pem` with Node's
 * `X509Certificate`. So the tests must produce genuine certificates, not stand-ins — a helper that
 * shoved an SPKI public-key PEM into `certificate_pem` would never exercise that parse at all.
 *
 * Node can PARSE X.509 but cannot ISSUE it. The obvious candidate, `@peculiar/x509`, turned out to
 * require a `reflect-metadata` polyfill and a DI container (tsyringe) — two devDependencies and an
 * import-order footgun in every test file, for test scaffolding. ~120 lines of ASN.1 here costs
 * nothing at install time, adds no supply chain, and is self-validating: if the DER were wrong,
 * `new X509Certificate(pem)` would reject it and every test in this unit would fail loudly.
 *
 * This encoder is minimal ON PURPOSE. It emits exactly the fields a self-signed test certificate
 * needs. It is NOT a general X.509 library and must not grow into one — if production ever needs
 * to issue certificates, that is a real dependency decision, not an extension of this file.
 */
import {
  constants,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  X509Certificate,
} from 'node:crypto';

// ---------------------------------------------------------------------------
// Minimal DER (ASN.1 Distinguished Encoding Rules).
// ---------------------------------------------------------------------------

/** tag + length + value. Long-form length once the payload reaches 128 bytes. */
function tlv(tag: number, value: Buffer): Buffer {
  const length = value.length;
  let lengthBytes: Buffer;
  if (length < 0x80) {
    lengthBytes = Buffer.from([length]);
  } else {
    const bytes: number[] = [];
    let remaining = length;
    while (remaining > 0) {
      bytes.unshift(remaining & 0xff);
      remaining >>>= 8;
    }
    lengthBytes = Buffer.from([0x80 | bytes.length, ...bytes]);
  }
  return Buffer.concat([Buffer.from([tag]), lengthBytes, value]);
}

const sequence = (...parts: Buffer[]): Buffer => tlv(0x30, Buffer.concat(parts));
const set = (...parts: Buffer[]): Buffer => tlv(0x31, Buffer.concat(parts));
const utf8String = (value: string): Buffer => tlv(0x0c, Buffer.from(value, 'utf8'));
const nullValue = Buffer.from([0x05, 0x00]);

/** INTEGER, two's complement, minimal length, 0x00-prefixed when the high bit would read negative. */
function integer(value: number): Buffer {
  let hex = value.toString(16);
  if (hex.length % 2 === 1) hex = `0${hex}`;
  let bytes = Buffer.from(hex, 'hex');
  if ((bytes[0]! & 0x80) !== 0) bytes = Buffer.concat([Buffer.from([0]), bytes]);
  return tlv(0x02, bytes);
}

/** OBJECT IDENTIFIER: first two arcs packed into one byte, the rest base-128 with continuation bits. */
function objectIdentifier(dotted: string): Buffer {
  const arcs = dotted.split('.').map(Number);
  const out: number[] = [40 * arcs[0]! + arcs[1]!];
  for (const arc of arcs.slice(2)) {
    const encoded = [arc & 0x7f];
    let remaining = arc >>> 7;
    while (remaining > 0) {
      encoded.unshift((remaining & 0x7f) | 0x80);
      remaining >>>= 7;
    }
    out.push(...encoded);
  }
  return tlv(0x06, Buffer.from(out));
}

/** UTCTime, `YYMMDDHHMMSSZ`. Valid for 1950–2049, which covers every date these tests use. */
function utcTime(when: Date): Buffer {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const text =
    `${pad(when.getUTCFullYear() % 100)}${pad(when.getUTCMonth() + 1)}${pad(when.getUTCDate())}` +
    `${pad(when.getUTCHours())}${pad(when.getUTCMinutes())}${pad(when.getUTCSeconds())}Z`;
  return tlv(0x17, Buffer.from(text, 'ascii'));
}

/** BIT STRING with zero unused trailing bits. */
const bitString = (value: Buffer): Buffer =>
  tlv(0x03, Buffer.concat([Buffer.from([0]), value]));

/** sha512WithRSAEncryption. Matches the construction the signature itself uses. */
const SHA512_WITH_RSA = sequence(objectIdentifier('1.2.840.113549.1.1.13'), nullValue);

/** The attribute OIDs a Danish leverandør certificate carries. */
export const DN = {
  country: '2.5.4.6',
  organisation: '2.5.4.10',
  commonName: '2.5.4.3',
  /**
   * `organizationIdentifier`. On a real OCES3 VOCES certificate this holds `NTRDK-<CVR>` for the
   * LEVERANDØR — us. It is the value AC-10 is about: it is NOT the café's `companyIdent`.
   */
  organizationIdentifier: '2.5.4.97',
} as const;

export type DistinguishedName = ReadonlyArray<readonly [oid: string, value: string]>;

const nameDer = (parts: DistinguishedName): Buffer =>
  sequence(...parts.map(([oid, value]) => set(sequence(objectIdentifier(oid), utf8String(value)))));

export interface DevKeyPair {
  readonly privateKeyPem: string;
  readonly certificatePem: string;
  /** The subject as Node renders it, for assertions. */
  readonly subject: string;
}

/**
 * Generates an RSA-3072 key pair and a self-signed certificate over it, entirely in memory.
 *
 * PLAN.md §6 U-2 says RSA-3072 keygen is "~1–2 s: once per suite, not per test". Measured on this
 * toolchain (Node 24.19) it is a median of ~215 ms and a worst case around 460 ms — keygen is a
 * random prime search, so it is variable rather than slow. The advice still holds and
 * `sharedDevKeys()` below caches, but the number in the plan is an overestimate.
 */
export function generateDevKeyPair(options: {
  subject: DistinguishedName;
  notBefore?: Date;
  notAfter?: Date;
  serialNumber?: number;
}): DevKeyPair {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
  const notBefore = options.notBefore ?? new Date('2024-01-01T00:00:00Z');
  const notAfter = options.notAfter ?? new Date('2034-01-01T00:00:00Z');

  const subjectPublicKeyInfo = createPublicKey(privateKey).export({
    type: 'spki',
    format: 'der',
  });
  const name = nameDer(options.subject);

  const tbsCertificate = sequence(
    tlv(0xa0, integer(2)), // [0] EXPLICIT version — v3
    integer(options.serialNumber ?? 1),
    SHA512_WITH_RSA,
    name, // issuer — self-signed, so issuer == subject
    sequence(utcTime(notBefore), utcTime(notAfter)),
    name, // subject
    subjectPublicKeyInfo,
  );

  const signature = cryptoSign('sha512', tbsCertificate, {
    key: privateKey,
    padding: constants.RSA_PKCS1_PADDING,
  });

  const der = sequence(tbsCertificate, SHA512_WITH_RSA, bitString(signature));
  const body = der.toString('base64').match(/.{1,64}/g)!.join('\n');
  const certificatePem = `-----BEGIN CERTIFICATE-----\n${body}\n-----END CERTIFICATE-----\n`;

  // Self-validating: a malformed encoding above throws here rather than producing a certificate
  // that fails mysteriously three files away.
  const parsed = new X509Certificate(certificatePem);

  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    certificatePem,
    subject: parsed.subject,
  };
}

/**
 * The two tenants AC-9 requires: two companies, two DIFFERENT keys, both of which must sign and
 * verify. Their certificates deliberately carry an `organizationIdentifier` that is NOT either
 * café's CVR — that is AC-10, and it is asserted rather than commented.
 */
export interface SharedDevKeys {
  readonly tenantA: DevKeyPair;
  readonly tenantB: DevKeyPair;
}

let cached: SharedDevKeys | undefined;

/** Generated once per test file and reused, per PLAN.md §6 U-2. */
export function sharedDevKeys(): SharedDevKeys {
  if (cached === undefined) {
    cached = {
      tenantA: generateDevKeyPair({
        subject: [
          [DN.country, 'DK'],
          [DN.organisation, 'U-2 Dev Leverandoer ApS'],
          [DN.commonName, 'U-2-DEV-KEY-A'],
          // NTRDK-99999999 is OUR (fictional) leverandør identity. Neither café CVR in these
          // tests is 99999999, and a test asserts that.
          [DN.organizationIdentifier, 'NTRDK-99999999'],
        ],
        serialNumber: 1,
      }),
      tenantB: generateDevKeyPair({
        subject: [
          [DN.country, 'DK'],
          [DN.organisation, 'U-2 Dev Leverandoer ApS'],
          [DN.commonName, 'U-2-DEV-KEY-B'],
          [DN.organizationIdentifier, 'NTRDK-99999999'],
        ],
        serialNumber: 2,
      }),
    };
  }
  return cached;
}
