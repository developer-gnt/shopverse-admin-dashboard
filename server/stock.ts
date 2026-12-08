import crypto from 'node:crypto';
import type {
  ProductVariantRecord,
  StockMovementRecord,
  StockMovementType,
  StockStatus,
  StoreDatabase,
} from '../src/shared/types.ts';

export const DEFAULT_MIN_STOCK_THRESHOLD = 5;

export function getVariantStockQty(variant: ProductVariantRecord): number {
  if (typeof variant.stockQuantity === 'number' && Number.isFinite(variant.stockQuantity)) {
    return Math.max(0, Math.floor(variant.stockQuantity));
  }
  return variant.isAvailable ? 25 : 0;
}

export function getVariantMinThreshold(variant: ProductVariantRecord): number {
  if (
    typeof variant.minStockThreshold === 'number' &&
    Number.isFinite(variant.minStockThreshold)
  ) {
    return Math.max(0, Math.floor(variant.minStockThreshold));
  }
  return DEFAULT_MIN_STOCK_THRESHOLD;
}

export function getStockStatus(quantity: number, minThreshold: number): StockStatus {
  if (quantity <= 0) return 'out_of_stock';
  if (quantity <= minThreshold) return 'low_stock';
  return 'in_stock';
}

export interface StockChangeOptions {
  variant: ProductVariantRecord;
  productTitle: string;
  delta: number;
  movementType: StockMovementType;
  referenceNumber?: string;
  notes?: string;
  updatedBy: string;
  now?: string;
  strict?: boolean;
}

/**
 * Applies a stock delta to a variant, updates availability & out-of-stock timestamps,
 * and appends an immutable StockMovementRecord to db.stockMovements.
 */
export function applyVariantStockChange(
  db: StoreDatabase,
  opts: StockChangeOptions
): StockMovementRecord {
  const { variant, productTitle, delta, movementType, referenceNumber, notes, updatedBy } = opts;
  const now = opts.now ?? new Date().toISOString();
  const prevQty = getVariantStockQty(variant);
  const rawNext = prevQty + delta;

  if (opts.strict && rawNext < 0) {
    throw new Error(`INSUFFICIENT_STOCK:${variant.sku}`);
  }

  const nextQty = Math.max(0, rawNext);
  const actualDelta = nextQty - prevQty;

  if (prevQty > 0 && nextQty === 0) {
    variant.lastStockQuantity = prevQty;
    variant.outOfStockSince = now;
  } else if (nextQty > 0) {
    variant.outOfStockSince = null;
    if (prevQty > 0) {
      variant.lastStockQuantity = prevQty;
    }
  } else if (nextQty === 0 && !variant.outOfStockSince) {
    variant.outOfStockSince = now;
  }

  variant.stockQuantity = nextQty;
  if (variant.minStockThreshold === undefined) {
    variant.minStockThreshold = DEFAULT_MIN_STOCK_THRESHOLD;
  }
  variant.isAvailable = nextQty > 0;
  variant.lastAvailabilityUpdate = now;

  if (!db.stockMovements) {
    db.stockMovements = [];
  }

  const movement: StockMovementRecord = {
    id: `stk_${crypto.randomUUID().slice(0, 8)}`,
    variantId: variant.id,
    productId: variant.productId,
    productTitle,
    sku: variant.sku,
    movementType,
    previousQuantity: prevQty,
    changedQuantity: actualDelta,
    updatedQuantity: nextQty,
    referenceNumber: referenceNumber?.trim() || undefined,
    notes: notes?.trim() || undefined,
    updatedBy,
    createdAt: now,
  };

  db.stockMovements.unshift(movement);
  return movement;
}
