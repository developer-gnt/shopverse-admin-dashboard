import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Coins,
  Download,
  Eye,
  FileText,
  Filter,
  IndianRupee,
  MoreVertical,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatINR, formatNumberIN, getInitials } from '../shared/format';
import type {
  ReturnPolicyRecord,
  ReturnRequestRecord,
  ReturnRequestType,
  ReturnStatus,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface ReturnsResponse {
  returns: ReturnRequestRecord[];
  summary: {
    total: number;
    returnRequests: number;
    refundRequests: number;
    requestedCount: number;
    approvedCount: number;
    inTransitCount: number;
    refundedCount: number;
    rejectedCount: number;
    openCount: number;
    totalRefundAmountPaise: number;
  };
  returnPolicy: ReturnPolicyRecord;
  orders: {
    id: string;
    orderNumber: string;
    customerId: string;
    customerName: string;
    customerPhone: string;
    totalPaise: number;
  }[];
}

const RETURN_STATUS_BADGE: Record<ReturnStatus, { label: string; classes: string }> = {
  requested: {
    label: 'Return Requested',
    classes: 'bg-purple-500/20 text-purple-300 border border-purple-500/40 font-semibold',
  },
  approved: {
    label: 'Approved',
    classes: 'bg-primary text-bg-main font-semibold',
  },
  in_transit: {
    label: 'In Transit',
    classes: 'bg-sky-500/20 text-sky-300 border border-sky-500/40 font-semibold',
  },
  refunded: {
    label: 'Refunded',
    classes: 'bg-status-success/85 text-bg-main font-semibold',
  },
  rejected: {
    label: 'Rejected',
    classes: 'bg-status-error/25 text-status-error border border-status-error/40 font-semibold',
  },
};

export function ReturnsPage() {
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [statusTab, setStatusTab] = useState<'all' | ReturnStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | ReturnRequestType>('all');
  const [dateFilter, setDateFilter] = useState<'all' | '7d' | '30d' | '90d'>('all');
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'recent' | 'amount_desc' | 'amount_asc'>('recent');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [policyOpen, setPolicyOpen] = useState(false);
  const [policyDraft, setPolicyDraft] = useState<ReturnPolicyRecord>({
    returnWindowDays: 7,
    autoApproveDamaged: true,
    restockingFeePct: 0,
    policySummary: '',
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [formOrderId, setFormOrderId] = useState('');
  const [formType, setFormType] = useState<ReturnRequestType>('return');
  const [formReason, setFormReason] = useState('');
  const [formAmountRupees, setFormAmountRupees] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const [inspectItem, setInspectItem] = useState<ReturnRequestRecord | null>(null);
  const [editingItem, setEditingItem] = useState<ReturnRequestRecord | null>(null);
  const [editStatus, setEditStatus] = useState<ReturnStatus>('requested');
  const [editReason, setEditReason] = useState('');
  const [editAmountRupees, setEditAmountRupees] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const returnsQuery = useQuery({
    queryKey: ['admin-returns', statusTab, typeFilter, dateFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({
        status: statusTab,
        requestType: typeFilter,
        range: dateFilter,
        search,
      });
      return apiFetch<ReturnsResponse>(`/api/admin/returns?${params.toString()}`);
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReturnStatus }) =>
      apiFetch(`/api/admin/returns/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_res, vars) => {
      addToast('success', `Request updated to ${RETURN_STATUS_BADGE[vars.status].label}.`);
      setOpenMenuId(null);
      queryClient.invalidateQueries({ queryKey: ['admin-returns'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/returns', {
        method: 'POST',
        body: JSON.stringify({
          orderId: formOrderId,
          requestType: formType,
          reason: formReason.trim(),
          amountPaise: Math.max(100, Math.round(Number(formAmountRupees || 0) * 100)),
          notes: formNotes.trim() || undefined,
        }),
      }),
    onSuccess: () => {
      addToast('success', 'Return/refund request logged.');
      setCreateOpen(false);
      setFormOrderId('');
      setFormReason('');
      setFormAmountRupees('');
      setFormNotes('');
      queryClient.invalidateQueries({ queryKey: ['admin-returns'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editingItem) throw new Error('No request selected');
      return apiFetch(`/api/admin/returns/${editingItem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editStatus,
          reason: editReason.trim(),
          amountPaise: Math.max(100, Math.round(Number(editAmountRupees || 0) * 100)),
          notes: editNotes.trim() || undefined,
        }),
      });
    },
    onSuccess: () => {
      addToast('success', 'Return request updated.');
      setEditingItem(null);
      queryClient.invalidateQueries({ queryKey: ['admin-returns'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/admin/returns/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      addToast('success', 'Request removed.');
      setOpenMenuId(null);
      queryClient.invalidateQueries({ queryKey: ['admin-returns'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const savePolicyMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/returns/policy', {
        method: 'PATCH',
        body: JSON.stringify(policyDraft),
      }),
    onSuccess: () => {
      addToast('success', 'Return policy updated.');
      setPolicyOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-returns'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const summary = returnsQuery.data?.summary ?? {
    total: 0,
    returnRequests: 0,
    refundRequests: 0,
    requestedCount: 0,
    approvedCount: 0,
    inTransitCount: 0,
    refundedCount: 0,
    rejectedCount: 0,
    openCount: 0,
    totalRefundAmountPaise: 0,
  };
  const availableOrders = returnsQuery.data?.orders ?? [];

  const sortedReturns = useMemo(() => {
    const list = [...(returnsQuery.data?.returns ?? [])];
    if (sortBy === 'amount_desc') {
      list.sort((a, b) => b.amountPaise - a.amountPaise);
    } else if (sortBy === 'amount_asc') {
      list.sort((a, b) => a.amountPaise - b.amountPaise);
    } else {
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    return list;
  }, [returnsQuery.data?.returns, sortBy]);

  const totalCount = sortedReturns.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedReturns = sortedReturns.slice(startIdx, startIdx + rowsPerPage);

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
  }, [safePage, totalPages]);

  const allOnPageSelected =
    pagedReturns.length > 0 && pagedReturns.every((r) => selectedIds.has(r.id));

  const toggleAllOnPage = () => {
    const next = new Set(selectedIds);
    if (allOnPageSelected) pagedReturns.forEach((r) => next.delete(r.id));
    else pagedReturns.forEach((r) => next.add(r.id));
    setSelectedIds(next);
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const openPolicyModal = () => {
    if (returnsQuery.data?.returnPolicy) {
      setPolicyDraft(returnsQuery.data.returnPolicy);
    }
    setPolicyOpen(true);
  };

  const openCreateModal = () => {
    const first = availableOrders[0];
    setFormOrderId(first?.id || '');
    setFormAmountRupees(first ? String(Math.round(first.totalPaise / 100)) : '');
    setFormType('return');
    setFormReason('');
    setFormNotes('');
    setCreateOpen(true);
  };

  const openEditModal = (ret: ReturnRequestRecord) => {
    setEditingItem(ret);
    setEditStatus(ret.status);
    setEditReason(ret.reason);
    setEditAmountRupees(String(Math.round(ret.amountPaise / 100)));
    setEditNotes(ret.notes || '');
    setOpenMenuId(null);
  };

  const handleExport = () => {
    downloadCsv(
      `shopverse-returns-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Request ID',
        'Order ID',
        'Customer',
        'Phone',
        'Product',
        'SKU',
        'Reason',
        'Type',
        'Amount (INR)',
        'Status',
        'Requested On',
      ],
      sortedReturns.map((r) => [
        r.requestNumber,
        r.orderNumber,
        r.customerName,
        r.customerPhone,
        r.productTitle,
        r.sku,
        r.reason,
        r.requestType,
        (r.amountPaise / 100).toFixed(2),
        RETURN_STATUS_BADGE[r.status].label,
        new Date(r.createdAt).toLocaleString('en-IN'),
      ])
    );
    addToast('info', 'Exported returns & refunds CSV.');
  };

  const returnPct = summary.total > 0 ? Math.round((summary.returnRequests / summary.total) * 1000) / 10 : 0;
  const refundPct = summary.total > 0 ? Math.round((summary.refundRequests / summary.total) * 1000) / 10 : 0;

  const statusTabs: { key: 'all' | ReturnStatus; label: string; count: number }[] = [
    { key: 'all', label: 'All Requests', count: summary.total },
    { key: 'requested', label: 'Return Requested', count: summary.requestedCount },
    { key: 'approved', label: 'Approved', count: summary.approvedCount },
    { key: 'in_transit', label: 'In Transit', count: summary.inTransitCount },
    { key: 'refunded', label: 'Refunded', count: summary.refundedCount },
    { key: 'rejected', label: 'Rejected', count: summary.rejectedCount },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
            Returns &amp; Refunds
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage product returns, refund requests and their status
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openPolicyModal}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <FileText className="h-4 w-4 text-text-secondary" />
            Return Policy
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-text-secondary" />
            Export
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Create Return
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setStatusTab('all');
            setTypeFilter('all');
            setPage(1);
          }}
          aria-pressed={statusTab === 'all' && typeFilter === 'all'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            statusTab === 'all' && typeFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-bg-main">
              <RefreshCw className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Total Requests</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.total)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted">all return &amp; refund tickets</span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {returnPct}% returns
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusTab('all');
            setTypeFilter('return');
            setPage(1);
          }}
          aria-pressed={statusTab === 'all' && typeFilter === 'return'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            statusTab === 'all' && typeFilter === 'return'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <Package className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Return Requests</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.returnRequests)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted tabular-nums">
              {returnPct}% of total
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusTab('all');
            setTypeFilter('refund');
            setPage(1);
          }}
          aria-pressed={statusTab === 'all' && typeFilter === 'refund'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            statusTab === 'all' && typeFilter === 'refund'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <IndianRupee className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Refund Requests</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.refundRequests)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted tabular-nums">
              {refundPct}% of total
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setTypeFilter('all');
            setStatusTab('refunded');
            setPage(1);
          }}
          aria-pressed={typeFilter === 'all' && statusTab === 'refunded'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            typeFilter === 'all' && statusTab === 'refunded'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <Coins className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Total Refund Amount</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatINR(summary.totalRefundAmountPaise)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted">processed &amp; queued</span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {refundPct}% refund share
            </span>
          </div>
        </button>
      </div>

      {/* 6 Status Pill Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {statusTabs.map((tab) => {
            const active = statusTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setStatusTab(tab.key);
                  setPage(1);
                }}
                className={`tabular-nums rounded-full px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-primary font-semibold text-bg-main'
                    : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                }`}
              >
                {tab.label} ({formatNumberIN(tab.count)})
              </button>
            );
          })}
        </div>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by return ID, order ID, customer or product..."
              className="h-10 w-full rounded-xl border border-border-subtle bg-bg-card pr-3 pl-10 text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Request Type:</span>
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as 'all' | ReturnRequestType);
                setPage(1);
              }}
              className="bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="all" className="bg-bg-card">
                All
              </option>
              <option value="return" className="bg-bg-card">
                Return
              </option>
              <option value="refund" className="bg-bg-card">
                Refund
              </option>
            </select>
          </div>

          <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Status:</span>
            <select
              value={statusTab}
              onChange={(e) => {
                setStatusTab(e.target.value as 'all' | ReturnStatus);
                setPage(1);
              }}
              className="bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="all" className="bg-bg-card">
                All
              </option>
              <option value="requested" className="bg-bg-card">
                Return Requested
              </option>
              <option value="approved" className="bg-bg-card">
                Approved
              </option>
              <option value="in_transit" className="bg-bg-card">
                In Transit
              </option>
              <option value="refunded" className="bg-bg-card">
                Refunded
              </option>
              <option value="rejected" className="bg-bg-card">
                Rejected
              </option>
            </select>
          </div>

          <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Date:</span>
            <select
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value as 'all' | '7d' | '30d' | '90d');
                setPage(1);
              }}
              className="bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="all" className="bg-bg-card">
                All Time
              </option>
              <option value="7d" className="bg-bg-card">
                Last 7 Days
              </option>
              <option value="30d" className="bg-bg-card">
                Last 30 Days
              </option>
              <option value="90d" className="bg-bg-card">
                Last 90 Days
              </option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setMoreFiltersOpen((v) => !v)}
            className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
              moreFiltersOpen
                ? 'border-primary/50 bg-primary/15 text-primary'
                : 'border-border-subtle bg-bg-card text-text-secondary hover:text-text-primary'
            }`}
          >
            <Filter className="h-3.5 w-3.5" />
            More Filters
          </button>
          </div>
        </div>

        {moreFiltersOpen && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-card px-4 py-3 text-xs">
            <div className="flex items-center gap-3">
              <span className="text-text-muted">Sort by:</span>
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'recent' | 'amount_desc' | 'amount_asc')
                }
                className="rounded-lg border border-border-subtle bg-bg-main px-2.5 py-1 text-text-primary outline-none"
              >
                <option value="recent">Newest Requested</option>
                <option value="amount_desc">Highest Amount</option>
                <option value="amount_asc">Lowest Amount</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                setStatusTab('all');
                setTypeFilter('all');
                setDateFilter('all');
                setSearch('');
              }}
              className="text-primary hover:underline"
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {/* 10-Column Returns & Refunds Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div
          className={`overflow-x-auto ${
            openMenuId && pagedReturns.length <= 2 ? 'pb-24' : ''
          }`}
        >
          <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-10 py-3.5 pl-4">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleAllOnPage}
                    aria-label="Select all return requests"
                    className="h-4 w-4 rounded border-border-subtle bg-bg-main accent-primary"
                  />
                </th>
                <th className="px-3 py-3.5">Request ID</th>
                <th className="px-3 py-3.5">Order ID</th>
                <th className="px-3 py-3.5">Customer</th>
                <th className="px-3 py-3.5">Product</th>
                <th className="px-3 py-3.5">Reason</th>
                <th className="px-3 py-3.5">Request Type</th>
                <th className="px-3 py-3.5">Amount</th>
                <th className="px-3 py-3.5">Status</th>
                <th className="px-3 py-3.5">Requested On</th>
                <th className="py-3.5 pr-4 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {returnsQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={11} className="px-4 py-4">
                      <div className="h-10 animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedReturns.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-12 text-center text-xs text-text-muted">
                    No return or refund requests match the selected criteria.
                  </td>
                </tr>
              ) : (
                pagedReturns.map((ret, idx) => {
                  const badge = RETURN_STATUS_BADGE[ret.status];
                  const dt = new Date(ret.createdAt);
                  return (
                    <tr
                      key={ret.id}
                      className="transition-colors hover:bg-bg-card-secondary/40"
                    >
                      <td className="py-3.5 pl-4 align-middle">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(ret.id)}
                          onChange={() => toggleOne(ret.id)}
                          aria-label={`Select ${ret.requestNumber}`}
                          className="h-4 w-4 rounded border-border-subtle bg-bg-main accent-primary align-middle"
                        />
                      </td>
                      <td className="px-3 py-3.5 align-middle font-mono text-xs font-semibold text-text-primary whitespace-nowrap">
                        {ret.requestNumber}
                      </td>
                      <td className="px-3 py-3.5 align-middle font-mono text-xs whitespace-nowrap">
                        <Link
                          to={`/admin/orders/${ret.orderId}`}
                          className="text-text-secondary hover:text-primary hover:underline"
                        >
                          {ret.orderNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-card-secondary text-[11px] font-semibold text-text-primary">
                            {getInitials(ret.customerName)}
                          </div>
                          <div className="min-w-0 max-w-[155px]">
                            <div className="truncate text-xs font-semibold text-text-primary">
                              {ret.customerName}
                            </div>
                            <div className="text-[11px] text-text-muted whitespace-nowrap">{ret.customerPhone}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={ret.productImageUrl}
                            alt={ret.productTitle}
                            referrerPolicy="no-referrer"
                            className="h-9 w-9 shrink-0 rounded-lg border border-border-subtle bg-bg-card-secondary object-cover"
                          />
                          <div className="min-w-0 max-w-[155px]">
                            <div className="truncate text-xs font-medium text-text-primary">
                              {ret.productTitle}
                            </div>
                            <div className="font-mono text-[11px] text-text-muted whitespace-nowrap">
                              SKU: {ret.sku}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="max-w-[160px] px-3 py-3.5 align-middle text-xs text-text-secondary">
                        <div className="line-clamp-2">{ret.reason}</div>
                      </td>
                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-bg-card-secondary px-2.5 py-1 text-[11px] font-medium text-text-primary whitespace-nowrap">
                          {ret.requestType === 'return' ? (
                            <RotateCcw className="h-3 w-3 text-primary" />
                          ) : (
                            <IndianRupee className="h-3 w-3 text-primary" />
                          )}
                          {ret.requestType === 'return' ? 'Return' : 'Refund'}
                        </span>
                      </td>
                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatINR(ret.amountPaise)}
                      </td>
                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-[11px] whitespace-nowrap ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        <div className="text-text-primary">
                          {dt.toLocaleDateString('en-IN', {
                            month: 'short',
                            day: 'numeric',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="text-[11px] text-text-muted">
                          {dt.toLocaleTimeString('en-IN', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </td>
                      <td className="relative py-3.5 pr-4 pl-3 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectItem(ret)}
                            title="Inspect request"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          {ret.status === 'approved' || ret.status === 'in_transit' ? (
                            <button
                              type="button"
                              onClick={() =>
                                statusMutation.mutate({
                                  id: ret.id,
                                  status: ret.status === 'approved' ? 'in_transit' : 'refunded',
                                })
                              }
                              title={
                                ret.status === 'approved' ? 'Mark In Transit' : 'Complete Refund'
                              }
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-primary"
                            >
                              <Truck className="h-4 w-4" />
                            </button>
                          ) : ret.status === 'refunded' ? (
                            <button
                              type="button"
                              onClick={handleExport}
                              title="Download refund slip"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              <Download className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditModal(ret)}
                              title="Edit request"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuId((cur) => (cur === ret.id ? null : ret.id))
                            }
                            aria-label="More return actions"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>

                        {openMenuId === ret.id && (
                          <div
                            className={`absolute right-4 z-30 w-44 rounded-xl border border-border-subtle bg-bg-card p-1.5 text-left text-xs shadow-2xl ${
                              idx >= pagedReturns.length - 2 && idx > 0 ? 'bottom-12' : 'top-12'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => statusMutation.mutate({ id: ret.id, status: 'approved' })}
                              className="block w-full rounded-lg px-3 py-2 text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              Approve Request
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                statusMutation.mutate({ id: ret.id, status: 'in_transit' })
                              }
                              className="block w-full rounded-lg px-3 py-2 text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              Mark In Transit
                            </button>
                            <button
                              type="button"
                              onClick={() => statusMutation.mutate({ id: ret.id, status: 'refunded' })}
                              className="block w-full rounded-lg px-3 py-2 text-status-success hover:bg-status-success/10"
                            >
                              Issue Refund
                            </button>
                            <button
                              type="button"
                              onClick={() => statusMutation.mutate({ id: ret.id, status: 'rejected' })}
                              className="block w-full rounded-lg px-3 py-2 text-status-error hover:bg-status-error/10"
                            >
                              Reject Request
                            </button>
                            <div className="my-1 border-t border-border-subtle" />
                            <button
                              type="button"
                              onClick={() => deleteMutation.mutate(ret.id)}
                              className="block w-full rounded-lg px-3 py-2 text-status-error hover:bg-status-error/10"
                            >
                              Delete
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

      {/* Pagination Bar */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card px-5 py-3.5 text-xs text-text-secondary sm:flex-row">
        <div className="tabular-nums">
          Showing {totalCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} requests
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={rowsPerPage}
              onChange={(e) => {
                setRowsPerPage(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 rounded-lg border border-border-subtle bg-bg-card-secondary px-2.5 text-xs text-text-primary outline-none"
            >
              {[10, 20, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-card-secondary text-text-secondary hover:text-text-primary disabled:opacity-40"
              aria-label="Previous page"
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
                  className={`tabular-nums inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-xs font-medium ${
                    item === safePage
                      ? 'bg-primary font-semibold text-bg-main'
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
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-card-secondary text-text-secondary hover:text-text-primary disabled:opacity-40"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Return Policy Modal */}
      {policyOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Store Return Policy</h2>
              <button
                type="button"
                onClick={() => setPolicyOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3 text-xs"
              onSubmit={(e) => {
                e.preventDefault();
                savePolicyMutation.mutate();
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-text-secondary">Return Window (Days)</label>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={policyDraft.returnWindowDays}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...policyDraft,
                        returnWindowDays: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Restocking Fee (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={policyDraft.restockingFeePct}
                    onChange={(e) =>
                      setPolicyDraft({
                        ...policyDraft,
                        restockingFeePct: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-main p-3 text-text-secondary">
                <input
                  type="checkbox"
                  checked={policyDraft.autoApproveDamaged}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, autoApproveDamaged: e.target.checked })
                  }
                  className="h-4 w-4 accent-primary"
                />
                Auto-approve verified damaged / wrong-item claims
              </label>

              <div>
                <label className="mb-1 block text-text-secondary">Policy Summary</label>
                <textarea
                  rows={3}
                  required
                  value={policyDraft.policySummary}
                  onChange={(e) =>
                    setPolicyDraft({ ...policyDraft, policySummary: e.target.value })
                  }
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPolicyOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savePolicyMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 font-semibold text-bg-main"
                >
                  Save Policy
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Return Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Create Return / Refund</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3 text-xs"
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-text-secondary">Order</label>
                <select
                  required
                  value={formOrderId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setFormOrderId(id);
                    const ord = availableOrders.find((o) => o.id === id);
                    if (ord) setFormAmountRupees(String(Math.round(ord.totalPaise / 100)));
                  }}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                >
                  <option value="">Select order...</option>
                  {availableOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} · {o.customerName} ({formatINR(o.totalPaise)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-text-secondary">Request Type</label>
                  <select
                    value={formType}
                    onChange={(e) => setFormType(e.target.value as ReturnRequestType)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  >
                    <option value="return">Return</option>
                    <option value="refund">Refund</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Amount (INR ₹)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={formAmountRupees}
                    onChange={(e) => setFormAmountRupees(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-text-secondary">Reason</label>
                <input
                  required
                  value={formReason}
                  onChange={(e) => setFormReason(e.target.value)}
                  placeholder="e.g. Wrong size received or defective product"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-text-secondary">Internal Notes (Optional)</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 font-semibold text-bg-main"
                >
                  Create Request
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect Return Modal */}
      {inspectItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">
                  {inspectItem.requestNumber} · {inspectItem.orderNumber}
                </h2>
                <p className="text-xs text-text-muted">
                  Requested {new Date(inspectItem.createdAt).toLocaleString('en-IN')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="flex items-center gap-3 rounded-xl border border-border-subtle bg-bg-main p-3">
                <img
                  src={inspectItem.productImageUrl}
                  alt={inspectItem.productTitle}
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-lg object-cover"
                />
                <div className="flex-1">
                  <div className="font-semibold text-text-primary">{inspectItem.productTitle}</div>
                  <div className="font-mono text-[11px] text-text-muted">
                    SKU: {inspectItem.sku}
                  </div>
                </div>
                <div className="tabular-nums text-sm font-bold text-primary">
                  {formatINR(inspectItem.amountPaise)}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-xl border border-border-subtle bg-bg-main p-3">
                <div>
                  <div className="text-text-muted">Customer</div>
                  <div className="font-semibold text-text-primary">{inspectItem.customerName}</div>
                  <div className="text-text-secondary">{inspectItem.customerPhone}</div>
                </div>
                <div>
                  <div className="text-text-muted">Reason</div>
                  <div className="font-medium text-text-primary">{inspectItem.reason}</div>
                </div>
              </div>

              {inspectItem.notes && (
                <div className="rounded-xl border border-border-subtle bg-bg-main p-3 text-text-secondary">
                  Note: {inspectItem.notes}
                </div>
              )}
            </div>

            <div className="mt-5 flex flex-wrap justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    statusMutation.mutate({ id: inspectItem.id, status: 'approved' });
                    setInspectItem(null);
                  }}
                  className="rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-bg-main"
                >
                  Approve
                </button>
                <button
                  type="button"
                  onClick={() => {
                    statusMutation.mutate({ id: inspectItem.id, status: 'refunded' });
                    setInspectItem(null);
                  }}
                  className="rounded-xl border border-status-success/40 bg-status-success/15 px-3.5 py-2 text-xs font-semibold text-status-success"
                >
                  Mark Refunded
                </button>
              </div>
              <button
                type="button"
                onClick={() => setInspectItem(null)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Return Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">
                Edit {editingItem.requestNumber}
              </h2>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3 text-xs"
              onSubmit={(e) => {
                e.preventDefault();
                updateMutation.mutate();
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-text-secondary">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ReturnStatus)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  >
                    <option value="requested">Return Requested</option>
                    <option value="approved">Approved</option>
                    <option value="in_transit">In Transit</option>
                    <option value="refunded">Refunded</option>
                    <option value="rejected">Rejected</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Refund Amount (INR)</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={editAmountRupees}
                    onChange={(e) => setEditAmountRupees(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-text-secondary">Reason</label>
                <input
                  required
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-text-secondary">Notes</label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 font-semibold text-bg-main"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
