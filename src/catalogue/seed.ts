/**
 * The "Café Prøve" seed — item 3, build unit U-C4. Signatures FROZEN (PLAN §2.4); AC-24.
 *
 * The menu every test and every KR1.3 session starts from (DISCOVERY §8). Written ONLY through the
 * catalogue's own services, so the seed obeys every rule an owner's edits obey (names, prices, artID
 * minting, history row 1) and exercises them on every boot.
 *
 *  * 36 active variants across Varme drikke, Kolde drikke, Kage and Frokost (30–60 required). Sized
 *    products are built as an owner would: one price, then a "Størrelse" axis, then the larger size
 *    repriced. That leaves each sized product's superseded base variant archived, with its own
 *    article id — exactly what the admin would leave.
 *  * The reusable Mælk group: Sødmælk 0,00 · Havre 5,00 · Soja 5,00, rule 1/1 (T1's group).
 *  * Cappuccino 38,00 kr with one size and Mælk attached (T2's precondition).
 *  * NO Chai latte (T1 adds it) and NO T-shirt (T4 adds it). Only VAT class '1'.
 *  * Presentation (U-C7, AC-24 amended, RECONCILE-PROTO §5): Mælk defaults to Sødmælk; every product
 *    whose name is longer than 14 code points has a short label; every sized product's *Lille* is its
 *    axis default; and one removal group *Uden* (Løg, Tomat, 0,00 each, rule 0/∞) is attached to
 *    *Sandwich med kylling*. The variant count and T1/T4's preconditions are unchanged.
 *
 * Idempotent by its precondition: a company that already has ANY category (archived included) gets
 * `{ loaded: false }` and nothing is written. Otherwise everything is written in ONE transaction, so a
 * failure leaves the company empty, not half-seeded. Two CONCURRENT seeds of the same empty company are
 * not serialised (both could pass the check); the admin seeds once, at boot, before it listens.
 *
 * `SEED_COMPANY` uses CVR 12345678, the authority's own sample-file CVR, and names no real business.
 */
import type { MinorUnits } from '../contract/types';
import type { Db } from '../db/port';
import { createCategory, requireCompany } from './categories';
import { attachModifierGroup, createModifierGroup, setDefaultModifierOption } from './modifiers';
import { addAxis, createProduct, getProduct, setDefaultAxisValue, setProductShortLabel, setVariantPrice } from './products';

export const SEED_COMPANY = { cvr: '12345678', name: 'Café Prøve' } as const;

/** One product: a single price, or a price per size ("Størrelse": Lille, Stor). */
interface SeedProduct {
  readonly name: string;
  readonly price: MinorUnits | { readonly lille: MinorUnits; readonly stor: MinorUnits };
  readonly groups?: readonly ('Mælk' | 'Ekstra' | 'Uden')[];
  /** Till tile label; set on every seeded name longer than 14 code points (AC-24 amended). */
  readonly shortLabel?: string;
}

const kr = (kroner: number): MinorUnits => BigInt(kroner) * 100n;

const MENU: readonly { readonly category: string; readonly products: readonly SeedProduct[] }[] = [
  {
    category: 'Varme drikke',
    products: [
      { name: 'Espresso', price: kr(28) },
      { name: 'Dobbelt espresso', price: kr(34), shortLabel: 'Dbl. espresso' },
      { name: 'Cappuccino', price: kr(38), groups: ['Mælk'] },
      { name: 'Caffè latte', price: { lille: kr(40), stor: kr(48) }, groups: ['Mælk', 'Ekstra'] },
      { name: 'Flat white', price: kr(42), groups: ['Mælk'] },
      { name: 'Americano', price: { lille: kr(30), stor: kr(36) } },
      { name: 'Te', price: kr(28) },
      { name: 'Varm kakao', price: { lille: kr(35), stor: kr(42) }, groups: ['Mælk'] },
    ],
  },
  {
    category: 'Kolde drikke',
    products: [
      { name: 'Iskaffe', price: kr(42), groups: ['Mælk', 'Ekstra'] },
      { name: 'Hjemmelavet limonade', price: kr(35), shortLabel: 'Limonade' },
      { name: 'Appelsinjuice', price: { lille: kr(30), stor: kr(38) } },
      { name: 'Danskvand', price: kr(25) },
      { name: 'Cola', price: kr(28) },
      { name: 'Kombucha', price: kr(38) },
      { name: 'Smoothie', price: { lille: kr(45), stor: kr(55) } },
    ],
  },
  {
    category: 'Kage',
    products: [
      { name: 'Kanelsnegl', price: kr(32) },
      { name: 'Croissant', price: kr(28) },
      { name: 'Chokoladekage', price: kr(45) },
      { name: 'Gulerodskage', price: kr(45) },
      { name: 'Hindbærsnitte', price: kr(35) },
      { name: 'Cookie', price: kr(22) },
      { name: 'Brownie', price: kr(32) },
      { name: 'Bolle med smør', price: kr(25) },
    ],
  },
  {
    category: 'Frokost',
    products: [
      { name: 'Sandwich med kylling', price: kr(85), groups: ['Uden'], shortLabel: 'Kylling' },
      { name: 'Sandwich med laks', price: kr(95), shortLabel: 'Laks' },
      { name: 'Vegetarsandwich', price: kr(79), shortLabel: 'Vegetar' },
      { name: 'Dagens suppe', price: kr(75) },
      { name: 'Salat', price: { lille: kr(65), stor: kr(89) } },
      { name: 'Tærte med salat', price: kr(79), shortLabel: 'Tærte' },
      { name: 'Avocadomad', price: kr(89) },
    ],
  },
];

export async function seedCafeProve(db: Db, companyId: string): Promise<{ loaded: boolean }> {
  return db.transaction(async (tx) => {
    await requireCompany(tx, companyId);
    const existing = await tx.query<{ id: string }>(
      'SELECT id FROM catalogue_category WHERE company_id = $1 LIMIT 1',
      [companyId],
    );
    if (existing.length > 0) return { loaded: false };

    const maelk = await createModifierGroup(tx, companyId, {
      name: 'Mælk',
      rule: { min: 1, max: 1 },
      options: [
        { name: 'Sødmælk', deltaInclMinor: 0n },
        { name: 'Havre', deltaInclMinor: kr(5) },
        { name: 'Soja', deltaInclMinor: kr(5) },
      ],
    });
    const ekstra = await createModifierGroup(tx, companyId, {
      name: 'Ekstra',
      rule: { min: 0, max: null },
      options: [
        { name: 'Ekstra shot', deltaInclMinor: kr(6) },
        { name: 'Vaniljesirup', deltaInclMinor: kr(5) },
        { name: 'Karamelsirup', deltaInclMinor: kr(5) },
      ],
    });
    const sodmaelk = maelk.options.find((o) => o.name === 'Sødmælk');
    if (sodmaelk === undefined) throw new Error('seed: no Sødmælk option');
    await setDefaultModifierOption(tx, companyId, maelk.id, sodmaelk.id);
    const uden = await createModifierGroup(tx, companyId, {
      name: 'Uden',
      rule: { min: 0, max: null },
      presentation: 'removal',
      options: [
        { name: 'Løg', deltaInclMinor: 0n },
        { name: 'Tomat', deltaInclMinor: 0n },
      ],
    });
    const groupIds = { Mælk: maelk.id, Ekstra: ekstra.id, Uden: uden.id } as const;

    for (const section of MENU) {
      const category = await createCategory(tx, companyId, { name: section.category });
      for (const item of section.products) {
        const basePrice = typeof item.price === 'bigint' ? item.price : item.price.lille;
        const { productId } = await createProduct(tx, companyId, {
          categoryId: category.id,
          name: item.name,
          priceInclMinor: basePrice,
        });
        if (typeof item.price !== 'bigint') {
          const axis = await addAxis(tx, companyId, productId, { name: 'Størrelse', values: ['Lille', 'Stor'] });
          const lilleValueId = axis.values.find((v) => v.name === 'Lille')?.id;
          if (lilleValueId === undefined) throw new Error(`seed: no "Lille" value for ${item.name}`);
          await setDefaultAxisValue(tx, companyId, lilleValueId);
          const storValueId = axis.values.find((v) => v.name === 'Stor')?.id;
          const stor = (await getProduct(tx, companyId, productId)).variants.find(
            (v) => v.archivedAt === null && v.axisValueIds[0] === storValueId,
          );
          if (stor === undefined) throw new Error(`seed: no active "Stor" variant for ${item.name}`);
          await setVariantPrice(tx, companyId, stor.id, item.price.stor);
        }
        if (item.shortLabel !== undefined) await setProductShortLabel(tx, companyId, productId, item.shortLabel);
        for (const group of item.groups ?? []) {
          await attachModifierGroup(tx, companyId, productId, groupIds[group]);
        }
      }
    }
    return { loaded: true };
  });
}
