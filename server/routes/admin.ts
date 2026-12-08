import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { sanitizeExternalUrl, slugify } from '../../src/shared/format.ts';
import type {
  AdminNotification,
  FulfillmentStatus,
  OrderWithItems,
  ProductWithVariants,
} from '../../src/shared/types.ts';
import { requireAdmin, requireAuth, sanitizeUser, type AuthenticatedRequest } from '../auth.ts';
import { logger } from '../logger.ts';
import {
  markCartRecoveredForOrder,
  sendRecoveryEmail,
  sweepAbandonedCarts,
} from '../abandonedCarts.ts';
import {
  applyVariantStockChange,
  getStockStatus,
  getVariantMinThreshold,
  getVariantStockQty,
} from '../stock.ts';
import { store } from '../store.ts';

export const adminRouter = Router();

// Every admin API route requires authenticated admin privileges
adminRouter.use(requireAuth, requireAdmin);

function parseRangeDays(range?: string): number {
  switch (range) {
    case '7d':
      return 7;
    case '90d':
      return 90;
    case '1y':
      return 365;
    case '30d':
    default:
      return 30;
  }
}

function calcDeltaPct(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

adminRouter.get('/dashboard/overview', async (req, res) => {
  const range = typeof req.query.range === 'string' ? req.query.range : '30d';
  const days = parseRangeDays(range);
  const now = Date.now();
  const periodStart = now - days * 24 * 60 * 60 * 1000;
  const prevStart = periodStart - days * 24 * 60 * 60 * 1000;

  const db = await store.read();
  const customers = db.users.filter((u) => u.role === 'customer');
  const customersInPeriod = customers.filter((u) => Date.parse(u.createdAt) >= periodStart);
  const customersPrev = customers.filter((u) => {
    const t = Date.parse(u.createdAt);
    return t >= prevStart && t < periodStart;
  });

  const ordersInPeriod = db.orders.filter((o) => Date.parse(o.createdAt) >= periodStart);
  const ordersPrev = db.orders.filter((o) => {
    const t = Date.parse(o.createdAt);
    return t >= prevStart && t < periodStart;
  });

  const isFulfilled = (s: FulfillmentStatus) => s === 'shipped' || s === 'delivered';
  const allFulfilled = db.orders.filter((o) => isFulfilled(o.fulfillmentStatus));
  const fulfilledInPeriod = ordersInPeriod.filter((o) => isFulfilled(o.fulfillmentStatus));
  const fulfilledPrev = ordersPrev.filter((o) => isFulfilled(o.fulfillmentStatus));

  const paidOrdersAll = db.orders.filter((o) => o.paymentStatus === 'paid');
  const paidOrdersPeriod = ordersInPeriod.filter((o) => o.paymentStatus === 'paid');
  const paidOrdersPrev = ordersPrev.filter((o) => o.paymentStatus === 'paid');

  const paidOrderIdsPeriod = new Set(paidOrdersPeriod.map((o) => o.id));
  const totalRevenuePaise = paidOrdersAll.reduce((acc, o) => acc + o.totalPaise, 0);
  const revenueInPeriodPaise = paidOrdersPeriod.reduce((acc, o) => acc + o.totalPaise, 0);
  const revenuePrevPaise = paidOrdersPrev.reduce((acc, o) => acc + o.totalPaise, 0);

  // Profit strictly computed from actual order item snapshots (Selling Price - Supplier Cost)
  const grossProfitPaise = db.orderItems
    .filter((item) => paidOrderIdsPeriod.has(item.orderId))
    .reduce((acc, item) => acc + (item.sellingPricePaise - item.supplierCostPaise) * item.quantity, 0);

  const attentionCount = db.orders.filter(
    (o) =>
      (o.paymentStatus === 'paid' && o.fulfillmentStatus === 'unfulfilled') ||
      o.fulfillmentStatus === 'rto_returned'
  ).length;

  const pendingPaymentCount = db.orders.filter((o) => o.paymentStatus === 'pending').length;
  const openReturnsCount = (db.returns ?? []).filter(
    (r) => r.status === 'requested' || r.status === 'approved' || r.status === 'in_transit'
  ).length;

  res.json({
    range,
    totalOrders: db.orders.length,
    ordersInPeriod: ordersInPeriod.length,
    ordersDeltaPct: calcDeltaPct(ordersInPeriod.length, ordersPrev.length),
    totalCustomers: customers.length,
    newCustomersInPeriod: customersInPeriod.length,
    customersDeltaPct: calcDeltaPct(customersInPeriod.length, customersPrev.length),
    ordersFulfilled: allFulfilled.length,
    fulfilledInPeriod: fulfilledInPeriod.length,
    fulfilledDeltaPct: calcDeltaPct(fulfilledInPeriod.length, fulfilledPrev.length),
    totalRevenuePaise,
    revenueInPeriodPaise,
    grossProfitPaise,
    revenueDeltaPct: calcDeltaPct(revenueInPeriodPaise, revenuePrevPaise),
    attentionCount,
    pendingPaymentCount,
    openReturnsCount,
  });
});

adminRouter.get('/dashboard/revenue', async (req, res) => {
  const granularity =
    typeof req.query.granularity === 'string' ? req.query.granularity : 'weekly';
  const db = await store.read();

  // Strictly include paid orders only
  const paidOrders = db.orders.filter((o) => o.paymentStatus === 'paid');
  const itemsByOrder = new Map<string, typeof db.orderItems>();
  for (const item of db.orderItems) {
    const arr = itemsByOrder.get(item.orderId) ?? [];
    arr.push(item);
    itemsByOrder.set(item.orderId, arr);
  }

  const orderProfit = (orderId: string) => {
    const items = itemsByOrder.get(orderId) ?? [];
    return items.reduce(
      (sum, item) => sum + (item.sellingPricePaise - item.supplierCostPaise) * item.quantity,
      0
    );
  };

  const now = new Date();
  const buckets: {
    label: string;
    dateKey: string;
    startMs: number;
    endMs: number;
    revenuePaise: number;
    profitPaise: number;
    paidOrdersCount: number;
  }[] = [];

  if (granularity === 'daily') {
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() - i);
      const startMs = d.getTime();
      const endMs = startMs + 24 * 60 * 60 * 1000;
      buckets.push({
        label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
        dateKey: d.toISOString().slice(0, 10),
        startMs,
        endMs,
        revenuePaise: 0,
        profitPaise: 0,
        paidOrdersCount: 0,
      });
    }
  } else if (granularity === 'monthly') {
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 1));
      buckets.push({
        label: d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
        dateKey: d.toISOString().slice(0, 7),
        startMs: d.getTime(),
        endMs: next.getTime(),
        revenuePaise: 0,
        profitPaise: 0,
        paidOrdersCount: 0,
      });
    }
  } else if (granularity === 'yearly') {
    for (let i = 3; i >= 0; i--) {
      const yr = now.getUTCFullYear() - i;
      const start = Date.UTC(yr, 0, 1);
      const end = Date.UTC(yr + 1, 0, 1);
      buckets.push({
        label: String(yr),
        dateKey: String(yr),
        startMs: start,
        endMs: end,
        revenuePaise: 0,
        profitPaise: 0,
        paidOrdersCount: 0,
      });
    }
  } else {
    // Weekly: last 7 days
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setUTCHours(0, 0, 0, 0);
      d.setUTCDate(d.getUTCDate() - i);
      const startMs = d.getTime();
      const endMs = startMs + 24 * 60 * 60 * 1000;
      buckets.push({
        label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
        dateKey: d.toISOString().slice(0, 10),
        startMs,
        endMs,
        revenuePaise: 0,
        profitPaise: 0,
        paidOrdersCount: 0,
      });
    }
  }

  for (const order of paidOrders) {
    const t = Date.parse(order.createdAt);
    const bucket = buckets.find((b) => t >= b.startMs && t < b.endMs);
    if (bucket) {
      bucket.revenuePaise += order.totalPaise;
      bucket.profitPaise += orderProfit(order.id);
      bucket.paidOrdersCount += 1;
    }
  }

  res.json({
    granularity,
    series: buckets.map(({ label, dateKey, revenuePaise, profitPaise, paidOrdersCount }) => ({
      label,
      dateKey,
      revenuePaise,
      profitPaise,
      paidOrdersCount,
    })),
  });
});

adminRouter.get('/dashboard/customers', async (req, res) => {
  const range = typeof req.query.range === 'string' ? req.query.range : '30d';
  const days = parseRangeDays(range);
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

  const db = await store.read();
  const customers = db.users.filter((u) => u.role === 'customer');
  const paidCountByCustomer = new Map<string, number>();
  for (const order of db.orders) {
    if (order.paymentStatus === 'paid') {
      paidCountByCustomer.set(
        order.customerId,
        (paidCountByCustomer.get(order.customerId) ?? 0) + 1
      );
    }
  }

  let returningCustomers = 0;
  let newCustomers = 0;
  let prospectCustomers = 0;

  for (const c of customers) {
    const paidCount = paidCountByCustomer.get(c.id) ?? 0;
    if (paidCount >= 2) {
      returningCustomers += 1;
    } else if (Date.parse(c.createdAt) >= cutoff || paidCount === 1) {
      newCustomers += 1;
    } else {
      prospectCustomers += 1;
    }
  }

  res.json({
    totalRegistered: customers.length,
    newCustomers,
    returningCustomers,
    prospectCustomers,
  });
});

adminRouter.get('/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
  if (!q) {
    res.json({ orders: [], products: [], customers: [] });
    return;
  }
  const db = await store.read();

  const orders = db.orders
    .filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q)
    )
    .slice(0, 5);

  const variantMatchProductIds = new Set(
    db.variants
      .filter((v) => v.sku.toLowerCase().includes(q) || v.supplierSku.toLowerCase().includes(q))
      .map((v) => v.productId)
  );

  const products = db.products
    .filter(
      (p) =>
        !p.isArchived &&
        (p.title.toLowerCase().includes(q) ||
          p.slug.toLowerCase().includes(q) ||
          variantMatchProductIds.has(p.id))
    )
    .slice(0, 5);

  const customers = db.users
    .filter(
      (u) =>
        u.role === 'customer' &&
        (u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    )
    .map(sanitizeUser)
    .slice(0, 5);

  res.json({ orders, products, customers });
});

adminRouter.get('/notifications', async (_req, res) => {
  const db = await store.read();
  const notifications: AdminNotification[] = [];

  for (const order of db.orders) {
    if (order.paymentStatus === 'paid' && order.fulfillmentStatus === 'unfulfilled') {
      notifications.push({
        id: `notif_ord_${order.id}`,
        type: 'unfulfilled_paid',
        title: `Paid order ${order.orderNumber} awaits supplier dispatch`,
        description: `${order.customerName} · Verified payment ready for fulfillment.`,
        href: `/admin/orders/${order.id}`,
        createdAt: order.createdAt,
      });
    } else if (order.fulfillmentStatus === 'rto_returned') {
      notifications.push({
        id: `notif_rto_${order.id}`,
        type: 'rto_returned',
        title: `RTO return logged on ${order.orderNumber}`,
        description: `${order.customerName} · Review refund or re-dispatch.`,
        href: `/admin/orders/${order.id}`,
        createdAt: order.updatedAt,
      });
    }
  }

  for (const variant of db.variants) {
    const qty = getVariantStockQty(variant);
    const threshold = getVariantMinThreshold(variant);
    if (qty === 0 || !variant.isAvailable) {
      notifications.push({
        id: `notif_oos_${variant.id}`,
        type: 'out_of_stock',
        title: `SKU ${variant.sku} is Out of Stock`,
        description: `Supplier: ${variant.supplierName} · 0 units available`,
        href: `/admin/inventory?tab=out_of_stock`,
        createdAt: variant.outOfStockSince || variant.lastAvailabilityUpdate,
      });
    } else if (qty <= threshold) {
      notifications.push({
        id: `notif_low_${variant.id}`,
        type: 'low_stock',
        title: `SKU ${variant.sku} is Low Stock (${qty} left)`,
        description: `Threshold: ${threshold} units · Supplier: ${variant.supplierName}`,
        href: `/admin/inventory?tab=low_stock`,
        createdAt: variant.lastAvailabilityUpdate,
      });
    }
  }

  const recentCutoff = Date.now() - 24 * 60 * 60 * 1000;
  const seenRestockVariants = new Set<string>();
  for (const mv of db.stockMovements ?? []) {
    if (
      mv.movementType === 'stock_added' &&
      Date.parse(mv.createdAt) >= recentCutoff &&
      !seenRestockVariants.has(mv.variantId)
    ) {
      seenRestockVariants.add(mv.variantId);
      notifications.push({
        id: `notif_restock_${mv.id}`,
        type: 'restocked',
        title: `SKU ${mv.sku} restocked (+${mv.changedQuantity} units)`,
        description: `${mv.productTitle} · Now ${mv.updatedQuantity} units available`,
        href: `/admin/inventory/history`,
        createdAt: mv.createdAt,
      });
    }
  }

  res.json({
    notifications: notifications.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12),
  });
});

// ======================== ORDERS ========================

adminRouter.get('/orders', async (req, res) => {
  const db = await store.read();
  const paymentFilter = typeof req.query.paymentStatus === 'string' ? req.query.paymentStatus : 'all';
  const fulfillmentFilter =
    typeof req.query.fulfillmentStatus === 'string' ? req.query.fulfillmentStatus : 'all';
  const supplierFilter =
    typeof req.query.supplierId === 'string' ? req.query.supplierId : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const dateRange = typeof req.query.range === 'string' ? req.query.range : 'all';

  const itemsByOrder = new Map<string, typeof db.orderItems>();
  for (const item of db.orderItems) {
    const arr = itemsByOrder.get(item.orderId) ?? [];
    arr.push(item);
    itemsByOrder.set(item.orderId, arr);
  }

  let baseList: OrderWithItems[] = db.orders.map((o) => ({
    ...o,
    items: itemsByOrder.get(o.id) ?? [],
  }));

  if (dateRange !== 'all') {
    const cutoff = Date.now() - parseRangeDays(dateRange) * 24 * 60 * 60 * 1000;
    baseList = baseList.filter((o) => Date.parse(o.createdAt) >= cutoff);
  }

  const summary = {
    total: baseList.length,
    unfulfilled: baseList.filter((o) => o.fulfillmentStatus === 'unfulfilled').length,
    sentToSupplier: baseList.filter((o) => o.fulfillmentStatus === 'sent_to_supplier').length,
    shipped: baseList.filter((o) => o.fulfillmentStatus === 'shipped').length,
    delivered: baseList.filter((o) => o.fulfillmentStatus === 'delivered').length,
    rtoReturned: baseList.filter((o) => o.fulfillmentStatus === 'rto_returned').length,
    pendingPayment: baseList.filter((o) => o.paymentStatus === 'pending').length,
    failedOrRefunded: baseList.filter(
      (o) => o.paymentStatus === 'failed' || o.paymentStatus === 'refunded'
    ).length,
  };

  let list = baseList;
  if (paymentFilter === 'failed_or_refunded') {
    list = list.filter((o) => o.paymentStatus === 'failed' || o.paymentStatus === 'refunded');
  } else if (paymentFilter !== 'all') {
    list = list.filter((o) => o.paymentStatus === paymentFilter);
  }
  if (fulfillmentFilter !== 'all') {
    list = list.filter((o) => o.fulfillmentStatus === fulfillmentFilter);
  }
  if (supplierFilter !== 'all') {
    list = list.filter(
      (o) =>
        o.supplierId === supplierFilter ||
        o.items.some((i) => i.supplierId === supplierFilter)
    );
  }
  if (search) {
    list = list.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(search) ||
        o.customerName.toLowerCase().includes(search) ||
        o.customerEmail.toLowerCase().includes(search) ||
        o.items.some(
          (i) =>
            i.productTitle.toLowerCase().includes(search) ||
            i.sku.toLowerCase().includes(search)
        )
    );
  }

  list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ orders: list, summary });
});

const createOrderSchema = z.object({
  customerId: z.string().trim().min(1),
  items: z
    .array(
      z.object({
        variantId: z.string().trim().min(1),
        quantity: z.number().int().min(1).max(20),
      })
    )
    .min(1),
  shippingAddress: z
    .object({
      recipientName: z.string().trim().min(2).max(80),
      phone: z.string().trim().min(6).max(25),
      line1: z.string().trim().min(4).max(160),
      city: z.string().trim().min(2).max(60),
      state: z.string().trim().min(2).max(60),
      postalCode: z.string().trim().min(4).max(12),
    })
    .optional(),
  note: z.string().trim().max(300).optional(),
});

adminRouter.post('/orders', async (req: AuthenticatedRequest, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid order details', issues: parsed.error.flatten() });
    return;
  }

  try {
    const created = await store.transaction((db) => {
      const customer = db.users.find(
        (u) => u.id === parsed.data.customerId && u.role === 'customer'
      );
      if (!customer) throw new Error('CUSTOMER_NOT_FOUND');

      const now = new Date().toISOString();
      const orderId = `ord_${crypto.randomUUID().slice(0, 8)}`;
      const seq = 22665552 + db.orders.length;
      const orderNumber = `#SV-${seq}`;
      const razorpayOrderId = `order_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

      let subtotalPaise = 0;
      let gstPaise = 0;

      const createdItems = parsed.data.items.map((line) => {
        const variant = db.variants.find((v) => v.id === line.variantId);
        if (!variant) throw new Error('VARIANT_NOT_FOUND');
        const product = db.products.find((p) => p.id === variant.productId && !p.isArchived);
        if (!product) throw new Error('PRODUCT_NOT_FOUND');

        const lineTotal = variant.sellingPricePaise * line.quantity;
        const lineGst = Math.round((lineTotal * product.gstRatePct) / (100 + product.gstRatePct));
        subtotalPaise += lineTotal;
        gstPaise += lineGst;

        applyVariantStockChange(db, {
          variant,
          productTitle: product.title,
          delta: -line.quantity,
          movementType: 'order',
          referenceNumber: orderNumber,
          notes: `Stock deducted for order ${orderNumber}.`,
          updatedBy: req.user?.name || 'Admin',
          now,
          strict: true,
        });

        const orderItem = {
          id: `oi_${crypto.randomUUID().slice(0, 8)}`,
          orderId,
          productId: product.id,
          variantId: variant.id,
          productTitle: product.title,
          variantLabel: `${variant.size} · ${variant.color}`,
          sku: variant.sku,
          supplierSku: variant.supplierSku,
          supplierId: variant.supplierId,
          supplierName: variant.supplierName,
          imageUrl: variant.imageUrl,
          quantity: line.quantity,
          mrpPaise: variant.mrpPaise,
          sellingPricePaise: variant.sellingPricePaise,
          supplierCostPaise: variant.supplierCostPaise,
          gstRatePct: product.gstRatePct,
        };
        db.orderItems.push(orderItem);
        return orderItem;
      });

      const shippingAddress = parsed.data.shippingAddress
        ? { ...parsed.data.shippingAddress, country: 'India' }
        : {
            recipientName: customer.name,
            phone: customer.phone || '+91 98000 00000',
            line1: '14 MG Road, Central Business District',
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560001',
            country: 'India',
          };

      const orderRecord = {
        id: orderId,
        orderNumber,
        customerId: customer.id,
        customerName: customer.name,
        customerEmail: customer.email,
        customerAvatarUrl: customer.avatarUrl,
        shippingAddress,
        paymentGateway: 'Razorpay' as const,
        // Admin-created orders start as pending until Razorpay payment is verified/reconciled
        paymentStatus: 'pending' as const,
        razorpayOrderId,
        fulfillmentStatus: 'unfulfilled' as const,
        subtotalPaise,
        gstPaise,
        shippingPaise: 0,
        totalPaise: subtotalPaise,
        timeline: [
          {
            id: `tl_${crypto.randomUUID().slice(0, 8)}`,
            status: 'unfulfilled' as const,
            note:
              parsed.data.note ||
              'Draft order created by Admin. Awaiting Razorpay payment verification.',
            actorName: req.user?.name || 'Admin',
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      db.orders.unshift(orderRecord);
      markCartRecoveredForOrder(db, {
        customerId: customer.id,
        orderId: orderRecord.id,
        orderNumber: orderRecord.orderNumber,
        totalPaise: orderRecord.totalPaise,
        paymentStatus: orderRecord.paymentStatus,
        fulfillmentStatus: orderRecord.fulfillmentStatus,
        now,
      });
      return { ...orderRecord, items: createdItems };
    });

    res.status(201).json({ order: created });
  } catch (err) {
    if (err instanceof Error && err.message === 'CUSTOMER_NOT_FOUND') {
      res.status(404).json({ error: 'Selected customer not found.' });
      return;
    }
    if (
      err instanceof Error &&
      (err.message === 'VARIANT_NOT_FOUND' || err.message === 'PRODUCT_NOT_FOUND')
    ) {
      res.status(404).json({ error: 'Selected product variant not found.' });
      return;
    }
    if (err instanceof Error && err.message.startsWith('INSUFFICIENT_STOCK:')) {
      const sku = err.message.split(':')[1] || 'SKU';
      res.status(400).json({ error: `Insufficient stock available for ${sku}.` });
      return;
    }
    res.status(500).json({ error: 'Failed to create order.' });
  }
});

adminRouter.get('/orders/:id', async (req, res) => {
  const db = await store.read();
  const order = db.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found' });
    return;
  }
  const items = db.orderItems.filter((i) => i.orderId === order.id);
  res.json({ order: { ...order, items } });
});

const updateFulfillmentSchema = z.object({
  fulfillmentStatus: z.enum([
    'unfulfilled',
    'sent_to_supplier',
    'shipped',
    'delivered',
    'rto_returned',
  ]),
  supplierId: z.string().trim().optional(),
  supplierOrderId: z.string().trim().max(80).optional(),
  courierName: z.string().trim().max(80).optional(),
  trackingNumber: z.string().trim().max(80).optional(),
  trackingUrl: z.string().trim().max(400).optional(),
  note: z.string().trim().max(300).optional(),
  sendTrackingEmail: z.boolean().optional(),
});

adminRouter.patch('/orders/:id/fulfillment', async (req: AuthenticatedRequest, res) => {
  const parsed = updateFulfillmentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid fulfillment update payload', issues: parsed.error.flatten() });
    return;
  }

  let validatedTrackingUrl: string | undefined;
  if (parsed.data.trackingUrl) {
    const safeUrl = sanitizeExternalUrl(parsed.data.trackingUrl);
    if (!safeUrl || safeUrl.startsWith('/')) {
      res.status(400).json({ error: 'Tracking URL must be a valid https:// or http:// URL.' });
      return;
    }
    validatedTrackingUrl = safeUrl;
  }

  try {
    const updatedOrder = await store.transaction((db) => {
      const order = db.orders.find((o) => o.id === req.params.id);
      if (!order) throw new Error('NOT_FOUND');

      const targetStatus = parsed.data.fulfillmentStatus;
      const requiresPaid =
        targetStatus === 'sent_to_supplier' ||
        targetStatus === 'shipped' ||
        targetStatus === 'delivered';

      if (requiresPaid && order.paymentStatus !== 'paid') {
        throw new Error('UNPAID_ORDER_GATING');
      }

      if (parsed.data.supplierId) {
        const sup = db.suppliers.find((s) => s.id === parsed.data.supplierId);
        if (sup) {
          order.supplierId = sup.id;
          order.supplierName = sup.name;
        }
      }
      if (parsed.data.supplierOrderId !== undefined) {
        order.supplierOrderId = parsed.data.supplierOrderId;
      }
      if (parsed.data.courierName !== undefined) {
        order.courierName = parsed.data.courierName;
      }
      if (parsed.data.trackingNumber !== undefined) {
        order.trackingNumber = parsed.data.trackingNumber;
      }
      if (validatedTrackingUrl !== undefined) {
        order.trackingUrl = validatedTrackingUrl;
      }

      const prevStatus = order.fulfillmentStatus;
      const now = new Date().toISOString();
      order.fulfillmentStatus = targetStatus;
      order.updatedAt = now;

      const items = db.orderItems.filter((i) => i.orderId === order.id);
      if (targetStatus === 'rto_returned' && prevStatus !== 'rto_returned') {
        for (const item of items) {
          const variant = db.variants.find((v) => v.id === item.variantId);
          if (variant) {
            applyVariantStockChange(db, {
              variant,
              productTitle: item.productTitle,
              delta: item.quantity,
              movementType: 'adjustment',
              referenceNumber: order.orderNumber,
              notes: `Stock restored from RTO/cancelled order ${order.orderNumber}.`,
              updatedBy: req.user?.name || 'Admin',
              now,
            });
          }
        }
      }

      if (parsed.data.sendTrackingEmail && (order.trackingUrl || order.trackingNumber)) {
        order.trackingEmailSentAt = now;
      }

      order.timeline.push({
        id: `tl_${crypto.randomUUID().slice(0, 8)}`,
        status: targetStatus,
        note:
          parsed.data.note ||
          `Fulfillment status updated to ${targetStatus.replace(/_/g, ' ')}${
            order.courierName ? ` via ${order.courierName}` : ''
          }.`,
        actorName: req.user?.name || 'Admin',
        createdAt: now,
      });

      return { ...order, items };
    });

    res.json({ order: updatedOrder });
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (err instanceof Error && err.message === 'UNPAID_ORDER_GATING') {
      res.status(400).json({
        error:
          'Only verified paid orders can be forwarded to suppliers or marked shipped/delivered.',
      });
      return;
    }
    res.status(500).json({ error: 'Failed to update fulfillment.' });
  }
});

const reconcilePaymentSchema = z.object({
  razorpayPaymentId: z.string().trim().regex(/^pay_[A-Za-z0-9_]{6,}$/, 'Valid Razorpay payment ID (pay_...) required'),
  eventId: z.string().trim().min(6).max(100),
});

adminRouter.post('/orders/:id/reconcile', async (req: AuthenticatedRequest, res) => {
  const parsed = reconcilePaymentSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid Razorpay payment reconciliation ID is required.' });
    return;
  }

  try {
    const result = await store.transaction((db) => {
      const order = db.orders.find((o) => o.id === req.params.id);
      if (!order) throw new Error('NOT_FOUND');

      if (db.processedWebhooks.some((w) => w.eventId === parsed.data.eventId)) {
        throw new Error('DUPLICATE_EVENT');
      }

      const now = new Date().toISOString();
      order.paymentStatus = 'paid';
      order.razorpayPaymentId = parsed.data.razorpayPaymentId;
      order.updatedAt = now;
      order.timeline.push({
        id: `tl_${crypto.randomUUID().slice(0, 8)}`,
        status: order.fulfillmentStatus,
        note: `Payment reconciled with Razorpay ID ${parsed.data.razorpayPaymentId}.`,
        actorName: req.user?.name || 'Admin',
        createdAt: now,
      });

      db.processedWebhooks.push({
        id: `wh_${crypto.randomUUID().slice(0, 8)}`,
        eventId: parsed.data.eventId,
        eventType: 'payment.reconciled',
        razorpayOrderId: order.razorpayOrderId,
        processedAt: now,
      });

      const items = db.orderItems.filter((i) => i.orderId === order.id);
      return { ...order, items };
    });

    res.json({ order: result });
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (err instanceof Error && err.message === 'DUPLICATE_EVENT') {
      res.status(409).json({ error: 'This reconciliation event ID was already processed.' });
      return;
    }
    res.status(500).json({ error: 'Failed to reconcile payment.' });
  }
});

// ======================== PRODUCTS & UPLOADS ========================

adminRouter.get('/products', async (req, res) => {
  const db = await store.read();
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const availability = typeof req.query.availability === 'string' ? req.query.availability : 'all';
  const includeArchived = req.query.includeArchived === 'true' || statusFilter === 'archived';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const categoryMap = new Map(db.categories.map((c) => [c.id, c.name]));

  const nonArchived = db.products.filter((p) => !p.isArchived);
  const categoryCounts: Record<string, number> = {};
  for (const p of nonArchived) {
    categoryCounts[p.categoryId] = (categoryCounts[p.categoryId] ?? 0) + 1;
  }

  const nonArchivedIds = new Set(nonArchived.map((p) => p.id));
  const summary = {
    total: nonArchived.length,
    active: nonArchived.filter((p) => p.isActive).length,
    inactive: nonArchived.filter((p) => !p.isActive).length,
    outOfStockSkus: db.variants.filter(
      (v) => nonArchivedIds.has(v.productId) && !v.isAvailable
    ).length,
    categoryCounts,
  };

  let products: ProductWithVariants[] = db.products
    .filter((p) => (includeArchived ? true : !p.isArchived))
    .map((p) => ({
      ...p,
      categoryName: categoryMap.get(p.categoryId) || 'Uncategorized',
      variants: db.variants.filter((v) => v.productId === p.id),
    }));

  if (categoryId !== 'all') {
    products = products.filter((p) => p.categoryId === categoryId);
  }
  if (statusFilter === 'active') {
    products = products.filter((p) => p.isActive && !p.isArchived);
  } else if (statusFilter === 'inactive') {
    products = products.filter((p) => !p.isActive && !p.isArchived);
  } else if (statusFilter === 'archived') {
    products = products.filter((p) => p.isArchived);
  }
  if (availability === 'available') {
    products = products.filter((p) => p.variants.some((v) => v.isAvailable));
  } else if (availability === 'out_of_stock') {
    products = products.filter((p) => p.variants.some((v) => !v.isAvailable));
  }
  if (search) {
    products = products.filter(
      (p) =>
        p.title.toLowerCase().includes(search) ||
        p.slug.toLowerCase().includes(search) ||
        p.variants.some(
          (v) =>
            v.sku.toLowerCase().includes(search) ||
            v.supplierSku.toLowerCase().includes(search) ||
            v.supplierName.toLowerCase().includes(search)
        )
    );
  }

  products.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ products, summary });
});

const variantInputSchema = z.object({
  id: z.string().optional(),
  sku: z.string().trim().min(2).max(60),
  supplierSku: z.string().trim().min(2).max(60),
  supplierId: z.string().trim().min(1),
  size: z.string().trim().min(1).max(40),
  color: z.string().trim().min(1).max(40),
  mrpPaise: z.number().int().positive(),
  sellingPricePaise: z.number().int().positive(),
  supplierCostPaise: z.number().int().nonnegative(),
  isAvailable: z.boolean(),
  imageUrl: z.string().trim().min(1).max(400),
});

const productInputSchema = z.object({
  title: z.string().trim().min(2).max(160),
  slug: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().min(4).max(2000),
  categoryId: z.string().trim().min(1),
  gstRatePct: z.number().min(0).max(28),
  isActive: z.boolean(),
  images: z.array(z.string().trim()).min(1).max(8),
  variants: z.array(variantInputSchema).min(1).max(25),
});

adminRouter.post('/products', async (req, res) => {
  const parsed = productInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid product payload', issues: parsed.error.flatten() });
    return;
  }

  const sanitizedImages = parsed.data.images
    .map((img) => sanitizeExternalUrl(img))
    .filter((v): v is string => Boolean(v));
  if (sanitizedImages.length === 0) {
    res.status(400).json({ error: 'At least one valid image URL is required.' });
    return;
  }

  try {
    const created = await store.transaction((db) => {
      const cat = db.categories.find((c) => c.id === parsed.data.categoryId);
      if (!cat) throw new Error('CATEGORY_NOT_FOUND');

      const productId = `prod_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const baseSlug = slugify(parsed.data.slug || parsed.data.title) || productId;
      const slugExists = db.products.some((p) => p.slug === baseSlug);
      const finalSlug = slugExists ? `${baseSlug}-${productId.slice(-4)}` : baseSlug;

      const product = {
        id: productId,
        title: parsed.data.title,
        slug: finalSlug,
        description: parsed.data.description,
        categoryId: parsed.data.categoryId,
        gstRatePct: parsed.data.gstRatePct,
        isActive: parsed.data.isActive,
        isArchived: false,
        images: sanitizedImages,
        createdAt: now,
        updatedAt: now,
      };
      db.products.unshift(product);

      const createdVariants = parsed.data.variants.map((v) => {
        const sup = db.suppliers.find((s) => s.id === v.supplierId);
        const safeImg = sanitizeExternalUrl(v.imageUrl) || sanitizedImages[0];
        const variantRecord = {
          id: `var_${crypto.randomUUID().slice(0, 8)}`,
          productId,
          sku: v.sku,
          supplierSku: v.supplierSku,
          supplierId: v.supplierId,
          supplierName: sup?.name || 'Primary Supplier',
          size: v.size,
          color: v.color,
          mrpPaise: v.mrpPaise,
          sellingPricePaise: v.sellingPricePaise,
          supplierCostPaise: v.supplierCostPaise,
          isAvailable: v.isAvailable,
          imageUrl: safeImg,
          lastAvailabilityUpdate: now,
        };
        db.variants.push(variantRecord);
        return variantRecord;
      });

      return { ...product, categoryName: cat.name, variants: createdVariants };
    });

    res.status(201).json({ product: created });
  } catch (err) {
    if (err instanceof Error && err.message === 'CATEGORY_NOT_FOUND') {
      res.status(400).json({ error: 'Selected category does not exist.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create product.' });
  }
});

adminRouter.patch('/products/:id', async (req, res) => {
  const parsed = productInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid product payload', issues: parsed.error.flatten() });
    return;
  }

  const sanitizedImages = parsed.data.images
    .map((img) => sanitizeExternalUrl(img))
    .filter((v): v is string => Boolean(v));
  if (sanitizedImages.length === 0) {
    res.status(400).json({ error: 'At least one valid image URL is required.' });
    return;
  }

  try {
    const updated = await store.transaction((db) => {
      const product = db.products.find((p) => p.id === req.params.id);
      if (!product) throw new Error('NOT_FOUND');

      const cat = db.categories.find((c) => c.id === parsed.data.categoryId);
      if (!cat) throw new Error('CATEGORY_NOT_FOUND');

      const now = new Date().toISOString();
      product.title = parsed.data.title;
      product.slug = slugify(parsed.data.slug || parsed.data.title) || product.slug;
      product.description = parsed.data.description;
      product.categoryId = parsed.data.categoryId;
      product.gstRatePct = parsed.data.gstRatePct;
      product.isActive = parsed.data.isActive;
      product.images = sanitizedImages;
      product.updatedAt = now;

      // Replace variants for this product cleanly while preserving existing variant IDs when provided
      db.variants = db.variants.filter((v) => v.productId !== product.id);
      const updatedVariants = parsed.data.variants.map((v) => {
        const sup = db.suppliers.find((s) => s.id === v.supplierId);
        const safeImg = sanitizeExternalUrl(v.imageUrl) || sanitizedImages[0];
        const variantRecord = {
          id: v.id || `var_${crypto.randomUUID().slice(0, 8)}`,
          productId: product.id,
          sku: v.sku,
          supplierSku: v.supplierSku,
          supplierId: v.supplierId,
          supplierName: sup?.name || 'Primary Supplier',
          size: v.size,
          color: v.color,
          mrpPaise: v.mrpPaise,
          sellingPricePaise: v.sellingPricePaise,
          supplierCostPaise: v.supplierCostPaise,
          isAvailable: v.isAvailable,
          imageUrl: safeImg,
          lastAvailabilityUpdate: now,
        };
        db.variants.push(variantRecord);
        return variantRecord;
      });

      return { ...product, categoryName: cat.name, variants: updatedVariants };
    });

    res.json({ product: updated });
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Product not found' });
      return;
    }
    if (err instanceof Error && err.message === 'CATEGORY_NOT_FOUND') {
      res.status(400).json({ error: 'Selected category does not exist.' });
      return;
    }
    res.status(500).json({ error: 'Failed to update product.' });
  }
});

adminRouter.patch('/products/:id/status', async (req, res) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'isActive boolean is required.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) return null;
    product.isActive = parsed.data.isActive;
    product.updatedAt = new Date().toISOString();
    return product;
  });

  if (!updated) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json({ product: updated });
});

adminRouter.post('/products/:id/duplicate', async (req, res) => {
  const duplicated = await store.transaction((db) => {
    const source = db.products.find((p) => p.id === req.params.id);
    if (!source) return null;

    const now = new Date().toISOString();
    const newId = `prod_${crypto.randomUUID().slice(0, 8)}`;
    const copyProduct = {
      ...source,
      id: newId,
      title: `${source.title} (Copy)`,
      slug: `${source.slug}-copy-${newId.slice(-4)}`,
      isActive: false,
      isArchived: false,
      createdAt: now,
      updatedAt: now,
    };
    db.products.unshift(copyProduct);

    const sourceVariants = db.variants.filter((v) => v.productId === source.id);
    const copiedVariants = sourceVariants.map((v, idx) => {
      const nv = {
        ...v,
        id: `var_${crypto.randomUUID().slice(0, 8)}`,
        productId: newId,
        sku: `${v.sku}-CPY${idx + 1}`,
        lastAvailabilityUpdate: now,
      };
      db.variants.push(nv);
      return nv;
    });

    const cat = db.categories.find((c) => c.id === copyProduct.categoryId);
    return { ...copyProduct, categoryName: cat?.name || 'Uncategorized', variants: copiedVariants };
  });

  if (!duplicated) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.status(201).json({ product: duplicated });
});

adminRouter.delete('/products/:id', async (req, res) => {
  const archived = await store.transaction((db) => {
    const product = db.products.find((p) => p.id === req.params.id);
    if (!product) return null;
    product.isArchived = !product.isArchived;
    product.isActive = !product.isArchived;
    product.updatedAt = new Date().toISOString();
    return product;
  });

  if (!archived) {
    res.status(404).json({ error: 'Product not found' });
    return;
  }
  res.json({ product: archived });
});

const presignSchema = z.object({
  filename: z.string().trim().min(1).max(120),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});

adminRouter.post('/uploads/presign', (req, res) => {
  const parsed = presignSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Only JPEG, PNG, and WebP images are permitted.' });
    return;
  }

  const ext =
    parsed.data.contentType === 'image/png'
      ? 'png'
      : parsed.data.contentType === 'image/webp'
        ? 'webp'
        : 'jpg';
  const objectKey = `products/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const hasExternalBucket = Boolean(
    process.env.STORAGE_BUCKET &&
      process.env.STORAGE_ACCESS_KEY_ID &&
      process.env.STORAGE_SECRET_ACCESS_KEY
  );

  // Never expose storage credentials to client; route through verified local upload endpoint when R2/S3 keys are unset
  res.json({
    mode: hasExternalBucket ? 'r2_s3' : 'local_signed',
    objectKey,
    uploadUrl: `/api/admin/uploads/local?key=${encodeURIComponent(objectKey)}`,
    publicUrl: `/uploads/${objectKey}`,
  });
});

const localUploadSchema = z.object({
  key: z.string().trim().min(4).max(160),
  dataBase64: z.string().min(10).max(8_000_000),
});

adminRouter.post('/uploads/local', async (req, res) => {
  const parsed = localUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid image payload.' });
    return;
  }

  const cleanName = path.basename(parsed.data.key).replace(/[^a-zA-Z0-9._-]/g, '');
  if (!/\.(jpg|jpeg|png|webp)$/i.test(cleanName)) {
    res.status(400).json({ error: 'Invalid image extension.' });
    return;
  }

  const baseDir = path.resolve(process.cwd(), 'public', 'uploads', 'products');
  await fs.mkdir(baseDir, { recursive: true });
  const targetPath = path.resolve(baseDir, cleanName);
  if (!targetPath.startsWith(baseDir + path.sep)) {
    res.status(400).json({ error: 'Invalid upload destination.' });
    return;
  }

  const rawBase64 = parsed.data.dataBase64.replace(/^data:image\/[a-z]+;base64,/i, '');
  const buffer = Buffer.from(rawBase64, 'base64');
  if (buffer.byteLength > 5 * 1024 * 1024) {
    res.status(400).json({ error: 'Image must be 5MB or smaller.' });
    return;
  }

  await fs.writeFile(targetPath, buffer);
  res.status(201).json({ url: `/uploads/products/${cleanName}` });
});

// ======================== CATEGORIES ========================

adminRouter.get('/categories', async (req, res) => {
  const db = await store.read();
  const typeFilter = typeof req.query.type === 'string' ? req.query.type : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const counts = new Map<string, number>();
  const firstImageByCat = new Map<string, string>();
  for (const p of db.products) {
    if (!p.isArchived) {
      counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
      if (!firstImageByCat.has(p.categoryId) && p.images[0]) {
        firstImageByCat.set(p.categoryId, p.images[0]);
      }
    }
  }

  const subCounts = new Map<string, number>();
  const byId = new Map(db.categories.map((c) => [c.id, c]));
  for (const c of db.categories) {
    if (c.parentId) {
      subCounts.set(c.parentId, (subCounts.get(c.parentId) ?? 0) + 1);
    }
  }

  const allEnriched = db.categories
    .map((c, idx) => {
      const parent = c.parentId ? byId.get(c.parentId) : undefined;
      return {
        ...c,
        sortOrder: c.sortOrder ?? idx + 1,
        productCount: counts.get(c.id) ?? 0,
        subcategoryCount: subCounts.get(c.id) ?? 0,
        parentName: parent?.name ?? null,
        parentSlug: parent?.slug ?? null,
        imageUrl: c.imageUrl || firstImageByCat.get(c.id) || '',
      };
    })
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));

  const summary = {
    total: allEnriched.length,
    parents: allEnriched.filter((c) => !c.parentId).length,
    subcategories: allEnriched.filter((c) => Boolean(c.parentId)).length,
    active: allEnriched.filter((c) => c.isActive).length,
    inactive: allEnriched.filter((c) => !c.isActive).length,
    assignedProducts: db.products.filter((p) => !p.isArchived).length,
  };

  let categories = allEnriched;
  if (typeFilter === 'parent') {
    categories = categories.filter((c) => !c.parentId);
  } else if (typeFilter === 'subcategory') {
    categories = categories.filter((c) => Boolean(c.parentId));
  }
  if (statusFilter === 'active') {
    categories = categories.filter((c) => c.isActive);
  } else if (statusFilter === 'inactive') {
    categories = categories.filter((c) => !c.isActive);
  }
  if (search) {
    categories = categories.filter(
      (c) =>
        c.name.toLowerCase().includes(search) ||
        c.slug.toLowerCase().includes(search) ||
        (c.parentName && c.parentName.toLowerCase().includes(search))
    );
  }

  res.json({ categories, summary });
});

const categoryInputSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(300).optional(),
  imageUrl: z.string().trim().max(400).optional(),
  parentId: z.string().trim().nullable().optional(),
  isActive: z.boolean(),
});

adminRouter.patch('/categories/reorder', async (req, res) => {
  const parsed = z.object({ orderedIds: z.array(z.string().min(1)).min(1) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'orderedIds array is required.' });
    return;
  }

  const orderMap = new Map(parsed.data.orderedIds.map((id, idx) => [id, idx + 1]));
  const updated = await store.transaction((db) => {
    const now = new Date().toISOString();
    for (const cat of db.categories) {
      const nextOrder = orderMap.get(cat.id);
      if (nextOrder !== undefined) {
        cat.sortOrder = nextOrder;
        cat.updatedAt = now;
      }
    }
    return db.categories;
  });
  res.json({ categories: updated });
});

adminRouter.post('/categories', async (req, res) => {
  const parsed = categoryInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid category payload' });
    return;
  }

  const safeImg = parsed.data.imageUrl ? sanitizeExternalUrl(parsed.data.imageUrl) || '' : '';

  const created = await store.transaction((db) => {
    const now = new Date().toISOString();
    const id = `cat_${crypto.randomUUID().slice(0, 8)}`;
    const baseSlug = slugify(parsed.data.slug || parsed.data.name) || id;
    const category = {
      id,
      name: parsed.data.name,
      slug: db.categories.some((c) => c.slug === baseSlug) ? `${baseSlug}-${id.slice(-4)}` : baseSlug,
      description: parsed.data.description || '',
      imageUrl: safeImg || undefined,
      sortOrder: db.categories.length + 1,
      parentId: parsed.data.parentId ?? null,
      isActive: parsed.data.isActive,
      createdAt: now,
      updatedAt: now,
    };
    db.categories.push(category);
    return category;
  });

  res.status(201).json({ category: created });
});

adminRouter.patch('/categories/:id/status', async (req, res) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'isActive boolean is required.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const cat = db.categories.find((c) => c.id === req.params.id);
    if (!cat) return null;
    cat.isActive = parsed.data.isActive;
    cat.updatedAt = new Date().toISOString();
    return cat;
  });
  if (!updated) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }
  res.json({ category: updated });
});

adminRouter.patch('/categories/:id', async (req, res) => {
  const parsed = categoryInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid category payload' });
    return;
  }

  const safeImg = parsed.data.imageUrl ? sanitizeExternalUrl(parsed.data.imageUrl) || undefined : undefined;

  const updated = await store.transaction((db) => {
    const cat = db.categories.find((c) => c.id === req.params.id);
    if (!cat) return null;
    cat.name = parsed.data.name;
    cat.slug = slugify(parsed.data.slug || parsed.data.name) || cat.slug;
    cat.description = parsed.data.description ?? cat.description;
    if (safeImg !== undefined) cat.imageUrl = safeImg;
    cat.parentId = parsed.data.parentId === cat.id ? null : parsed.data.parentId ?? null;
    cat.isActive = parsed.data.isActive;
    cat.updatedAt = new Date().toISOString();
    return cat;
  });

  if (!updated) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }
  res.json({ category: updated });
});

adminRouter.delete('/categories/:id', async (req, res) => {
  const updated = await store.transaction((db) => {
    const cat = db.categories.find((c) => c.id === req.params.id);
    if (!cat) return null;
    cat.isActive = !cat.isActive;
    cat.updatedAt = new Date().toISOString();
    return cat;
  });
  if (!updated) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }
  res.json({ category: updated });
});

// ======================== INVENTORY / AVAILABILITY ========================

adminRouter.get('/inventory', async (req, res) => {
  const db = await store.read();
  const availability = typeof req.query.availability === 'string' ? req.query.availability : 'all';
  const stockStatusFilter =
    typeof req.query.stockStatus === 'string' ? req.query.stockStatus : 'all';
  const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : 'all';
  const supplierId = typeof req.query.supplierId === 'string' ? req.query.supplierId : 'all';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const productMap = new Map(db.products.map((p) => [p.id, p]));
  const categoryMap = new Map(db.categories.map((c) => [c.id, c]));
  const supplierMap = new Map(db.suppliers.map((s) => [s.id, s]));

  const baseRows = db.variants
    .map((v) => {
      const product = productMap.get(v.productId);
      if (!product || product.isArchived) return null;
      const cat = categoryMap.get(product.categoryId);
      const sup = supplierMap.get(v.supplierId);
      const stockQuantity = getVariantStockQty(v);
      const minStockThreshold = getVariantMinThreshold(v);
      const stockStatus = getStockStatus(stockQuantity, minStockThreshold);
      return {
        ...v,
        stockQuantity,
        minStockThreshold,
        lastStockQuantity: v.lastStockQuantity ?? (stockQuantity > 0 ? stockQuantity : 5),
        outOfStockSince: v.outOfStockSince ?? (stockQuantity === 0 ? v.lastAvailabilityUpdate : null),
        stockStatus,
        productTitle: product.title,
        productSlug: product.slug,
        productIsActive: product.isActive,
        categoryId: product.categoryId,
        categoryName: cat?.name || 'Uncategorized',
        leadTimeDays: sup?.leadTimeDays ?? 2,
      };
    })
    .filter((r): r is NonNullable<typeof r> => Boolean(r));

  const uniqueProductIds = new Set(baseRows.map((r) => r.productId));
  const summary = {
    total: baseRows.length,
    totalProducts: uniqueProductIds.size,
    available: baseRows.filter((r) => r.isAvailable).length,
    inStock: baseRows.filter((r) => r.stockStatus === 'in_stock').length,
    lowStock: baseRows.filter((r) => r.stockStatus === 'low_stock').length,
    outOfStock: baseRows.filter((r) => r.stockStatus === 'out_of_stock').length,
    longLead: baseRows.filter((r) => r.isAvailable && r.leadTimeDays >= 2).length,
    totalStockUnits: baseRows.reduce((sum, r) => sum + r.stockQuantity, 0),
  };

  let rows = baseRows;
  if (stockStatusFilter !== 'all') {
    rows = rows.filter((r) => r.stockStatus === stockStatusFilter);
  } else if (availability === 'available') {
    rows = rows.filter((r) => r.isAvailable);
  } else if (availability === 'out_of_stock') {
    rows = rows.filter((r) => r.stockStatus === 'out_of_stock');
  } else if (availability === 'low_stock') {
    rows = rows.filter((r) => r.stockStatus === 'low_stock');
  } else if (availability === 'long_lead') {
    rows = rows.filter((r) => r.isAvailable && r.leadTimeDays >= 2);
  }
  if (categoryId !== 'all') {
    rows = rows.filter((r) => r.categoryId === categoryId);
  }
  if (supplierId !== 'all') {
    rows = rows.filter((r) => r.supplierId === supplierId);
  }
  if (dateFrom) {
    const fromMs = Date.parse(dateFrom);
    if (Number.isFinite(fromMs)) {
      rows = rows.filter((r) => Date.parse(r.lastAvailabilityUpdate) >= fromMs);
    }
  }
  if (dateTo) {
    const toMs = Date.parse(`${dateTo}T23:59:59.999Z`);
    if (Number.isFinite(toMs)) {
      rows = rows.filter((r) => Date.parse(r.lastAvailabilityUpdate) <= toMs);
    }
  }
  if (search) {
    rows = rows.filter(
      (r) =>
        r.productTitle.toLowerCase().includes(search) ||
        r.sku.toLowerCase().includes(search) ||
        r.supplierSku.toLowerCase().includes(search) ||
        r.supplierName.toLowerCase().includes(search)
    );
  }

  rows.sort((a, b) => b.lastAvailabilityUpdate.localeCompare(a.lastAvailabilityUpdate));
  res.json({ items: rows, summary });
});

adminRouter.get('/inventory/history', async (req, res) => {
  const db = await store.read();
  const movementType =
    typeof req.query.movementType === 'string' ? req.query.movementType : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';

  let movements = [...(db.stockMovements ?? [])];
  if (movementType !== 'all') {
    movements = movements.filter((m) => m.movementType === movementType);
  }
  if (dateFrom) {
    const fromMs = Date.parse(dateFrom);
    if (Number.isFinite(fromMs)) {
      movements = movements.filter((m) => Date.parse(m.createdAt) >= fromMs);
    }
  }
  if (dateTo) {
    const toMs = Date.parse(`${dateTo}T23:59:59.999Z`);
    if (Number.isFinite(toMs)) {
      movements = movements.filter((m) => Date.parse(m.createdAt) <= toMs);
    }
  }
  if (search) {
    movements = movements.filter(
      (m) =>
        m.productTitle.toLowerCase().includes(search) ||
        m.sku.toLowerCase().includes(search) ||
        (m.referenceNumber && m.referenceNumber.toLowerCase().includes(search)) ||
        m.updatedBy.toLowerCase().includes(search)
    );
  }

  movements.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ movements });
});

adminRouter.patch('/inventory/bulk', async (req, res) => {
  const parsed = z
    .object({
      variantIds: z.array(z.string().min(1)).min(1),
      isAvailable: z.boolean(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'variantIds and isAvailable are required.' });
    return;
  }

  const targetIds = new Set(parsed.data.variantIds);
  const updatedCount = await store.transaction((db) => {
    const now = new Date().toISOString();
    let count = 0;
    for (const v of db.variants) {
      if (targetIds.has(v.id)) {
        const product = db.products.find((p) => p.id === v.productId);
        const productTitle = product?.title || v.sku;
        const prevQty = getVariantStockQty(v);
        if (!parsed.data.isAvailable && prevQty > 0) {
          applyVariantStockChange(db, {
            variant: v,
            productTitle,
            delta: -prevQty,
            movementType: 'stock_deducted',
            notes: 'Bulk marked Out of Stock by Admin.',
            updatedBy: 'Admin',
            now,
          });
        } else if (parsed.data.isAvailable && prevQty === 0) {
          const restoreQty =
            v.lastStockQuantity && v.lastStockQuantity > 0 ? v.lastStockQuantity : 10;
          applyVariantStockChange(db, {
            variant: v,
            productTitle,
            delta: restoreQty,
            movementType: 'stock_added',
            notes: 'Bulk marked Available by Admin.',
            updatedBy: 'Admin',
            now,
          });
        } else {
          v.isAvailable = parsed.data.isAvailable;
          v.lastAvailabilityUpdate = now;
        }
        count += 1;
      }
    }
    return count;
  });

  res.json({ updatedCount, isAvailable: parsed.data.isAvailable });
});

const inventoryPatchSchema = z.object({
  isAvailable: z.boolean().optional(),
  stockQuantity: z.number().int().nonnegative().optional(),
  minStockThreshold: z.number().int().nonnegative().optional(),
  sellingPricePaise: z.number().int().positive().optional(),
  supplierCostPaise: z.number().int().nonnegative().optional(),
  supplierSku: z.string().trim().min(2).max(60).optional(),
  supplierId: z.string().trim().min(1).optional(),
  notes: z.string().trim().max(300).optional(),
});

adminRouter.post('/inventory/:variantId/restock', async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      quantityToAdd: z.number().int().positive().max(100_000),
      supplierId: z.string().trim().min(1).optional(),
      referenceNumber: z.string().trim().max(100).optional(),
      restockDate: z.string().trim().optional(),
      notes: z.string().trim().max(300).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Quantity to add must be a positive integer.' });
    return;
  }

  const result = await store.transaction((db) => {
    const variant = db.variants.find((v) => v.id === req.params.variantId);
    if (!variant) return null;
    const product = db.products.find((p) => p.id === variant.productId);
    const productTitle = product?.title || variant.sku;

    if (parsed.data.supplierId) {
      const sup = db.suppliers.find((s) => s.id === parsed.data.supplierId);
      if (sup) {
        variant.supplierId = sup.id;
        variant.supplierName = sup.name;
      }
    }

    const movement = applyVariantStockChange(db, {
      variant,
      productTitle,
      delta: parsed.data.quantityToAdd,
      movementType: 'stock_added',
      referenceNumber: parsed.data.referenceNumber,
      notes: parsed.data.notes || 'Supplier restock recorded.',
      updatedBy: req.user?.name || 'Admin',
      now: parsed.data.restockDate
        ? new Date(parsed.data.restockDate).toISOString()
        : new Date().toISOString(),
    });

    const threshold = getVariantMinThreshold(variant);
    const qty = getVariantStockQty(variant);
    return {
      variant: {
        ...variant,
        stockQuantity: qty,
        minStockThreshold: threshold,
        stockStatus: getStockStatus(qty, threshold),
      },
      movement,
    };
  });

  if (!result) {
    res.status(404).json({ error: 'Variant not found' });
    return;
  }
  res.json(result);
});

adminRouter.patch('/inventory/:variantId', async (req: AuthenticatedRequest, res) => {
  const parsed = inventoryPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid inventory update fields' });
    return;
  }

  const updated = await store.transaction((db) => {
    const variant = db.variants.find((v) => v.id === req.params.variantId);
    if (!variant) return null;
    const product = db.products.find((p) => p.id === variant.productId);
    const productTitle = product?.title || variant.sku;
    const now = new Date().toISOString();

    if (parsed.data.minStockThreshold !== undefined) {
      variant.minStockThreshold = parsed.data.minStockThreshold;
    }

    if (parsed.data.stockQuantity !== undefined) {
      const prevQty = getVariantStockQty(variant);
      const delta = parsed.data.stockQuantity - prevQty;
      if (delta !== 0) {
        applyVariantStockChange(db, {
          variant,
          productTitle,
          delta,
          movementType: 'adjustment',
          notes: parsed.data.notes || 'Manual stock adjustment by Admin.',
          updatedBy: req.user?.name || 'Admin',
          now,
        });
      }
    } else if (parsed.data.isAvailable !== undefined) {
      const prevQty = getVariantStockQty(variant);
      if (!parsed.data.isAvailable && prevQty > 0) {
        applyVariantStockChange(db, {
          variant,
          productTitle,
          delta: -prevQty,
          movementType: 'stock_deducted',
          notes: 'Marked Out of Stock by Admin.',
          updatedBy: req.user?.name || 'Admin',
          now,
        });
      } else if (parsed.data.isAvailable && prevQty === 0) {
        const restoreQty = variant.lastStockQuantity && variant.lastStockQuantity > 0 ? variant.lastStockQuantity : 10;
        applyVariantStockChange(db, {
          variant,
          productTitle,
          delta: restoreQty,
          movementType: 'stock_added',
          notes: 'Marked Available by Admin.',
          updatedBy: req.user?.name || 'Admin',
          now,
        });
      } else {
        variant.isAvailable = parsed.data.isAvailable;
      }
    }

    if (parsed.data.sellingPricePaise !== undefined) {
      variant.sellingPricePaise = parsed.data.sellingPricePaise;
    }
    if (parsed.data.supplierCostPaise !== undefined) {
      variant.supplierCostPaise = parsed.data.supplierCostPaise;
    }
    if (parsed.data.supplierSku !== undefined) {
      variant.supplierSku = parsed.data.supplierSku;
    }
    if (parsed.data.supplierId !== undefined) {
      const sup = db.suppliers.find((s) => s.id === parsed.data.supplierId);
      if (sup) {
        variant.supplierId = sup.id;
        variant.supplierName = sup.name;
      }
    }
    variant.lastAvailabilityUpdate = now;
    return variant;
  });

  if (!updated) {
    res.status(404).json({ error: 'Variant not found' });
    return;
  }
  res.json({ variant: updated });
});

// ======================== CUSTOMERS ========================

adminRouter.get('/customers', async (req, res) => {
  const db = await store.read();
  const segment = typeof req.query.segment === 'string' ? req.query.segment : 'all';
  const tierFilter = typeof req.query.tier === 'string' ? req.query.tier : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const joinedRange = typeof req.query.joinedRange === 'string' ? req.query.joinedRange : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

  const enriched = db.users
    .filter((u) => u.role === 'customer')
    .map((u) => {
      const custOrders = db.orders.filter((o) => o.customerId === u.id);
      const paidOrders = custOrders.filter((o) => o.paymentStatus === 'paid');
      const totalSpentPaise = paidOrders.reduce((acc, o) => acc + o.totalPaise, 0);
      const avgOrderPaise =
        paidOrders.length > 0 ? Math.round(totalSpentPaise / paidOrders.length) : 0;
      const lastOrder = custOrders
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];

      const effectiveStatus = u.status ?? 'active';
      const derivedTier =
        u.tier ??
        (totalSpentPaise >= 1000000 || paidOrders.length >= 2
          ? 'VIP'
          : Date.parse(u.createdAt) >= thirtyDaysAgo && paidOrders.length <= 1
            ? 'New'
            : 'Member');

      return {
        ...sanitizeUser(u),
        status: effectiveStatus,
        tier: derivedTier,
        totalOrders: custOrders.length,
        paidOrders: paidOrders.length,
        totalSpentPaise,
        avgOrderPaise,
        lastOrderDate: lastOrder?.createdAt || null,
        lastOrderNumber: lastOrder?.orderNumber || null,
      };
    })
    .sort((a, b) => b.totalSpentPaise - a.totalSpentPaise);

  const summary = {
    total: enriched.length,
    active: enriched.filter((c) => c.status === 'active').length,
    inactive: enriched.filter((c) => c.status === 'inactive').length,
    blocked: enriched.filter((c) => c.status === 'blocked').length,
    repeat: enriched.filter((c) => c.paidOrders >= 2).length,
    newCustomers: enriched.filter((c) => Date.parse(c.createdAt) >= thirtyDaysAgo).length,
  };

  let customers = enriched;
  if (segment === 'active') customers = customers.filter((c) => c.status === 'active');
  else if (segment === 'inactive') customers = customers.filter((c) => c.status === 'inactive');
  else if (segment === 'blocked') customers = customers.filter((c) => c.status === 'blocked');
  else if (segment === 'repeat') customers = customers.filter((c) => c.paidOrders >= 2);
  else if (segment === 'new')
    customers = customers.filter((c) => Date.parse(c.createdAt) >= thirtyDaysAgo);

  if (tierFilter !== 'all') {
    customers = customers.filter((c) => c.tier === tierFilter);
  }
  if (statusFilter !== 'all') {
    customers = customers.filter((c) => c.status === statusFilter);
  }
  if (joinedRange !== 'all') {
    const cutoff = Date.now() - parseRangeDays(joinedRange) * 24 * 60 * 60 * 1000;
    customers = customers.filter((c) => Date.parse(c.createdAt) >= cutoff);
  }
  if (search) {
    customers = customers.filter(
      (c) =>
        c.name.toLowerCase().includes(search) ||
        c.email.toLowerCase().includes(search) ||
        (c.phone || '').toLowerCase().includes(search)
    );
  }

  res.json({ customers, summary });
});

const customerUpsertSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(120),
  phone: z.string().trim().max(30).optional(),
  status: z.enum(['active', 'inactive', 'blocked']).optional(),
  tier: z.enum(['VIP', 'Member', 'New']).optional(),
});

adminRouter.post('/customers', async (req, res) => {
  const parsed = customerUpsertSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid name and email are required.' });
    return;
  }

  try {
    const created = await store.transaction((db) => {
      const emailNorm = parsed.data.email.toLowerCase();
      if (db.users.some((u) => u.email.toLowerCase() === emailNorm)) {
        throw new Error('EMAIL_EXISTS');
      }
      const now = new Date().toISOString();
      const user = {
        id: `usr_cust_${crypto.randomUUID().slice(0, 8)}`,
        name: parsed.data.name,
        email: emailNorm,
        phone: parsed.data.phone || undefined,
        role: 'customer' as const,
        status: parsed.data.status ?? ('active' as const),
        tier: parsed.data.tier ?? ('New' as const),
        passwordHash: '',
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(user);
      return sanitizeUser(user);
    });
    res.status(201).json({ customer: created });
  } catch (err) {
    if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
      res.status(409).json({ error: 'A customer with this email already exists.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create customer.' });
  }
});

adminRouter.patch('/customers/:id', async (req, res) => {
  const parsed = customerUpsertSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid customer update payload.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const user = db.users.find((u) => u.id === req.params.id && u.role === 'customer');
    if (!user) return null;
    if (parsed.data.name !== undefined) user.name = parsed.data.name;
    if (parsed.data.email !== undefined) user.email = parsed.data.email.toLowerCase();
    if (parsed.data.phone !== undefined) user.phone = parsed.data.phone;
    if (parsed.data.status !== undefined) user.status = parsed.data.status;
    if (parsed.data.tier !== undefined) user.tier = parsed.data.tier;
    user.updatedAt = new Date().toISOString();
    return sanitizeUser(user);
  });

  if (!updated) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  res.json({ customer: updated });
});

adminRouter.get('/customers/:id', async (req, res) => {
  const db = await store.read();
  const user = db.users.find((u) => u.id === req.params.id && u.role === 'customer');
  if (!user) {
    res.status(404).json({ error: 'Customer not found' });
    return;
  }
  const orders = db.orders
    .filter((o) => o.customerId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((o) => ({
      ...o,
      items: db.orderItems.filter((i) => i.orderId === o.id),
    }));

  res.json({
    customer: sanitizeUser(user),
    orders,
  });
});

// ======================== PROMOTIONS ========================

adminRouter.get('/promotions', async (req, res) => {
  const db = await store.read();
  const typeFilter = typeof req.query.type === 'string' ? req.query.type : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const all = db.promotions ?? [];
  const summary = {
    total: all.length,
    active: all.filter((p) => p.isActive).length,
    inactive: all.filter((p) => !p.isActive).length,
    totalRedemptions: all.reduce((acc, p) => acc + p.usedCount, 0),
    totalDiscountGivenPaise: all.reduce((acc, p) => acc + p.discountGivenPaise, 0),
    typeCounts: {
      coupon: all.filter((p) => p.type === 'coupon').length,
      discount: all.filter((p) => p.type === 'discount').length,
      flash_sale: all.filter((p) => p.type === 'flash_sale').length,
      bogo: all.filter((p) => p.type === 'bogo').length,
      free_shipping: all.filter((p) => p.type === 'free_shipping').length,
    },
  };

  let promotions = [...all];
  if (typeFilter !== 'all') {
    promotions = promotions.filter((p) => p.type === typeFilter);
  }
  if (statusFilter === 'active') {
    promotions = promotions.filter((p) => p.isActive);
  } else if (statusFilter === 'inactive') {
    promotions = promotions.filter((p) => !p.isActive);
  }
  if (search) {
    promotions = promotions.filter(
      (p) =>
        p.name.toLowerCase().includes(search) ||
        p.code.toLowerCase().includes(search) ||
        p.description.toLowerCase().includes(search)
    );
  }

  promotions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  res.json({ promotions, summary });
});

const promotionInputSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(40),
  type: z.enum(['coupon', 'discount', 'flash_sale', 'bogo', 'free_shipping']),
  description: z.string().trim().min(2).max(240),
  discountType: z.enum(['percentage', 'fixed', 'none']),
  discountValue: z.number().nonnegative().max(100000),
  usageLimit: z.number().int().positive().nullable().optional(),
  startsAt: z.string().min(4),
  endsAt: z.string().min(4),
  isActive: z.boolean(),
});

adminRouter.post('/promotions', async (req, res) => {
  const parsed = promotionInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid promotion details', issues: parsed.error.flatten() });
    return;
  }

  const created = await store.transaction((db) => {
    const now = new Date().toISOString();
    const record = {
      id: `promo_${crypto.randomUUID().slice(0, 8)}`,
      name: parsed.data.name,
      code: parsed.data.code.toUpperCase(),
      type: parsed.data.type,
      description: parsed.data.description,
      discountType: parsed.data.discountType,
      discountValue: parsed.data.discountValue,
      usedCount: 0,
      usageLimit: parsed.data.usageLimit ?? null,
      discountGivenPaise: 0,
      startsAt: parsed.data.startsAt,
      endsAt: parsed.data.endsAt,
      isActive: parsed.data.isActive,
      createdAt: now,
      updatedAt: now,
    };
    db.promotions.unshift(record);
    return record;
  });

  res.status(201).json({ promotion: created });
});

adminRouter.patch('/promotions/:id/status', async (req, res) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'isActive boolean is required.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const promo = db.promotions.find((p) => p.id === req.params.id);
    if (!promo) return null;
    promo.isActive = parsed.data.isActive;
    promo.updatedAt = new Date().toISOString();
    return promo;
  });
  if (!updated) {
    res.status(404).json({ error: 'Promotion not found' });
    return;
  }
  res.json({ promotion: updated });
});

adminRouter.patch('/promotions/:id', async (req, res) => {
  const parsed = promotionInputSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid promotion payload' });
    return;
  }

  const updated = await store.transaction((db) => {
    const promo = db.promotions.find((p) => p.id === req.params.id);
    if (!promo) return null;
    promo.name = parsed.data.name;
    promo.code = parsed.data.code.toUpperCase();
    promo.type = parsed.data.type;
    promo.description = parsed.data.description;
    promo.discountType = parsed.data.discountType;
    promo.discountValue = parsed.data.discountValue;
    promo.usageLimit = parsed.data.usageLimit ?? null;
    promo.startsAt = parsed.data.startsAt;
    promo.endsAt = parsed.data.endsAt;
    promo.isActive = parsed.data.isActive;
    promo.updatedAt = new Date().toISOString();
    return promo;
  });
  if (!updated) {
    res.status(404).json({ error: 'Promotion not found' });
    return;
  }
  res.json({ promotion: updated });
});

adminRouter.post('/promotions/:id/duplicate', async (req, res) => {
  const duplicated = await store.transaction((db) => {
    const source = db.promotions.find((p) => p.id === req.params.id);
    if (!source) return null;
    const now = new Date().toISOString();
    const copy = {
      ...source,
      id: `promo_${crypto.randomUUID().slice(0, 8)}`,
      name: `${source.name} (Copy)`,
      code: `${source.code}_COPY`,
      usedCount: 0,
      discountGivenPaise: 0,
      isActive: false,
      createdAt: now,
      updatedAt: now,
    };
    db.promotions.unshift(copy);
    return copy;
  });
  if (!duplicated) {
    res.status(404).json({ error: 'Promotion not found' });
    return;
  }
  res.status(201).json({ promotion: duplicated });
});

adminRouter.delete('/promotions/:id', async (req, res) => {
  const removed = await store.transaction((db) => {
    const idx = db.promotions.findIndex((p) => p.id === req.params.id);
    if (idx === -1) return false;
    db.promotions.splice(idx, 1);
    return true;
  });
  if (!removed) {
    res.status(404).json({ error: 'Promotion not found' });
    return;
  }
  res.json({ ok: true });
});

// ======================== REPORTS ========================

adminRouter.get('/reports', async (req, res) => {
  const range = typeof req.query.range === 'string' ? req.query.range : '30d';
  const days = parseRangeDays(range);
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

  const db = await store.read();
  const ordersInRange = db.orders.filter((o) => Date.parse(o.createdAt) >= cutoff);
  const paidOrders = ordersInRange.filter((o) => o.paymentStatus === 'paid');
  const paidIds = new Set(paidOrders.map((o) => o.id));
  const paidItems = db.orderItems.filter((i) => paidIds.has(i.orderId));

  const totalRevenuePaise = paidOrders.reduce((acc, o) => acc + o.totalPaise, 0);
  const totalSupplierCostPaise = paidItems.reduce(
    (acc, i) => acc + i.supplierCostPaise * i.quantity,
    0
  );
  const grossProductMarginPaise = paidItems.reduce(
    (acc, i) => acc + (i.sellingPricePaise - i.supplierCostPaise) * i.quantity,
    0
  );
  const avgOrderValuePaise =
    paidOrders.length > 0 ? Math.round(totalRevenuePaise / paidOrders.length) : 0;

  // Payment distribution
  const paymentDistribution = {
    paid: ordersInRange.filter((o) => o.paymentStatus === 'paid').length,
    pending: ordersInRange.filter((o) => o.paymentStatus === 'pending').length,
    failed: ordersInRange.filter((o) => o.paymentStatus === 'failed').length,
    refunded: ordersInRange.filter((o) => o.paymentStatus === 'refunded').length,
  };

  // Fulfillment distribution
  const fulfillmentDistribution = {
    unfulfilled: ordersInRange.filter((o) => o.fulfillmentStatus === 'unfulfilled').length,
    sent_to_supplier: ordersInRange.filter((o) => o.fulfillmentStatus === 'sent_to_supplier')
      .length,
    shipped: ordersInRange.filter((o) => o.fulfillmentStatus === 'shipped').length,
    delivered: ordersInRange.filter((o) => o.fulfillmentStatus === 'delivered').length,
    rto_returned: ordersInRange.filter((o) => o.fulfillmentStatus === 'rto_returned').length,
  };

  // Category revenue share from paid order items
  const productCatMap = new Map(db.products.map((p) => [p.id, p.categoryId]));
  const catNameMap = new Map(db.categories.map((c) => [c.id, c.name]));
  const categoryRevenueMap = new Map<string, { categoryId: string; name: string; revenuePaise: number }>();

  for (const item of paidItems) {
    const catId = productCatMap.get(item.productId) || 'other';
    const catName = catNameMap.get(catId) || 'Other';
    const cur = categoryRevenueMap.get(catId) ?? {
      categoryId: catId,
      name: catName,
      revenuePaise: 0,
    };
    cur.revenuePaise += item.sellingPricePaise * item.quantity;
    categoryRevenueMap.set(catId, cur);
  }

  const totalCatRev = Array.from(categoryRevenueMap.values()).reduce(
    (acc, c) => acc + c.revenuePaise,
    0
  );
  const salesByCategory = Array.from(categoryRevenueMap.values())
    .sort((a, b) => b.revenuePaise - a.revenuePaise)
    .map((c) => ({
      ...c,
      sharePct: totalCatRev > 0 ? Math.round((c.revenuePaise / totalCatRev) * 1000) / 10 : 0,
    }));

  // Product performance from paid order item snapshots
  const productPerfMap = new Map<
    string,
    {
      productId: string;
      title: string;
      sku: string;
      unitsSold: number;
      revenuePaise: number;
      supplierCostPaise: number;
      grossMarginPaise: number;
    }
  >();

  for (const item of paidItems) {
    const existing = productPerfMap.get(item.productId) ?? {
      productId: item.productId,
      title: item.productTitle,
      sku: item.sku,
      unitsSold: 0,
      revenuePaise: 0,
      supplierCostPaise: 0,
      grossMarginPaise: 0,
    };
    existing.unitsSold += item.quantity;
    existing.revenuePaise += item.sellingPricePaise * item.quantity;
    existing.supplierCostPaise += item.supplierCostPaise * item.quantity;
    existing.grossMarginPaise +=
      (item.sellingPricePaise - item.supplierCostPaise) * item.quantity;
    productPerfMap.set(item.productId, existing);
  }

  res.json({
    range,
    summary: {
      totalPaidOrders: paidOrders.length,
      totalCustomers: db.users.filter((u) => u.role === 'customer').length,
      totalRevenuePaise,
      avgOrderValuePaise,
      totalSupplierCostPaise,
      grossProductMarginPaise,
      grossMarginPct:
        totalRevenuePaise > 0
          ? Math.round((grossProductMarginPaise / totalRevenuePaise) * 1000) / 10
          : 0,
    },
    paymentDistribution,
    fulfillmentDistribution,
    salesByCategory,
    productPerformance: Array.from(productPerfMap.values()).sort(
      (a, b) => b.revenuePaise - a.revenuePaise
    ),
    recentReports: (db.generatedReports ?? [])
      .slice()
      .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt)),
  });
});

adminRouter.post('/reports/generate', async (req, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(120),
      type: z.enum(['sales', 'product', 'customer', 'promotion', 'category']),
      rangeKey: z.enum(['7d', '30d', '90d', '1y']),
      dateRangeLabel: z.string().trim().min(2).max(60),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid report generation payload.' });
    return;
  }

  const record = await store.transaction((db) => {
    const item = {
      id: `rep_${crypto.randomUUID().slice(0, 8)}`,
      name: parsed.data.name,
      type: parsed.data.type,
      rangeKey: parsed.data.rangeKey,
      dateRangeLabel: parsed.data.dateRangeLabel,
      generatedAt: new Date().toISOString(),
      status: 'Completed' as const,
    };
    db.generatedReports.unshift(item);
    return item;
  });

  res.status(201).json({ report: record });
});

adminRouter.post('/reports/schedule', async (req, res) => {
  const parsed = z
    .object({
      type: z.enum(['sales', 'product', 'customer', 'promotion', 'category']),
      frequency: z.string().trim().min(2).max(80),
      email: z.string().trim().email(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a valid report type, cadence, and email.' });
    return;
  }

  const labelMap: Record<string, string> = {
    sales: 'Scheduled Sales Report',
    product: 'Scheduled Product Report',
    customer: 'Scheduled Customer Report',
    promotion: 'Scheduled Promotion Report',
    category: 'Scheduled Category Report',
  };

  const record = await store.transaction((db) => {
    const item = {
      id: `rep_${crypto.randomUUID().slice(0, 8)}`,
      name: `${labelMap[parsed.data.type]} (${parsed.data.email})`,
      type: parsed.data.type,
      rangeKey: '30d' as const,
      dateRangeLabel: parsed.data.frequency,
      generatedAt: new Date().toISOString(),
      status: 'Scheduled' as const,
    };
    db.generatedReports.unshift(item);
    return item;
  });

  res.status(201).json({ report: record });
});

// ======================== REVIEWS & RATINGS ========================

adminRouter.get('/reviews', async (req, res) => {
  const db = await store.read();
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const ratingFilter = typeof req.query.rating === 'string' ? req.query.rating : 'all';
  const productId = typeof req.query.productId === 'string' ? req.query.productId : 'all';
  const verifiedOnly = req.query.verifiedOnly === 'true';
  const withMedia = req.query.withMedia === 'true';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const all = db.reviews ?? [];
  const total = all.length;
  const published = all.filter((r) => r.status === 'published').length;
  const pending = all.filter((r) => r.status === 'pending').length;
  const rejected = all.filter((r) => r.status === 'rejected').length;
  const reported = all.filter((r) => r.status === 'reported').length;
  const verified = all.filter((r) => r.verifiedPurchase).length;
  const avgRating =
    total > 0 ? Math.round((all.reduce((acc, r) => acc + r.rating, 0) / total) * 10) / 10 : 0;

  const ratingBreakdown = [5, 4, 3, 2, 1].map((stars) => ({
    stars,
    count: all.filter((r) => Math.round(r.rating) === stars).length,
  }));

  let reviews = [...all];
  if (statusFilter !== 'all') {
    reviews = reviews.filter((r) => r.status === statusFilter);
  }
  if (ratingFilter !== 'all') {
    const targetStars = Number(ratingFilter);
    if (Number.isFinite(targetStars)) {
      reviews = reviews.filter((r) => Math.round(r.rating) === targetStars);
    }
  }
  if (productId !== 'all') {
    reviews = reviews.filter((r) => r.productId === productId);
  }
  if (verifiedOnly) {
    reviews = reviews.filter((r) => r.verifiedPurchase);
  }
  if (withMedia) {
    reviews = reviews.filter((r) => r.mediaUrls.length > 0);
  }
  if (search) {
    reviews = reviews.filter(
      (r) =>
        r.customerName.toLowerCase().includes(search) ||
        r.customerEmail.toLowerCase().includes(search) ||
        r.productTitle.toLowerCase().includes(search) ||
        r.sku.toLowerCase().includes(search) ||
        r.comment.toLowerCase().includes(search)
    );
  }

  reviews.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    reviews,
    summary: {
      total,
      published,
      pending,
      rejected,
      reported,
      verified,
      verifiedPct: total > 0 ? Math.round((verified / total) * 1000) / 10 : 0,
      avgRating,
      ratingBreakdown,
    },
    products: db.products.map((p) => ({ id: p.id, title: p.title })),
    reviewSettings: db.settings.reviewSettings ?? {
      autoPublishVerified: true,
      minAutoPublishRating: 4,
      allowMediaUploads: true,
    },
  });
});

adminRouter.patch('/reviews/settings', async (req, res) => {
  const parsed = z
    .object({
      autoPublishVerified: z.boolean(),
      minAutoPublishRating: z.number().int().min(1).max(5),
      allowMediaUploads: z.boolean(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review settings payload.' });
    return;
  }

  const reviewSettings = await store.transaction((db) => {
    db.settings.reviewSettings = parsed.data;
    db.settings.updatedAt = new Date().toISOString();
    return db.settings.reviewSettings;
  });

  res.json({ reviewSettings });
});

adminRouter.patch('/reviews/:id/status', async (req, res) => {
  const parsed = z
    .object({
      status: z.enum(['published', 'pending', 'rejected', 'reported']),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid review status is required.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const rev = db.reviews.find((r) => r.id === req.params.id);
    if (!rev) return null;
    rev.status = parsed.data.status;
    rev.updatedAt = new Date().toISOString();
    return rev;
  });

  if (!updated) {
    res.status(404).json({ error: 'Review not found' });
    return;
  }
  res.json({ review: updated });
});

adminRouter.patch('/reviews/:id', async (req, res) => {
  const parsed = z
    .object({
      rating: z.number().min(1).max(5).optional(),
      comment: z.string().trim().min(3).max(600).optional(),
      status: z.enum(['published', 'pending', 'rejected', 'reported']).optional(),
      verifiedPurchase: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid review update fields.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const rev = db.reviews.find((r) => r.id === req.params.id);
    if (!rev) return null;
    if (parsed.data.rating !== undefined) rev.rating = parsed.data.rating;
    if (parsed.data.comment !== undefined) rev.comment = parsed.data.comment;
    if (parsed.data.status !== undefined) rev.status = parsed.data.status;
    if (parsed.data.verifiedPurchase !== undefined) {
      rev.verifiedPurchase = parsed.data.verifiedPurchase;
    }
    rev.updatedAt = new Date().toISOString();
    return rev;
  });

  if (!updated) {
    res.status(404).json({ error: 'Review not found' });
    return;
  }
  res.json({ review: updated });
});

adminRouter.delete('/reviews/:id', async (req, res) => {
  const deleted = await store.transaction((db) => {
    const idx = db.reviews.findIndex((r) => r.id === req.params.id);
    if (idx === -1) return false;
    db.reviews.splice(idx, 1);
    return true;
  });

  if (!deleted) {
    res.status(404).json({ error: 'Review not found' });
    return;
  }
  res.json({ ok: true });
});

// ======================== RETURNS & REFUNDS ========================

adminRouter.get('/returns', async (req, res) => {
  const db = await store.read();
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const typeFilter = typeof req.query.requestType === 'string' ? req.query.requestType : 'all';
  const range = typeof req.query.range === 'string' ? req.query.range : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const all = db.returns ?? [];
  const total = all.length;
  const returnRequests = all.filter((r) => r.requestType === 'return').length;
  const refundRequests = all.filter((r) => r.requestType === 'refund').length;
  const requestedCount = all.filter((r) => r.status === 'requested').length;
  const approvedCount = all.filter((r) => r.status === 'approved').length;
  const inTransitCount = all.filter((r) => r.status === 'in_transit').length;
  const refundedCount = all.filter((r) => r.status === 'refunded').length;
  const rejectedCount = all.filter((r) => r.status === 'rejected').length;
  const totalRefundAmountPaise = all
    .filter((r) => r.status !== 'rejected')
    .reduce((acc, r) => acc + r.amountPaise, 0);

  let returns = [...all];
  if (statusFilter !== 'all') {
    returns = returns.filter((r) => r.status === statusFilter);
  }
  if (typeFilter !== 'all') {
    returns = returns.filter((r) => r.requestType === typeFilter);
  }
  if (range !== 'all') {
    const cutoff = Date.now() - parseRangeDays(range) * 24 * 60 * 60 * 1000;
    returns = returns.filter((r) => Date.parse(r.createdAt) >= cutoff);
  }
  if (search) {
    returns = returns.filter(
      (r) =>
        r.requestNumber.toLowerCase().includes(search) ||
        r.orderNumber.toLowerCase().includes(search) ||
        r.customerName.toLowerCase().includes(search) ||
        r.customerPhone.toLowerCase().includes(search) ||
        r.productTitle.toLowerCase().includes(search) ||
        r.sku.toLowerCase().includes(search) ||
        r.reason.toLowerCase().includes(search)
    );
  }

  returns.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  res.json({
    returns,
    summary: {
      total,
      returnRequests,
      refundRequests,
      requestedCount,
      approvedCount,
      inTransitCount,
      refundedCount,
      rejectedCount,
      openCount: requestedCount + approvedCount + inTransitCount,
      totalRefundAmountPaise,
    },
    returnPolicy: db.settings.returnPolicy ?? {
      returnWindowDays: 7,
      autoApproveDamaged: true,
      restockingFeePct: 0,
      policySummary:
        'Items may be returned within 7 days of delivery in unused condition with original tags.',
    },
    orders: db.orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      customerId: o.customerId,
      customerName: o.customerName,
      customerPhone: o.shippingAddress.phone,
      totalPaise: o.totalPaise,
      items: db.orderItems.filter((i) => i.orderId === o.id),
    })),
  });
});

const createReturnSchema = z.object({
  orderId: z.string().trim().min(1),
  requestType: z.enum(['return', 'refund']),
  reason: z.string().trim().min(3).max(200),
  amountPaise: z.number().int().positive(),
  notes: z.string().trim().max(300).optional(),
});

adminRouter.post('/returns', async (req, res) => {
  const parsed = createReturnSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Valid order, request type, reason, and amount are required.' });
    return;
  }

  try {
    const created = await store.transaction((db) => {
      const order = db.orders.find((o) => o.id === parsed.data.orderId);
      if (!order) throw new Error('ORDER_NOT_FOUND');
      const firstItem = db.orderItems.find((i) => i.orderId === order.id);
      const now = new Date().toISOString();
      const prefix = parsed.data.requestType === 'return' ? 'RTN' : 'RFD';
      const num = 10249 + db.returns.length;
      const record = {
        id: `ret_${crypto.randomUUID().slice(0, 8)}`,
        requestNumber: `${prefix}-${num}`,
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        customerName: order.customerName,
        customerPhone: order.shippingAddress.phone,
        productId: firstItem?.productId || 'prod_general',
        productTitle: firstItem?.productTitle || `Order ${order.orderNumber}`,
        sku: firstItem?.sku || 'SV-ORD',
        productImageUrl:
          firstItem?.imageUrl || '/src/assets/images/product_headphones_1796638116529.jpg',
        reason: parsed.data.reason,
        requestType: parsed.data.requestType,
        amountPaise: parsed.data.amountPaise,
        status: 'requested' as const,
        notes: parsed.data.notes,
        createdAt: now,
        updatedAt: now,
      };
      db.returns.unshift(record);
      return record;
    });

    res.status(201).json({ returnRequest: created });
  } catch (err) {
    if (err instanceof Error && err.message === 'ORDER_NOT_FOUND') {
      res.status(404).json({ error: 'Selected order not found.' });
      return;
    }
    res.status(500).json({ error: 'Failed to create return request.' });
  }
});

adminRouter.patch('/returns/policy', async (req, res) => {
  const parsed = z
    .object({
      returnWindowDays: z.number().int().min(1).max(60),
      autoApproveDamaged: z.boolean(),
      restockingFeePct: z.number().min(0).max(50),
      policySummary: z.string().trim().min(10).max(500),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid return policy fields.' });
    return;
  }

  const returnPolicy = await store.transaction((db) => {
    db.settings.returnPolicy = parsed.data;
    db.settings.updatedAt = new Date().toISOString();
    return db.settings.returnPolicy;
  });

  res.json({ returnPolicy });
});

adminRouter.patch('/returns/:id/status', async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      status: z.enum(['requested', 'approved', 'in_transit', 'refunded', 'rejected']),
      notes: z.string().trim().max(300).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid return status payload.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const ret = db.returns.find((r) => r.id === req.params.id);
    if (!ret) return null;
    const prevStatus = ret.status;
    const now = new Date().toISOString();
    ret.status = parsed.data.status;
    if (parsed.data.notes !== undefined) ret.notes = parsed.data.notes;
    ret.updatedAt = now;

    if (
      parsed.data.status === 'approved' &&
      prevStatus !== 'approved' &&
      prevStatus !== 'refunded'
    ) {
      const variant = db.variants.find((v) => v.sku === ret.sku);
      if (variant) {
        const orderItem = db.orderItems.find(
          (i) => i.orderId === ret.orderId && i.variantId === variant.id
        );
        const qtyToRestore = orderItem ? Math.max(1, orderItem.quantity) : 1;
        applyVariantStockChange(db, {
          variant,
          productTitle: ret.productTitle,
          delta: qtyToRestore,
          movementType: 'return',
          referenceNumber: ret.requestNumber,
          notes: `Stock restored from approved return ${ret.requestNumber}.`,
          updatedBy: req.user?.name || 'Admin',
          now,
        });
      }
    }

    if (parsed.data.status === 'refunded') {
      const ord = db.orders.find((o) => o.id === ret.orderId);
      if (ord && ord.paymentStatus === 'paid') {
        ord.paymentStatus = 'refunded';
        ord.updatedAt = now;
        ord.timeline.push({
          id: `tl_${crypto.randomUUID().slice(0, 8)}`,
          status: ord.fulfillmentStatus,
          note: `Refund processed for ${ret.requestNumber} (${ret.reason}).`,
          actorName: req.user?.name || 'Admin',
          createdAt: now,
        });
      }
    }
    return ret;
  });

  if (!updated) {
    res.status(404).json({ error: 'Return request not found' });
    return;
  }
  res.json({ returnRequest: updated });
});

adminRouter.patch('/returns/:id', async (req, res) => {
  const parsed = z
    .object({
      reason: z.string().trim().min(3).max(200).optional(),
      requestType: z.enum(['return', 'refund']).optional(),
      amountPaise: z.number().int().positive().optional(),
      status: z.enum(['requested', 'approved', 'in_transit', 'refunded', 'rejected']).optional(),
      notes: z.string().trim().max(300).optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid return update payload.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const ret = db.returns.find((r) => r.id === req.params.id);
    if (!ret) return null;
    if (parsed.data.reason !== undefined) ret.reason = parsed.data.reason;
    if (parsed.data.requestType !== undefined) ret.requestType = parsed.data.requestType;
    if (parsed.data.amountPaise !== undefined) ret.amountPaise = parsed.data.amountPaise;
    if (parsed.data.status !== undefined) ret.status = parsed.data.status;
    if (parsed.data.notes !== undefined) ret.notes = parsed.data.notes;
    ret.updatedAt = new Date().toISOString();
    return ret;
  });

  if (!updated) {
    res.status(404).json({ error: 'Return request not found' });
    return;
  }
  res.json({ returnRequest: updated });
});

adminRouter.delete('/returns/:id', async (req, res) => {
  const deleted = await store.transaction((db) => {
    const idx = db.returns.findIndex((r) => r.id === req.params.id);
    if (idx === -1) return false;
    db.returns.splice(idx, 1);
    return true;
  });

  if (!deleted) {
    res.status(404).json({ error: 'Return request not found' });
    return;
  }
  res.json({ ok: true });
});

// ======================== SUPPLIERS ========================

adminRouter.get('/suppliers', async (req, res) => {
  const db = await store.read();
  const segment = typeof req.query.segment === 'string' ? req.query.segment : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const tierFilter = typeof req.query.tier === 'string' ? req.query.tier : 'all';
  const minRating = typeof req.query.minRating === 'string' ? Number(req.query.minRating) : 0;
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

  const allEnriched = db.suppliers.map((s) => {
    const linkedVariants = db.variants.filter((v) => v.supplierId === s.id);
    const linkedOrders = db.orders.filter(
      (o) =>
        o.supplierId === s.id ||
        db.orderItems.some((i) => i.orderId === o.id && i.supplierId === s.id)
    );
    const dispatches = db.supplierDispatches.filter((d) => d.supplierId === s.id);
    return {
      ...s,
      tier: s.tier ?? 'Standard',
      categoryName: s.categoryName ?? 'General',
      commissionPct: s.commissionPct ?? 10,
      rating: s.rating ?? 4.5,
      linkedVariantsCount: linkedVariants.length,
      linkedVariants,
      linkedOrdersCount: linkedOrders.length,
      dispatches,
    };
  });

  const summary = {
    total: allEnriched.length,
    active: allEnriched.filter((s) => s.isActive).length,
    inactive: allEnriched.filter((s) => !s.isActive).length,
    preferred: allEnriched.filter((s) => s.tier === 'Preferred').length,
    newCount: allEnriched.filter((s) => s.tier === 'New').length,
    totalListings: allEnriched.reduce((acc, s) => acc + s.linkedVariantsCount, 0),
    avgRating:
      allEnriched.length > 0
        ? Math.round(
            (allEnriched.reduce((acc, s) => acc + (s.rating ?? 4.5), 0) / allEnriched.length) * 10
          ) / 10
        : 0,
  };

  let suppliers = [...allEnriched];
  if (segment === 'active') suppliers = suppliers.filter((s) => s.isActive);
  else if (segment === 'inactive') suppliers = suppliers.filter((s) => !s.isActive);
  else if (segment === 'preferred') suppliers = suppliers.filter((s) => s.tier === 'Preferred');
  else if (segment === 'new') suppliers = suppliers.filter((s) => s.tier === 'New');

  if (statusFilter === 'active') suppliers = suppliers.filter((s) => s.isActive);
  else if (statusFilter === 'inactive') suppliers = suppliers.filter((s) => !s.isActive);

  if (tierFilter !== 'all') suppliers = suppliers.filter((s) => s.tier === tierFilter);
  if (Number.isFinite(minRating) && minRating > 0) {
    suppliers = suppliers.filter((s) => (s.rating ?? 0) >= minRating);
  }
  if (search) {
    suppliers = suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(search) ||
        s.contactName.toLowerCase().includes(search) ||
        s.email.toLowerCase().includes(search) ||
        s.city.toLowerCase().includes(search) ||
        (s.categoryName || '').toLowerCase().includes(search) ||
        s.linkedVariants.some((v) => v.sku.toLowerCase().includes(search))
    );
  }

  const eligibleOrders = db.orders
    .filter((o) => o.paymentStatus === 'paid' && o.fulfillmentStatus === 'unfulfilled')
    .map((o) => ({
      ...o,
      items: db.orderItems.filter((i) => i.orderId === o.id),
    }));

  res.json({
    suppliers,
    summary,
    eligibleOrders,
    dispatchHistory: db.supplierDispatches
      .slice()
      .sort((a, b) => b.dispatchedAt.localeCompare(a.dispatchedAt)),
  });
});

const createSupplierSchema = z.object({
  name: z.string().trim().min(2).max(100),
  contactName: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(120),
  phone: z.string().trim().min(6).max(30),
  city: z.string().trim().min(2).max(80),
  leadTimeDays: z.number().int().min(1).max(30),
  dispatchMode: z.enum(['api', 'email', 'manual']),
  tier: z.enum(['Preferred', 'Standard', 'New']).optional(),
  categoryName: z.string().trim().min(2).max(60).optional(),
  commissionPct: z.number().min(0).max(50).optional(),
  rating: z.number().min(1).max(5).optional(),
  isActive: z.boolean().optional(),
});

adminRouter.post('/suppliers', async (req, res) => {
  const parsed = createSupplierSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid supplier details' });
    return;
  }

  const supplier = await store.transaction((db) => {
    const record = {
      id: `sup_${crypto.randomUUID().slice(0, 8)}`,
      name: parsed.data.name,
      contactName: parsed.data.contactName,
      email: parsed.data.email,
      phone: parsed.data.phone,
      city: parsed.data.city,
      leadTimeDays: parsed.data.leadTimeDays,
      dispatchMode: parsed.data.dispatchMode,
      tier: parsed.data.tier ?? ('New' as const),
      categoryName: parsed.data.categoryName ?? 'General',
      commissionPct: parsed.data.commissionPct ?? 10,
      rating: parsed.data.rating ?? 4.5,
      isActive: parsed.data.isActive ?? true,
      createdAt: new Date().toISOString(),
    };
    db.suppliers.push(record);
    return record;
  });

  res.status(201).json({ supplier });
});

adminRouter.patch('/suppliers/:id/status', async (req, res) => {
  const parsed = z.object({ isActive: z.boolean() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'isActive boolean is required.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const sup = db.suppliers.find((s) => s.id === req.params.id);
    if (!sup) return null;
    sup.isActive = parsed.data.isActive;
    return sup;
  });

  if (!updated) {
    res.status(404).json({ error: 'Supplier not found' });
    return;
  }
  res.json({ supplier: updated });
});

adminRouter.patch('/suppliers/:id', async (req, res) => {
  const parsed = createSupplierSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid supplier update fields.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const sup = db.suppliers.find((s) => s.id === req.params.id);
    if (!sup) return null;
    Object.assign(sup, parsed.data);
    return sup;
  });

  if (!updated) {
    res.status(404).json({ error: 'Supplier not found' });
    return;
  }
  res.json({ supplier: updated });
});

const dispatchSchema = z.object({
  orderId: z.string().trim().min(1),
  supplierId: z.string().trim().min(1),
  supplierOrderId: z.string().trim().min(2).max(80),
  channel: z.enum(['api', 'email', 'manual']),
  notes: z.string().trim().max(300).optional(),
});

adminRouter.post('/suppliers/dispatch', async (req: AuthenticatedRequest, res) => {
  const parsed = dispatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid supplier dispatch payload' });
    return;
  }

  try {
    const dispatch = await store.transaction((db) => {
      const order = db.orders.find((o) => o.id === parsed.data.orderId);
      if (!order) throw new Error('ORDER_NOT_FOUND');
      if (order.paymentStatus !== 'paid') throw new Error('UNPAID_ORDER');

      const supplier = db.suppliers.find((s) => s.id === parsed.data.supplierId);
      if (!supplier) throw new Error('SUPPLIER_NOT_FOUND');

      const items = db.orderItems.filter((i) => i.orderId === order.id);
      const totalSupplierCostPaise = items.reduce(
        (acc, i) => acc + i.supplierCostPaise * i.quantity,
        0
      );
      const now = new Date().toISOString();

      order.fulfillmentStatus = 'sent_to_supplier';
      order.supplierId = supplier.id;
      order.supplierName = supplier.name;
      order.supplierOrderId = parsed.data.supplierOrderId;
      order.updatedAt = now;
      order.timeline.push({
        id: `tl_${crypto.randomUUID().slice(0, 8)}`,
        status: 'sent_to_supplier',
        note: `Dispatched PO ${parsed.data.supplierOrderId} to ${supplier.name} via ${parsed.data.channel.toUpperCase()}.`,
        actorName: req.user?.name || 'Admin',
        createdAt: now,
      });

      const dispatchRecord = {
        id: `disp_${crypto.randomUUID().slice(0, 8)}`,
        orderId: order.id,
        orderNumber: order.orderNumber,
        supplierId: supplier.id,
        supplierName: supplier.name,
        supplierOrderId: parsed.data.supplierOrderId,
        channel: parsed.data.channel,
        poNumber: parsed.data.supplierOrderId,
        itemCount: items.reduce((acc, i) => acc + i.quantity, 0),
        totalSupplierCostPaise,
        notes: parsed.data.notes,
        dispatchedBy: req.user?.name || 'Admin',
        dispatchedAt: now,
      };
      db.supplierDispatches.unshift(dispatchRecord);
      return dispatchRecord;
    });

    logger.info(
      { orderId: dispatch.orderId, supplierId: dispatch.supplierId, po: dispatch.poNumber },
      'Supplier PO dispatched'
    );
    res.status(201).json({ dispatch });
  } catch (err) {
    if (err instanceof Error && err.message === 'ORDER_NOT_FOUND') {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    if (err instanceof Error && err.message === 'SUPPLIER_NOT_FOUND') {
      res.status(404).json({ error: 'Supplier not found' });
      return;
    }
    if (err instanceof Error && err.message === 'UNPAID_ORDER') {
      res.status(400).json({ error: 'Only verified paid orders can be dispatched to suppliers.' });
      return;
    }
    res.status(500).json({ error: 'Failed to dispatch supplier purchase order.' });
  }
});

// ======================== ACTIVITY LOG & SETTINGS ========================

adminRouter.get('/activity-log', async (_req, res) => {
  const db = await store.read();
  const entries: {
    id: string;
    category: 'dispatch' | 'order' | 'return' | 'report';
    title: string;
    detail: string;
    actor: string;
    timestamp: string;
  }[] = [];

  for (const d of db.supplierDispatches) {
    entries.push({
      id: `act_${d.id}`,
      category: 'dispatch',
      title: `Dispatched ${d.poNumber} to ${d.supplierName}`,
      detail: `Order ${d.orderNumber} forwarded via ${d.channel.toUpperCase()}`,
      actor: d.dispatchedBy,
      timestamp: d.dispatchedAt,
    });
  }

  for (const ord of db.orders) {
    for (const ev of ord.timeline) {
      entries.push({
        id: `act_${ev.id}`,
        category: 'order',
        title: `${ord.orderNumber} · ${ev.status.replace(/_/g, ' ')}`,
        detail: ev.note,
        actor: ev.actorName,
        timestamp: ev.createdAt,
      });
    }
  }

  for (const r of db.returns ?? []) {
    entries.push({
      id: `act_${r.id}`,
      category: 'return',
      title: `${r.requestNumber} (${r.status.replace(/_/g, ' ')})`,
      detail: `${r.productTitle} — ${r.reason}`,
      actor: r.customerName,
      timestamp: r.updatedAt,
    });
  }

  for (const rep of db.generatedReports ?? []) {
    entries.push({
      id: `act_${rep.id}`,
      category: 'report',
      title: `Generated ${rep.name}`,
      detail: `${rep.dateRangeLabel} (${rep.type})`,
      actor: 'Admin',
      timestamp: rep.generatedAt,
    });
  }

  entries.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  res.json({ entries: entries.slice(0, 40) });
});

adminRouter.get('/settings', async (_req, res) => {
  const db = await store.read();
  // Report readiness booleans only — NEVER return secret values
  res.json({
    settings: db.settings,
    integrations: {
      razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      razorpayWebhookConfigured: Boolean(process.env.RAZORPAY_WEBHOOK_SECRET),
      storageConfigured: Boolean(
        process.env.STORAGE_BUCKET &&
          process.env.STORAGE_ACCESS_KEY_ID &&
          process.env.STORAGE_SECRET_ACCESS_KEY
      ),
      emailConfigured: Boolean(process.env.RESEND_API_KEY),
      adminEnvPasscodeActive: Boolean(process.env.ADMIN_PASSCODE),
    },
  });
});

const settingsPatchSchema = z.object({
  storeName: z.string().trim().min(2).max(80),
  legalEntityName: z.string().trim().min(2).max(120),
  supportEmail: z.string().trim().email().max(120),
  supportPhone: z.string().trim().min(6).max(30),
  gstin: z.string().trim().min(10).max(20),
  businessAddress: z.string().trim().min(5).max(300),
  autoForwardPaidOrders: z.boolean(),
  notifyOnUnfulfilledOrders: z.boolean(),
  notifyOnOutOfStock: z.boolean(),
  notifyOnRtoReturn: z.boolean(),
});

adminRouter.patch('/settings', async (req, res) => {
  const parsed = settingsPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings fields' });
    return;
  }

  const updated = await store.transaction((db) => {
    db.settings = {
      ...db.settings,
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };
    return db.settings;
  });

  res.json({ settings: updated });
});

// ======================== ABANDONED CARTS ========================

adminRouter.get('/abandoned-carts', async (req, res) => {
  await store.transaction((db) => {
    sweepAbandonedCarts(db);
  });

  const db = await store.read();
  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
  const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';
  const productId = typeof req.query.productId === 'string' ? req.query.productId : 'all';
  const minVal = typeof req.query.minVal === 'string' && req.query.minVal !== '' ? Number(req.query.minVal) : null;
  const maxVal = typeof req.query.maxVal === 'string' && req.query.maxVal !== '' ? Number(req.query.maxVal) : null;

  const allNonActive = (db.abandonedCarts ?? []).filter((c) => c.status !== 'active');

  // KPIs over non-active carts (abandoned, reminder_sent, recovered, expired)
  const totalAbandoned = allNonActive.length;
  const currentlyAbandoned = allNonActive.filter(
    (c) => c.status === 'abandoned' || c.status === 'reminder_sent'
  );
  const abandonedValuePaise = currentlyAbandoned.reduce((sum, c) => sum + c.totalPaise, 0);
  const recoveredCarts = allNonActive.filter((c) => c.status === 'recovered');
  const recoveredCount = recoveredCarts.length;
  const recoveryRevenuePaise = recoveredCarts.reduce(
    (sum, c) => sum + (c.recoveredAmountPaise ?? c.totalPaise),
    0
  );
  const recoveryRatePct =
    totalAbandoned > 0 ? Math.round((recoveredCount / totalAbandoned) * 1000) / 10 : 0;

  // Previous 30d vs current 30d comparison for deltas
  const now = Date.now();
  const periodStart = now - 30 * 24 * 60 * 60 * 1000;
  const prevStart = periodStart - 30 * 24 * 60 * 60 * 1000;
  const curPeriod = allNonActive.filter(
    (c) => Date.parse(c.abandonedAt || c.createdAt) >= periodStart
  );
  const prevPeriod = allNonActive.filter((c) => {
    const t = Date.parse(c.abandonedAt || c.createdAt);
    return t >= prevStart && t < periodStart;
  });

  const summary = {
    totalAbandoned,
    abandonedValuePaise,
    recoveredCount,
    recoveryRevenuePaise,
    recoveryRatePct,
    abandonedDeltaPct: calcDeltaPct(curPeriod.length, prevPeriod.length),
    recoveredDeltaPct: calcDeltaPct(
      curPeriod.filter((c) => c.status === 'recovered').length,
      prevPeriod.filter((c) => c.status === 'recovered').length
    ),
    activeCount: (db.abandonedCarts ?? []).filter((c) => c.status === 'active').length,
    abandonedOnlyCount: allNonActive.filter((c) => c.status === 'abandoned').length,
    reminderSentCount: allNonActive.filter((c) => c.status === 'reminder_sent').length,
    expiredCount: allNonActive.filter((c) => c.status === 'expired').length,
  };

  let carts = allNonActive;
  if (statusFilter !== 'all') {
    carts = carts.filter((c) => c.status === statusFilter);
  }
  if (productId !== 'all') {
    carts = carts.filter((c) => c.items.some((i) => i.productId === productId));
  }
  if (minVal !== null && Number.isFinite(minVal)) {
    carts = carts.filter((c) => c.totalPaise >= Math.round(minVal * 100));
  }
  if (maxVal !== null && Number.isFinite(maxVal)) {
    carts = carts.filter((c) => c.totalPaise <= Math.round(maxVal * 100));
  }
  if (dateFrom) {
    const fromMs = Date.parse(dateFrom);
    if (Number.isFinite(fromMs)) {
      carts = carts.filter((c) => Date.parse(c.abandonedAt || c.createdAt) >= fromMs);
    }
  }
  if (dateTo) {
    const toMs = Date.parse(`${dateTo}T23:59:59.999Z`);
    if (Number.isFinite(toMs)) {
      carts = carts.filter((c) => Date.parse(c.abandonedAt || c.createdAt) <= toMs);
    }
  }
  if (search) {
    carts = carts.filter(
      (c) =>
        c.customerName.toLowerCase().includes(search) ||
        c.customerEmail.toLowerCase().includes(search) ||
        c.customerPhone.toLowerCase().includes(search) ||
        c.items.some((i) => i.productTitle.toLowerCase().includes(search))
    );
  }

  carts.sort((a, b) =>
    (b.abandonedAt || b.lastActivityAt).localeCompare(a.abandonedAt || a.lastActivityAt)
  );

  res.json({ carts, summary });
});

adminRouter.get('/abandoned-carts/:id', async (req, res) => {
  const db = await store.read();
  const cart = (db.abandonedCarts ?? []).find((c) => c.id === req.params.id);
  if (!cart) {
    res.status(404).json({ error: 'Abandoned cart not found.' });
    return;
  }
  res.json({ cart });
});

adminRouter.post('/abandoned-carts/:id/remind', async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      channel: z.enum(['email']).default('email'),
      reminderType: z.enum(['manual', 'automated']).default('manual'),
    })
    .safeParse(req.body ?? {});

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid reminder request.' });
    return;
  }

  const dbSnapshot = await store.read();
  const target = (dbSnapshot.abandonedCarts ?? []).find((c) => c.id === req.params.id);
  if (!target) {
    res.status(404).json({ error: 'Abandoned cart not found.' });
    return;
  }
  if (target.status === 'recovered' || target.status === 'expired') {
    res.status(400).json({
      error: `Cannot send recovery reminder for a ${target.status} cart.`,
    });
    return;
  }
  if (!target.customerEmail) {
    res.status(400).json({
      error: 'Customer email address is unavailable for this guest cart.',
    });
    return;
  }

  // Prevent accidental duplicate reminders within 15 minutes
  const latestReminder = target.reminders[0];
  if (latestReminder) {
    const elapsed = Date.now() - Date.parse(latestReminder.sentAt);
    if (Number.isFinite(elapsed) && elapsed < 15 * 60 * 1000) {
      res.status(429).json({
        error: 'A recovery reminder was already sent to this cart within the last 15 minutes.',
      });
      return;
    }
  }

  const appOrigin = process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
  const recoveryUrl = `${appOrigin}/cart/recover/${target.recoveryToken}`;
  const emailResult = await sendRecoveryEmail({
    to: target.customerEmail,
    customerName: target.customerName,
    recoveryUrl,
    totalPaise: target.totalPaise,
  });

  const updated = await store.transaction((db) => {
    const cart = (db.abandonedCarts ?? []).find((c) => c.id === req.params.id);
    if (!cart) return null;
    const now = new Date().toISOString();
    const reminder = {
      id: `rem_${crypto.randomUUID().slice(0, 8)}`,
      cartId: cart.id,
      reminderNumber: cart.reminders.length + 1,
      channel: 'email' as const,
      recipientEmail: cart.customerEmail,
      deliveryStatus: emailResult.deliveryStatus,
      reminderType: parsed.data.reminderType,
      sentBy: req.user?.name || 'Admin',
      sentAt: now,
      errorMessage: emailResult.errorMessage,
    };
    cart.reminders.unshift(reminder);
    if (emailResult.deliveryStatus === 'sent') {
      cart.status = 'reminder_sent';
    }
    return { cart, reminder };
  });

  res.json({
    ...updated,
    emailConfigured: emailResult.deliveryStatus !== 'not_configured',
  });
});

// ======================== SHIPPING & LOGISTICS ========================

adminRouter.get('/shipping', async (_req, res) => {
  const db = await store.read();
  const zones = db.shippingZones ?? [];
  const couriers = (db.courierPartners ?? []).map((c) => {
    const envConfigured =
      (c.provider === 'delhivery' && Boolean(process.env.DELHIVERY_API_KEY)) ||
      (c.provider === 'bluedart' && Boolean(process.env.BLUEDART_API_KEY)) ||
      (c.provider === 'shiprocket' && Boolean(process.env.SHIPROCKET_TOKEN));
    return {
      ...c,
      apiConfigured: c.apiConfigured || envConfigured,
    };
  });

  const dispatchOrders = db.orders
    .filter((o) => o.paymentStatus === 'paid' && o.fulfillmentStatus !== 'rto_returned')
    .map((o) => ({
      ...o,
      items: db.orderItems.filter((i) => i.orderId === o.id),
    }));

  res.json({ zones, couriers, dispatchOrders });
});

const shippingZoneSchema = z.object({
  name: z.string().trim().min(2).max(120),
  zoneType: z.enum(['domestic', 'international']),
  regions: z.array(z.string().trim().min(1)).default([]),
  pincodePrefixes: z.array(z.string().trim().min(1)).default([]),
  rateType: z.enum(['flat', 'weight_based']),
  flatRatePaise: z.number().int().nonnegative(),
  perKgRatePaise: z.number().int().nonnegative().default(0),
  freeShippingThresholdPaise: z.number().int().nonnegative().nullable().default(null),
  estimatedDays: z.string().trim().min(1).max(60),
  isActive: z.boolean().default(true),
});

adminRouter.post('/shipping/zones', async (req, res) => {
  const parsed = shippingZoneSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid shipping zone payload.' });
    return;
  }

  const created = await store.transaction((db) => {
    if (!db.shippingZones) db.shippingZones = [];
    const zone = {
      id: `zone_${crypto.randomUUID().slice(0, 8)}`,
      ...parsed.data,
      updatedAt: new Date().toISOString(),
    };
    db.shippingZones.unshift(zone);
    return zone;
  });

  res.status(201).json({ zone: created });
});

adminRouter.patch('/shipping/zones/:id', async (req, res) => {
  const parsed = shippingZoneSchema.partial().safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid shipping zone update payload.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const zone = (db.shippingZones ?? []).find((z) => z.id === req.params.id);
    if (!zone) return null;
    Object.assign(zone, parsed.data, { updatedAt: new Date().toISOString() });
    return zone;
  });

  if (!updated) {
    res.status(404).json({ error: 'Shipping zone not found.' });
    return;
  }
  res.json({ zone: updated });
});

adminRouter.delete('/shipping/zones/:id', async (req, res) => {
  const deleted = await store.transaction((db) => {
    if (!db.shippingZones) return false;
    const before = db.shippingZones.length;
    db.shippingZones = db.shippingZones.filter((z) => z.id !== req.params.id);
    return db.shippingZones.length < before;
  });

  if (!deleted) {
    res.status(404).json({ error: 'Shipping zone not found.' });
    return;
  }
  res.json({ deleted: true });
});

adminRouter.post('/shipping/calculate', async (req, res) => {
  const parsed = z
    .object({
      pincode: z.string().trim().max(20).optional().default(''),
      state: z.string().trim().max(80).optional().default(''),
      orderTotalPaise: z.number().int().nonnegative(),
      weightKg: z.number().positive().max(500).default(1),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid rate calculation inputs.' });
    return;
  }

  const db = await store.read();
  const activeZones = (db.shippingZones ?? []).filter((z) => z.isActive);
  const pin = parsed.data.pincode;
  const stateLower = parsed.data.state.toLowerCase();

  let matched = pin
    ? activeZones.find((z) =>
        z.pincodePrefixes.some((prefix) => pin.startsWith(prefix))
      )
    : undefined;

  if (!matched && stateLower) {
    matched = activeZones.find((z) =>
      z.regions.some((r) => r.toLowerCase() === stateLower)
    );
  }

  if (!matched) {
    res.json({
      serviceable: false,
      zone: null,
      shippingPaise: 0,
      freeShippingApplied: false,
      reason: 'No active shipping zone covers this pin code or region.',
    });
    return;
  }

  const freeThreshold = matched.freeShippingThresholdPaise;
  const freeShippingApplied =
    freeThreshold !== null && parsed.data.orderTotalPaise >= freeThreshold;

  const calculatedRate =
    matched.rateType === 'flat'
      ? matched.flatRatePaise
      : matched.flatRatePaise +
        Math.max(0, Math.ceil(parsed.data.weightKg) - 1) * matched.perKgRatePaise;

  res.json({
    serviceable: true,
    zone: matched,
    shippingPaise: freeShippingApplied ? 0 : calculatedRate,
    freeShippingApplied,
    reason: freeShippingApplied ? 'Free shipping threshold met.' : 'Standard zone rate applied.',
  });
});

adminRouter.patch('/shipping/couriers/:id', async (req, res) => {
  const parsed = z
    .object({
      displayName: z.string().trim().min(2).max(120).optional(),
      mode: z.enum(['manual', 'api']).optional(),
      defaultService: z.string().trim().min(2).max(120).optional(),
      trackingUrlTemplate: z.string().trim().min(5).max(300).optional(),
      isActive: z.boolean().optional(),
      isDefault: z.boolean().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid courier partner settings.' });
    return;
  }

  const updated = await store.transaction((db) => {
    const couriers = db.courierPartners ?? [];
    const target = couriers.find((c) => c.id === req.params.id);
    if (!target) return null;

    if (parsed.data.isDefault) {
      for (const c of couriers) c.isDefault = false;
    }
    Object.assign(target, parsed.data, { updatedAt: new Date().toISOString() });
    return target;
  });

  if (!updated) {
    res.status(404).json({ error: 'Courier partner not found.' });
    return;
  }
  res.json({ courier: updated });
});

adminRouter.post('/shipping/assign-awb', async (req: AuthenticatedRequest, res) => {
  const parsed = z
    .object({
      orderIds: z.array(z.string().min(1)).min(1),
      courierId: z.string().min(1),
      manualAwb: z.string().trim().min(4).max(60).optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'orderIds and courierId are required.' });
    return;
  }

  const dbCheck = await store.read();
  const courier = (dbCheck.courierPartners ?? []).find((c) => c.id === parsed.data.courierId);
  if (!courier) {
    res.status(404).json({ error: 'Courier partner not found.' });
    return;
  }

  const envConfigured =
    (courier.provider === 'delhivery' && Boolean(process.env.DELHIVERY_API_KEY)) ||
    (courier.provider === 'bluedart' && Boolean(process.env.BLUEDART_API_KEY)) ||
    (courier.provider === 'shiprocket' && Boolean(process.env.SHIPROCKET_TOKEN));

  if (courier.mode === 'api' && !courier.apiConfigured && !envConfigured) {
    res.status(400).json({
      error: `${courier.displayName} is set to API mode, but no carrier API key is configured. Add the API key to .env or switch this courier to Manual AWB mode.`,
    });
    return;
  }

  const updatedOrders = await store.transaction((db) => {
    const now = new Date().toISOString();
    const results = [];
    for (const orderId of parsed.data.orderIds) {
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) continue;
      const awb =
        parsed.data.manualAwb && parsed.data.orderIds.length === 1
          ? parsed.data.manualAwb
          : `${courier.provider.slice(0, 3).toUpperCase()}${Date.now().toString().slice(-6)}${crypto
              .randomBytes(2)
              .toString('hex')
              .toUpperCase()}`;
      const trackingUrl = courier.trackingUrlTemplate.replace('{awb}', encodeURIComponent(awb));

      order.courierName = courier.displayName;
      order.trackingNumber = awb;
      order.trackingUrl = trackingUrl;
      order.updatedAt = now;
      order.timeline.push({
        id: `tl_${crypto.randomUUID().slice(0, 8)}`,
        status: order.fulfillmentStatus,
        note: `AWB ${awb} assigned via ${courier.displayName}.`,
        actorName: req.user?.name || 'Admin',
        createdAt: now,
      });
      results.push({
        ...order,
        items: db.orderItems.filter((i) => i.orderId === order.id),
      });
    }
    return results;
  });

  res.json({ updatedCount: updatedOrders.length, orders: updatedOrders });
});
