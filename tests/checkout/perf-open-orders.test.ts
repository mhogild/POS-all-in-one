/**
 * U-T7 · S-T3 measurement (RESEARCH §6, SPEC DoR item 7 (5), D-679): rebuildOpenOrders at a year's size.
 *
 * MEASURE-ONLY, skipped by default — run ALONE on a quiet machine (D-435, B-4):
 *   PERF_S_T3=1 npx vitest run --no-file-parallelism tests/checkout/perf-open-orders.test.ts
 * PGlite leg only (skips when DATABASE_URL is set; PG17-unproven).
 *
 * Seed: one register, 300 orders/day × 365 days (≈ 110 k orders, ≈ 330 k events), nine in ten settled as
 * sales, one in ten discontinued, 5 left open; ten sales through the real writer so the re-ring query has work.
 * Pass: rebuildOpenOrders < 2 s with ≈ 5 open among ≈ 110 k orders; re-ring per register-day < 1 s.
 * History: 32.5 s on 2026-12-01 (D-1237), 13.2 s on 2026-12-20 with the index of `0015`; U-T7b (D-1427) rewrote the read.
 * An index on every order event type was measured too and was slower, so there is none.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { listOpenOrders, rebuildOpenOrders } from '../../src/checkout/open-orders';
import { reRingSignature } from '../../src/reports/kr/re-ring-signature';
import { aSale, closeAll, deps, eventId, ID, LEG, migratedDb, STANDARD_RATE } from '../core/finalise-fixture';
import { finaliseSale } from '../../src/core/finalise';

const RUN = process.env['PERF_S_T3'] === '1' && LEG === 'PGlite';

const DAYS = 365;
const ORDERS_PER_DAY = 300;
const OPEN_ORDERS = 5;
const TOTAL = DAYS * ORDERS_PER_DAY;

describe.skipIf(!RUN)('U-T7 · S-T3: rebuild at a year\'s size (PERF_S_T3=1, run alone)', () => {
  let db: Awaited<ReturnType<typeof migratedDb>>;
  const q = { companyId: ID.company, cashRegisterId: ID.register };
  const tax = JSON.stringify(STANDARD_RATE);

  beforeAll(async () => {
    db = await migratedDb();
    // order g is on day g / 300; a stable uuid per (order, event-slot)
    // sale.started + 2 × sale.line_added v2 for every order
    await db.query(
      `INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
       SELECT ('018f7b00-0000-7000-8000-' || lpad(to_hex(g * 10), 12, '0'))::uuid,
              $1, $2, $3, $4, 'sale.started',
              (date '2026-01-01' + (g / 300)) + interval '10 hours',
              jsonb_build_object('orderId', '018f7b00-0000-7000-8000-' || lpad(to_hex(g), 12, '0'),
                                 'saleEventId', '018f7b00-0000-7000-8000-' || lpad(to_hex(g), 12, '0')),
              1, 'sale.started'
         FROM generate_series(0, $5 - 1) g`,
      [ID.company, ID.location, ID.register, ID.employee, TOTAL],
    );
    for (const slot of [1, 2]) {
      await db.query(
        `INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
         SELECT ('018f7b00-0000-7000-8000-' || lpad(to_hex(g * 10 + ${slot}), 12, '0'))::uuid,
                $1, $2, $3, $4, 'sale.line_added',
                (date '2026-01-01' + (g / 300)) + interval '10 hours' + interval '${slot} minute',
                jsonb_build_object(
                  'orderId', '018f7b00-0000-7000-8000-' || lpad(to_hex(g), 12, '0'),
                  'orderLineId', 'L' || g || '-' || ${slot},
                  'productId', 'P', 'variantId', 'V', 'artId', 'COFFEE', 'artGroupId', 'AG-1',
                  'description', 'Kaffe', 'qnt', '1.000000', 'orderSeq', ${slot},
                  'unitPriceInclMinor', '2500', 'lineAmntInMinor', '2500', 'lineAmntExMinor', '2000',
                  'taxRule', $6::jsonb, 'options', '[]'::jsonb),
                1, 'sale.line_added'
           FROM generate_series(0, $5 - 1) g`,
        [ID.company, ID.location, ID.register, ID.employee, TOTAL, tax],
      );
    }
    // a few finalised sales on 2026-06-01 so the re-ring query does real work (10 sales via the real writer)
    for (let i = 0; i < 10; i++) {
      await finaliseSale(db, deps(), aSale({
        eventId: eventId(`9${String(i).padStart(3, '0')}`),
        occurredAt: new Date(`2026-06-01T12:00:${String(i).padStart(2, '0')}.000Z`),
      }));
    }
    // Every finished order has an end, as on a real till: one in ten discontinued, the rest settled sales.
    // The sales copy a real one's row with their own ids; nothing here reads their signatures.
    await db.query(
      `INSERT INTO journal_event (event_id, company_id, location_id, cash_register_id, employee_id, event_type, occurred_at, payload, schema_version, saft_event_type)
       SELECT ('018f7b00-0000-7000-8000-' || lpad(to_hex(g * 10 + 3), 12, '0'))::uuid,
              $1, $2, $3, $4, 'sale.discontinued',
              (date '2026-01-01' + (g / 300)) + interval '11 hours',
              jsonb_build_object('orderId', '018f7b00-0000-7000-8000-' || lpad(to_hex(g), 12, '0'),
                                 'orderLineCount', 2, 'totalInclMinor', '5000'),
              1, 'sale.discontinued'
         FROM generate_series(0, $5 - 1 - $6) g WHERE g % 10 = 0`,
      [ID.company, ID.location, ID.register, ID.employee, TOTAL, OPEN_ORDERS],
    );
    const template = String(eventId('9000'));
    await db.query(
      `INSERT INTO journal_event
       SELECT r.* FROM journal_event e, generate_series(0, $2::int - 1 - $3::int) g,
              LATERAL jsonb_populate_record(e, jsonb_build_object(
                'event_id', '018f7b00-0000-7000-8000-' || lpad(to_hex(g * 10 + 4), 12, '0'),
                'occurred_at', (date '2026-01-01' + (g / 300)) + interval '11 hours')) r
        WHERE e.event_id = $1::uuid AND g % 10 <> 0`,
      [template, TOTAL, OPEN_ORDERS],
    );
    await db.query(
      `INSERT INTO journal_transaction
       SELECT r.* FROM journal_transaction t, generate_series(0, $2::int - 1 - $3::int) g,
              LATERAL jsonb_populate_record(t, jsonb_build_object(
                'id', '018f7b00-0000-7000-8000-' || lpad(to_hex(g), 12, '0'),
                'event_id', '018f7b00-0000-7000-8000-' || lpad(to_hex(g * 10 + 4), 12, '0'),
                'nr', (1000 + g)::text, 'trans_id', 'seed-' || g, 'previous_signature', 'seed-' || g)) r
        WHERE t.id = $1::uuid AND g % 10 <> 0`,
      [template, TOTAL, OPEN_ORDERS],
    );
    await db.query(
      `INSERT INTO transaction_line
       SELECT r.* FROM transaction_line l, generate_series(0, $2::int - 1 - $3::int) g,
              LATERAL jsonb_populate_record(l, jsonb_build_object(
                'id', gen_random_uuid(),
                'transaction_id', '018f7b00-0000-7000-8000-' || lpad(to_hex(g), 12, '0'))) r
        WHERE l.transaction_id = $1::uuid AND g % 10 <> 0`,
      [template, TOTAL, OPEN_ORDERS],
    );
  }, 300_000);

  afterAll(closeAll);

  it(`rebuildOpenOrders < 2 s with ${OPEN_ORDERS} open among ≈ ${TOTAL} orders`, async () => {
    const t0 = performance.now();
    const rebuilt = await rebuildOpenOrders(db, q);
    const ms = performance.now() - t0;
    process.stdout.write(`\n[S-T3] rebuildOpenOrders: ${ms.toFixed(0)} ms, open=${rebuilt.length}\n`);
    expect(rebuilt).toHaveLength(OPEN_ORDERS);
    expect(ms).toBeLessThan(2_000);
  });

  it('listOpenOrders over the year is consistent with the rebuild', async () => {
    const t0 = performance.now();
    const read = await listOpenOrders(db, q);
    const ms = performance.now() - t0;
    process.stdout.write(`\n[S-T3] listOpenOrders: ${ms.toFixed(0)} ms, count=${read.count}\n`);
    expect(read.count).toBe(OPEN_ORDERS);
    expect(ms).toBeLessThan(2_000);
  });

  it('re-ring signature per register-day < 1 s', async () => {
    const t0 = performance.now();
    const rows = await reRingSignature(db, { companyId: ID.company, fromDay: '2026-06-01', toDay: '2026-06-01' });
    const ms = performance.now() - t0;
    process.stdout.write(`\n[S-T3] reRingSignature(2026-06-01): ${ms.toFixed(0)} ms, rows=${rows.length}\n`);
    expect(rows.map((r) => r.discontinued)).toEqual([ORDERS_PER_DAY / 10]);   // an empty day would prove nothing
    expect(ms).toBeLessThan(1_000);
  });
});
