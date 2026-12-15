import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Filter,
  Gift,
  IndianRupee,
  Pencil,
  Percent,
  Plus,
  Search,
  ShoppingCart,
  Tag,
  Trash2,
  Truck,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatINR, formatNumberIN } from '../shared/format';
import type { PromotionRecord, PromotionType } from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface PromotionsSummary {
  total: number;
  active: number;
  inactive: number;
  totalRedemptions: number;
  totalDiscountGivenPaise: number;
  typeCounts: Record<PromotionType, number>;
}

interface PromotionsResponse {
  promotions: PromotionRecord[];
  summary: PromotionsSummary;
}

const TYPE_META: Record<
  PromotionType,
  { label: string; badgeClass: string; icon: typeof Tag }
> = {
  coupon: {
    label: 'Coupon',
    badgeClass: 'border-primary/30 bg-primary-muted/35 text-primary-light',
    icon: Percent,
  },
  flash_sale: {
    label: 'Flash Sale',
    badgeClass: 'border-status-warning/40 bg-status-warning text-bg-main font-semibold',
    icon: Zap,
  },
  bogo: {
    label: 'BOGO',
    badgeClass: 'border-purple-400/30 bg-purple-400/20 text-purple-200',
    icon: ShoppingCart,
  },
  free_shipping: {
    label: 'Free Shipping',
    badgeClass: 'border-sky-400/30 bg-sky-400/20 text-sky-200',
    icon: Truck,
  },
  discount: {
    label: 'Discount',
    badgeClass: 'border-status-success/40 bg-status-success/20 text-status-success',
    icon: Gift,
  },
};

export function PromotionsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [typeFilter, setTypeFilter] = useState<'all' | PromotionType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'running' | 'upcoming'>('all');
  const [search, setSearch] = useState('');
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'updated' | 'redemptions' | 'discount'>('updated');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PromotionRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formType, setFormType] = useState<PromotionType>('coupon');
  const [formDescription, setFormDescription] = useState('');
  const [formDiscountType, setFormDiscountType] = useState<'percentage' | 'fixed' | 'none'>('percentage');
  const [formDiscountValue, setFormDiscountValue] = useState('15');
  const [formUsageLimit, setFormUsageLimit] = useState('1000');
  const [formStartsAt, setFormStartsAt] = useState(new Date().toISOString().slice(0, 10));
  const [formEndsAt, setFormEndsAt] = useState(
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );
  const [formIsActive, setFormIsActive] = useState(true);

  const promotionsQuery = useQuery({
    queryKey: ['promotions', typeFilter, statusFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({
        type: typeFilter,
        status: statusFilter,
        search,
      });
      return apiFetch<PromotionsResponse>(`/api/admin/promotions?${params.toString()}`);
    },
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: formName.trim(),
        code: formCode.trim().toUpperCase(),
        type: formType,
        description: formDescription.trim(),
        discountType: formDiscountType,
        discountValue: formDiscountType === 'none' ? 0 : Number(formDiscountValue) || 0,
        usageLimit: formUsageLimit.trim() ? Number(formUsageLimit) : null,
        startsAt: new Date(formStartsAt).toISOString(),
        endsAt: new Date(formEndsAt).toISOString(),
        isActive: formIsActive,
      };
      if (editing) {
        return apiFetch(`/api/admin/promotions/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/admin/promotions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      addToast('success', editing ? 'Promotion updated.' : 'Promotion created.');
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['promotions'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/admin/promotions/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      addToast('success', 'Promotion status updated.');
      queryClient.invalidateQueries({ queryKey: ['promotions'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/admin/promotions/${id}/duplicate`, { method: 'POST' }),
    onSuccess: () => {
      addToast('success', 'Promotion duplicated as inactive draft.');
      queryClient.invalidateQueries({ queryKey: ['promotions'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/promotions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      addToast('info', 'Promotion removed.');
      queryClient.invalidateQueries({ queryKey: ['promotions'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const openCreate = () => {
    setEditing(null);
    setFormName('');
    setFormCode('SAVE15');
    setFormType('coupon');
    setFormDescription('Flat 15% off on eligible orders');
    setFormDiscountType('percentage');
    setFormDiscountValue('15');
    setFormUsageLimit('1000');
    setFormStartsAt(new Date().toISOString().slice(0, 10));
    setFormEndsAt(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10));
    setFormIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (p: PromotionRecord) => {
    setEditing(p);
    setFormName(p.name);
    setFormCode(p.code);
    setFormType(p.type);
    setFormDescription(p.description);
    setFormDiscountType(p.discountType);
    setFormDiscountValue(String(p.discountValue));
    setFormUsageLimit(p.usageLimit ? String(p.usageLimit) : '');
    setFormStartsAt(p.startsAt.slice(0, 10));
    setFormEndsAt(p.endsAt.slice(0, 10));
    setFormIsActive(p.isActive);
    setModalOpen(true);
  };

  const summary: PromotionsSummary = promotionsQuery.data?.summary ?? {
    total: 0,
    active: 0,
    inactive: 0,
    totalRedemptions: 0,
    totalDiscountGivenPaise: 0,
    typeCounts: {
      coupon: 0,
      discount: 0,
      flash_sale: 0,
      bogo: 0,
      free_shipping: 0,
    },
  };

  const filteredAndSorted = useMemo(() => {
    const now = Date.now();
    let list = [...(promotionsQuery.data?.promotions ?? [])];
    if (dateFilter === 'running') {
      list = list.filter((p) => Date.parse(p.startsAt) <= now && Date.parse(p.endsAt) >= now);
    } else if (dateFilter === 'upcoming') {
      list = list.filter((p) => Date.parse(p.startsAt) > now);
    }
    if (sortBy === 'redemptions') {
      list.sort((a, b) => b.usedCount - a.usedCount);
    } else if (sortBy === 'discount') {
      list.sort((a, b) => b.discountGivenPaise - a.discountGivenPaise);
    } else {
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return list;
  }, [promotionsQuery.data?.promotions, dateFilter, sortBy]);

  const totalCount = filteredAndSorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedPromotions = filteredAndSorted.slice(startIdx, startIdx + rowsPerPage);

  const pageNumbers = useMemo(() => {
    const pages: (number | 'ellipsis')[] = [];
    if (totalPages <= 5) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safePage > 3) pages.push('ellipsis');
      for (let i = Math.max(2, safePage - 1); i <= Math.min(totalPages - 1, safePage + 1); i++) {
        pages.push(i);
      }
      if (safePage < totalPages - 2) pages.push('ellipsis');
      pages.push(totalPages);
    }
    return pages;
  }, [totalPages, safePage]);

  const handleExportCsv = () => {
    const target =
      selectedIds.size > 0
        ? filteredAndSorted.filter((p) => selectedIds.has(p.id))
        : filteredAndSorted;
    downloadCsv(
      'shopverse-promotions.csv',
      ['Name', 'Code', 'Type', 'Description', 'Discount', 'Used', 'Limit', 'Starts', 'Ends', 'Status'],
      target.map((p) => [
        p.name,
        p.code,
        TYPE_META[p.type].label,
        p.description,
        p.discountType === 'percentage'
          ? `${p.discountValue}%`
          : p.discountType === 'fixed'
            ? `₹${p.discountValue}`
            : '—',
        p.usedCount,
        p.usageLimit ?? 'Unlimited',
        p.startsAt.slice(0, 10),
        p.endsAt.slice(0, 10),
        p.isActive ? 'Active' : 'Inactive',
      ])
    );
    addToast('success', `Exported ${target.length} promotion(s) to CSV.`);
  };

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    const allChecked = pagedPromotions.length > 0 && pagedPromotions.every((p) => next.has(p.id));
    if (allChecked) pagedPromotions.forEach((p) => next.delete(p.id));
    else pagedPromotions.forEach((p) => next.add(p.id));
    setSelectedIds(next);
  };

  const toggleRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const activePct =
    summary.total > 0 ? ((summary.active / summary.total) * 100).toFixed(1) : '0.0';

  const kpiCards = [
    {
      label: 'Total Promotions',
      value: formatNumberIN(summary.total),
      delta: `${summary.active} live`,
      subtext: 'configured campaigns',
      icon: Tag,
      iconClass: 'bg-primary text-bg-main',
      isSelected: statusFilter === 'all' && typeFilter === 'all',
      onClick: () => {
        setTypeFilter('all');
        setStatusFilter('all');
        setPage(1);
      },
    },
    {
      label: 'Active Promotions',
      value: formatNumberIN(summary.active),
      delta: `${activePct}%`,
      subtext: `${activePct}% of total`,
      icon: Percent,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: statusFilter === 'active',
      onClick: () => {
        setStatusFilter('active');
        setPage(1);
      },
    },
    {
      label: 'Total Redemption',
      value: formatNumberIN(summary.totalRedemptions),
      delta: 'verified uses',
      subtext: 'coupon & offer redemptions',
      icon: Users,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: sortBy === 'redemptions',
      onClick: () => {
        setSortBy('redemptions');
        setPage(1);
      },
    },
    {
      label: 'Total Discount Given',
      value: formatINR(summary.totalDiscountGivenPaise),
      delta: 'campaign ROI',
      subtext: 'cumulative buyer savings',
      icon: IndianRupee,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: sortBy === 'discount',
      onClick: () => {
        setSortBy('discount');
        setPage(1);
      },
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Promotions
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Create and manage discounts, coupons, offers and marketing campaigns
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/admin/reports')}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <BarChart3 className="h-3.5 w-3.5 text-text-secondary" />
            <span>Campaign Report</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-text-secondary" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Create Promotion</span>
          </button>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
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
                  <div className="mt-1 truncate tabular-nums text-2xl font-bold text-text-primary">
                    {card.value}
                  </div>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-[11px] text-text-muted">{card.subtext}</span>
                <span className="tabular-nums inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
                  <ArrowUpRight className="h-3.5 w-3.5" />
                  {card.delta}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Pill-Bar Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {[
            { key: 'all' as const, label: 'All Promotions', count: summary.total },
            { key: 'coupon' as const, label: 'Coupons', count: summary.typeCounts.coupon },
            { key: 'discount' as const, label: 'Discounts', count: summary.typeCounts.discount },
            { key: 'flash_sale' as const, label: 'Flash Sales', count: summary.typeCounts.flash_sale },
            { key: 'bogo' as const, label: 'BOGO', count: summary.typeCounts.bogo },
            { key: 'free_shipping' as const, label: 'Free Shipping', count: summary.typeCounts.free_shipping },
          ].map((tab) => {
            const active = typeFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setTypeFilter(tab.key);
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
              placeholder="Search by name or code..."
              className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by promotion type"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as typeof typeFilter);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Type: All</option>
              <option value="coupon">Type: Coupon</option>
              <option value="discount">Type: Discount</option>
              <option value="flash_sale">Type: Flash Sale</option>
              <option value="bogo">Type: BOGO</option>
              <option value="free_shipping">Type: Free Shipping</option>
            </select>

            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as typeof statusFilter);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Status: All</option>
              <option value="active">Status: Active</option>
              <option value="inactive">Status: Inactive</option>
            </select>

            <select
              aria-label="Filter by date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value as typeof dateFilter);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Date: All Time</option>
              <option value="running">Date: Currently Running</option>
              <option value="upcoming">Date: Upcoming</option>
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
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 rounded-lg border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none"
              >
                <option value="updated">Sort: Recently Updated</option>
                <option value="redemptions">Sort: Most Redeemed</option>
                <option value="discount">Sort: Highest Savings Given</option>
              </select>

              {(typeFilter !== 'all' ||
                statusFilter !== 'all' ||
                dateFilter !== 'all' ||
                search) && (
                <button
                  type="button"
                  onClick={() => {
                    setTypeFilter('all');
                    setStatusFilter('all');
                    setDateFilter('all');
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
                onClick={handleExportCsv}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-3 text-xs font-semibold text-primary hover:bg-primary/25"
              >
                <Download className="h-3.5 w-3.5" />
                Export Selected ({selectedIds.size})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Promotions Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-11 px-4 py-3.5 align-middle">
                  <input
                    type="checkbox"
                    aria-label="Select all promotions on page"
                    checked={
                      pagedPromotions.length > 0 &&
                      pagedPromotions.every((p) => selectedIds.has(p.id))
                    }
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                  />
                </th>
                <th className="px-3 py-3.5 align-middle">Promotion</th>
                <th className="px-3 py-3.5 align-middle">Type</th>
                <th className="px-3 py-3.5 align-middle">Description</th>
                <th className="px-3 py-3.5 text-center align-middle">Discount</th>
                <th className="px-3 py-3.5 text-center align-middle">Usage</th>
                <th className="px-3 py-3.5 align-middle">Validity</th>
                <th className="px-3 py-3.5 align-middle">Status</th>
                <th className="px-4 py-3.5 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {promotionsQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-12 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedPromotions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-sm text-text-muted">
                    No promotions match your current filters.
                  </td>
                </tr>
              ) : (
                pagedPromotions.map((p) => {
                  const meta = TYPE_META[p.type];
                  const Icon = meta.icon;
                  const starts = new Date(p.startsAt);
                  const ends = new Date(p.endsAt);

                  return (
                    <tr
                      key={p.id}
                      className="transition-colors hover:bg-bg-card-secondary/45"
                    >
                      <td className="px-4 py-3.5 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={selectedIds.has(p.id)}
                          onChange={() => toggleRow(p.id)}
                          className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                        />
                      </td>

                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-primary-light">
                            <Icon className="h-4.5 w-4.5" />
                          </div>
                          <div className="min-w-0 max-w-[190px]">
                            <div title={p.name} className="truncate text-xs font-semibold text-text-primary">{p.name}</div>
                            <div className="mt-0.5 font-mono text-[11px] text-text-muted whitespace-nowrap">
                              Code: {p.code}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-xs text-text-secondary">
                        <div className="max-w-[210px] truncate" title={p.description}>
                          {p.description}
                        </div>
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {p.discountType === 'percentage'
                          ? `${p.discountValue}%`
                          : p.discountType === 'fixed'
                            ? `₹${formatNumberIN(p.discountValue)}`
                            : '—'}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs text-text-primary whitespace-nowrap">
                        {formatNumberIN(p.usedCount)} /{' '}
                        {p.usageLimit === null ? '∞' : formatNumberIN(p.usageLimit)}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        <div className="font-medium text-text-primary">
                          {starts.toLocaleDateString('en-US', {
                            month: 'short',
                            day: '2-digit',
                            year: 'numeric',
                          })}{' '}
                          –
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-muted">
                          {ends.toLocaleDateString('en-US', {
                            month: 'short',
                            day: '2-digit',
                            year: 'numeric',
                          })}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={p.isActive}
                          aria-label={`Toggle active status for ${p.name}`}
                          disabled={toggleStatusMutation.isPending}
                          onClick={() =>
                            toggleStatusMutation.mutate({
                              id: p.id,
                              isActive: !p.isActive,
                            })
                          }
                          className="inline-flex items-center gap-2.5 whitespace-nowrap disabled:opacity-50"
                        >
                          <span
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                              p.isActive
                                ? 'bg-primary'
                                : 'border border-border-subtle bg-bg-card-secondary'
                            }`}
                          >
                            <span
                              className={`inline-block h-4.5 w-4.5 transform rounded-full transition-transform ${
                                p.isActive
                                  ? 'translate-x-5.5 bg-white'
                                  : 'translate-x-1 bg-text-secondary'
                              }`}
                            />
                          </span>
                          <span className="text-xs font-medium text-text-primary whitespace-nowrap">
                            {p.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </button>
                      </td>

                      <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            aria-label={`Edit ${p.name}`}
                            title="Edit promotion"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateMutation.mutate(p.id)}
                            aria-label={`Duplicate ${p.name}`}
                            title="Duplicate promotion"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteMutation.mutate(p.id)}
                            aria-label={`Delete ${p.name}`}
                            title="Delete promotion"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-status-error"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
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

      {/* Bottom Pagination Bar */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card px-5 py-3.5 text-xs text-text-secondary sm:flex-row">
        <div className="tabular-nums">
          Showing {totalCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} promotions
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

      {/* Create / Edit Promotion Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">
                {editing ? 'Edit Promotion' : 'Create Promotion'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                saveMutation.mutate();
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Campaign Name
                  </label>
                  <input
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Summer Sale"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Promo Code
                  </label>
                  <input
                    required
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                    placeholder="SUMMER25"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Promotion Type
                  </label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as PromotionType)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    <option value="coupon">Coupon</option>
                    <option value="discount">Discount</option>
                    <option value="flash_sale">Flash Sale</option>
                    <option value="bogo">BOGO</option>
                    <option value="free_shipping">Free Shipping</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Discount Type
                  </label>
                  <select
                    value={formDiscountType}
                    onChange={(e) =>
                      setFormDiscountType(e.target.value as typeof formDiscountType)
                    }
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount (₹)</option>
                    <option value="none">No Direct Discount (BOGO / Free Ship)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Discount Value
                  </label>
                  <input
                    type="number"
                    min="0"
                    disabled={formDiscountType === 'none'}
                    value={formDiscountValue}
                    onChange={(e) => setFormDiscountValue(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary disabled:opacity-50"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Usage Limit (blank = ∞)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={formUsageLimit}
                    onChange={(e) => setFormUsageLimit(e.target.value)}
                    placeholder="5000"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Description
                </label>
                <input
                  required
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Start Date
                  </label>
                  <input
                    type="date"
                    required
                    value={formStartsAt}
                    onChange={(e) => setFormStartsAt(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    End Date
                  </label>
                  <input
                    type="date"
                    required
                    value={formEndsAt}
                    onChange={(e) => setFormEndsAt(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={formIsActive}
                  onChange={(e) => setFormIsActive(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                <span>Promotion Active</span>
              </label>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {saveMutation.isPending ? 'Saving...' : 'Save Promotion'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
