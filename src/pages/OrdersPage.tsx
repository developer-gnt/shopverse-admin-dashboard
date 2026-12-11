import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  Filter,
  Hourglass,
  MoreVertical,
  Plus,
  Search,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ProductImage } from '../components/ProductImage';
import { FulfillmentStatusBadge, PaymentStatusBadge } from '../components/StatusBadge';
import { apiFetch, downloadCsv } from '../lib/api';
import {
  formatINR,
  formatNumberIN,
  getInitials,
  sanitizeExternalUrl,
} from '../shared/format';
import type {
  FulfillmentStatus,
  OrderWithItems,
  PaymentStatus,
  ProductWithVariants,
  PublicUser,
  SupplierRecord,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface OrdersSummaryCounts {
  total: number;
  unfulfilled: number;
  sentToSupplier: number;
  shipped: number;
  delivered: number;
  rtoReturned: number;
  pendingPayment: number;
  failedOrRefunded: number;
}

interface OrdersResponse {
  orders: OrderWithItems[];
  summary: OrdersSummaryCounts;
}

type OrderTabId =
  | 'all'
  | 'unfulfilled'
  | 'sent_to_supplier'
  | 'shipped'
  | 'delivered'
  | 'rto_returned'
  | 'pending_payment'
  | 'failed_or_refunded';

export function OrdersPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const initialTab = (searchParams.get('tab') as OrderTabId | null) || 'all';
  const [activeTab, setActiveTab] = useState<OrderTabId>(initialTab);
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | FulfillmentStatus>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7d' | '30d' | '90d' | '1y'>('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'amount_desc' | 'amount_asc'>('newest');
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);

  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Quick Fulfillment modal state
  const [fulfillOrder, setFulfillOrder] = useState<OrderWithItems | null>(null);
  const [fulfillStatus, setFulfillStatus] = useState<FulfillmentStatus>('sent_to_supplier');
  const [fulfillSupplierId, setFulfillSupplierId] = useState('');
  const [fulfillPoId, setFulfillPoId] = useState('');
  const [fulfillCourier, setFulfillCourier] = useState('');
  const [fulfillTrackingNumber, setFulfillTrackingNumber] = useState('');
  const [fulfillTrackingUrl, setFulfillTrackingUrl] = useState('');

  // Create Order modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [createCustomerId, setCreateCustomerId] = useState('');
  const [createVariantId, setCreateVariantId] = useState('');
  const [createQty, setCreateQty] = useState(1);
  const [createLine1, setCreateLine1] = useState('');
  const [createCity, setCreateCity] = useState('');
  const [createState, setCreateState] = useState('');
  const [createPostal, setCreatePostal] = useState('');
  const [createPhone, setCreatePhone] = useState('');

  const effectivePaymentFilter =
    activeTab === 'pending_payment'
      ? 'pending'
      : activeTab === 'failed_or_refunded'
        ? 'failed_or_refunded'
        : paymentFilter;

  const effectiveFulfillmentFilter =
    activeTab === 'unfulfilled' ||
    activeTab === 'sent_to_supplier' ||
    activeTab === 'shipped' ||
    activeTab === 'delivered' ||
    activeTab === 'rto_returned'
      ? activeTab
      : statusFilter;

  const ordersQuery = useQuery({
    queryKey: [
      'orders-page',
      effectivePaymentFilter,
      effectiveFulfillmentFilter,
      dateFilter,
      supplierFilter,
      search,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        range: dateFilter,
        paymentStatus: effectivePaymentFilter,
        fulfillmentStatus: effectiveFulfillmentFilter,
        supplierId: supplierFilter,
        search,
      });
      return apiFetch<OrdersResponse>(`/api/admin/orders?${params.toString()}`);
    },
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers-list'],
    queryFn: () => apiFetch<{ suppliers: SupplierRecord[] }>('/api/admin/suppliers'),
  });

  const customersQuery = useQuery({
    queryKey: ['customers-for-order'],
    queryFn: () => apiFetch<{ customers: PublicUser[] }>('/api/admin/customers'),
    enabled: createOpen,
  });

  const productsQuery = useQuery({
    queryKey: ['products-for-order'],
    queryFn: () => apiFetch<{ products: ProductWithVariants[] }>('/api/admin/products'),
    enabled: createOpen,
  });

  const updateFulfillmentMutation = useMutation({
    mutationFn: () => {
      if (!fulfillOrder) throw new Error('No order selected');
      return apiFetch<{ order: OrderWithItems }>(
        `/api/admin/orders/${fulfillOrder.id}/fulfillment`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            fulfillmentStatus: fulfillStatus,
            supplierId: fulfillSupplierId || undefined,
            supplierOrderId: fulfillPoId || undefined,
            courierName: fulfillCourier || undefined,
            trackingNumber: fulfillTrackingNumber || undefined,
            trackingUrl: fulfillTrackingUrl || undefined,
          }),
        }
      );
    },
    onSuccess: (data) => {
      addToast('success', `Order ${data.order.orderNumber} updated.`);
      setFulfillOrder(null);
      queryClient.invalidateQueries({ queryKey: ['orders-page'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const createOrderMutation = useMutation({
    mutationFn: () => {
      const targetCustomerId = createCustomerId || selectedCustomerObj?.id || '';
      const targetVariantId = createVariantId || selectedVariantObj?.id || '';
      return apiFetch<{ order: OrderWithItems }>('/api/admin/orders', {
        method: 'POST',
        body: JSON.stringify({
          customerId: targetCustomerId,
          items: [{ variantId: targetVariantId, quantity: createQty }],
          shippingAddress:
            createLine1.trim() && createCity.trim() && createState.trim() && createPostal.trim()
              ? {
                  recipientName:
                    customersQuery.data?.customers.find((c) => c.id === targetCustomerId)?.name ||
                    'Customer',
                  phone: createPhone || '+91 98000 00000',
                  line1: createLine1,
                  city: createCity,
                  state: createState,
                  postalCode: createPostal,
                }
              : undefined,
        }),
      });
    },
    onSuccess: (data) => {
      addToast(
        'success',
        `Order ${data.order.orderNumber} created (Pending Razorpay verification).`
      );
      setCreateOpen(false);
      setCreateQty(1);
      setCreateLine1('');
      setCreateCity('');
      setCreateState('');
      setCreatePostal('');
      queryClient.invalidateQueries({ queryKey: ['orders-page'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const sortedOrders = useMemo(() => {
    const list = [...(ordersQuery.data?.orders ?? [])];
    if (sortBy === 'amount_desc') list.sort((a, b) => b.totalPaise - a.totalPaise);
    else if (sortBy === 'amount_asc') list.sort((a, b) => a.totalPaise - b.totalPaise);
    else list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return list;
  }, [ordersQuery.data?.orders, sortBy]);

  const summary = ordersQuery.data?.summary ?? {
    total: 0,
    unfulfilled: 0,
    sentToSupplier: 0,
    shipped: 0,
    delivered: 0,
    rtoReturned: 0,
    pendingPayment: 0,
    failedOrRefunded: 0,
  };

  const totalOrdersCount = sortedOrders.length;
  const totalPages = Math.max(1, Math.ceil(totalOrdersCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedOrders = sortedOrders.slice(startIdx, startIdx + rowsPerPage);

  const handleExport = (subset?: OrderWithItems[]) => {
    const target = subset && subset.length > 0 ? subset : sortedOrders;
    downloadCsv(
      `shopverse-orders-${activeTab}.csv`,
      [
        'Order ID',
        'Customer Name',
        'Customer Email',
        'Products',
        'Amount (INR)',
        'Payment Gateway',
        'Payment Status',
        'Fulfillment Status',
        'Supplier',
        'Courier',
        'Order Date',
      ],
      target.map((o) => [
        o.orderNumber,
        o.customerName,
        o.customerEmail,
        o.items.map((i) => `${i.productTitle} x${i.quantity}`).join('; '),
        (o.totalPaise / 100).toFixed(2),
        o.paymentGateway,
        o.paymentStatus,
        o.fulfillmentStatus,
        o.supplierName || '',
        o.courierName || '',
        new Date(o.createdAt).toLocaleString('en-IN'),
      ])
    );
    addToast('success', `Exported ${target.length} orders.`);
  };

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    const allChecked = pagedOrders.length > 0 && pagedOrders.every((o) => next.has(o.id));
    if (allChecked) pagedOrders.forEach((o) => next.delete(o.id));
    else pagedOrders.forEach((o) => next.add(o.id));
    setSelectedIds(next);
  };

  const toggleRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const openFulfillModal = (order: OrderWithItems) => {
    setOpenMenuId(null);
    setFulfillOrder(order);
    setFulfillStatus(order.fulfillmentStatus);
    setFulfillSupplierId(order.supplierId || order.items[0]?.supplierId || '');
    setFulfillPoId(order.supplierOrderId || '');
    setFulfillCourier(order.courierName || '');
    setFulfillTrackingNumber(order.trackingNumber || '');
    setFulfillTrackingUrl(order.trackingUrl || '');
  };

  const openCreateModal = () => {
    setCreateOpen(true);
    setCreateQty(1);
  };

  const allVariants = useMemo(() => {
    const list: { id: string; label: string; pricePaise: number; available: boolean }[] = [];
    for (const p of productsQuery.data?.products ?? []) {
      for (const v of p.variants) {
        list.push({
          id: v.id,
          label: `${p.title} (${v.size} · ${v.color}) — ${formatINR(v.sellingPricePaise)}`,
          pricePaise: v.sellingPricePaise,
          available: v.isAvailable,
        });
      }
    }
    return list;
  }, [productsQuery.data?.products]);

  const selectedVariantObj = allVariants.find((v) => v.id === createVariantId) || allVariants[0];
  const selectedCustomerObj =
    customersQuery.data?.customers.find((c) => c.id === createCustomerId) ||
    customersQuery.data?.customers[0];

  const kpiCards = [
    {
      label: 'Total Orders',
      value: formatNumberIN(summary.total),
      badgeText: `${summary.total > 0 ? Math.round(((summary.total - summary.failedOrRefunded) / summary.total) * 100) : 0}% valid`,
      subtext: 'vs. previous period',
      icon: ShoppingCart,
      iconClass: 'bg-primary text-bg-main',
      isSelected: activeTab === 'all',
      onClick: () => {
        setActiveTab('all');
        setPage(1);
      },
    },
    {
      label: 'Pending',
      value: formatNumberIN(summary.unfulfilled),
      badgeText: `${summary.pendingPayment} awaiting pay`,
      subtext: 'unfulfilled queue',
      icon: Hourglass,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: activeTab === 'unfulfilled',
      onClick: () => {
        setActiveTab('unfulfilled');
        setPage(1);
      },
    },
    {
      label: 'Shipped',
      value: formatNumberIN(summary.shipped + summary.sentToSupplier),
      badgeText: `${summary.sentToSupplier} at supplier`,
      subtext: 'in transit & dispatch',
      icon: Truck,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: activeTab === 'shipped',
      onClick: () => {
        setActiveTab('shipped');
        setPage(1);
      },
    },
    {
      label: 'Delivered',
      value: formatNumberIN(summary.delivered),
      badgeText: `${summary.rtoReturned} RTO`,
      subtext: 'completed orders',
      icon: CheckCircle2,
      iconClass: 'bg-primary/20 text-primary border border-primary/30',
      isSelected: activeTab === 'delivered',
      onClick: () => {
        setActiveTab('delivered');
        setPage(1);
      },
    },
  ];

  const tabs: { id: OrderTabId; label: string; count: number }[] = [
    { id: 'all', label: 'All Orders', count: summary.total },
    { id: 'unfulfilled', label: 'Unfulfilled', count: summary.unfulfilled },
    { id: 'sent_to_supplier', label: 'Sent to Supplier', count: summary.sentToSupplier },
    { id: 'shipped', label: 'Shipped', count: summary.shipped },
    { id: 'delivered', label: 'Delivered', count: summary.delivered },
    { id: 'rto_returned', label: 'RTO Returned', count: summary.rtoReturned },
    { id: 'pending_payment', label: 'Pending Payment', count: summary.pendingPayment },
    { id: 'failed_or_refunded', label: 'Failed / Refunded', count: summary.failedOrRefunded },
  ];

  const pageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safePage > 3) pages.push('ellipsis');
      for (
        let i = Math.max(2, safePage - 1);
        i <= Math.min(totalPages - 1, safePage + 1);
        i++
      ) {
        pages.push(i);
      }
      if (safePage < totalPages - 2) pages.push('ellipsis');
      pages.push(totalPages);
    }
    return pages;
  }, [totalPages, safePage]);

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Orders
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage, track and update all customer orders
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => handleExport()}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-text-secondary" />
            <span>Export Orders</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Create Order</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              aria-pressed={card.isSelected}
              className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
                card.isSelected
                  ? 'border-primary ring-1 ring-primary/40'
                  : 'border-border-subtle hover:border-primary/40'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${card.iconClass}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-text-secondary">{card.label}</div>
                  <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                    {card.value}
                  </div>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-text-muted">{card.subtext}</span>
                <span className="tabular-nums inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  {card.badgeText}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Pill-Bar Status Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setPage(1);
                }}
                className={`rounded-full px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-primary text-bg-main font-semibold'
                    : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                }`}
              >
                <span className="tabular-nums">
                  {tab.label} ({formatNumberIN(tab.count)})
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filter Bar Row */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="flex h-10 flex-1 items-center rounded-xl border border-border-subtle bg-bg-card px-3.5 focus-within:border-primary/60">
            <Search className="mr-2.5 h-4 w-4 shrink-0 text-text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by Order ID, Customer, Product..."
              className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by payment status"
              value={paymentFilter}
              onChange={(e) => {
                setPaymentFilter(e.target.value as 'all' | PaymentStatus);
                if (activeTab === 'pending_payment' || activeTab === 'failed_or_refunded') {
                  setActiveTab('all');
                }
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Payment: All</option>
              <option value="paid">Payment: Paid</option>
              <option value="pending">Payment: Pending</option>
              <option value="failed">Payment: Failed</option>
              <option value="refunded">Payment: Refunded</option>
            </select>

            <select
              aria-label="Filter by fulfillment status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | FulfillmentStatus);
                if (
                  activeTab !== 'all' &&
                  activeTab !== 'pending_payment' &&
                  activeTab !== 'failed_or_refunded'
                ) {
                  setActiveTab('all');
                }
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Status: All</option>
              <option value="unfulfilled">Status: Unfulfilled</option>
              <option value="sent_to_supplier">Status: Sent to Supplier</option>
              <option value="shipped">Status: Shipped</option>
              <option value="delivered">Status: Delivered</option>
              <option value="rto_returned">Status: RTO Returned</option>
            </select>

            <select
              aria-label="Filter by date range"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value as typeof dateFilter);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Date: All Time</option>
              <option value="7d">Date: Last 7 Days</option>
              <option value="30d">Date: Last 30 Days</option>
              <option value="90d">Date: Last 90 Days</option>
              <option value="1y">Date: Last 12 Months</option>
            </select>

            <button
              type="button"
              onClick={() => setMoreFiltersOpen((v) => !v)}
              className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                moreFiltersOpen
                  ? 'border-primary bg-primary/15 text-primary'
                  : 'border-border-subtle bg-bg-card text-text-primary hover:border-primary/40'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              <span>More Filters</span>
            </button>
          </div>
        </div>

        {(moreFiltersOpen || selectedIds.size > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-card px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={supplierFilter}
                onChange={(e) => {
                  setSupplierFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none"
              >
                <option value="all">All Suppliers</option>
                {(suppliersQuery.data?.suppliers ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    Supplier: {s.name}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 rounded-lg border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none"
              >
                <option value="newest">Sort: Newest First</option>
                <option value="amount_desc">Sort: Highest Amount</option>
                <option value="amount_asc">Sort: Lowest Amount</option>
              </select>

              {(paymentFilter !== 'all' ||
                statusFilter !== 'all' ||
                dateFilter !== 'all' ||
                supplierFilter !== 'all' ||
                search ||
                activeTab !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('all');
                    setPaymentFilter('all');
                    setStatusFilter('all');
                    setDateFilter('all');
                    setSupplierFilter('all');
                    setSearch('');
                    setPage(1);
                  }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Reset Filters
                </button>
              )}
            </div>

            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={() => handleExport(sortedOrders.filter((o) => selectedIds.has(o.id)))}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-3 text-xs font-semibold text-primary hover:bg-primary/25"
              >
                <Download className="h-3.5 w-3.5" />
                Export Selected ({selectedIds.size})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Orders Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className={`overflow-x-auto ${openMenuId && pagedOrders.length <= 2 ? 'pb-24' : ''}`}>
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-11 px-4 py-3.5 align-middle">
                  <input
                    type="checkbox"
                    aria-label="Select all orders on page"
                    checked={
                      pagedOrders.length > 0 && pagedOrders.every((o) => selectedIds.has(o.id))
                    }
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                  />
                </th>
                <th className="px-3 py-3.5 align-middle">Order ID</th>
                <th className="px-3 py-3.5 align-middle">Customer</th>
                <th className="px-3 py-3.5 align-middle">Products</th>
                <th className="px-3 py-3.5 text-right align-middle">Amount</th>
                <th className="px-3 py-3.5 align-middle">Payment</th>
                <th className="px-3 py-3.5 align-middle">Status</th>
                <th className="px-3 py-3.5 align-middle">Order Date</th>
                <th className="px-4 py-3.5 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {ordersQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-11 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedOrders.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-sm text-text-muted">
                    No orders match your current filters.
                  </td>
                </tr>
              ) : (
                pagedOrders.map((order, idx) => {
                  const first = order.items[0];
                  const extraItems = order.items.length - 1;
                  const safeTracking = sanitizeExternalUrl(order.trackingUrl);
                  const created = new Date(order.createdAt);
                  const openUpwards = idx >= pagedOrders.length - 2 && idx > 0;

                  return (
                    <tr
                      key={order.id}
                      className="transition-colors hover:bg-bg-card-secondary/45"
                    >
                      <td className="px-4 py-3.5 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select order ${order.orderNumber}`}
                          checked={selectedIds.has(order.id)}
                          onChange={() => toggleRow(order.id)}
                          className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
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

                      <td className="px-3 py-3.5 align-middle">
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
                          <div className="min-w-0 max-w-[175px]">
                            <div
                              title={order.customerName}
                              className="truncate text-xs font-medium text-text-primary"
                            >
                              {order.customerName}
                            </div>
                            <div className="truncate text-[11px] text-text-muted">
                              {order.customerEmail}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle">
                        {first ? (
                          <div className="flex items-center gap-3">
                            <ProductImage
                              src={first.imageUrl}
                              alt={first.productTitle}
                              className="h-10 w-10 shrink-0 rounded-lg"
                            />
                            <div className="min-w-0 max-w-[215px]">
                              <div
                                title={first.productTitle}
                                className="line-clamp-2 text-xs font-medium text-text-primary"
                              >
                                {first.productTitle}
                              </div>
                              <div className="mt-0.5 text-[11px] text-text-muted">
                                Qty: {first.quantity}
                                {extraItems > 0 ? ` | +${extraItems} more` : ''}
                              </div>
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-text-muted">—</span>
                        )}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatINR(order.totalPaise)}
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="inline-flex rounded-md border border-border-subtle bg-bg-card-secondary px-2.5 py-0.5 text-[11px] font-medium text-text-primary whitespace-nowrap">
                            {order.paymentGateway}
                          </span>
                          <PaymentStatusBadge status={order.paymentStatus} />
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <FulfillmentStatusBadge status={order.fulfillmentStatus} />
                      </td>

                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        <div className="font-medium text-text-primary">
                          {created.toLocaleDateString('en-US', {
                            month: 'short',
                            day: '2-digit',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-muted">
                          {created.toLocaleTimeString('en-US', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </td>

                      <td className="relative px-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Link
                            to={`/admin/orders/${order.id}`}
                            aria-label={`View order ${order.orderNumber}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Eye className="h-4 w-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuId(openMenuId === order.id ? null : order.id)
                            }
                            aria-label={`More actions for ${order.orderNumber}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>

                        {openMenuId === order.id && (
                          <div
                            className={`absolute right-4 z-30 w-44 rounded-xl border border-border-subtle bg-bg-header p-1.5 text-left shadow-xl ${
                              openUpwards ? 'bottom-12' : 'top-12'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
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
                            {safeTracking && (
                              <a
                                href={safeTracking}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => setOpenMenuId(null)}
                                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-primary hover:bg-bg-card-secondary"
                              >
                                <span>View Tracking</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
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
      </div>

      {/* Bottom Pagination Bar */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card px-5 py-3.5 text-xs text-text-secondary sm:flex-row">
        <div className="tabular-nums">
          Showing {totalOrdersCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalOrdersCount)} of {formatNumberIN(totalOrdersCount)}{' '}
          orders
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              aria-label="Rows per page"
              value={rowsPerPage}
              onChange={(e) => {
                setRowsPerPage(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 rounded-lg border border-border-subtle bg-bg-card-secondary px-2.5 text-xs text-text-primary outline-none"
            >
              <option value={5}>5</option>
              <option value={10}>10</option>
              <option value={25}>25</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Previous page"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-card-secondary text-text-primary hover:border-primary/40 disabled:opacity-40"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            {pageNumbers.map((item, idx) =>
              item === 'ellipsis' ? (
                <span key={`e_${idx}`} className="px-1.5 text-text-muted">
                  ...
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  onClick={() => setPage(item)}
                  className={`tabular-nums inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-medium transition-colors ${
                    safePage === item
                      ? 'bg-primary text-bg-main font-semibold'
                      : 'border border-border-subtle bg-bg-card-secondary text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {item}
                </button>
              )
            )}

            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Next page"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-card-secondary text-text-primary hover:border-primary/40 disabled:opacity-40"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Quick Fulfillment Modal */}
      {fulfillOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">
                Update Fulfillment · {fulfillOrder.orderNumber}
              </h2>
              <button
                type="button"
                onClick={() => setFulfillOrder(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs text-text-secondary">
              Payment Status:{' '}
              <span className="font-semibold uppercase text-text-primary">
                {fulfillOrder.paymentStatus}
              </span>
              {fulfillOrder.paymentStatus !== 'paid' &&
                ' — Only verified paid orders can be forwarded to suppliers.'}
            </p>

            <form
              className="mt-4 space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                updateFulfillmentMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Fulfillment Status</label>
                <select
                  value={fulfillStatus}
                  onChange={(e) => setFulfillStatus(e.target.value as FulfillmentStatus)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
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
                  <label className="mb-1 block text-xs text-text-secondary">Supplier</label>
                  <select
                    value={fulfillSupplierId}
                    onChange={(e) => setFulfillSupplierId(e.target.value)}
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
                  <label className="mb-1 block text-xs text-text-secondary">Supplier PO ID</label>
                  <input
                    value={fulfillPoId}
                    onChange={(e) => setFulfillPoId(e.target.value)}
                    placeholder="PO-SNC-88412"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Courier Partner</label>
                  <input
                    value={fulfillCourier}
                    onChange={(e) => setFulfillCourier(e.target.value)}
                    placeholder="Delhivery Air"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">AWB / Tracking #</label>
                  <input
                    value={fulfillTrackingNumber}
                    onChange={(e) => setFulfillTrackingNumber(e.target.value)}
                    placeholder="DLV77289104IN"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs text-text-secondary">Tracking URL</label>
                <input
                  type="url"
                  value={fulfillTrackingUrl}
                  onChange={(e) => setFulfillTrackingUrl(e.target.value)}
                  placeholder="https://www.delhivery.com/track/..."
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFulfillOrder(null)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateFulfillmentMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light"
                >
                  {updateFulfillmentMutation.isPending ? 'Saving...' : 'Save Update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Order Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Create Order</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs text-text-secondary">
              Prices and supplier costs are locked from the catalog on the server. New orders start as{' '}
              <strong>Pending Payment</strong> until Razorpay reconciliation.
            </p>

            <form
              className="mt-4 space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!createCustomerId && selectedCustomerObj) {
                  setCreateCustomerId(selectedCustomerObj.id);
                }
                if (!createVariantId && selectedVariantObj) {
                  setCreateVariantId(selectedVariantObj.id);
                }
                createOrderMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-xs text-text-secondary">Customer</label>
                <select
                  required
                  value={createCustomerId || selectedCustomerObj?.id || ''}
                  onChange={(e) => setCreateCustomerId(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  <option value="">Select customer...</option>
                  {(customersQuery.data?.customers ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.email})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs text-text-secondary">
                    Product Variant
                  </label>
                  <select
                    required
                    value={createVariantId || selectedVariantObj?.id || ''}
                    onChange={(e) => setCreateVariantId(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    <option value="">Select variant...</option>
                    {allVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Quantity</label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={createQty}
                    onChange={(e) => setCreateQty(Math.max(1, Number(e.target.value)))}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs text-text-secondary">
                    Shipping Street Address (Optional)
                  </label>
                  <input
                    value={createLine1}
                    onChange={(e) => setCreateLine1(e.target.value)}
                    placeholder="14 MG Road, Indiranagar"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">City</label>
                  <input
                    value={createCity}
                    onChange={(e) => setCreateCity(e.target.value)}
                    placeholder="Bengaluru"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">State</label>
                  <input
                    value={createState}
                    onChange={(e) => setCreateState(e.target.value)}
                    placeholder="Karnataka"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">PIN Code</label>
                  <input
                    value={createPostal}
                    onChange={(e) => setCreatePostal(e.target.value)}
                    placeholder="560038"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-text-secondary">Phone</label>
                  <input
                    value={createPhone}
                    onChange={(e) => setCreatePhone(e.target.value)}
                    placeholder="+91 98112 77341"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              {selectedVariantObj && (
                <div className="flex items-center justify-between rounded-xl border border-border-subtle bg-bg-main px-4 py-2.5 text-xs">
                  <span className="text-text-secondary">Estimated Order Total</span>
                  <span className="tabular-nums text-sm font-bold text-primary">
                    {formatINR(selectedVariantObj.pricePaise * createQty)}
                  </span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    createOrderMutation.isPending ||
                    !(createCustomerId || selectedCustomerObj?.id) ||
                    !(createVariantId || selectedVariantObj?.id)
                  }
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {createOrderMutation.isPending ? 'Creating...' : 'Create Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
