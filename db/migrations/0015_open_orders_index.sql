-- 0015_open_orders_index.sql — item 6, build unit U-T7 (performance fix).
--
-- Creates an expression index on (company_id, cash_register_id, (payload->>'orderId'))
-- for the open-orders query performance issue (D-1237, S-T3).
--
-- This index supports efficient filtering on open orders by extracting the orderId
-- from the JSON payload, combined with company and cash register scoping.
--
-- Plain SQL: same file applies to PGlite and Postgres 17.
-- Idempotent: IF NOT EXISTS.

CREATE INDEX IF NOT EXISTS journal_event_open_orders_idx
    ON journal_event (company_id, cash_register_id, (payload->>'orderId'))
    WHERE event_type IN ('sale.started', 'sale.parked', 'sale.resumed');
