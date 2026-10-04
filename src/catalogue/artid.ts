/**
 * System-assigned article ids — item 3, build unit U-C1. Pure. Signatures FROZEN (PLAN §2.4).
 *
 * D-162 / AC-9: `'V'` (variant) or `'M'` (modifier option) + 32 lowercase hex from
 * `crypto.randomUUID()` — 33 characters, inside SAF-T `IdentificationString36`. A category's
 * `art_group_id` is `'G'` + 32 hex. Random, so no counter, no lock and no collision when catalogues
 * are later edited offline on several devices. The prefixes keep the three namespaces disjoint, so
 * the per-table `UNIQUE (company_id, art_id)` holds company-wide. The DB CHECKs pin the same shapes.
 *
 * Nothing may ever change an id once assigned (AC-9).
 */
import { randomUUID } from 'node:crypto';

function hex32(): string {
  return randomUUID().replace(/-/g, '');
}

export function newArtId(kind: 'V' | 'M'): string {
  if (kind !== 'V' && kind !== 'M') {
    throw new Error(`newArtId: kind must be 'V' or 'M', got ${JSON.stringify(kind)}`);
  }
  return `${kind}${hex32()}`;
}

export function newArtGroupId(): string {
  return `G${hex32()}`;
}
