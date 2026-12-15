import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Filter,
  Mail,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  Search,
  ShoppingCart,
  Star,
  Upload,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { FulfillmentStatusBadge, PaymentStatusBadge } from '../components/StatusBadge';
import { CsvPreviewTable, parseAndValidateCsv } from '../components/CsvPreviewTable';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatINR, formatNumberIN, getInitials } from '../shared/format';
import type {
  CustomerStatus,
  CustomerTier,
  OrderWithItems,
  PublicUser,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface CustomerSummaryRow extends PublicUser {
  status: CustomerStatus;
  tier: CustomerTier;
  totalOrders: number;
  paidOrders: number;
  totalSpentPaise: number;
  avgOrderPaise: number;
  lastOrderDate: string | null;
  lastOrderNumber: string | null;
}

interface CustomersSummary {
  total: number;
  active: number;
  inactive: number;
  blocked: number;
  repeat: number;
  newCustomers: number;
}

interface CustomersResponse {
  customers: CustomerSummaryRow[];
  summary: CustomersSummary;
}

export function CustomersPage() {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const { addToast } = useUiStore();

  const [segment, setSegment] = useState<'all' | 'active' | 'inactive' | 'new' | 'repeat' | 'blocked'>('all');
  const [tierFilter, setTierFilter] = useState<'all' | CustomerTier>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | CustomerStatus>('all');
  const [joinedRange, setJoinedRange] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [search, setSearch] = useState(searchParams.get('q') || '');

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) {
      setSearch(q);
      setPage(1);
    }
  }, [searchParams]);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'spent_desc' | 'orders_desc' | 'recent' | 'name'>('spent_desc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerSummaryRow | null>(null);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formTier, setFormTier] = useState<CustomerTier>('Member');
  const [formStatus, setFormStatus] = useState<CustomerStatus>('active');

  const [importOpen, setImportOpen] = useState(false);
  const [csvImportText, setCsvImportText] = useState(
    'name,email,phone,tier,status\nMeera Nair,meera.nair@example.in,+91 98200 11223,Member,active'
  );

  const customersQuery = useQuery({
    queryKey: ['customers-page', segment, tierFilter, statusFilter, joinedRange, search],
    queryFn: () => {
      const params = new URLSearchParams({
        segment,
        tier: tierFilter,
        status: statusFilter,
        joinedRange,
        search,
      });
      return apiFetch<CustomersResponse>(`/api/admin/customers?${params.toString()}`);
    },
  });

  const detailQuery = useQuery({
    queryKey: ['customer-detail', drawerId],
    queryFn: () =>
      apiFetch<{ customer: PublicUser; orders: OrderWithItems[] }>(
        `/api/admin/customers/${drawerId}`
      ),
    enabled: Boolean(drawerId),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: formName.trim(),
        email: formEmail.trim(),
        phone: formPhone.trim() || undefined,
        tier: formTier,
        status: formStatus,
      };
      if (editingCustomer) {
        return apiFetch(`/api/admin/customers/${editingCustomer.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/admin/customers', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      addToast('success', editingCustomer ? 'Customer updated.' : 'Customer added.');
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['customers-page'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: CustomerStatus }) =>
      apiFetch(`/api/admin/customers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      addToast('success', 'Customer status updated.');
      queryClient.invalidateQueries({ queryKey: ['customers-page'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const importCsvMutation = useMutation({
    mutationFn: async () => {
      const lines = csvImportText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) throw new Error('Provide a header row and at least one customer row.');
      let imported = 0;
      for (const row of lines.slice(1)) {
        const [name, email, phone, tier, status] = row.split(',').map((c) => c.trim());
        if (!name || !email) continue;
        await apiFetch('/api/admin/customers', {
          method: 'POST',
          body: JSON.stringify({
            name,
            email,
            phone: phone || undefined,
            tier: (['VIP', 'Member', 'New'].includes(tier) ? tier : 'Member') as CustomerTier,
            status: (['active', 'inactive', 'blocked'].includes(status)
              ? status
              : 'active') as CustomerStatus,
          }),
        });
        imported += 1;
      }
      return imported;
    },
    onSuccess: (count) => {
      addToast('success', `Imported ${count} customer${count === 1 ? '' : 's'}.`);
      setImportOpen(false);
      queryClient.invalidateQueries({ queryKey: ['customers-page'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const openCreateModal = () => {
    setEditingCustomer(null);
    setFormName('');
    setFormEmail('');
    setFormPhone('');
    setFormTier('Member');
    setFormStatus('active');
    setModalOpen(true);
  };

  const openEditModal = (c: CustomerSummaryRow) => {
    setEditingCustomer(c);
    setFormName(c.name);
    setFormEmail(c.email);
    setFormPhone(c.phone || '');
    setFormTier(c.tier);
    setFormStatus(c.status);
    setOpenMenuId(null);
    setModalOpen(true);
  };

  const summary: CustomersSummary = customersQuery.data?.summary ?? {
    total: 0,
    active: 0,
    inactive: 0,
    blocked: 0,
    repeat: 0,
    newCustomers: 0,
  };

  const sortedCustomers = useMemo(() => {
    const list = [...(customersQuery.data?.customers ?? [])];
    if (sortBy === 'orders_desc') {
      list.sort((a, b) => b.totalOrders - a.totalOrders);
    } else if (sortBy === 'recent') {
      list.sort((a, b) => (b.lastOrderDate || '').localeCompare(a.lastOrderDate || ''));
    } else if (sortBy === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => b.totalSpentPaise - a.totalSpentPaise);
    }
    return list;
  }, [customersQuery.data?.customers, sortBy]);

  const totalCount = sortedCustomers.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedCustomers = sortedCustomers.slice(startIdx, startIdx + rowsPerPage);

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
        ? sortedCustomers.filter((c) => selectedIds.has(c.id))
        : sortedCustomers;
    downloadCsv(
      'shopverse-customers.csv',
      ['Name', 'Email', 'Phone', 'Tier', 'Orders', 'Total Spent (INR)', 'Avg Order (INR)', 'Status', 'Joined'],
      target.map((c) => [
        c.name,
        c.email,
        c.phone || '',
        c.tier,
        c.totalOrders,
        (c.totalSpentPaise / 100).toFixed(2),
        (c.avgOrderPaise / 100).toFixed(2),
        c.status,
        new Date(c.createdAt).toLocaleDateString('en-IN'),
      ])
    );
    addToast('success', `Exported ${target.length} customer records to CSV.`);
  };

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    const allChecked = pagedCustomers.length > 0 && pagedCustomers.every((c) => next.has(c.id));
    if (allChecked) pagedCustomers.forEach((c) => next.delete(c.id));
    else pagedCustomers.forEach((c) => next.add(c.id));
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
  const inactivePct =
    summary.total > 0 ? (((summary.inactive + summary.blocked) / summary.total) * 100).toFixed(1) : '0.0';
  const repeatPct =
    summary.total > 0 ? ((summary.repeat / summary.total) * 100).toFixed(1) : '0.0';

  const kpiCards = [
    {
      label: 'Total Customers',
      value: formatNumberIN(summary.total),
      delta: `+${summary.newCustomers} new`,
      positive: true,
      subtext: 'registered accounts',
      icon: Users,
      iconClass: 'bg-primary text-bg-main',
      isSelected: segment === 'all',
      onClick: () => {
        setSegment('all');
        setPage(1);
      },
    },
    {
      label: 'Active Customers',
      value: formatNumberIN(summary.active),
      delta: `${activePct}%`,
      positive: true,
      subtext: `${activePct}% of total`,
      icon: Star,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: segment === 'active',
      onClick: () => {
        setSegment('active');
        setPage(1);
      },
    },
    {
      label: 'Inactive Customers',
      value: formatNumberIN(summary.inactive + summary.blocked),
      delta: `${inactivePct}%`,
      positive: summary.inactive + summary.blocked === 0,
      subtext: `${inactivePct}% of total`,
      icon: UserX,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: segment === 'inactive',
      onClick: () => {
        setSegment('inactive');
        setPage(1);
      },
    },
    {
      label: 'Repeat Customers',
      value: formatNumberIN(summary.repeat),
      delta: `${repeatPct}%`,
      positive: true,
      subtext: `${repeatPct}% of total`,
      icon: ShoppingCart,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: segment === 'repeat',
      onClick: () => {
        setSegment('repeat');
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
            Customers
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage your customers, view their orders and activity
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-text-secondary" />
            <span>Import</span>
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
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Customer</span>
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
                <span
                  className={`tabular-nums inline-flex shrink-0 items-center gap-0.5 font-semibold whitespace-nowrap ${
                    card.positive ? 'text-status-success' : 'text-status-error'
                  }`}
                >
                  {card.positive ? (
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  ) : (
                    <ArrowDownRight className="h-3.5 w-3.5" />
                  )}
                  {card.delta}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Pill-Bar Segment Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {[
            { key: 'all' as const, label: 'All Customers', count: summary.total },
            { key: 'active' as const, label: 'Active', count: summary.active },
            { key: 'inactive' as const, label: 'Inactive', count: summary.inactive },
            { key: 'new' as const, label: 'New', count: summary.newCustomers },
            { key: 'repeat' as const, label: 'Repeat', count: summary.repeat },
            { key: 'blocked' as const, label: 'Blocked', count: summary.blocked },
          ].map((tab) => {
            const active = segment === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setSegment(tab.key);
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
              placeholder="Search by name, email or phone..."
              className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by customer type"
              value={tierFilter}
              onChange={(e) => {
                setTierFilter(e.target.value as typeof tierFilter);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Customer Type: All</option>
              <option value="VIP">Customer Type: VIP</option>
              <option value="Member">Customer Type: Member</option>
              <option value="New">Customer Type: New</option>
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
              <option value="blocked">Status: Blocked</option>
            </select>

            <select
              aria-label="Filter by joined date"
              value={joinedRange}
              onChange={(e) => {
                setJoinedRange(e.target.value as typeof joinedRange);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Joined: All Time</option>
              <option value="7d">Joined: Last 7 Days</option>
              <option value="30d">Joined: Last 30 Days</option>
              <option value="90d">Joined: Last 90 Days</option>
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
                <option value="spent_desc">Sort: Highest Paid Spend</option>
                <option value="orders_desc">Sort: Most Orders</option>
                <option value="recent">Sort: Latest Order</option>
                <option value="name">Sort: Name A–Z</option>
              </select>

              {(segment !== 'all' ||
                tierFilter !== 'all' ||
                statusFilter !== 'all' ||
                joinedRange !== 'all' ||
                search) && (
                <button
                  type="button"
                  onClick={() => {
                    setSegment('all');
                    setTierFilter('all');
                    setStatusFilter('all');
                    setJoinedRange('all');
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

      {/* Customers Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div
          className={`overflow-x-auto ${
            openMenuId && pagedCustomers.length <= 2 ? 'pb-24' : ''
          }`}
        >
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-11 px-4 py-3.5 align-middle">
                  <input
                    type="checkbox"
                    aria-label="Select all customers on page"
                    checked={
                      pagedCustomers.length > 0 &&
                      pagedCustomers.every((c) => selectedIds.has(c.id))
                    }
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                  />
                </th>
                <th className="px-3 py-3.5 align-middle">Customer</th>
                <th className="px-3 py-3.5 align-middle">Email / Phone</th>
                <th className="px-3 py-3.5 text-center align-middle">Orders</th>
                <th className="px-3 py-3.5 text-right align-middle">Total Spent</th>
                <th className="px-3 py-3.5 text-right align-middle">Avg. Order</th>
                <th className="px-3 py-3.5 align-middle">Last Order</th>
                <th className="px-3 py-3.5 align-middle">Status</th>
                <th className="px-4 py-3.5 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {customersQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-12 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-sm text-text-muted">
                    No customers match your current filters.
                  </td>
                </tr>
              ) : (
                pagedCustomers.map((c, idx) => {
                  const lastOrd = c.lastOrderDate ? new Date(c.lastOrderDate) : null;
                  return (
                    <tr
                      key={c.id}
                      className="transition-colors hover:bg-bg-card-secondary/45"
                    >
                      <td className="px-4 py-3.5 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select ${c.name}`}
                          checked={selectedIds.has(c.id)}
                          onChange={() => toggleRow(c.id)}
                          className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                        />
                      </td>

                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-3">
                          {c.avatarUrl ? (
                            <img
                              src={c.avatarUrl}
                              alt={c.name}
                              referrerPolicy="no-referrer"
                              className="h-10 w-10 shrink-0 rounded-full object-cover"
                            />
                          ) : (
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-card-secondary text-xs font-semibold text-primary-light">
                              {getInitials(c.name)}
                            </div>
                          )}
                          <div className="min-w-0 max-w-[180px]">
                            <div className="truncate text-xs font-semibold text-text-primary" title={c.name}>
                              {c.name}
                            </div>
                            <span
                              className={`mt-1 inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                                c.status === 'blocked'
                                  ? 'bg-status-error/20 text-status-error'
                                  : c.tier === 'VIP'
                                    ? 'bg-primary-muted/35 text-primary-light'
                                    : 'bg-bg-card-secondary text-text-secondary'
                              }`}
                            >
                              {c.status === 'blocked' ? 'Blocked' : c.tier}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-xs">
                        <div className="flex items-center gap-1.5 text-text-primary">
                          <Mail className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                          <span className="truncate max-w-[200px]">{c.email}</span>
                        </div>
                        {c.phone && (
                          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-text-muted whitespace-nowrap">
                            <Phone className="h-3 w-3 shrink-0" />
                            <span>{c.phone}</span>
                          </div>
                        )}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatNumberIN(c.totalOrders)}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatINR(c.totalSpentPaise)}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs font-medium text-text-secondary whitespace-nowrap">
                        {formatINR(c.avgOrderPaise)}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        {lastOrd ? (
                          <div>
                            <div className="font-medium text-text-primary">
                              {lastOrd.toLocaleDateString('en-US', {
                                month: 'short',
                                day: '2-digit',
                                year: 'numeric',
                              })}
                            </div>
                            <div className="mt-0.5 text-[11px] text-text-muted">
                              {lastOrd.toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                        ) : (
                          <span className="text-text-muted">—</span>
                        )}
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold ${
                            c.status === 'active'
                              ? 'bg-status-success text-bg-main'
                              : c.status === 'blocked'
                                ? 'bg-status-error/85 text-white'
                                : 'bg-bg-card-secondary text-text-secondary'
                          }`}
                        >
                          {c.status === 'active'
                            ? 'Active'
                            : c.status === 'blocked'
                              ? 'Blocked'
                              : 'Inactive'}
                        </span>
                      </td>

                      <td className="relative px-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setDrawerId(c.id)}
                            aria-label={`View ${c.name} history`}
                            title="View order history"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            aria-label={`Edit ${c.name}`}
                            title="Edit customer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuId((cur) => (cur === c.id ? null : c.id))
                            }
                            aria-label={`More actions for ${c.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>

                        {openMenuId === c.id && (
                          <div
                            className={`absolute right-4 z-30 w-44 rounded-xl border border-border-subtle bg-bg-card p-1.5 text-left shadow-xl ${
                              idx >= pagedCustomers.length - 2 && idx > 0 ? 'bottom-12' : 'top-12'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                setDrawerId(c.id);
                              }}
                              className="flex w-full items-center rounded-lg px-3 py-2 text-xs text-text-primary hover:bg-bg-card-secondary"
                            >
                              View Order History
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                updateStatusMutation.mutate({
                                  id: c.id,
                                  status: c.status === 'blocked' ? 'active' : 'blocked',
                                });
                              }}
                              className={`flex w-full items-center rounded-lg px-3 py-2 text-xs hover:bg-bg-card-secondary ${
                                c.status === 'blocked' ? 'text-status-success' : 'text-status-error'
                              }`}
                            >
                              {c.status === 'blocked' ? 'Unblock Customer' : 'Block Customer'}
                            </button>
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
          Showing {totalCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} customers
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

      {/* Add / Edit Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">
                {editingCustomer ? 'Edit Customer' : 'Add Customer'}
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
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Full Name
                </label>
                <input
                  required
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Email Address
                </label>
                <input
                  required
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Phone Number
                </label>
                <input
                  value={formPhone}
                  onChange={(e) => setFormPhone(e.target.value)}
                  placeholder="+91 98000 00000"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Customer Tier
                  </label>
                  <select
                    value={formTier}
                    onChange={(e) => setFormTier(e.target.value as CustomerTier)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    <option value="VIP">VIP</option>
                    <option value="Member">Member</option>
                    <option value="New">New</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Status
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as CustomerStatus)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                    <option value="blocked">Blocked</option>
                  </select>
                </div>
              </div>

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
                  {saveMutation.isPending ? 'Saving...' : 'Save Customer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Import Customers via CSV</h2>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs text-text-secondary">
              Columns: <code className="font-mono text-primary">name,email,phone,tier,status</code>
            </p>
            <textarea
              rows={4}
              value={csvImportText}
              onChange={(e) => setCsvImportText(e.target.value)}
              className="mt-3 w-full rounded-xl border border-border-subtle bg-bg-main p-3 font-mono text-xs text-text-primary outline-none focus:border-primary"
            />
            <CsvPreviewTable
              csvText={csvImportText}
              requiredColumns={['name', 'email']}
              validateCell={(col, val) => {
                if (col === 'email' && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
                  return 'Invalid email address';
                }
                return null;
              }}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  importCsvMutation.isPending ||
                  (() => {
                    const p = parseAndValidateCsv(csvImportText, ['name', 'email'], (col, val) =>
                      col === 'email' && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)
                        ? 'Invalid email'
                        : null
                    );
                    return p.errorCount > 0 || p.rows.length === 0;
                  })()
                }
                onClick={() => importCsvMutation.mutate()}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {importCsvMutation.isPending ? 'Importing...' : 'Import Customers'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Details Drawer */}
      {drawerId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
          <div className="flex h-full w-full max-w-lg flex-col border-l border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-4">
              <h2 className="text-lg font-semibold text-text-primary">Customer Details</h2>
              <button
                type="button"
                onClick={() => setDrawerId(null)}
                className="rounded-lg p-1 text-text-muted hover:text-text-primary"
                aria-label="Close drawer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {detailQuery.isLoading ? (
              <div className="mt-6 space-y-3">
                <div className="h-16 animate-pulse rounded-xl bg-bg-card-secondary" />
                <div className="h-40 animate-pulse rounded-xl bg-bg-card-secondary" />
              </div>
            ) : detailQuery.data ? (
              <div className="mt-5 flex-1 space-y-5 overflow-y-auto pr-1">
                <div className="rounded-xl border border-border-subtle bg-bg-main p-4">
                  <div className="text-base font-semibold text-text-primary">
                    {detailQuery.data.customer.name}
                  </div>
                  <div className="mt-1 text-xs text-text-secondary">
                    {detailQuery.data.customer.email}
                  </div>
                  {detailQuery.data.customer.phone && (
                    <div className="mt-0.5 text-xs text-text-muted">
                      {detailQuery.data.customer.phone}
                    </div>
                  )}
                  <div className="mt-2 text-[11px] text-text-muted">
                    Registered:{' '}
                    {new Date(detailQuery.data.customer.createdAt).toLocaleDateString('en-IN')}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-text-primary">
                    Order &amp; Payment History ({detailQuery.data.orders.length})
                  </h3>
                  <div className="mt-3 space-y-3">
                    {detailQuery.data.orders.map((ord) => (
                      <div
                        key={ord.id}
                        className="rounded-xl border border-border-subtle bg-bg-main p-4 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Link
                            to={`/admin/orders/${ord.id}`}
                            className="font-mono font-semibold text-primary hover:underline"
                          >
                            {ord.orderNumber}
                          </Link>
                          <span className="tabular-nums font-semibold text-text-primary">
                            {formatINR(ord.totalPaise)}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          <PaymentStatusBadge status={ord.paymentStatus} />
                          <FulfillmentStatusBadge status={ord.fulfillmentStatus} />
                        </div>
                        <div className="mt-2.5 text-[11px] text-text-muted">
                          Ship to: {ord.shippingAddress.line1}, {ord.shippingAddress.city},{' '}
                          {ord.shippingAddress.state} {ord.shippingAddress.postalCode}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
