import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.SHOPVERSE_STORE_PATH = path.join(
  os.tmpdir(),
  `shopverse-carts-test-${process.pid}-${Date.now()}.json`
);

const { createApp } = await import('../server/app.ts');
const { store } = await import('../server/store.ts');
const { ABANDON_INACTIVITY_MS, CART_EXPIRY_MS, sweepAbandonedCarts } = await import(
  '../server/abandonedCarts.ts'
);

describe('Abandoned Cart Recovery Lifecycle', () => {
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

  it('tracks cart activity without duplicates, detects 1-hour abandonment, and expires old carts', async () => {
    const admin = await loginAsAdmin();

    // Guest cart activity
    const act1 = await request(app)
      .post('/api/carts/activity')
      .send({
        sessionId: 'sess_guest_999',
        guestName: 'Test Guest',
        guestEmail: 'guest999@example.in',
        guestPhone: '+91 98111 22334',
        items: [{ variantId: 'var_hp_blk', quantity: 1 }],
      });
    expect(act1.status).toBe(200);
    expect(act1.body.cart.status).toBe('active');
    const token = act1.body.cart.recoveryToken;

    // Update same session -> should not duplicate
    const act2 = await request(app)
      .post('/api/carts/activity')
      .send({
        sessionId: 'sess_guest_999',
        guestName: 'Test Guest',
        guestEmail: 'guest999@example.in',
        items: [{ variantId: 'var_hp_blk', quantity: 2 }],
      });
    expect(act2.status).toBe(200);
    expect(act2.body.cart.id).toBe(act1.body.cart.id);
    expect(act2.body.cart.totalPaise).toBe(799900 * 2);

    // Advance clock > 1 hour -> sweep marks as abandoned
    await store.transaction((db) => {
      sweepAbandonedCarts(db, Date.now() + ABANDON_INACTIVITY_MS + 60_000);
    });

    // Clicking recovery link returns cart but does NOT mark recovered
    const recRes = await request(app).get(`/api/carts/recover/${token}`);
    expect(recRes.status).toBe(200);
    expect(recRes.body.cart.items[0].quantity).toBe(2);

    const listRes = await admin.get('/api/admin/abandoned-carts?search=guest999');
    expect(listRes.status).toBe(200);
    expect(listRes.body.carts).toHaveLength(1);
    expect(listRes.body.carts[0].status).toBe('abandoned');

    // Advance clock > 30 days -> sweep marks as expired
    await store.transaction((db) => {
      sweepAbandonedCarts(db, Date.now() + ABANDON_INACTIVITY_MS + CART_EXPIRY_MS + 60_000);
    });

    const detailRes = await admin.get(`/api/admin/abandoned-carts/${act1.body.cart.id}`);
    expect(detailRes.body.cart.status).toBe('expired');
  });

  it('prevents duplicate reminders, blocks recovered/expired, and marks recovered on order', async () => {
    const admin = await loginAsAdmin();

    // Seeded cart_ab_101 belongs to usr_cust_02 (abandoned)
    const remind1 = await admin
      .post('/api/admin/abandoned-carts/cart_ab_101/remind')
      .send({ channel: 'email', reminderType: 'manual' });
    expect(remind1.status).toBe(200);
    expect(remind1.body.reminder.deliveryStatus).toBe('not_configured');
    expect(remind1.body.emailConfigured).toBe(false);

    // Duplicate reminder within 15 minutes is blocked (429)
    const remindDup = await admin
      .post('/api/admin/abandoned-carts/cart_ab_101/remind')
      .send({ channel: 'email', reminderType: 'manual' });
    expect(remindDup.status).toBe(429);

    // Recovered & expired carts cannot receive reminders (400)
    const remindRec = await admin
      .post('/api/admin/abandoned-carts/cart_ab_103/remind')
      .send({ channel: 'email' });
    expect(remindRec.status).toBe(400);

    const remindExp = await admin
      .post('/api/admin/abandoned-carts/cart_ab_105/remind')
      .send({ channel: 'email' });
    expect(remindExp.status).toBe(400);

    // Placing an order for usr_cust_02 automatically recovers cart_ab_101
    const orderRes = await admin.post('/api/admin/orders').send({
      customerId: 'usr_cust_02',
      items: [{ variantId: 'var_hp_blk', quantity: 1 }],
    });
    expect(orderRes.status).toBe(201);

    const afterDetail = await admin.get('/api/admin/abandoned-carts/cart_ab_101');
    expect(afterDetail.body.cart.status).toBe('recovered');
    expect(afterDetail.body.cart.recoveredOrderId).toBe(orderRes.body.order.id);
  });
});
