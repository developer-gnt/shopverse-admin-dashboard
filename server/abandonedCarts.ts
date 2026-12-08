import type { AbandonedCartRecord, FulfillmentStatus, PaymentStatus, StoreDatabase } from '../src/shared/types.ts';
import { formatINR } from '../src/shared/format.ts';
import { logger } from './logger.ts';
import { store } from './store.ts';

export const ABANDON_INACTIVITY_MS = 60 * 60 * 1000; // 1 hour of inactivity
export const CART_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000; // 30 days expiry

/**
 * Idempotently transitions active carts inactive for >= 1 hour to 'abandoned',
 * and transitions abandoned/reminder_sent carts older than 30 days to 'expired'.
 * Returns true if any cart status changed.
 */
export function sweepAbandonedCarts(db: StoreDatabase, nowMs = Date.now()): boolean {
  if (!db.abandonedCarts) db.abandonedCarts = [];
  const nowIso = new Date(nowMs).toISOString();
  let changed = false;

  for (const cart of db.abandonedCarts) {
    if (cart.status === 'active' && cart.items.length > 0) {
      const lastAct = Date.parse(cart.lastActivityAt);
      if (Number.isFinite(lastAct) && nowMs - lastAct >= ABANDON_INACTIVITY_MS) {
        cart.status = 'abandoned';
        cart.abandonedAt = cart.abandonedAt || nowIso;
        changed = true;
      }
    } else if (cart.status === 'abandoned' || cart.status === 'reminder_sent') {
      const baseTime = Date.parse(cart.abandonedAt || cart.lastActivityAt);
      if (Number.isFinite(baseTime) && nowMs - baseTime >= CART_EXPIRY_MS) {
        cart.status = 'expired';
        cart.expiredAt = cart.expiredAt || nowIso;
        changed = true;
      }
    }
  }

  return changed;
}

export function markCartRecoveredForOrder(
  db: StoreDatabase,
  opts: {
    sessionId?: string;
    customerId?: string;
    orderId: string;
    orderNumber: string;
    totalPaise: number;
    paymentStatus: PaymentStatus;
    fulfillmentStatus: FulfillmentStatus;
    now?: string;
  }
): AbandonedCartRecord | null {
  if (!db.abandonedCarts) return null;
  if (
    opts.paymentStatus === 'failed' ||
    opts.paymentStatus === 'refunded' ||
    opts.fulfillmentStatus === 'rto_returned'
  ) {
    return null;
  }

  const now = opts.now ?? new Date().toISOString();
  const match = db.abandonedCarts.find((c) => {
    if (c.status === 'recovered' || c.status === 'expired') return false;
    if (opts.sessionId && c.sessionId === opts.sessionId) return true;
    if (opts.customerId && c.customerId === opts.customerId) {
      return c.status === 'abandoned' || c.status === 'reminder_sent';
    }
    return false;
  });

  if (!match) return null;

  if (match.status === 'active') {
    // Completed checkout before 1-hour abandonment threshold
    match.status = 'recovered';
    match.recoveredAt = now;
    match.recoveredOrderId = opts.orderId;
    match.recoveredOrderNumber = opts.orderNumber;
    match.recoveredAmountPaise = opts.totalPaise;
    return match;
  }

  match.status = 'recovered';
  match.recoveredAt = now;
  match.recoveredOrderId = opts.orderId;
  match.recoveredOrderNumber = opts.orderNumber;
  match.recoveredAmountPaise = opts.totalPaise;
  return match;
}

export async function sendRecoveryEmail(params: {
  to: string;
  customerName: string;
  recoveryUrl: string;
  totalPaise: number;
}): Promise<{ deliveryStatus: 'sent' | 'not_configured' | 'failed'; errorMessage?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const fromEmail = process.env.STORE_FROM_EMAIL?.trim();

  if (!apiKey || !fromEmail) {
    return {
      deliveryStatus: 'not_configured',
      errorMessage:
        'Email service is not configured (set RESEND_API_KEY and STORE_FROM_EMAIL to send live emails).',
    };
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [params.to],
        subject: 'You left items in your ShopVerse cart',
        html: `<p>Hi ${params.customerName},</p><p>Your cart (${formatINR(
          params.totalPaise
        )}) is waiting for you.</p><p><a href="${params.recoveryUrl}">Resume your checkout</a></p>`,
      }),
    });

    if (!res.ok) {
      const bodyText = await res.text();
      return {
        deliveryStatus: 'failed',
        errorMessage: `Email provider returned ${res.status}: ${bodyText.slice(0, 140)}`,
      };
    }

    return { deliveryStatus: 'sent' };
  } catch (err) {
    return {
      deliveryStatus: 'failed',
      errorMessage: err instanceof Error ? err.message : 'Failed to reach email provider.',
    };
  }
}

export function startAbandonedCartSweepJob(): void {
  const runSweep = async () => {
    try {
      await store.transaction((db) => {
        sweepAbandonedCarts(db);
      });
    } catch (err) {
      logger.error({ err }, 'Abandoned cart sweep failed');
    }
  };

  void runSweep();
  const timer = setInterval(() => {
    void runSweep();
  }, 60_000);
  timer.unref();
}
