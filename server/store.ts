import fs from 'node:fs/promises';
import path from 'node:path';
import type { StoreDatabase } from '../src/shared/types.ts';
import { createInitialSeed } from './seed.ts';

function getStoreFilePath(): string {
  if (process.env.SHOPVERSE_STORE_PATH) {
    return path.resolve(process.env.SHOPVERSE_STORE_PATH);
  }
  return path.resolve(process.cwd(), 'data', 'shopverse-store.json');
}

class StoreRepository {
  private cache: StoreDatabase | null = null;
  private writeQueue: Promise<void> = Promise.resolve();

  private async ensureLoaded(): Promise<StoreDatabase> {
    if (this.cache) return this.cache;
    const filePath = getStoreFilePath();
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as StoreDatabase;
      if (
        !parsed.promotions ||
        !parsed.generatedReports ||
        !parsed.reviews ||
        !parsed.returns ||
        !parsed.stockMovements ||
        !parsed.abandonedCarts ||
        !parsed.shippingZones ||
        !parsed.courierPartners ||
        !parsed.settings?.reviewSettings ||
        !parsed.settings?.returnPolicy
      ) {
        const seeded = createInitialSeed();
        parsed.promotions = parsed.promotions ?? seeded.promotions;
        parsed.generatedReports = parsed.generatedReports ?? seeded.generatedReports;
        parsed.reviews = parsed.reviews ?? seeded.reviews;
        parsed.returns = parsed.returns ?? seeded.returns;
        parsed.stockMovements = parsed.stockMovements ?? seeded.stockMovements;
        parsed.abandonedCarts = parsed.abandonedCarts ?? seeded.abandonedCarts;
        parsed.shippingZones = parsed.shippingZones ?? seeded.shippingZones;
        parsed.courierPartners = parsed.courierPartners ?? seeded.courierPartners;
        if (parsed.settings) {
          parsed.settings.reviewSettings =
            parsed.settings.reviewSettings ?? seeded.settings.reviewSettings;
          parsed.settings.returnPolicy =
            parsed.settings.returnPolicy ?? seeded.settings.returnPolicy;
        }
      }
      for (const v of parsed.variants) {
        if (v.stockQuantity === undefined) {
          v.stockQuantity = v.isAvailable ? 25 : 0;
        }
        if (v.minStockThreshold === undefined) {
          v.minStockThreshold = 5;
        }
        if (v.lastStockQuantity === undefined) {
          v.lastStockQuantity = v.stockQuantity > 0 ? v.stockQuantity : 5;
        }
        if (!v.isAvailable && v.stockQuantity === 0 && !v.outOfStockSince) {
          v.outOfStockSince = v.lastAvailabilityUpdate;
        }
      }
      this.cache = parsed;
      return this.cache;
    } catch {
      const seeded = createInitialSeed();
      this.cache = seeded;
      await this.persist(seeded);
      return seeded;
    }
  }

  private async persist(data: StoreDatabase): Promise<void> {
    const filePath = getStoreFilePath();
    const dir = path.dirname(filePath);
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    await fs.rename(tmpPath, filePath);
  }

  public async read(): Promise<StoreDatabase> {
    const db = await this.ensureLoaded();
    return structuredClone(db);
  }

  public async transaction<T>(fn: (db: StoreDatabase) => T | Promise<T>): Promise<T> {
    const task = this.writeQueue.then(async () => {
      const db = await this.ensureLoaded();
      const draft = structuredClone(db);
      const result = await fn(draft);
      this.cache = draft;
      await this.persist(draft);
      return result;
    });
    // Ensure queue recovers even if a transaction throws
    this.writeQueue = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  public async resetForTest(customDb?: StoreDatabase): Promise<void> {
    this.cache = customDb ? structuredClone(customDb) : createInitialSeed();
    await this.persist(this.cache);
  }
}

export const store = new StoreRepository();
