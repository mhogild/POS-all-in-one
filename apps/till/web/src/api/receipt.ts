// The FAKE's receipt: a plain rendering of the fake sale in the same layout as src/receipt/render.ts
// (40 columns, seller, banner, fields, VARER, totals, MOMS, BETALING, signature heading). The real
// receipt comes from the service in U-K5b; this one is unsigned and says so.
// Known difference from render.ts: no "Trans-id" / "Trans-type" rows (render.ts:1323-1324); the fake
// journals nothing, so it has no transId and no transType to show.
import type { FinaliseLineInput } from '../../../../../src/core/finalise';
import type { TenderLeg } from '../../../../../src/checkout/payment';

const WIDTH = 40;
const HEAVY = '='.repeat(WIDTH);
const LIGHT = '-'.repeat(WIDTH);

const amount = (minor: bigint): string => {
  const kroner = (minor / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${kroner},${(minor % 100n).toString().padStart(2, '0')}`;
};
const centre = (t: string) => ' '.repeat(Math.max(0, Math.floor((WIDTH - [...t].length) / 2))) + t;
const row = (label: string, value: string) =>
  [...label].length + 1 + [...value].length <= WIDTH ? label.padEnd(WIDTH - [...value].length) + value : `${label}\n${value.padStart(WIDTH)}`;
const field = (label: string, value: string) => label.padEnd(12) + value;

export interface FakeReceiptInput {
  seller: { name: string; cvr: string };
  nr: string;
  at: Date;
  lines: readonly FinaliseLineInput[];
  legs: readonly TenderLeg[];
  /** U-A7c: the journalled employee's empId, as the real receipt prints it (render.ts:1326). */
  clerk?: string;
}

export function renderFakeReceipt({ seller, nr, at, lines, legs, clerk = 'TEST-FIXTURE' }: FakeReceiptInput): string {
  const cph = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Copenhagen', ...o }).format(at);
  const out = [HEAVY, centre(seller.name), centre(`CVR ${seller.cvr}`), HEAVY, centre('** SALG **'), LIGHT];
  out.push(field('Dato', cph({ dateStyle: 'short' })), field('Tid', cph({ timeStyle: 'medium' })), field('Bon-nr.', nr));
  out.push(field('Kasse', '1'), field('Ekspedient', clerk), field('Valuta', 'DKK'), LIGHT, 'VARER');
  // Display-only re-sums (as D-426's previewUnit): the real receipt takes its totals from the SIGNED header,
  // and the VAT groups from the journal lines. The fake has neither, so it adds up toFinaliseLines' output.
  let inSum = 0n;
  let exSum = 0n;
  const vat = new Map<string, { base: bigint; vat: bigint }>();
  for (const l of lines) {
    const label = (l.taxRule as { label: string }).label; // toFinaliseLines sets the variant's TaxRuleV1
    const head = `${l.nr}. `;
    out.push(head + l.description, row(' '.repeat(head.length) + `${(l.qnt ?? '1').replace(/\.0+$/, '')} stk`, amount(l.lineAmntInMinor)));
    inSum += l.lineAmntInMinor;
    exSum += l.lineAmntExMinor;
    const g = vat.get(label) ?? { base: 0n, vat: 0n };
    g.base += l.lineAmntExMinor;
    g.vat += l.lineAmntInMinor - l.lineAmntExMinor;
    vat.set(label, g);
  }
  out.push(LIGHT, row('Total ekskl. moms', amount(exSum)), row('Moms', amount(inSum - exSum)), row('TOTAL inkl. moms (DKK)', amount(inSum)), LIGHT, 'MOMS');
  for (const [label, g] of vat) out.push(label, row('  Grundlag', amount(g.base)), row('  Moms', amount(g.vat)));
  out.push(LIGHT, 'BETALING');
  for (const leg of legs) out.push(row(`${leg.label} (${String(leg.paymentType)})`, amount(leg.amountMinor)));
  out.push(LIGHT, 'SIGNATUR', '(testkasse - ikke signeret)', HEAVY); // (till) the fake signs nothing
  return `${out.join('\n')}\n`;
}
