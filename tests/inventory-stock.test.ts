import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.SHOPVERSE_STORE_PATH = path.join(
  os.tmpdir(),
  `shopverse-stock-test-${process.pid}-${Date.now()}.json`
);

const { createApp } = await import('../server/app.ts');
const { store } = await import('../server/store.ts');

describe('Out of Stock & Low Stock Management Lifecycle', () => {
  const app = createApp();

  async function loginAsAdmin() {
    const agent = request.agent(app);
    await agent.post('/api/auth/setup-admin').send({
      name: 'Priya Admin',
      email: 'admin@shopverse.in',
      password: 'StrongPassword123!',
    });
    return agent;
  }

  beforeEach(async () => {
    await store.resetForTest();
  });

  it('computes dynamic summary KPIs, filters low/out-of-stock, and restocks with history', async () => {
    const admin = await loginAsAdmin();

    const invRes = await admin.get('/api/admin/inventory');
    expect(invRes.status).toBe(200);
    expect(invRes.body.summary.totalProducts).toBe(5);
    expect(invRes.body.summary.outOfStock).toBe(1);
    expect(invRes.body.summary.lowStock).toBe(2);
    expect(invRes.body.summary.inStock).toBe(3);
    expect(invRes.body.summary.totalStockUnits).toBe(64);

    // Filter out_of_stock
    const oosRes = await admin.get('/api/admin/inventory?stockStatus=out_of_stock');
    expect(oosRes.status).toBe(200);
    expect(oosRes.body.items).toHaveLength(1);
    expect(oosRes.body.items[0].id).toBe('var_snk_blk_10');

    // Restock the out-of-stock variant (+20 units -> In Stock since threshold is 5)
    const restockRes = await admin
      .post('/api/admin/inventory/var_snk_blk_10/restock')
      .send({
        quantityToAdd: 20,
        referenceNumber: 'PO-APX-9999',
        notes: 'Urgent replenishment',
      });
    expect(restockRes.status).toBe(200);
    expect(restockRes.body.variant.stockQuantity).toBe(20);
    expect(restockRes.body.variant.stockStatus).toBe('in_stock');
    expect(restockRes.body.variant.isAvailable).toBe(true);
    expect(restockRes.body.movement.movementType).toBe('stock_added');

    // Out of Stock list should now be empty
    const oosAfter = await admin.get('/api/admin/inventory?stockStatus=out_of_stock');
    expect(oosAfter.body.items).toHaveLength(0);

    // Stock History should include the restock movement
    const histRes = await admin.get('/api/admin/inventory/history?sku=SV-SNK-BLK-10');
    expect(histRes.status).toBe(200);
    const restockMv = histRes.body.movements.find(
      (m: { referenceNumber?: string }) => m.referenceNumber === 'PO-APX-9999'
    );
    expect(restockMv).toBeDefined();
    expect(restockMv.updatedQuantity).toBe(20);
  });

  it('deducts stock on order, prevents negative stock, restores on cancellation and approved return', async () => {
    const admin = await loginAsAdmin();

    // var_sw_blk starts at 3 units (threshold 5 -> low_stock)
    const overOrder = await admin.post('/api/admin/orders').send({
      customerId: 'usr_cust_01',
      items: [{ variantId: 'var_sw_blk', quantity: 5 }],
    });
    expect(overOrder.status).toBe(400);
    expect(overOrder.body.error).toContain('Insufficient stock');

    // Place valid order for 2 units -> leaves 1 unit
    const validOrder = await admin.post('/api/admin/orders').send({
      customerId: 'usr_cust_01',
      items: [{ variantId: 'var_sw_blk', quantity: 2 }],
    });
    expect(validOrder.status).toBe(201);
    const orderId = validOrder.body.order.id;

    let invCheck = await admin.get('/api/admin/inventory?search=SV-WAT-PRO-01');
    expect(invCheck.body.items[0].stockQuantity).toBe(1);
    expect(invCheck.body.items[0].stockStatus).toBe('low_stock');

    // RTO/Cancel order -> restores 2 units back to 3
    const cancelRes = await admin
      .patch(`/api/admin/orders/${orderId}/fulfillment`)
      .send({ fulfillmentStatus: 'rto_returned' });
    expect(cancelRes.status).toBe(200);

    invCheck = await admin.get('/api/admin/inventory?search=SV-WAT-PRO-01');
    expect(invCheck.body.items[0].stockQuantity).toBe(3);

    // Approve a return -> restores stock for returned SKU
    const returnsRes = await admin.get('/api/admin/returns');
    const pendingRet = returnsRes.body.returns.find(
      (r: { status: string }) => r.status === 'requested'
    );
    if (pendingRet) {
      const beforeInv = await admin.get(`/api/admin/inventory?search=${pendingRet.sku}`);
      const prevQty = beforeInv.body.items[0].stockQuantity;

      const approveRes = await admin
        .patch(`/api/admin/returns/${pendingRet.id}/status`)
        .send({ status: 'approved' });
      expect(approveRes.status).toBe(200);

      const afterInv = await admin.get(`/api/admin/inventory?search=${pendingRet.sku}`);
      expect(afterInv.body.items[0].stockQuantity).toBeGreaterThan(prevQty);
    }
  });
});
