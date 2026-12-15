import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Filter,
  Mail,
  Phone,
  RefreshCw,
  Search,
  Send,
  ShoppingCart,
  TrendingUp,
  UserCheck,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { ProductImage } from '../components/ProductImage';
import { apiFetch } from '../lib/api';
import { formatINR, formatNumberIN, getInitials } from '../shared/format';
import type {
  AbandonedCartRecord,
  AbandonedCartStatus,
  ProductWithVariants,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface AbandonedCartsSummary {
  totalAbandoned: number;
  abandonedValuePaise: number;
  recoveredCount: number;
  recoveryRevenuePaise: number;
  recoveryRatePct: number;
  abandonedDeltaPct: number;
  recoveredDeltaPct: number;
  activeCount: number;
  abandonedOnlyCount: number;
  reminderSentCount: number;
  expiredCount: number;
}

interface AbandonedCartsResponse {
  carts: AbandonedCartRecord[];
  summary: AbandonedCartsSummary;
}

const STATUS_META: Record<
  AbandonedCartStatus,
  { label: string; badgeClass: string }
> = {
  active: {
    label: 'Active',
    badgeClass: 'bg-bg-card-secondary text-text-secondary border border-border-subtle',
  },
  abandoned: {
    label: 'Abandoned',
    badgeClass: 'bg-status-warning/15 text-status-warning border border-status-warning/30',
  },
  reminder_sent: {
    label: 'Reminder Sent',
    badgeClass: 'bg-primary/15 text-primary border border-primary/30',
  },
  recovered: {
    label: 'Recovered',
    badgeClass: 'bg-status-success/15 text-status-success border border-status-success/30',
  },
  expired: {
    label: 'Expired',
    badgeClass: 'bg-status-error/15 text-status-error border border-status-error/30',
  },
};

function formatDurationSince(isoDate: string | null): string {
  if (!isoDate) return '—';
  const diffMs = Math.max(0, Date.now() - Date.parse(isoDate));
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h ago`;
}

export function AbandonedCartsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [statusFilter, setStatusFilter] = useState<'all' | AbandonedCartStatus>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [minVal, setMinVal] = useState('');
  const [maxVal, setMaxVal] = useState('');
  const [valuePreset, setValuePreset] = useState<'all' | 'under_5000' | '5000_10000' | 'over_10000'>('all');
  const [productFilter, setProductFilter] = useState('all');
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);

  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [drawerCartId, setDrawerCartId] = useState<string | null>(null);
  const [confirmRemindCart, setConfirmRemindCart] = useState<AbandonedCartRecord | null>(null);

  const productsQuery = useQuery({
    queryKey: ['products-list-for-carts'],
    queryFn: () => apiFetch<{ products: ProductWithVariants[] }>('/api/admin/products?status=all'),
  });

  const cartsQuery = useQuery({
    queryKey: [
      'abandoned-carts',
      statusFilter,
      search,
      dateFrom,
      dateTo,
      minVal,
      maxVal,
      productFilter,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        status: statusFilter,
        search,
        dateFrom,
        dateTo,
        minVal,
        maxVal,
        productId: productFilter,
      });
      return apiFetch<AbandonedCartsResponse>(`/api/admin/abandoned-carts?${params.toString()}`);
    },
  });

  const detailQuery = useQuery({
    queryKey: ['abandoned-cart-detail', drawerCartId],
    queryFn: () =>
      apiFetch<{ cart: AbandonedCartRecord }>(`/api/admin/abandoned-carts/${drawerCartId}`),
    enabled: Boolean(drawerCartId),
  });

  const remindMutation = useMutation({
    mutationFn: (cartId: string) =>
      apiFetch<{
        cart: AbandonedCartRecord;
        reminder: { deliveryStatus: string; errorMessage?: string };
        emailConfigured: boolean;
      }>(`/api/admin/abandoned-carts/${cartId}/remind`, {
        method: 'POST',
        body: JSON.stringify({ channel: 'email', reminderType: 'manual' }),
      }),
    onSuccess: (res) => {
      setConfirmRemindCart(null);
      if (res.emailConfigured && res.reminder.deliveryStatus === 'sent') {
        addToast('success', `Recovery reminder emailed to ${res.cart.customerEmail}.`);
      } else if (res.reminder.deliveryStatus === 'not_configured') {
        addToast(
          'info',
          res.reminder.errorMessage ||
            'Reminder logged, but email provider is not configured.'
        );
      } else {
        addToast('error', res.reminder.errorMessage || 'Failed to deliver reminder email.');
      }
      queryClient.invalidateQueries({ queryKey: ['abandoned-carts'] });
      queryClient.invalidateQueries({ queryKey: ['abandoned-cart-detail'] });
    },
    onError: (err: Error) => {
      setConfirmRemindCart(null);
      addToast('error', err.message);
    },
  });

  const applyValuePreset = (preset: typeof valuePreset) => {
    setValuePreset(preset);
    setPage(1);
    if (preset === 'under_5000') {
      setMinVal('');
      setMaxVal('5000');
    } else if (preset === '5000_10000') {
      setMinVal('5000');
      setMaxVal('10000');
    } else if (preset === 'over_10000') {
      setMinVal('10000');
      setMaxVal('');
    } else {
      setMinVal('');
      setMaxVal('');
    }
  };

  const resetFilters = () => {
    setStatusFilter('all');
    setSearch('');
    setDateFrom('');
    setDateTo('');
    setMinVal('');
    setMaxVal('');
    setValuePreset('all');
    setProductFilter('all');
    setPage(1);
  };

  const hasActiveFilters =
    statusFilter !== 'all' ||
    Boolean(search) ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(minVal) ||
    Boolean(maxVal) ||
    productFilter !== 'all';

  const carts = useMemo(() => cartsQuery.data?.carts ?? [], [cartsQuery.data]);
  const summary: AbandonedCartsSummary = cartsQuery.data?.summary ?? {
    totalAbandoned: 0,
    abandonedValuePaise: 0,
    recoveredCount: 0,
    recoveryRevenuePaise: 0,
    recoveryRatePct: 0,
    abandonedDeltaPct: 0,
    recoveredDeltaPct: 0,
    activeCount: 0,
    abandonedOnlyCount: 0,
    reminderSentCount: 0,
    expiredCount: 0,
  };

  const totalCount = carts.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedCarts = carts.slice(startIdx, startIdx + rowsPerPage);

  const selectedCart = detailQuery.data?.cart ?? carts.find((c) => c.id === drawerCartId) ?? null;

  const getRecoveryUrl = (token: string) => `${window.location.origin}/cart/recover/${token}`;

  const copyRecoveryLink = async (token: string) => {
    try {
      await navigator.clipboard.writeText(getRecoveryUrl(token));
      addToast('success', 'Recovery link copied to clipboard.');
    } catch {
      addToast('info', `Recovery URL: ${getRecoveryUrl(token)}`);
    }
  };

  const kpiCards = [
    {
      label: 'Total Abandoned Carts',
      value: formatNumberIN(summary.totalAbandoned),
      subtext: `${formatNumberIN(summary.activeCount)} active sessions`,
      delta: `${summary.abandonedDeltaPct >= 0 ? '+' : ''}${summary.abandonedDeltaPct}% vs prev`,
      icon: ShoppingCart,
      iconClass: 'bg-primary text-bg-main',
      isSelected: statusFilter === 'all',
      onClick: () => {
        setStatusFilter('all');
        setPage(1);
      },
    },
    {
      label: 'Abandoned Cart Value',
      value: formatINR(summary.abandonedValuePaise),
      subtext: 'Open recoverable value',
      delta: `${formatNumberIN(summary.abandonedOnlyCount + summary.reminderSentCount)} open`,
      icon: Clock,
      iconClass: 'bg-bg-card-secondary text-status-warning border border-border-subtle',
      isSelected: statusFilter === 'abandoned',
      onClick: () => {
        setStatusFilter('abandoned');
        setPage(1);
      },
    },
    {
      label: 'Recovered Carts',
      value: formatNumberIN(summary.recoveredCount),
      subtext: 'Completed after abandon',
      delta: `${summary.recoveredDeltaPct >= 0 ? '+' : ''}${summary.recoveredDeltaPct}% vs prev`,
      icon: UserCheck,
      iconClass: 'bg-bg-card-secondary text-status-success border border-border-subtle',
      isSelected: statusFilter === 'recovered',
      onClick: () => {
        setStatusFilter('recovered');
        setPage(1);
      },
    },
    {
      label: 'Recovery Revenue',
      value: formatINR(summary.recoveryRevenuePaise),
      subtext: 'Verified order revenue',
      delta: 'Paid & active orders',
      icon: TrendingUp,
      iconClass: 'bg-bg-card-secondary text-primary border border-border-subtle',
      isSelected: false,
      onClick: () => {
        setStatusFilter('recovered');
        setPage(1);
      },
    },
    {
      label: 'Recovery Rate',
      value: `${summary.recoveryRatePct}%`,
      subtext: 'Recovered / Abandoned',
      delta: `${formatNumberIN(summary.reminderSentCount)} reminded`,
      icon: CheckCircle2,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: statusFilter === 'reminder_sent',
      onClick: () => {
        setStatusFilter('reminder_sent');
        setPage(1);
      },
    },
  ];

  const products = productsQuery.data?.products ?? [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Abandoned Carts
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Automatically track inactive checkouts (≥ 1 hour), send recovery reminders, and measure recovered revenue
          </p>
        </div>

        <button
          type="button"
          onClick={async () => {
            await cartsQuery.refetch();
            addToast('info', 'Abandoned cart statuses refreshed.');
          }}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5 text-primary" />
          <span>Refresh Sweep</span>
        </button>
      </div>

      {/* 5 Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              aria-pressed={card.isSelected}
              className={`flex cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
                card.isSelected
                  ? 'border-primary ring-1 ring-primary/40'
                  : 'border-border-subtle hover:border-primary/40'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.iconClass}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-text-secondary">{card.label}</div>
                  <div className="mt-1 truncate tabular-nums text-xl font-bold text-text-primary">
                    {card.value}
                  </div>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate text-text-muted">{card.subtext}</span>
                <span className="shrink-0 font-semibold text-primary whitespace-nowrap">
                  {card.delta}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Status Filter Pills */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {[
            { key: 'all' as const, label: 'All Carts', count: summary.totalAbandoned },
            { key: 'abandoned' as const, label: 'Abandoned', count: summary.abandonedOnlyCount },
            { key: 'reminder_sent' as const, label: 'Reminder Sent', count: summary.reminderSentCount },
            { key: 'recovered' as const, label: 'Recovered', count: summary.recoveredCount },
            { key: 'expired' as const, label: 'Expired', count: summary.expiredCount },
          ].map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.key);
                  setPage(1);
                }}
                className={`rounded-full px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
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

      {/* Filters */}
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
              placeholder="Search by customer name or email..."
              className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by cart status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | AbandonedCartStatus);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Status: All</option>
              <option value="abandoned">Status: Abandoned</option>
              <option value="reminder_sent">Status: Reminder Sent</option>
              <option value="recovered">Status: Recovered</option>
              <option value="expired">Status: Expired</option>
            </select>

            <select
              aria-label="Filter by product"
              value={productFilter}
              onChange={(e) => {
                setProductFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 max-w-[200px] rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Product: All</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by cart value range"
              value={valuePreset}
              onChange={(e) => applyValuePreset(e.target.value as typeof valuePreset)}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Cart Value: Any</option>
              <option value="under_5000">Under ₹5,000</option>
              <option value="5000_10000">₹5,000 – ₹10,000</option>
              <option value="over_10000">Over ₹10,000</option>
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

        {(moreFiltersOpen || hasActiveFilters) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-card px-4 py-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                type="date"
                aria-label="From date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-border-subtle bg-bg-main px-2.5 text-xs text-text-primary outline-none"
              />
              <input
                type="date"
                aria-label="To date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="h-9 rounded-lg border border-border-subtle bg-bg-main px-2.5 text-xs text-text-primary outline-none"
              />
              <input
                type="number"
                min="0"
                placeholder="Min ₹"
                value={minVal}
                onChange={(e) => {
                  setMinVal(e.target.value);
                  setValuePreset('all');
                  setPage(1);
                }}
                className="h-9 w-24 rounded-lg border border-border-subtle bg-bg-main px-2.5 text-xs text-text-primary outline-none"
              />
              <input
                type="number"
                min="0"
                placeholder="Max ₹"
                value={maxVal}
                onChange={(e) => {
                  setMaxVal(e.target.value);
                  setValuePreset('all');
                  setPage(1);
                }}
                className="h-9 w-24 rounded-lg border border-border-subtle bg-bg-main px-2.5 text-xs text-text-primary outline-none"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-primary hover:underline"
              >
                Reset Filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="pl-4 pr-3 py-3.5 align-middle">Customer</th>
                <th className="px-3 py-3.5 align-middle">Email</th>
                <th className="px-3 py-3.5 align-middle">Phone</th>
                <th className="px-3 py-3.5 text-center align-middle">Cart Items</th>
                <th className="px-3 py-3.5 align-middle">Products</th>
                <th className="px-3 py-3.5 text-right align-middle">Cart Value</th>
                <th className="px-3 py-3.5 align-middle">Abandoned On</th>
                <th className="px-3 py-3.5 align-middle">Time Since Abandoned</th>
                <th className="px-3 py-3.5 text-center align-middle">Recovery Status</th>
                <th className="pl-2 pr-4 py-3.5 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {cartsQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={10} className="px-4 py-4">
                      <div className="h-12 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedCarts.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-14 text-center text-sm text-text-muted">
                    <ShoppingCart className="mx-auto mb-2 h-6 w-6 text-text-muted" />
                    No abandoned carts match your current filters.
                  </td>
                </tr>
              ) : (
                pagedCarts.map((cart) => {
                  const badge = STATUS_META[cart.status];
                  const firstItem = cart.items[0];
                  const extraCount = cart.items.length - 1;
                  const totalUnits = cart.items.reduce((s, i) => s + i.quantity, 0);
                  const abandonedDt = new Date(cart.abandonedAt || cart.lastActivityAt);
                  const canRemind =
                    cart.status !== 'recovered' &&
                    cart.status !== 'expired' &&
                    Boolean(cart.customerEmail);

                  return (
                    <tr
                      key={cart.id}
                      className="transition-colors hover:bg-bg-card-secondary/45"
                    >
                      <td className="pl-4 pr-3 py-3.5 align-middle">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-card-secondary text-xs font-semibold text-primary-light">
                            {getInitials(cart.customerName)}
                          </div>
                          <div className="min-w-0 max-w-[155px]">
                            <div
                              title={cart.customerName}
                              className="truncate text-xs font-semibold text-text-primary"
                            >
                              {cart.customerName}
                            </div>
                            <span className="mt-0.5 inline-flex rounded bg-bg-card-secondary px-1.5 py-0.5 text-[10px] font-medium text-text-muted capitalize">
                              {cart.customerType}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-xs text-text-secondary">
                        <span title={cart.customerEmail} className="block max-w-[180px] truncate">
                          {cart.customerEmail || '—'}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-xs text-text-secondary whitespace-nowrap">
                        {cart.customerPhone || '—'}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {totalUnits} {totalUnits === 1 ? 'item' : 'items'}
                      </td>

                      <td className="px-3 py-3.5 align-middle">
                        {firstItem ? (
                          <div className="flex items-center gap-2.5">
                            <ProductImage
                              src={firstItem.imageUrl}
                              alt={firstItem.productTitle}
                              className="h-9 w-9 shrink-0 rounded-lg"
                            />
                            <div className="min-w-0 max-w-[175px]">
                              <div
                                title={firstItem.productTitle}
                                className="truncate text-xs font-medium text-text-primary"
                              >
                                {firstItem.productTitle}
                              </div>
                              {extraCount > 0 && (
                                <div className="text-[11px] text-text-muted">
                                  +{extraCount} more product{extraCount > 1 ? 's' : ''}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatINR(cart.totalPaise)}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        <div className="font-medium text-text-primary">
                          {abandonedDt.toLocaleDateString('en-US', {
                            month: 'short',
                            day: '2-digit',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-muted">
                          {abandonedDt.toLocaleTimeString('en-US', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </td>

                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs text-text-secondary whitespace-nowrap">
                        {formatDurationSince(cart.abandonedAt || cart.lastActivityAt)}
                      </td>

                      <td className="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${badge.badgeClass}`}
                        >
                          {badge.label}
                        </span>
                      </td>

                      <td className="pl-2 pr-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDrawerCartId(cart.id)}
                            title="View cart details"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle px-2.5 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 hover:bg-bg-card-secondary"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>View</span>
                          </button>

                          {canRemind && (
                            <button
                              type="button"
                              onClick={() => setConfirmRemindCart(cart)}
                              title="Send recovery reminder"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary/40 bg-primary/15 px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/25"
                            >
                              <Send className="h-3.5 w-3.5" />
                              <span>Remind</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card px-5 py-3.5 text-xs text-text-secondary sm:flex-row">
        <div className="tabular-nums">
          Showing {totalCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} carts
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span>Rows:</span>
            <select
              aria-label="Rows per page"
              value={rowsPerPage}
              onChange={(e) => {
                setRowsPerPage(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 rounded-lg border border-border-subtle bg-bg-main px-2 text-xs text-text-primary outline-none"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle text-text-secondary disabled:opacity-40"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="tabular-nums px-2 text-text-primary">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle text-text-secondary disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Right-Side Cart Details Drawer */}
      {drawerCartId && selectedCart && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
          <div className="flex h-full w-full max-w-xl flex-col border-l border-border-subtle bg-bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle px-6 py-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-lg font-semibold text-text-primary">Abandoned Cart Details</h2>
                  <span
                    className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      STATUS_META[selectedCart.status].badgeClass
                    }`}
                  >
                    {STATUS_META[selectedCart.status].label}
                  </span>
                </div>
                <p className="mt-0.5 font-mono text-xs text-text-muted">{selectedCart.id}</p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerCartId(null)}
                aria-label="Close drawer"
                className="rounded-lg p-1 text-text-muted hover:bg-bg-card-secondary hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {/* Recovery Action Bar */}
              <div className="flex flex-wrap items-center gap-2">
                {selectedCart.status !== 'recovered' &&
                  selectedCart.status !== 'expired' &&
                  selectedCart.customerEmail && (
                    <button
                      type="button"
                      onClick={() => setConfirmRemindCart(selectedCart)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-bg-main hover:bg-primary-light"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>Send Recovery Reminder</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => copyRecoveryLink(selectedCart.recoveryToken)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs font-medium text-text-primary hover:border-primary/40"
                >
                  <Copy className="h-3.5 w-3.5 text-primary" />
                  <span>Copy Recovery Link</span>
                </button>

                {selectedCart.customerId && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerCartId(null);
                      navigate(`/admin/customers?q=${encodeURIComponent(selectedCart.customerEmail)}`);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs font-medium text-text-primary hover:border-primary/40"
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-text-secondary" />
                    <span>View Customer</span>
                  </button>
                )}

                {selectedCart.status === 'recovered' && selectedCart.recoveredOrderId && (
                  <Link
                    to={`/admin/orders/${selectedCart.recoveredOrderId}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-status-success/40 bg-status-success/15 px-3 text-xs font-semibold text-status-success hover:bg-status-success/25"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                    <span>View Order {selectedCart.recoveredOrderNumber}</span>
                  </Link>
                )}
              </div>

              {/* Customer Information */}
              <section className="rounded-xl border border-border-subtle bg-bg-main p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Customer Information
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-text-muted">Name</div>
                    <div className="mt-0.5 font-semibold text-text-primary">
                      {selectedCart.customerName}
                    </div>
                  </div>
                  <div>
                    <div className="text-text-muted">Customer Type</div>
                    <div className="mt-0.5 font-medium text-text-primary capitalize">
                      {selectedCart.customerType}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 text-text-secondary">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                    <span className="truncate">{selectedCart.customerEmail || '—'}</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-text-secondary">
                    <Phone className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                    <span>{selectedCart.customerPhone || '—'}</span>
                  </div>
                </div>
              </section>

              {/* Abandoned Cart Information */}
              <section className="rounded-xl border border-border-subtle bg-bg-main p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Abandoned Cart Information
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div>
                    <div className="text-text-muted">Cart Created</div>
                    <div className="mt-0.5 tabular-nums text-text-primary">
                      {new Date(selectedCart.createdAt).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div>
                    <div className="text-text-muted">Last Activity</div>
                    <div className="mt-0.5 tabular-nums text-text-primary">
                      {new Date(selectedCart.lastActivityAt).toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div>
                    <div className="text-text-muted">Abandoned On</div>
                    <div className="mt-0.5 tabular-nums text-text-primary">
                      {selectedCart.abandonedAt
                        ? new Date(selectedCart.abandonedAt).toLocaleString('en-IN')
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-text-muted">Time Since Abandoned</div>
                    <div className="mt-0.5 tabular-nums font-semibold text-status-warning">
                      {formatDurationSince(selectedCart.abandonedAt || selectedCart.lastActivityAt)}
                    </div>
                  </div>
                </div>
              </section>

              {/* Product Breakdown */}
              <section className="rounded-xl border border-border-subtle bg-bg-main p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Products ({selectedCart.items.length})
                </h3>
                <div className="mt-3 divide-y divide-border-subtle/70">
                  {selectedCart.items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        <ProductImage
                          src={item.imageUrl}
                          alt={item.productTitle}
                          className="h-10 w-10 shrink-0 rounded-lg"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-text-primary">
                            {item.productTitle}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-text-muted">
                            {item.sku}
                            {item.variantLabel ? ` · ${item.variantLabel}` : ''}
                          </div>
                          <div className="mt-0.5 text-[11px] text-text-secondary">
                            {item.quantity} × {formatINR(item.unitPricePaise)}
                          </div>
                        </div>
                      </div>
                      <div className="tabular-nums text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatINR(item.subtotalPaise)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Order Summary */}
              <section className="rounded-xl border border-border-subtle bg-bg-main p-4 text-xs">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Cart Summary
                </h3>
                <div className="mt-3 space-y-1.5">
                  <div className="flex justify-between text-text-secondary">
                    <span>Subtotal</span>
                    <span className="tabular-nums">{formatINR(selectedCart.subtotalPaise)}</span>
                  </div>
                  {selectedCart.discountPaise > 0 && (
                    <div className="flex justify-between text-status-success">
                      <span>Discount</span>
                      <span className="tabular-nums">-{formatINR(selectedCart.discountPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-text-secondary">
                    <span>Shipping</span>
                    <span className="tabular-nums">
                      {selectedCart.shippingPaise > 0
                        ? formatINR(selectedCart.shippingPaise)
                        : 'Free'}
                    </span>
                  </div>
                  <div className="flex justify-between text-text-secondary">
                    <span>Estimated Tax (incl. GST)</span>
                    <span className="tabular-nums">{formatINR(selectedCart.taxPaise)}</span>
                  </div>
                  <div className="flex justify-between border-t border-border-subtle pt-2 text-sm font-bold text-text-primary">
                    <span>Final Cart Value</span>
                    <span className="tabular-nums text-primary">
                      {formatINR(selectedCart.totalPaise)}
                    </span>
                  </div>
                </div>
              </section>

              {/* Reminder History */}
              <section className="rounded-xl border border-border-subtle bg-bg-main p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                  Reminder History ({selectedCart.reminders.length})
                </h3>
                {selectedCart.reminders.length === 0 ? (
                  <p className="mt-2.5 text-xs text-text-muted">
                    No recovery reminders have been sent for this cart yet.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {selectedCart.reminders.map((rem) => (
                      <div
                        key={rem.id}
                        className="flex items-center justify-between rounded-lg border border-border-subtle bg-bg-card px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-text-primary">
                            Reminder #{rem.reminderNumber} ·{' '}
                            <span className="capitalize">{rem.channel}</span> ({rem.reminderType})
                          </div>
                          <div className="mt-0.5 text-[11px] text-text-muted">
                            {new Date(rem.sentAt).toLocaleString('en-IN')} · By {rem.sentBy}
                          </div>
                          {rem.errorMessage && (
                            <div className="mt-0.5 text-[11px] text-status-warning">
                              {rem.errorMessage}
                            </div>
                          )}
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            rem.deliveryStatus === 'sent'
                              ? 'bg-status-success/15 text-status-success'
                              : rem.deliveryStatus === 'not_configured'
                                ? 'bg-status-warning/15 text-status-warning'
                                : 'bg-status-error/15 text-status-error'
                          }`}
                        >
                          {rem.deliveryStatus.replace('_', ' ')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Sending Reminder */}
      {confirmRemindCart && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <h2 className="text-lg font-semibold text-text-primary">
              Send Recovery Reminder?
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-text-secondary">
              This will send an email recovery reminder to{' '}
              <span className="font-semibold text-text-primary">
                {confirmRemindCart.customerName}
              </span>{' '}
              ({confirmRemindCart.customerEmail}) with a direct link back to their{' '}
              <span className="font-semibold text-primary">
                {formatINR(confirmRemindCart.totalPaise)}
              </span>{' '}
              cart.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRemindCart(null)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={remindMutation.isPending}
                onClick={() => remindMutation.mutate(confirmRemindCart.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{remindMutation.isPending ? 'Sending...' : 'Confirm & Send'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
