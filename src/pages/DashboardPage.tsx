import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  Coins,
  Download,
  ExternalLink,
  Filter,
  MoreVertical,
  Package,
  Printer,
  Share2,
  ShoppingCart,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CustomerInsightsChart } from '../components/charts/CustomerInsightsChart';
import {
  RevenueGrowthChart,
  type GranularityOption,
} from '../components/charts/RevenueGrowthChart';
import { ProductImage } from '../components/ProductImage';
import { FulfillmentStatusBadge, PaymentStatusBadge } from '../components/StatusBadge';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatINR, formatNumberIN, getInitials, sanitizeExternalUrl } from '../shared/format';
import type {
  CustomerInsightsResponse,
  DashboardOverviewResponse,
  FulfillmentStatus,
  OrderWithItems,
  PaymentStatus,
  RevenueSeriesPoint,
  SupplierRecord,
} from '../shared/types';
import { DATE_RANGE_LABELS, type DateRangeOption, useUiStore } from '../store/useUiStore';

export function DashboardPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { dateRange, setDateRange, addToast } = useUiStore();

  useEffect(() => {
    const rangeParam = searchParams.get('range') as DateRangeOption | null;
    if (rangeParam && rangeParam in DATE_RANGE_LABELS) {
      setDateRange(rangeParam);
    }
  }, [searchParams, setDateRange]);

  const [granularity, setGranularity] = useState<GranularityOption>('weekly');
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false);
  const [filterBarOpen, setFilterBarOpen] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<'all' | FulfillmentStatus>('all');
  const [tableSearch, setTableSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'amount_desc' | 'amount_asc'>('newest');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [openActionId, setOpenActionId] = useState<string | null>(null);
  const [fulfillModalOrder, setFulfillModalOrder] = useState<OrderWithItems | null>(null);
  const [modalStatus, setModalStatus] = useState<FulfillmentStatus>('sent_to_supplier');
  const [modalSupplierId, setModalSupplierId] = useState('');
  const [modalSupplierOrderId, setModalSupplierOrderId] = useState('');
  const [modalCourier, setModalCourier] = useState('');
  const [modalTrackingNumber, setModalTrackingNumber] = useState('');
  const [modalTrackingUrl, setModalTrackingUrl] = useState('');

  const pageSize = 6;

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', dateRange],
    queryFn: () =>
      apiFetch<DashboardOverviewResponse>(`/api/admin/dashboard/overview?range=${dateRange}`),
  });

  const revenueQuery = useQuery({
    queryKey: ['dashboard-revenue', granularity],
    queryFn: () =>
      apiFetch<{ granularity: string; series: RevenueSeriesPoint[] }>(
        `/api/admin/dashboard/revenue?granularity=${granularity}`
      ),
  });

  const customerInsightsQuery = useQuery({
    queryKey: ['dashboard-customers', dateRange],
    queryFn: () =>
      apiFetch<CustomerInsightsResponse>(`/api/admin/dashboard/customers?range=${dateRange}`),
  });

  const ordersQuery = useQuery({
    queryKey: ['orders', dateRange, paymentFilter, fulfillmentFilter, tableSearch],
    queryFn: () => {
      const params = new URLSearchParams({
        range: dateRange,
        paymentStatus: paymentFilter,
        fulfillmentStatus: fulfillmentFilter,
        search: tableSearch,
      });
      return apiFetch<{ orders: OrderWithItems[] }>(`/api/admin/orders?${params.toString()}`);
    },
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers-list'],
    queryFn: () => apiFetch<{ suppliers: SupplierRecord[] }>('/api/admin/suppliers'),
  });

  const updateFulfillmentMutation = useMutation({
    mutationFn: (payload: {
      orderId: string;
      fulfillmentStatus: FulfillmentStatus;
      supplierId?: string;
      supplierOrderId?: string;
      courierName?: string;
      trackingNumber?: string;
      trackingUrl?: string;
    }) =>
      apiFetch<{ order: OrderWithItems }>(`/api/admin/orders/${payload.orderId}/fulfillment`, {
        method: 'PATCH',
        body: JSON.stringify({
          fulfillmentStatus: payload.fulfillmentStatus,
          supplierId: payload.supplierId || undefined,
          supplierOrderId: payload.supplierOrderId || undefined,
          courierName: payload.courierName || undefined,
          trackingNumber: payload.trackingNumber || undefined,
          trackingUrl: payload.trackingUrl || undefined,
        }),
      }),
    onSuccess: (data) => {
      addToast('success', `Order ${data.order.orderNumber} fulfillment updated.`);
      setFulfillModalOrder(null);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => {
      addToast('error', err.message);
    },
  });

  const sortedOrders = useMemo(() => {
    const list = [...(ordersQuery.data?.orders ?? [])];
    if (sortBy === 'amount_desc') {
      list.sort((a, b) => b.totalPaise - a.totalPaise);
    } else if (sortBy === 'amount_asc') {
      list.sort((a, b) => a.totalPaise - b.totalPaise);
    } else {
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    return list;
  }, [ordersQuery.data?.orders, sortBy]);

  const totalPages = Math.max(1, Math.ceil(sortedOrders.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = sortedOrders.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleShare = async () => {
    const url = `${window.location.origin}/admin?range=${dateRange}`;
    try {
      await navigator.clipboard.writeText(url);
      addToast('success', 'Dashboard report link copied to clipboard.');
    } catch {
      addToast('info', `Share URL: ${url}`);
    }
  };

  const handleDownloadCsv = (ordersSubset?: OrderWithItems[]) => {
    const targetOrders = ordersSubset && ordersSubset.length > 0 ? ordersSubset : sortedOrders;
    downloadCsv(
      `shopverse-analytics-${dateRange}.csv`,
      [
        'Order Number',
        'Order Date',
        'Customer Name',
        'Customer Email',
        'Items',
        'Total (INR)',
        'Payment Status',
        'Fulfillment Status',
        'Supplier',
        'Courier',
        'Tracking Number',
      ],
      targetOrders.map((o) => [
        o.orderNumber,
        new Date(o.createdAt).toLocaleDateString('en-IN'),
        o.customerName,
        o.customerEmail,
        o.items.map((i) => `${i.productTitle} x${i.quantity}`).join('; '),
        (o.totalPaise / 100).toFixed(2),
        o.paymentStatus,
        o.fulfillmentStatus,
        o.supplierName || '',
        o.courierName || '',
        o.trackingNumber || '',
      ])
    );
    addToast('success', `Exported ${targetOrders.length} orders to CSV.`);
    setDownloadMenuOpen(false);
  };

  const openFulfillModal = (order: OrderWithItems) => {
    setOpenActionId(null);
    setFulfillModalOrder(order);
    setModalStatus(order.fulfillmentStatus);
    setModalSupplierId(order.supplierId || order.items[0]?.supplierId || '');
    setModalSupplierOrderId(order.supplierOrderId || '');
    setModalCourier(order.courierName || '');
    setModalTrackingNumber(order.trackingNumber || '');
    setModalTrackingUrl(order.trackingUrl || '');
  };

  const toggleSelectAllPage = () => {
    const next = new Set(selectedIds);
    const allSelected = pagedOrders.length > 0 && pagedOrders.every((o) => next.has(o.id));
    if (allSelected) {
      pagedOrders.forEach((o) => next.delete(o.id));
    } else {
      pagedOrders.forEach((o) => next.add(o.id));
    }
    setSelectedIds(next);
  };

  const toggleSelectRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const overview = overviewQuery.data;

  const kpiCards = [
    {
      title: 'Total Orders',
      to: '/admin/orders',
      value: overview ? formatNumberIN(overview.totalOrders) : '—',
      subtext: overview
        ? `${formatNumberIN(overview.ordersInPeriod)} in ${DATE_RANGE_LABELS[dateRange].toLowerCase()}`
        : 'Loading...',
      delta: overview?.ordersDeltaPct ?? 0,
      icon: ShoppingCart,
      iconBg: 'bg-primary text-bg-main',
    },
    {
      title: 'Total Customers',
      to: '/admin/customers',
      value: overview ? formatNumberIN(overview.totalCustomers) : '—',
      subtext: overview
        ? `${formatNumberIN(overview.newCustomersInPeriod)} new accounts`
        : 'Loading...',
      delta: overview?.customersDeltaPct ?? 0,
      icon: Users,
      iconBg: 'bg-bg-card-secondary text-primary-light border border-border-subtle',
    },
    {
      title: 'Orders Fulfilled',
      to: '/admin/orders?tab=delivered',
      value: overview ? formatNumberIN(overview.ordersFulfilled) : '—',
      subtext: overview
        ? `${formatNumberIN(overview.fulfilledInPeriod)} shipped or delivered`
        : 'Loading...',
      delta: overview?.fulfilledDeltaPct ?? 0,
      icon: Package,
      iconBg: 'bg-primary text-bg-main',
    },
    {
      title: 'Total Revenue',
      to: '/admin/reports',
      value: overview ? formatINR(overview.totalRevenuePaise) : '—',
      subtext: overview
        ? `Gross profit ${formatINR(overview.grossProfitPaise)} (paid orders)`
        : 'Loading...',
      delta: overview?.revenueDeltaPct ?? 0,
      icon: Coins,
      iconBg: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Title & Action Buttons */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Business Analytics
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Full overview of your store performance and key metrics
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleShare}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Share2 className="h-3.5 w-3.5 text-text-secondary" />
            <span>Share</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5 text-text-secondary" />
            <span>Print</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setDownloadMenuOpen((v) => !v)}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            {downloadMenuOpen && (
              <div className="absolute right-0 z-30 mt-2 w-44 rounded-xl border border-border-subtle bg-bg-card p-1.5 shadow-xl">
                <button
                  type="button"
                  onClick={() => handleDownloadCsv()}
                  className="block w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-text-primary hover:bg-bg-card-secondary"
                >
                  Export CSV Report
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDownloadMenuOpen(false);
                    window.print();
                  }}
                  className="block w-full rounded-lg px-3 py-2 text-left text-xs font-medium text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                >
                  Save as PDF (Print)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Four Analytics Summary Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          const isPositive = card.delta >= 0;
          return (
            <Link
              key={card.title}
              to={card.to}
              className="print-card group flex h-full flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 transition-all hover:border-primary/50 hover:bg-bg-card-secondary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105 ${card.iconBg}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-text-secondary transition-colors group-hover:text-text-primary">
                    {card.title}
                  </div>
                  {overviewQuery.isLoading ? (
                    <div className="mt-2 h-7 w-24 animate-pulse rounded bg-bg-card-secondary" />
                  ) : (
                    <div className="tabular-nums mt-1 truncate text-2xl font-bold tracking-tight text-text-primary">
                      {card.value}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-text-muted">{card.subtext}</span>
                <span
                  className={`tabular-nums inline-flex shrink-0 items-center gap-0.5 font-semibold ${
                    isPositive ? 'text-status-success' : 'text-status-error'
                  }`}
                >
                  {isPositive ? (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDownRight className="h-3.5 w-3.5" />
                  )}
                  {Math.abs(card.delta)}%
                </span>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <RevenueGrowthChart
            series={revenueQuery.data?.series ?? []}
            granularity={granularity}
            onGranularityChange={setGranularity}
            isLoading={revenueQuery.isLoading}
          />
        </div>
        <div className="min-w-0 lg:col-span-4">
          <CustomerInsightsChart
            data={customerInsightsQuery.data}
            isLoading={customerInsightsQuery.isLoading}
          />
        </div>
      </div>

      {/* Recent Orders Table */}
      <section className="print-card rounded-2xl border border-border-subtle bg-bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-text-primary">Recent Orders</h2>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() =>
                  handleDownloadCsv(sortedOrders.filter((o) => selectedIds.has(o.id)))
                }
                className="no-print inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
              >
                <Download className="h-3.5 w-3.5" />
                Export Selected ({selectedIds.size})
              </button>
            )}
          </div>

          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFilterBarOpen((v) => !v)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-colors ${
                filterBarOpen
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border-subtle bg-bg-card-secondary text-text-primary hover:border-primary/40'
              }`}
            >
              <span>Filter</span>
              <Filter className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {filterBarOpen && (
          <div className="no-print grid grid-cols-1 gap-3 border-b border-border-subtle bg-bg-header/60 px-5 py-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="search"
              value={tableSearch}
              onChange={(e) => {
                setTableSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Filter order #, SKU, customer..."
              className="rounded-xl border border-border-subtle bg-bg-card px-3 py-2 text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-primary"
            />
            <select
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value as 'all' | PaymentStatus);
                setPage(1);
              }}
              className="rounded-xl border border-border-subtle bg-bg-card px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">All Payment Statuses</option>
              <option value="paid">Paid</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
            <select
              value={fulfillmentFilter}
              onChange={(e) => {
                setFulfillmentFilter(e.target.value as 'all' | FulfillmentStatus);
                setPage(1);
              }}
              className="rounded-xl border border-border-subtle bg-bg-card px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">All Fulfillment Statuses</option>
              <option value="unfulfilled">Unfulfilled</option>
              <option value="sent_to_supplier">Sent to Supplier</option>
              <option value="shipped">Shipped</option>
              <option value="delivered">Delivered</option>
              <option value="rto_returned">RTO Returned</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="rounded-xl border border-border-subtle bg-bg-card px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="newest">Sort: Newest First</option>
              <option value="amount_desc">Sort: Highest Price</option>
              <option value="amount_asc">Sort: Lowest Price</option>
            </select>
          </div>
        )}

        <div className={`overflow-x-auto ${openActionId && pagedOrders.length <= 2 ? 'pb-24' : ''}`}>
          <table className="w-full min-w-[880px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-10 px-4 py-3.5 align-middle">
                  <input
                    type="checkbox"
                    aria-label="Select all orders on page"
                    checked={
                      pagedOrders.length > 0 && pagedOrders.every((o) => selectedIds.has(o.id))
                    }
                    onChange={toggleSelectAllPage}
                    className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                  />
                </th>
                <th className="px-3 py-3.5 align-middle">Order ID</th>
                <th className="px-3 py-3.5 align-middle">Product</th>
                <th className="px-3 py-3.5 align-middle">Customer</th>
                <th className="px-3 py-3.5 text-right align-middle">Price</th>
                <th className="px-3 py-3.5 align-middle">Payment</th>
                <th className="px-3 py-3.5 align-middle">Fulfillment</th>
                <th className="no-print px-4 py-3.5 text-right align-middle">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {ordersQuery.isLoading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="px-5 py-4">
                      <div className="h-10 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-sm text-text-muted">
                    No orders match the current filters.
                  </td>
                </tr>
              ) : (
                pagedOrders.map((order, idx) => {
                  const firstItem = order.items[0];
                  const extraCount = order.items.length - 1;
                  const safeTracking = sanitizeExternalUrl(order.trackingUrl);
                  const openUpwards = idx >= pagedOrders.length - 2 && idx > 0;

                  return (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-bg-card-secondary/50"
                    >
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          aria-label={`Select order ${order.orderNumber}`}
                          checked={selectedIds.has(order.id)}
                          onChange={() => toggleSelectRow(order.id)}
                          className="h-4 w-4 rounded border-border-subtle accent-primary"
                        />
                      </td>
                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <Link
                          to={`/admin/orders/${order.id}`}
                          className="font-mono text-xs font-semibold text-text-primary hover:text-primary whitespace-nowrap"
                        >
                          {order.orderNumber}
                        </Link>
                      </td>
                      <td className="px-4 py-3.5">
                        {firstItem ? (
                          <div className="flex items-center gap-3">
                            <ProductImage
                              src={firstItem.imageUrl}
                              alt={firstItem.productTitle}
                              className="h-10 w-10 rounded-lg"
                            />
                            <div className="min-w-0 max-w-[230px]">
                              <div
                                title={firstItem.productTitle}
                                className="line-clamp-2 text-xs font-medium text-text-primary"
                              >
                                {firstItem.productTitle}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-text-muted">
                                Qty: {String(firstItem.quantity).padStart(2, '0')} ·{' '}
                                {firstItem.sku}
                                {extraCount > 0 ? ` (+${extraCount} more)` : ''}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-text-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          {order.customerAvatarUrl ? (
                            <img
                              src={order.customerAvatarUrl}
                              alt={order.customerName}
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bg-card-secondary text-xs font-semibold text-primary-light">
                              {getInitials(order.customerName)}
                            </div>
                          )}
                          <div className="min-w-0 max-w-[170px]">
                            <div className="truncate text-xs font-medium text-text-primary">
                              {order.customerName}
                            </div>
                            <div className="truncate text-[11px] text-text-muted">
                              {order.customerEmail}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatINR(order.totalPaise)}
                      </td>
                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="text-[11px] text-text-secondary">
                            {order.paymentGateway}
                          </span>
                          <PaymentStatusBadge status={order.paymentStatus} />
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <FulfillmentStatusBadge status={order.fulfillmentStatus} />
                      </td>
                      <td className="no-print relative px-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            setOpenActionId(openActionId === order.id ? null : order.id)
                          }
                          aria-label={`Actions for ${order.orderNumber}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>

                        {openActionId === order.id && (
                          <div
                            className={`absolute right-4 z-30 w-44 rounded-xl border border-border-subtle bg-bg-header p-1.5 text-left shadow-xl ${
                              openUpwards ? 'bottom-12' : 'top-12'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenActionId(null);
                                navigate(`/admin/orders/${order.id}`);
                              }}
                              className="block w-full rounded-lg px-3 py-2 text-xs font-medium text-text-primary hover:bg-bg-card-secondary"
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              onClick={() => openFulfillModal(order)}
                              className="block w-full rounded-lg px-3 py-2 text-xs font-medium text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              Update Fulfillment
                            </button>
                            {safeTracking ? (
                              <a
                                href={safeTracking}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => setOpenActionId(null)}
                                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-primary hover:bg-bg-card-secondary"
                              >
                                <span>View Tracking</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenActionId(null);
                                  navigate(`/admin/orders/${order.id}`);
                                }}
                                className="block w-full rounded-lg px-3 py-2 text-xs text-text-muted hover:bg-bg-card-secondary"
                              >
                                Add Tracking Info
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle px-5 py-3 text-xs text-text-secondary">
          <span className="tabular-nums">
            Showing {pagedOrders.length} of {sortedOrders.length} orders
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-border-subtle bg-bg-card-secondary px-3 py-1.5 font-medium text-text-primary disabled:opacity-40"
            >
              Previous
            </button>
            <span className="tabular-nums px-2">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-border-subtle bg-bg-card-secondary px-3 py-1.5 font-medium text-text-primary disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {/* Quick Fulfillment Modal */}
      {fulfillModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <h3 className="text-lg font-semibold text-text-primary">
              Update Fulfillment · {fulfillModalOrder.orderNumber}
            </h3>
            <p className="mt-1 text-xs text-text-secondary">
              Payment Status:{' '}
              <span className="font-semibold uppercase text-text-primary">
                {fulfillModalOrder.paymentStatus}
              </span>
              {fulfillModalOrder.paymentStatus !== 'paid' &&
                ' — Only verified paid orders can be sent to suppliers.'}
            </p>

            <form
              className="mt-5 space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                updateFulfillmentMutation.mutate({
                  orderId: fulfillModalOrder.id,
                  fulfillmentStatus: modalStatus,
                  supplierId: modalSupplierId,
                  supplierOrderId: modalSupplierOrderId,
                  courierName: modalCourier,
                  trackingNumber: modalTrackingNumber,
                  trackingUrl: modalTrackingUrl,
                });
              }}
            >
              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                  Fulfillment Status
                </label>
                <select
                  value={modalStatus}
                  onChange={(e) => setModalStatus(e.target.value as FulfillmentStatus)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                >
                  <option value="unfulfilled">Unfulfilled</option>
                  <option value="sent_to_supplier">Sent to Supplier</option>
                  <option value="shipped">Shipped</option>
                  <option value="delivered">Delivered</option>
                  <option value="rto_returned">RTO Returned</option>
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                    Supplier
                  </label>
                  <select
                    value={modalSupplierId}
                    onChange={(e) => setModalSupplierId(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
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
                  <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                    Supplier PO / Order ID
                  </label>
                  <input
                    type="text"
                    value={modalSupplierOrderId}
                    onChange={(e) => setModalSupplierOrderId(e.target.value)}
                    placeholder="PO-SNC-88412"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                    Courier Name
                  </label>
                  <input
                    type="text"
                    value={modalCourier}
                    onChange={(e) => setModalCourier(e.target.value)}
                    placeholder="Delhivery Air / BlueDart"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                    AWB / Tracking Number
                  </label>
                  <input
                    type="text"
                    value={modalTrackingNumber}
                    onChange={(e) => setModalTrackingNumber(e.target.value)}
                    placeholder="DLV77289104IN"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                  Tracking URL
                </label>
                <input
                  type="url"
                  value={modalTrackingUrl}
                  onChange={(e) => setModalTrackingUrl(e.target.value)}
                  placeholder="https://www.delhivery.com/track/..."
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="flex justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setFulfillModalOrder(null)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs font-medium text-text-secondary hover:text-text-primary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateFulfillmentMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {updateFulfillmentMutation.isPending ? 'Saving...' : 'Save Fulfillment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
