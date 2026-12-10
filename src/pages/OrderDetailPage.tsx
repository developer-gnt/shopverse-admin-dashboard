import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  FileText,
  Mail,
  Printer,
  ShieldAlert,
  Truck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ProductImage } from '../components/ProductImage';
import { FulfillmentStatusBadge, PaymentStatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../lib/api';
import {
  calculateDiscountPct,
  formatINR,
  sanitizeExternalUrl,
} from '../shared/format';
import type {
  FulfillmentStatus,
  OrderWithItems,
  StoreSettingsRecord,
  SupplierRecord,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

export function OrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const orderQuery = useQuery({
    queryKey: ['order-detail', id],
    queryFn: () => apiFetch<{ order: OrderWithItems }>(`/api/admin/orders/${id}`),
    enabled: Boolean(id),
    retry: false,
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers-list'],
    queryFn: () => apiFetch<{ suppliers: SupplierRecord[] }>('/api/admin/suppliers'),
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => apiFetch<{ settings: StoreSettingsRecord }>('/api/admin/settings'),
  });

  const [docModal, setDocModal] = useState<'invoice' | 'packing_slip' | null>(null);
  const order = orderQuery.data?.order;
  const storeSettings = settingsQuery.data?.settings;

  const [fulfillmentStatus, setFulfillmentStatus] = useState<FulfillmentStatus>('unfulfilled');
  const [supplierId, setSupplierId] = useState('');
  const [supplierOrderId, setSupplierOrderId] = useState('');
  const [courierName, setCourierName] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [note, setNote] = useState('');
  const [sendTrackingEmail, setSendTrackingEmail] = useState(false);

  const [reconcilePaymentId, setReconcilePaymentId] = useState('');
  const [reconcileEventId, setReconcileEventId] = useState('');

  useEffect(() => {
    if (order) {
      setFulfillmentStatus(order.fulfillmentStatus);
      setSupplierId(order.supplierId || order.items[0]?.supplierId || '');
      setSupplierOrderId(order.supplierOrderId || '');
      setCourierName(order.courierName || '');
      setTrackingNumber(order.trackingNumber || '');
      setTrackingUrl(order.trackingUrl || '');
    }
  }, [order]);

  const fulfillmentMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ order: OrderWithItems }>(`/api/admin/orders/${id}/fulfillment`, {
        method: 'PATCH',
        body: JSON.stringify({
          fulfillmentStatus,
          supplierId: supplierId || undefined,
          supplierOrderId: supplierOrderId || undefined,
          courierName: courierName || undefined,
          trackingNumber: trackingNumber || undefined,
          trackingUrl: trackingUrl || undefined,
          note: note || undefined,
          sendTrackingEmail,
        }),
      }),
    onSuccess: (data) => {
      addToast(
        'success',
        sendTrackingEmail
          ? `Fulfillment updated & tracking email queued for ${data.order.customerEmail}.`
          : `Order ${data.order.orderNumber} updated.`
      );
      setNote('');
      setSendTrackingEmail(false);
      queryClient.invalidateQueries({ queryKey: ['order-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const reconcileMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ order: OrderWithItems }>(`/api/admin/orders/${id}/reconcile`, {
        method: 'POST',
        body: JSON.stringify({
          razorpayPaymentId: reconcilePaymentId,
          eventId: reconcileEventId,
        }),
      }),
    onSuccess: () => {
      addToast('success', 'Payment reconciled against Razorpay transaction ID.');
      setReconcilePaymentId('');
      setReconcileEventId('');
      queryClient.invalidateQueries({ queryKey: ['order-detail', id] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  if (orderQuery.isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-48 animate-pulse rounded-xl bg-bg-card" />
        <div className="h-64 w-full animate-pulse rounded-2xl bg-bg-card" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="rounded-2xl border border-border-subtle bg-bg-card p-8 text-center">
        <p className="text-sm text-text-secondary">Order not found.</p>
        <Link
          to="/admin/orders"
          className="mt-4 inline-flex items-center gap-2 text-xs font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Orders
        </Link>
      </div>
    );
  }

  const totalSupplierCost = order.items.reduce(
    (acc, i) => acc + i.supplierCostPaise * i.quantity,
    0
  );
  const grossMargin =
    order.paymentStatus === 'paid'
      ? order.items.reduce(
          (acc, i) => acc + (i.sellingPricePaise - i.supplierCostPaise) * i.quantity,
          0
        )
      : 0;
  const safeTrackingUrl = sanitizeExternalUrl(order.trackingUrl);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Link
            to="/admin/orders"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-border-subtle bg-bg-card text-text-secondary hover:text-text-primary"
            aria-label="Back to orders"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-2xl font-bold text-text-primary">
                {order.orderNumber}
              </h1>
              <PaymentStatusBadge status={order.paymentStatus} />
              <FulfillmentStatusBadge status={order.fulfillmentStatus} />
            </div>
            <p className="mt-0.5 text-xs text-text-secondary">
              Placed on {new Date(order.createdAt).toLocaleString('en-IN')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setDocModal('invoice')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-card px-3.5 py-2 text-xs font-medium text-text-primary hover:border-primary/40"
          >
            <FileText className="h-3.5 w-3.5 text-primary" />
            <span>GST Invoice</span>
          </button>
          <button
            type="button"
            onClick={() => setDocModal('packing_slip')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-card px-3.5 py-2 text-xs font-medium text-text-primary hover:border-primary/40"
          >
            <ClipboardList className="h-3.5 w-3.5 text-primary" />
            <span>Packing Slip</span>
          </button>
          {safeTrackingUrl && (
            <a
              href={safeTrackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-xs font-semibold text-primary hover:bg-primary/20"
            >
              <span>Track Shipment</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      </div>

      {order.paymentStatus !== 'paid' && (
        <div className="flex items-start gap-3 rounded-2xl border border-status-warning/40 bg-status-warning/10 p-4 text-xs text-status-warning">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div className="font-semibold">Supplier Dispatch Locked</div>
            <p className="mt-0.5 text-text-secondary">
              This order&apos;s payment status is <strong>{order.paymentStatus}</strong>. Per BRD
              payment integrity rules, only verified paid orders can be forwarded to suppliers or
              marked shipped.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 8 Cols: Line Items & Timeline */}
        <div className="min-w-0 space-y-6 lg:col-span-8">
          {/* Line Items with Historical Cost Snapshots */}
          <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <h2 className="text-base font-semibold text-text-primary">
              Order Line Items &amp; Cost Snapshots
            </h2>
            <div className="mt-4 divide-y divide-border-subtle">
              {order.items.map((item) => {
                const discount = calculateDiscountPct(item.mrpPaise, item.sellingPricePaise);
                const itemMargin = (item.sellingPricePaise - item.supplierCostPaise) * item.quantity;
                return (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <ProductImage
                        src={item.imageUrl}
                        alt={item.productTitle}
                        className="h-14 w-14 rounded-xl"
                      />
                      <div className="min-w-0">
                        <div
                          title={item.productTitle}
                          className="line-clamp-2 text-sm font-medium text-text-primary"
                        >
                          {item.productTitle}
                        </div>
                        <div className="mt-1 text-xs text-text-secondary">
                          {item.variantLabel} · SKU: <span className="font-mono">{item.sku}</span> ·
                          Supplier SKU: <span className="font-mono">{item.supplierSku}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-muted">
                          Supplier: {item.supplierName} · GST {item.gstRatePct}%
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-left sm:text-right">
                      <div className="tabular-nums text-sm font-semibold text-text-primary">
                        {formatINR(item.sellingPricePaise)} × {item.quantity} ={' '}
                        {formatINR(item.sellingPricePaise * item.quantity)}
                      </div>
                      <div className="tabular-nums mt-0.5 text-[11px] text-text-muted">
                        MRP {formatINR(item.mrpPaise)}
                        {discount > 0 ? ` (${discount}% off)` : ''} · Supplier Cost{' '}
                        {formatINR(item.supplierCostPaise)}
                      </div>
                      <div className="tabular-nums mt-0.5 text-[11px] font-medium text-primary">
                        Item Gross Margin: {formatINR(itemMargin)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 space-y-1.5 border-t border-border-subtle pt-4 text-xs">
              <div className="flex justify-between text-text-secondary">
                <span>Subtotal (incl. GST {formatINR(order.gstPaise)})</span>
                <span className="tabular-nums font-medium text-text-primary">
                  {formatINR(order.subtotalPaise)}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>Shipping</span>
                <span className="tabular-nums font-medium text-text-primary">
                  {order.shippingPaise === 0 ? 'Free' : formatINR(order.shippingPaise)}
                </span>
              </div>
              <div className="flex justify-between text-text-secondary">
                <span>Historical Supplier Product Cost</span>
                <span className="tabular-nums font-medium text-text-primary">
                  {formatINR(totalSupplierCost)}
                </span>
              </div>
              <div className="flex justify-between border-t border-border-subtle pt-2 text-sm font-semibold text-text-primary">
                <span>Order Total</span>
                <span className="tabular-nums">{formatINR(order.totalPaise)}</span>
              </div>
              {order.paymentStatus === 'paid' && (
                <div className="flex justify-between text-xs font-medium text-primary">
                  <span>Realized Product Gross Margin</span>
                  <span className="tabular-nums">{formatINR(grossMargin)}</span>
                </div>
              )}
            </div>
          </section>

          {/* Fulfillment Timeline */}
          <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <h2 className="text-base font-semibold text-text-primary">Fulfillment Timeline</h2>
            <div className="mt-4 space-y-4">
              {order.timeline
                .slice()
                .reverse()
                .map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-start justify-between gap-4 border-b border-border-subtle/60 pb-3 last:border-0 last:pb-0"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <FulfillmentStatusBadge status={ev.status} />
                        <span className="text-xs text-text-muted">by {ev.actorName}</span>
                      </div>
                      <p className="mt-1.5 text-xs text-text-primary">{ev.note}</p>
                    </div>
                    <span className="tabular-nums shrink-0 text-[11px] text-text-muted">
                      {new Date(ev.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                ))}
            </div>
          </section>
        </div>

        {/* Right 4 Cols: Customer, Payment, Fulfillment Form */}
        <div className="min-w-0 space-y-6 lg:col-span-4">
          {/* Customer & Shipping */}
          <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <h2 className="text-sm font-semibold text-text-primary">Customer &amp; Shipping</h2>
            <div className="mt-3 space-y-2 text-xs text-text-secondary">
              <div className="font-medium text-text-primary">{order.customerName}</div>
              <div className="break-all">{order.customerEmail}</div>
              <div>{order.shippingAddress.phone}</div>
              <div className="border-t border-border-subtle pt-2.5 leading-relaxed">
                <div>{order.shippingAddress.line1}</div>
                {order.shippingAddress.line2 && <div>{order.shippingAddress.line2}</div>}
                <div>
                  {order.shippingAddress.city}, {order.shippingAddress.state}{' '}
                  {order.shippingAddress.postalCode}
                </div>
                <div>{order.shippingAddress.country}</div>
              </div>
            </div>
          </section>

          {/* Razorpay Payment Info */}
          <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <h2 className="text-sm font-semibold text-text-primary">Payment Verification</h2>
            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-text-muted">Gateway</dt>
                <dd className="truncate font-medium text-text-primary">{order.paymentGateway}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-text-muted">Razorpay Order ID</dt>
                <dd className="truncate font-mono text-text-primary" title={order.razorpayOrderId}>
                  {order.razorpayOrderId}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-text-muted">Razorpay Payment ID</dt>
                <dd
                  className="truncate font-mono text-text-primary"
                  title={order.razorpayPaymentId || 'Not captured'}
                >
                  {order.razorpayPaymentId || 'Not captured'}
                </dd>
              </div>
            </dl>

            {order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded' && (
              <form
                className="mt-4 space-y-2.5 border-t border-border-subtle pt-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  reconcileMutation.mutate();
                }}
              >
                <div className="text-xs font-medium text-text-primary">
                  Reconcile Verified Payment
                </div>
                <input
                  type="text"
                  required
                  value={reconcilePaymentId}
                  onChange={(e) => setReconcilePaymentId(e.target.value)}
                  placeholder="pay_Qz91B..."
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                />
                <input
                  type="text"
                  required
                  value={reconcileEventId}
                  onChange={(e) => setReconcileEventId(e.target.value)}
                  placeholder="Webhook Event ID (evt_...)"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                />
                <button
                  type="submit"
                  disabled={reconcileMutation.isPending}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary/15 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/25"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Verify &amp; Reconcile Payment
                </button>
              </form>
            )}
          </section>

          {/* Supplier & Courier Fulfillment Form */}
          <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-semibold text-text-primary">
                Supplier &amp; Courier Dispatch
              </h2>
            </div>

            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                fulfillmentMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Fulfillment Status
                </label>
                <select
                  value={fulfillmentStatus}
                  onChange={(e) => setFulfillmentStatus(e.target.value as FulfillmentStatus)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  <option value="unfulfilled">Unfulfilled</option>
                  <option value="sent_to_supplier" disabled={order.paymentStatus !== 'paid'}>
                    Sent to Supplier
                  </option>
                  <option value="shipped" disabled={order.paymentStatus !== 'paid'}>
                    Shipped
                  </option>
                  <option value="delivered" disabled={order.paymentStatus !== 'paid'}>
                    Delivered
                  </option>
                  <option value="rto_returned">RTO Returned</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Assigned Supplier
                </label>
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  <option value="">Select supplier</option>
                  {(suppliersQuery.data?.suppliers ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Supplier Order / PO ID
                </label>
                <input
                  type="text"
                  value={supplierOrderId}
                  onChange={(e) => setSupplierOrderId(e.target.value)}
                  placeholder="PO-SNC-88412"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Courier Partner
                </label>
                <input
                  type="text"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="Delhivery Air / BlueDart"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  AWB / Tracking Number
                </label>
                <input
                  type="text"
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder="DLV77289104IN"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Tracking URL
                </label>
                <input
                  type="url"
                  value={trackingUrl}
                  onChange={(e) => setTrackingUrl(e.target.value)}
                  placeholder="https://www.delhivery.com/track/..."
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Timeline Note (Optional)
                </label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Dispatched via express air..."
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={sendTrackingEmail}
                  onChange={(e) => setSendTrackingEmail(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                <Mail className="h-3.5 w-3.5 text-primary" />
                <span>Send tracking email to customer</span>
              </label>

              {order.trackingEmailSentAt && (
                <p className="text-[11px] text-status-success">
                  Last tracking email sent:{' '}
                  {new Date(order.trackingEmailSentAt).toLocaleString('en-IN')}
                </p>
              )}

              <button
                type="submit"
                disabled={fulfillmentMutation.isPending}
                className="w-full rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {fulfillmentMutation.isPending ? 'Updating...' : 'Save Fulfillment Update'}
              </button>
            </form>
          </section>
        </div>
      </div>

      {/* Printable GST Tax Invoice / Packing Slip Modal */}
      {docModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border-subtle bg-white p-6 text-slate-900 shadow-2xl">
            <div className="no-print mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold">
                {docModal === 'invoice'
                  ? `GST Tax Invoice · ${order.orderNumber}`
                  : `Packing Slip · ${order.orderNumber}`}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDocModal(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Close
                </button>
              </div>
            </div>

            {docModal === 'invoice' ? (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap justify-between gap-4 border-b border-slate-300 pb-3">
                  <div>
                    <div className="text-base font-bold">
                      {storeSettings?.legalEntityName || 'ShopVerse Commerce Pvt. Ltd.'}
                    </div>
                    <div className="text-slate-600">
                      {storeSettings?.businessAddress || 'Mumbai, Maharashtra'}
                    </div>
                    <div className="mt-1 font-mono text-[11px]">
                      GSTIN: {storeSettings?.gstin || '27AABCS1429B1Z5'}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-bold uppercase tracking-wide">Tax Invoice</div>
                    <div className="font-mono font-semibold">
                      INV-{order.orderNumber.replace('#', '')}
                    </div>
                    <div className="text-slate-600">
                      Order Date: {new Date(order.createdAt).toLocaleDateString('en-IN')}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 rounded-lg border border-slate-200 p-3">
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      Billed &amp; Shipped To
                    </div>
                    <div className="mt-1 font-bold">{order.shippingAddress.recipientName}</div>
                    <div>{order.shippingAddress.line1}</div>
                    <div>
                      {order.shippingAddress.city}, {order.shippingAddress.state}{' '}
                      {order.shippingAddress.postalCode}
                    </div>
                    <div>Phone: {order.shippingAddress.phone}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      Supply Type
                    </div>
                    <div className="mt-1 font-semibold">
                      {order.shippingAddress.state.toLowerCase() === 'maharashtra'
                        ? 'Intra-State (CGST + SGST)'
                        : 'Inter-State (IGST)'}
                    </div>
                    <div className="mt-1 text-slate-600">
                      Payment: {order.paymentGateway} ({order.paymentStatus.toUpperCase()})
                    </div>
                  </div>
                </div>

                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-300 text-[11px] uppercase text-slate-600">
                      <th className="py-2">Item &amp; SKU</th>
                      <th className="py-2 text-center">Qty</th>
                      <th className="py-2 text-right">Taxable Value</th>
                      <th className="py-2 text-right">GST</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {order.items.map((item) => {
                      const lineTotal = item.sellingPricePaise * item.quantity;
                      const gst = Math.round(
                        (lineTotal * item.gstRatePct) / (100 + item.gstRatePct)
                      );
                      const taxable = lineTotal - gst;
                      return (
                        <tr key={item.id}>
                          <td className="py-2">
                            <div className="font-semibold">{item.productTitle}</div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {item.sku} · {item.variantLabel}
                            </div>
                          </td>
                          <td className="py-2 text-center">{item.quantity}</td>
                          <td className="py-2 text-right tabular-nums">{formatINR(taxable)}</td>
                          <td className="py-2 text-right tabular-nums">
                            {formatINR(gst)} ({item.gstRatePct}%)
                          </td>
                          <td className="py-2 text-right font-semibold tabular-nums">
                            {formatINR(lineTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>

                <div className="ml-auto w-64 space-y-1 border-t border-slate-300 pt-2 text-xs">
                  <div className="flex justify-between">
                    <span>Subtotal (incl. GST)</span>
                    <span className="tabular-nums">{formatINR(order.subtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>
                      {order.shippingAddress.state.toLowerCase() === 'maharashtra'
                        ? 'CGST + SGST Included'
                        : 'IGST Included'}
                    </span>
                    <span className="tabular-nums">{formatINR(order.gstPaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Shipping</span>
                    <span className="tabular-nums">{formatINR(order.shippingPaise)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-300 pt-1 text-sm font-bold">
                    <span>Grand Total</span>
                    <span className="tabular-nums">{formatINR(order.totalPaise)}</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="flex justify-between border-b border-slate-300 pb-3">
                  <div>
                    <div className="text-base font-bold">PACKING SLIP</div>
                    <div className="font-mono font-semibold">{order.orderNumber}</div>
                  </div>
                  <div className="text-right">
                    <div>Courier: {order.courierName || 'Unassigned'}</div>
                    <div className="font-mono font-semibold">
                      AWB: {order.trackingNumber || 'Pending'}
                    </div>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 p-3">
                  <div className="text-[10px] font-semibold uppercase text-slate-500">Ship To</div>
                  <div className="mt-1 font-bold">{order.shippingAddress.recipientName}</div>
                  <div>{order.shippingAddress.line1}</div>
                  <div>
                    {order.shippingAddress.city}, {order.shippingAddress.state} -{' '}
                    {order.shippingAddress.postalCode}
                  </div>
                  <div>Phone: {order.shippingAddress.phone}</div>
                </div>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-300 text-[11px] uppercase text-slate-600">
                      <th className="py-2">SKU</th>
                      <th className="py-2">Product &amp; Variant</th>
                      <th className="py-2 text-right">Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {order.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 font-mono">{item.sku}</td>
                        <td className="py-2">
                          {item.productTitle} ({item.variantLabel})
                        </td>
                        <td className="py-2 text-right font-bold">{item.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
