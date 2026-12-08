-- PostgreSQL schema for ShopVerse Shipping Zones & Courier Integrations

CREATE TABLE IF NOT EXISTS shipping_zones (
  id VARCHAR(64) PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  zone_type VARCHAR(24) NOT NULL CHECK (zone_type IN ('domestic', 'international')),
  regions JSONB NOT NULL DEFAULT '[]'::jsonb,
  pincode_prefixes JSONB NOT NULL DEFAULT '[]'::jsonb,
  rate_type VARCHAR(24) NOT NULL CHECK (rate_type IN ('flat', 'weight_based')),
  flat_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (flat_rate_paise >= 0),
  per_kg_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (per_kg_rate_paise >= 0),
  free_shipping_threshold_paise INTEGER NULL CHECK (free_shipping_threshold_paise >= 0),
  estimated_days VARCHAR(60) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS courier_partners (
  id VARCHAR(64) PRIMARY KEY,
  provider VARCHAR(32) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  mode VARCHAR(16) NOT NULL CHECK (mode IN ('manual', 'api')),
  api_configured BOOLEAN NOT NULL DEFAULT FALSE,
  default_service VARCHAR(120) NOT NULL,
  tracking_url_template TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
