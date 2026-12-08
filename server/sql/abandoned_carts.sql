-- PostgreSQL schema for ShopVerse Abandoned Cart Recovery Management
-- Integrates with existing users, products, product_variants, and orders tables.

CREATE TABLE IF NOT EXISTS abandoned_carts (
  id VARCHAR(64) PRIMARY KEY,
  session_id VARCHAR(128) NOT NULL UNIQUE,
  customer_id VARCHAR(64) NULL REFERENCES users(id) ON DELETE SET NULL,
  guest_email VARCHAR(255) NULL,
  guest_phone VARCHAR(40) NULL,
  customer_name VARCHAR(160) NOT NULL,
  customer_type VARCHAR(20) NOT NULL CHECK (customer_type IN ('registered', 'guest')),
  recovery_token VARCHAR(128) NOT NULL UNIQUE,
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'abandoned', 'reminder_sent', 'recovered', 'expired')
  ),
  subtotal_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  shipping_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (shipping_amount >= 0),
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  recovered_order_id VARCHAR(64) NULL REFERENCES orders(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  abandoned_at TIMESTAMPTZ NULL,
  recovered_at TIMESTAMPTZ NULL,
  expired_at TIMESTAMPTZ NULL
);

CREATE INDEX IF NOT EXISTS idx_abandoned_carts_status_abandoned_at
  ON abandoned_carts (status, abandoned_at DESC);

CREATE INDEX IF NOT EXISTS idx_abandoned_carts_customer_id
  ON abandoned_carts (customer_id);

CREATE TABLE IF NOT EXISTS abandoned_cart_items (
  id VARCHAR(64) PRIMARY KEY,
  cart_id VARCHAR(64) NOT NULL REFERENCES abandoned_carts(id) ON DELETE CASCADE,
  product_id VARCHAR(64) NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  variant_id VARCHAR(64) NULL REFERENCES product_variants(id) ON DELETE SET NULL,
  product_title TEXT NOT NULL,
  variant_label VARCHAR(160) NULL,
  sku VARCHAR(80) NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
  subtotal NUMERIC(12, 2) NOT NULL CHECK (subtotal >= 0)
);

CREATE INDEX IF NOT EXISTS idx_abandoned_cart_items_cart_id
  ON abandoned_cart_items (cart_id);

CREATE TABLE IF NOT EXISTS cart_reminders (
  id VARCHAR(64) PRIMARY KEY,
  cart_id VARCHAR(64) NOT NULL REFERENCES abandoned_carts(id) ON DELETE CASCADE,
  reminder_number INTEGER NOT NULL CHECK (reminder_number > 0),
  channel VARCHAR(24) NOT NULL DEFAULT 'email',
  recipient_email VARCHAR(255) NOT NULL,
  delivery_status VARCHAR(24) NOT NULL CHECK (
    delivery_status IN ('sent', 'not_configured', 'failed')
  ),
  reminder_type VARCHAR(24) NOT NULL CHECK (reminder_type IN ('manual', 'automated')),
  sent_by VARCHAR(120) NOT NULL,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (cart_id, reminder_number)
);
