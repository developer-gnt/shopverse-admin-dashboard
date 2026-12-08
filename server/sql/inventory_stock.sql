-- PostgreSQL schema extension for ShopVerse Out of Stock & Low Stock Management
-- Reuses existing product_variants, products, suppliers, and orders tables.

ALTER TABLE product_variants
  ADD COLUMN IF NOT EXISTS stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  ADD COLUMN IF NOT EXISTS min_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (min_stock_threshold >= 0),
  ADD COLUMN IF NOT EXISTS last_stock_quantity INTEGER NOT NULL DEFAULT 0 CHECK (last_stock_quantity >= 0),
  ADD COLUMN IF NOT EXISTS out_of_stock_since TIMESTAMPTZ NULL;

CREATE INDEX IF NOT EXISTS idx_product_variants_stock_qty
  ON product_variants (stock_quantity);

CREATE TABLE IF NOT EXISTS stock_movements (
  id VARCHAR(64) PRIMARY KEY,
  variant_id VARCHAR(64) NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  product_id VARCHAR(64) NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  product_title TEXT NOT NULL,
  sku VARCHAR(80) NOT NULL,
  movement_type VARCHAR(32) NOT NULL CHECK (
    movement_type IN ('stock_added', 'stock_deducted', 'order', 'return', 'adjustment')
  ),
  previous_quantity INTEGER NOT NULL CHECK (previous_quantity >= 0),
  changed_quantity INTEGER NOT NULL,
  updated_quantity INTEGER NOT NULL CHECK (updated_quantity >= 0),
  reference_number VARCHAR(120),
  notes TEXT,
  updated_by VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_variant_created
  ON stock_movements (variant_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_stock_movements_type_created
  ON stock_movements (movement_type, created_at DESC);
