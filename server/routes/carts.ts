import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { markCartRecoveredForOrder, sweepAbandonedCarts } from '../abandonedCarts.ts';
import { store } from '../store.ts';

export const cartsRouter = Router();

const cartActivitySchema = z.object({
  sessionId: z.string().trim().min(4).max(128),
  customerId: z.string().trim().optional(),
  guestName: z.string().trim().max(120).optional(),
  guestEmail: z.string().trim().email().optional(),
  guestPhone: z.string().trim().max(40).optional(),
  discountPaise: z.number().int().nonnegative().optional(),
  shippingPaise: z.number().int().nonnegative().optional(),
  items: z
    .array(
      z.object({
        variantId: z.string().trim().min(1),
        quantity: z.number().int().positive().max(99),
      })
    )
    .min(1),
});

cartsRouter.post('/activity', async (req, res) => {
  const parsed = cartActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid cart activity payload.' });
    return;
  }

  try {
    const cart = await store.transaction((db) => {
      sweepAbandonedCarts(db);
      if (!db.abandonedCarts) db.abandonedCarts = [];

      const now = new Date().toISOString();
      const customer = parsed.data.customerId
        ? db.users.find((u) => u.id === parsed.data.customerId && u.role === 'customer')
        : undefined;

      const existing = db.abandonedCarts.find((c) => c.sessionId === parsed.data.sessionId);
      if (existing && (existing.status === 'recovered' || existing.status === 'expired')) {
        throw new Error('CART_CLOSED');
      }

      const cartId = existing?.id ?? `cart_${crypto.randomUUID().slice(0, 8)}`;
      let subtotalPaise = 0;
      let taxPaise = 0;

      const builtItems = parsed.data.items.map((line) => {
        const variant = db.variants.find((v) => v.id === line.variantId);
        if (!variant) throw new Error('VARIANT_NOT_FOUND');
        const product = db.products.find((p) => p.id === variant.productId && !p.isArchived);
        if (!product) throw new Error('PRODUCT_NOT_FOUND');

        const itemSubtotal = variant.sellingPricePaise * line.quantity;
        const itemTax = Math.round((itemSubtotal * product.gstRatePct) / (100 + product.gstRatePct));
        subtotalPaise += itemSubtotal;
        taxPaise += itemTax;

        return {
          id: `aci_${crypto.randomUUID().slice(0, 8)}`,
          cartId,
          productId: product.id,
          variantId: variant.id,
          productTitle: product.title,
          variantLabel: `${variant.size} · ${variant.color}`,
          sku: variant.sku,
          imageUrl: variant.imageUrl,
          quantity: line.quantity,
          unitPricePaise: variant.sellingPricePaise,
          subtotalPaise: itemSubtotal,
        };
      });

      const discountPaise = parsed.data.discountPaise ?? existing?.discountPaise ?? 0;
      const shippingPaise = parsed.data.shippingPaise ?? existing?.shippingPaise ?? 0;
      const totalPaise = Math.max(0, subtotalPaise - discountPaise + shippingPaise);

      if (existing) {
        existing.customerId = customer?.id ?? existing.customerId;
        existing.customerName =
          customer?.name ?? parsed.data.guestName ?? existing.customerName;
        existing.customerEmail =
          customer?.email ?? parsed.data.guestEmail ?? existing.customerEmail;
        existing.customerPhone =
          customer?.phone ?? parsed.data.guestPhone ?? existing.customerPhone;
        existing.customerType = existing.customerId ? 'registered' : 'guest';
        existing.items = builtItems;
        existing.subtotalPaise = subtotalPaise;
        existing.discountPaise = discountPaise;
        existing.shippingPaise = shippingPaise;
        existing.taxPaise = taxPaise;
        existing.totalPaise = totalPaise;
        existing.lastActivityAt = now;
        if (existing.status === 'abandoned' || existing.status === 'reminder_sent') {
          existing.status = 'active';
        }
        return existing;
      }

      const created = {
        id: cartId,
        sessionId: parsed.data.sessionId,
        customerId: customer?.id ?? null,
        customerName:
          customer?.name ?? parsed.data.guestName ?? 'Guest Shopper',
        customerEmail:
          customer?.email ?? parsed.data.guestEmail ?? '',
        customerPhone:
          customer?.phone ?? parsed.data.guestPhone ?? '',
        customerType: (customer ? 'registered' : 'guest') as 'registered' | 'guest',
        recoveryToken: `rec_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        status: 'active' as const,
        items: builtItems,
        subtotalPaise,
        discountPaise,
        shippingPaise,
        taxPaise,
        totalPaise,
        reminders: [],
        createdAt: now,
        lastActivityAt: now,
        abandonedAt: null,
        recoveredAt: null,
        expiredAt: null,
      };
      db.abandonedCarts.unshift(created);
      return created;
    });

    res.status(200).json({ cart });
  } catch (err) {
    if (err instanceof Error && err.message === 'CART_CLOSED') {
      res.status(409).json({ error: 'Cart session is already completed or expired.' });
      return;
    }
    if (
      err instanceof Error &&
      (err.message === 'VARIANT_NOT_FOUND' || err.message === 'PRODUCT_NOT_FOUND')
    ) {
      res.status(404).json({ error: 'Product variant not found.' });
      return;
    }
    res.status(500).json({ error: 'Failed to record cart activity.' });
  }
});

cartsRouter.post('/complete', async (req, res) => {
  const parsed = z
    .object({
      sessionId: z.string().trim().min(1),
      orderId: z.string().trim().min(1),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'sessionId and orderId are required.' });
    return;
  }

  const recovered = await store.transaction((db) => {
    const order = db.orders.find((o) => o.id === parsed.data.orderId);
    if (!order) return null;
    return markCartRecoveredForOrder(db, {
      sessionId: parsed.data.sessionId,
      customerId: order.customerId,
      orderId: order.id,
      orderNumber: order.orderNumber,
      totalPaise: order.totalPaise,
      paymentStatus: order.paymentStatus,
      fulfillmentStatus: order.fulfillmentStatus,
    });
  });

  if (!recovered) {
    res.status(404).json({ error: 'No eligible cart or successful order found.' });
    return;
  }
  res.json({ cart: recovered });
});

cartsRouter.get('/recover/:token', async (req, res) => {
  const db = await store.read();
  const cart = (db.abandonedCarts ?? []).find((c) => c.recoveryToken === req.params.token);
  if (!cart || cart.status === 'expired' || cart.status === 'recovered') {
    res.status(404).json({ error: 'Recovery link is invalid or expired.' });
    return;
  }
  res.json({
    cart: {
      id: cart.id,
      sessionId: cart.sessionId,
      items: cart.items,
      subtotalPaise: cart.subtotalPaise,
      discountPaise: cart.discountPaise,
      shippingPaise: cart.shippingPaise,
      taxPaise: cart.taxPaise,
      totalPaise: cart.totalPaise,
    },
  });
});
