import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

process.env.NODE_ENV = 'test';
process.env.SHOPVERSE_STORE_PATH = path.join(
  os.tmpdir(),
  `shopverse-test-${process.pid}-${Date.now()}.json`
);

const { createApp } = await import('../server/app.ts');
const { store } = await import('../server/store.ts');

describe('ShopVerse Admin API & Security Suite', () => {
  const app = createApp();

  beforeEach(async () => {
    await store.resetForTest();
  });

  it('enforces one-time admin setup, blocks unauthenticated access, and returns 403 for customers', async () => {
    const statusBefore = await request(app).get('/api/auth/status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.needsSetup).toBe(true);

    // Unauthenticated admin access fails with 401
    const unauthRes = await request(app).get('/api/admin/dashboard/overview');
    expect(unauthRes.status).toBe(401);

    // Claim admin account
    const setupRes = await request(app).post('/api/auth/setup-admin').send({
      name: 'Priya Admin',
      email: 'admin@shopverse.in',
      password: 'StrongPassword123!',
    });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body.user.role).toBe('admin');

    // Second setup attempt must be locked (409)
    const secondSetup = await request(app).post('/api/auth/setup-admin').send({
      name: 'Attacker',
      email: 'attacker@example.com',
      password: 'Password1234!',
    });
    expect(secondSetup.status).toBe(409);

    // Register a customer and confirm 403 on admin endpoints
    const custAgent = request.agent(app);
    const regCust = await custAgent.post('/api/auth/register-customer').send({
      name: 'Test Customer',
      email: 'customer.test@example.in',
      password: 'CustomerPass123!',
    });
    expect(regCust.status).toBe(201);
    expect(regCust.body.user.role).toBe('customer');

    const forbiddenRes = await custAgent.get('/api/admin/orders');
    expect(forbiddenRes.status).toBe(403);
  });

  it('calculates paid-only revenue and historical snapshot profit accurately', async () => {
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/setup-admin').send({
      name: 'Store Admin',
      email: 'admin@shopverse.in',
      password: 'AdminPassword123!',
    });

    const overviewRes = await adminAgent.get('/api/admin/dashboard/overview?range=30d');
    expect(overviewRes.status).toBe(200);

    const ordersRes = await adminAgent.get('/api/admin/orders?range=all');
    expect(ordersRes.status).toBe(200);

    const paidOrders = ordersRes.body.orders.filter(
      (o: { paymentStatus: string }) => o.paymentStatus === 'paid'
    );
    const expectedPaidTotal = paidOrders.reduce(
      (sum: number, o: { totalPaise: number }) => sum + o.totalPaise,
      0
    );
    expect(overviewRes.body.totalRevenuePaise).toBe(expectedPaidTotal);

    const reportsRes = await adminAgent.get('/api/admin/reports?range=30d');
    expect(reportsRes.status).toBe(200);
    expect(reportsRes.body.summary.grossProductMarginPaise).toBeGreaterThan(0);
    expect(reportsRes.body.summary.totalRevenuePaise).toBeGreaterThan(
      reportsRes.body.summary.grossProductMarginPaise
    );
  });

  it('blocks forwarding unpaid orders to suppliers and allows paid fulfillment + safe tracking URLs', async () => {
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/setup-admin').send({
      name: 'Store Admin',
      email: 'admin@shopverse.in',
      password: 'AdminPassword123!',
    });

    // ord_1005 is pending payment — forwarding must fail with 400
    const unpaidDispatch = await adminAgent.patch('/api/admin/orders/ord_1005/fulfillment').send({
      fulfillmentStatus: 'sent_to_supplier',
      supplierId: 'sup_lumina',
      supplierOrderId: 'PO-FAIL-001',
    });
    expect(unpaidDispatch.status).toBe(400);

    // Reject javascript: tracking URLs
    const xssTracking = await adminAgent.patch('/api/admin/orders/ord_1001/fulfillment').send({
      fulfillmentStatus: 'shipped',
      trackingUrl: 'javascript:alert(1)',
    });
    expect(xssTracking.status).toBe(400);

    // ord_1001 is paid — dispatch succeeds
    const dispatchRes = await adminAgent.post('/api/admin/suppliers/dispatch').send({
      orderId: 'ord_1001',
      supplierId: 'sup_apex',
      supplierOrderId: 'PO-APX-99001',
      channel: 'email',
    });
    expect(dispatchRes.status).toBe(201);
    expect(dispatchRes.body.dispatch.poNumber).toBe('PO-APX-99001');
  });

  it('supports product, category, inventory availability mutations and strips sensitive fields', async () => {
    const adminAgent = request.agent(app);
    await adminAgent.post('/api/auth/setup-admin').send({
      name: 'Store Admin',
      email: 'admin@shopverse.in',
      password: 'AdminPassword123!',
    });

    const catRes = await adminAgent.post('/api/admin/categories').send({
      name: 'Desk Accessories',
      description: 'Cable organizers and stands',
      isActive: true,
    });
    expect(catRes.status).toBe(201);

    const prodRes = await adminAgent.post('/api/admin/products').send({
      title: 'AeroStand Aluminum Laptop Riser',
      description: 'Foldable anodized aluminum stand for laptops up to 16 inches.',
      categoryId: catRes.body.category.id,
      gstRatePct: 18,
      isActive: true,
      images: ['/src/assets/images/product_desk_lamp_1796638116490.jpg'],
      variants: [
        {
          sku: 'SV-STD-ALU-01',
          supplierSku: 'LUM-STD-01',
          supplierId: 'sup_lumina',
          size: 'Universal',
          color: 'Space Grey',
          mrpPaise: 249900,
          sellingPricePaise: 159900,
          supplierCostPaise: 85000,
          isAvailable: true,
          imageUrl: '/src/assets/images/product_desk_lamp_1796638116490.jpg',
        },
      ],
    });
    expect(prodRes.status).toBe(201);

    const productId = prodRes.body.product.id;
    const variantId = prodRes.body.product.variants[0].id;
    const invRes = await adminAgent
      .patch(`/api/admin/inventory/${variantId}`)
      .send({ isAvailable: false });
    expect(invRes.status).toBe(200);
    expect(invRes.body.variant.isAvailable).toBe(false);

    // Toggle product visibility status off then back on
    const deactivateRes = await adminAgent
      .patch(`/api/admin/products/${productId}/status`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.product.isActive).toBe(false);

    const inactiveFilterRes = await adminAgent.get('/api/admin/products?status=inactive');
    expect(inactiveFilterRes.status).toBe(200);
    expect(
      inactiveFilterRes.body.products.some((p: { id: string }) => p.id === productId)
    ).toBe(true);
    expect(inactiveFilterRes.body.summary.inactive).toBeGreaterThanOrEqual(1);

    const reactivateRes = await adminAgent
      .patch(`/api/admin/products/${productId}/status`)
      .send({ isActive: true });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.product.isActive).toBe(true);

    // Duplicate product creates an inactive draft copy with unique variant SKUs
    const dupRes = await adminAgent.post(`/api/admin/products/${productId}/duplicate`);
    expect(dupRes.status).toBe(201);
    expect(dupRes.body.product.isActive).toBe(false);
    expect(dupRes.body.product.title).toContain('(Copy)');
    expect(dupRes.body.product.variants[0].sku).toBe('SV-STD-ALU-01-CPY1');

    // Category status toggle, subcategory filter, and reorder
    const catId = catRes.body.category.id;
    const catStatusRes = await adminAgent
      .patch(`/api/admin/categories/${catId}/status`)
      .send({ isActive: false });
    expect(catStatusRes.status).toBe(200);
    expect(catStatusRes.body.category.isActive).toBe(false);

    const subCatsRes = await adminAgent.get('/api/admin/categories?type=subcategory');
    expect(subCatsRes.status).toBe(200);
    expect(subCatsRes.body.summary.subcategories).toBeGreaterThanOrEqual(2);
    expect(
      subCatsRes.body.categories.every((c: { parentId: string | null }) => Boolean(c.parentId))
    ).toBe(true);

    const reorderRes = await adminAgent
      .patch('/api/admin/categories/reorder')
      .send({ orderedIds: [catId, 'cat_footwear'] });
    expect(reorderRes.status).toBe(200);

    // Bulk inventory availability toggle & summary
    const bulkInvRes = await adminAgent
      .patch('/api/admin/inventory/bulk')
      .send({ variantIds: [variantId], isAvailable: true });
    expect(bulkInvRes.status).toBe(200);
    expect(bulkInvRes.body.updatedCount).toBe(1);

    const invListRes = await adminAgent.get('/api/admin/inventory');
    expect(invListRes.status).toBe(200);
    expect(invListRes.body.summary.total).toBeGreaterThanOrEqual(6);

    const custRes = await adminAgent.get('/api/admin/customers?segment=repeat');
    expect(custRes.status).toBe(200);
    expect(custRes.body.summary.total).toBeGreaterThanOrEqual(7);
    for (const c of custRes.body.customers) {
      expect(c).not.toHaveProperty('passwordHash');
    }

    const newCustRes = await adminAgent.post('/api/admin/customers').send({
      name: 'Neha Kulkarni',
      email: 'neha.kulkarni@example.in',
      phone: '+91 98200 77889',
      tier: 'Member',
      status: 'active',
    });
    expect(newCustRes.status).toBe(201);
    expect(newCustRes.body.customer).not.toHaveProperty('passwordHash');

    const blockCustRes = await adminAgent
      .patch(`/api/admin/customers/${newCustRes.body.customer.id}`)
      .send({ status: 'blocked' });
    expect(blockCustRes.status).toBe(200);
    expect(blockCustRes.body.customer.status).toBe('blocked');

    // Promotions CRUD + toggle + duplicate + delete
    const promoListRes = await adminAgent.get('/api/admin/promotions');
    expect(promoListRes.status).toBe(200);
    expect(promoListRes.body.summary.total).toBeGreaterThanOrEqual(6);

    const promoCreateRes = await adminAgent.post('/api/admin/promotions').send({
      name: 'Monsoon Madness',
      code: 'MONSOON15',
      type: 'coupon',
      description: 'Flat 15% off on rain gear',
      discountType: 'percentage',
      discountValue: 15,
      usageLimit: 500,
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 86400000).toISOString(),
      isActive: true,
    });
    expect(promoCreateRes.status).toBe(201);
    const promoId = promoCreateRes.body.promotion.id;

    const promoToggleRes = await adminAgent
      .patch(`/api/admin/promotions/${promoId}/status`)
      .send({ isActive: false });
    expect(promoToggleRes.status).toBe(200);
    expect(promoToggleRes.body.promotion.isActive).toBe(false);

    const promoDupRes = await adminAgent.post(`/api/admin/promotions/${promoId}/duplicate`);
    expect(promoDupRes.status).toBe(201);
    expect(promoDupRes.body.promotion.code).toBe('MONSOON15_COPY');

    const promoDelRes = await adminAgent.delete(`/api/admin/promotions/${promoDupRes.body.promotion.id}`);
    expect(promoDelRes.status).toBe(200);

    // Reports category breakdown & report generation
    const repListRes = await adminAgent.get('/api/admin/reports?range=30d');
    expect(repListRes.status).toBe(200);
    expect(repListRes.body.salesByCategory.length).toBeGreaterThan(0);
    expect(repListRes.body.recentReports.length).toBeGreaterThanOrEqual(3);

    const repGenRes = await adminAgent.post('/api/admin/reports/generate').send({
      name: 'Q2 Margin Audit',
      type: 'sales',
      rangeKey: '30d',
      dateRangeLabel: 'Last 30 Days',
    });
    expect(repGenRes.status).toBe(201);
    expect(repGenRes.body.report.status).toBe('Completed');

    // Create order computes prices server-side and defaults to pending payment
    const newOrderRes = await adminAgent.post('/api/admin/orders').send({
      customerId: 'usr_cust_01',
      items: [{ variantId, quantity: 2 }],
    });
    expect(newOrderRes.status).toBe(201);
    expect(newOrderRes.body.order.paymentStatus).toBe('pending');
    expect(newOrderRes.body.order.totalPaise).toBe(159900 * 2);

    // Reviews moderation & settings
    const reviewsRes = await adminAgent.get('/api/admin/reviews');
    expect(reviewsRes.status).toBe(200);
    expect(reviewsRes.body.summary.total).toBeGreaterThanOrEqual(5);

    const revApproveRes = await adminAgent
      .patch('/api/admin/reviews/rev_1004/status')
      .send({ status: 'published' });
    expect(revApproveRes.status).toBe(200);
    expect(revApproveRes.body.review.status).toBe('published');

    const revSettingsRes = await adminAgent.patch('/api/admin/reviews/settings').send({
      autoPublishVerified: false,
      minAutoPublishRating: 5,
      allowMediaUploads: true,
    });
    expect(revSettingsRes.status).toBe(200);
    expect(revSettingsRes.body.reviewSettings.autoPublishVerified).toBe(false);

    // Returns & Refunds workflow
    const returnsRes = await adminAgent.get('/api/admin/returns');
    expect(returnsRes.status).toBe(200);
    expect(returnsRes.body.summary.total).toBeGreaterThanOrEqual(5);

    const createRetRes = await adminAgent.post('/api/admin/returns').send({
      orderId: 'ord_1001',
      requestType: 'return',
      reason: 'Size exchange requested',
      amountPaise: 649900,
    });
    expect(createRetRes.status).toBe(201);

    const approveRetRes = await adminAgent
      .patch(`/api/admin/returns/${createRetRes.body.returnRequest.id}/status`)
      .send({ status: 'approved' });
    expect(approveRetRes.status).toBe(200);
    expect(approveRetRes.body.returnRequest.status).toBe('approved');

    // Supplier toggle & edit
    const supToggleRes = await adminAgent
      .patch('/api/admin/suppliers/sup_verve/status')
      .send({ isActive: true });
    expect(supToggleRes.status).toBe(200);
    expect(supToggleRes.body.supplier.isActive).toBe(true);

    // Admin profile preferences & activity log
    const profRes = await adminAgent.patch('/api/auth/profile').send({
      name: 'ShopVerse Lead Admin',
      timezone: '(GMT+05:30) India Standard Time',
      language: 'English',
      twoFactorEnabled: true,
      bio: 'Store operations administrator.',
    });
    expect(profRes.status).toBe(200);
    expect(profRes.body.user.twoFactorEnabled).toBe(true);
    expect(profRes.body.user.role).toBe('admin');

    const actRes = await adminAgent.get('/api/admin/activity-log');
    expect(actRes.status).toBe(200);
    expect(actRes.body.entries.length).toBeGreaterThan(0);
  });
});
