-- Food Ordering System: database schema (SQLite).
-- Money is stored as whole centavos (INTEGER) to avoid floating-point rounding errors.
-- Timestamps are ISO 8601 strings in UTC, e.g. 2026-01-31T08:15:00.000Z.
-- Every statement is idempotent so the schema can be applied safely on each start.
-- Databases created by an older version are upgraded in connection.js (upgradeOrdersTable) before this file runs.

CREATE TABLE IF NOT EXISTS categories (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL UNIQUE,
  slug        TEXT    NOT NULL UNIQUE,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS menu_items (
  id           INTEGER PRIMARY KEY,
  category_id  INTEGER NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  name         TEXT    NOT NULL,
  description  TEXT    NOT NULL DEFAULT '',
  price_cents  INTEGER NOT NULL CHECK (price_cents >= 0),
  is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  created_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at   TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (category_id, name)
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL CHECK (role IN ('admin', 'cashier')),
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- The order number (ORD-0001) is derived from `id`, so it never needs to be stored twice. It is easy to guess,
-- so customers track their order with the random `tracking_code` instead (see src/lib/tracking-code.js).
-- `completed_at` / `cancelled_at` record when the order reached that final status ("completed today" uses them).
CREATE TABLE IF NOT EXISTS orders (
  id                 INTEGER PRIMARY KEY,
  tracking_code      TEXT    NOT NULL,
  idempotency_key    TEXT,
  customer_name      TEXT    NOT NULL,
  contact_number     TEXT    NOT NULL,
  order_type         TEXT    NOT NULL CHECK (order_type IN ('pickup', 'delivery')),
  delivery_address   TEXT,
  notes              TEXT    NOT NULL DEFAULT '',
  status             TEXT    NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'preparing', 'ready', 'completed', 'cancelled')),
  subtotal_cents     INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  delivery_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_cents >= 0),
  total_cents        INTEGER NOT NULL CHECK (total_cents = subtotal_cents + delivery_fee_cents),
  created_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  completed_at       TEXT,
  cancelled_at       TEXT,
  CHECK (order_type = 'pickup' OR delivery_address IS NOT NULL)
);

-- Name and unit price are copied from the menu at checkout, so later menu edits never change past orders.
CREATE TABLE IF NOT EXISTS order_items (
  id               INTEGER PRIMARY KEY,
  order_id         INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  menu_item_id     INTEGER NOT NULL REFERENCES menu_items (id) ON DELETE RESTRICT,
  item_name        TEXT    NOT NULL,
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  quantity         INTEGER NOT NULL CHECK (quantity > 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents = unit_price_cents * quantity)
);

CREATE INDEX IF NOT EXISTS idx_menu_items_category ON menu_items (category_id);
CREATE INDEX IF NOT EXISTS idx_orders_status       ON orders (status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at   ON orders (created_at);
CREATE INDEX IF NOT EXISTS idx_orders_completed_at ON orders (completed_at);
CREATE INDEX IF NOT EXISTS idx_orders_cancelled_at ON orders (cancelled_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_tracking_code   ON orders (tracking_code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency_key ON orders (idempotency_key);
CREATE INDEX IF NOT EXISTS idx_order_items_order   ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_menu    ON order_items (menu_item_id);
