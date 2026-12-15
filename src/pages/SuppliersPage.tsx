import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Filter,
  Mail,
  MoreVertical,
  Package,
  Pencil,
  Phone,
  Plus,
  Search,
  Send,
  ShoppingCart,
  Star,
  Store,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router';
import { z } from 'zod';
import { CsvPreviewTable, parseAndValidateCsv } from '../components/CsvPreviewTable';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatINR, formatNumberIN, getInitials } from '../shared/format';
import type {
  OrderWithItems,
  ProductVariantRecord,
  SupplierDispatchRecord,
  SupplierRecord,
  SupplierTier,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface SupplierWithMeta extends SupplierRecord {
  tier: SupplierTier;
  categoryName: string;
  commissionPct: number;
  rating: number;
  linkedVariantsCount: number;
  linkedVariants: ProductVariantRecord[];
  linkedOrdersCount: number;
  dispatches?: SupplierDispatchRecord[];
}

interface SuppliersSummary {
  total: number;
  active: number;
  inactive: number;
  preferred: number;
  newCount: number;
  totalListings: number;
  avgRating: number;
}

interface SuppliersResponse {
  suppliers: SupplierWithMeta[];
  summary: SuppliersSummary;
  eligibleOrders: OrderWithItems[];
  dispatchHistory: SupplierDispatchRecord[];
}

const supplierSchema = z.object({
  name: z.string().trim().min(2),
  contactName: z.string().trim().min(2),
  email: z.string().trim().email(),
  phone: z.string().trim().min(6),
  city: z.string().trim().min(2),
  leadTimeDays: z.coerce.number().int().min(1).max(30),
  dispatchMode: z.enum(['api', 'email', 'manual']),
  tier: z.enum(['Preferred', 'Standard', 'New']),
  categoryName: z.string().trim().min(2),
  commissionPct: z.coerce.number().min(0).max(50),
  rating: z.coerce.number().min(1).max(5),
  isActive: z.boolean(),
});

type SupplierFormValues = z.infer<typeof supplierSchema>;

const CATEGORY_PILL_COLORS = [
  'bg-primary/90 text-bg-main font-semibold',
  'bg-purple-500/25 text-purple-200 border border-purple-400/30 font-medium',
  'bg-sky-500/25 text-sky-200 border border-sky-400/30 font-medium',
  'bg-amber-400/25 text-amber-200 border border-amber-400/30 font-medium',
  'bg-rose-400/25 text-rose-200 border border-rose-400/30 font-medium',
];

function getCategoryPillClass(cat: string): string {
  let hash = 0;
  for (let i = 0; i < cat.length; i++) hash = (hash * 31 + cat.charCodeAt(i)) | 0;
  return CATEGORY_PILL_COLORS[Math.abs(hash) % CATEGORY_PILL_COLORS.length];
}

function StarRow({ rating }: { rating: number }) {
  const rounded = Math.round(rating);
  return (
    <div className="inline-flex items-center gap-0.5" aria-label={`${rating} stars`}>
      {[1, 2, 3, 4, 5].map((s) => (
        <Star
          key={s}
          className={`h-3.5 w-3.5 ${
            s <= rounded
              ? 'fill-amber-400 text-amber-400'
              : 'fill-bg-card-secondary text-text-muted/50'
          }`}
        />
      ))}
    </div>
  );
}

export function SuppliersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [segment, setSegment] = useState<'all' | 'active' | 'inactive' | 'preferred' | 'new'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [tierFilter, setTierFilter] = useState<'all' | SupplierTier>('all');
  const [ratingFilter, setRatingFilter] = useState<string>('0');
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [dispatchModeFilter, setDispatchModeFilter] = useState<'all' | 'api' | 'email' | 'manual'>('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierWithMeta | null>(null);
  const [inspectSupplier, setInspectSupplier] = useState<SupplierWithMeta | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [csvImportText, setCsvImportText] = useState(
    'name,contactName,email,phone,city,categoryName,commissionPct,tier,dispatchMode\nMetro Acoustics,Anil Nair,orders@metroacoustics.in,+91 80 4412 8800,Bengaluru,Audio & Acoustics,9,Preferred,api'
  );

  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [poNumber, setPoNumber] = useState(`PO-SV-${Date.now().toString().slice(-5)}`);
  const [channel, setChannel] = useState<'api' | 'email' | 'manual'>('email');
  const [notes, setNotes] = useState('');

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', segment, statusFilter, tierFilter, ratingFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({
        segment,
        status: statusFilter,
        tier: tierFilter,
        minRating: ratingFilter,
        search,
      });
      return apiFetch<SuppliersResponse>(`/api/admin/suppliers?${params.toString()}`);
    },
  });

  const { register, handleSubmit, reset } = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierSchema) as never,
    defaultValues: {
      name: '',
      contactName: '',
      email: '',
      phone: '',
      city: '',
      leadTimeDays: 2,
      dispatchMode: 'email',
      tier: 'Standard',
      categoryName: 'Electronics',
      commissionPct: 10,
      rating: 4.5,
      isActive: true,
    },
  });

  const saveSupplierMutation = useMutation({
    mutationFn: (vals: SupplierFormValues) => {
      if (editingSupplier) {
        return apiFetch(`/api/admin/suppliers/${editingSupplier.id}`, {
          method: 'PATCH',
          body: JSON.stringify(vals),
        });
      }
      return apiFetch('/api/admin/suppliers', {
        method: 'POST',
        body: JSON.stringify(vals),
      });
    },
    onSuccess: () => {
      addToast('success', editingSupplier ? 'Supplier updated.' : 'Supplier added to directory.');
      setModalOpen(false);
      setEditingSupplier(null);
      reset();
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      queryClient.invalidateQueries({ queryKey: ['suppliers-list'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/admin/suppliers/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      addToast('success', 'Supplier status updated.');
      setOpenMenuId(null);
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      const lines = csvImportText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) throw new Error('Provide a header row and at least one supplier row.');
      let imported = 0;
      for (const row of lines.slice(1)) {
        const [name, contactName, email, phone, city, categoryName, commissionPct, tier, dispatchMode] =
          row.split(',').map((c) => c.trim());
        if (!name || !email) continue;
        await apiFetch('/api/admin/suppliers', {
          method: 'POST',
          body: JSON.stringify({
            name,
            contactName: contactName || name,
            email,
            phone: phone || '+91 22 4000 0000',
            city: city || 'Mumbai, MH',
            leadTimeDays: 2,
            dispatchMode: (['api', 'email', 'manual'].includes(dispatchMode)
              ? dispatchMode
              : 'email') as 'api' | 'email' | 'manual',
            tier: (['Preferred', 'Standard', 'New'].includes(tier)
              ? tier
              : 'New') as SupplierTier,
            categoryName: categoryName || 'General',
            commissionPct: Number(commissionPct) || 10,
            rating: 4.5,
            isActive: true,
          }),
        });
        imported += 1;
      }
      return imported;
    },
    onSuccess: (count) => {
      addToast('success', `Imported ${count} supplier${count === 1 ? '' : 's'}.`);
      setImportOpen(false);
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const dispatchMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/suppliers/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          orderId: selectedOrderId,
          supplierId: selectedSupplierId,
          supplierOrderId: poNumber,
          channel,
          notes,
        }),
      }),
    onSuccess: () => {
      addToast('success', `Purchase order ${poNumber} dispatched to supplier.`);
      setSelectedOrderId('');
      setPoNumber(`PO-SV-${Date.now().toString().slice(-5)}`);
      setNotes('');
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const summary: SuppliersSummary = suppliersQuery.data?.summary ?? {
    total: 0,
    active: 0,
    inactive: 0,
    preferred: 0,
    newCount: 0,
    totalListings: 0,
    avgRating: 0,
  };
  const eligibleOrders = suppliersQuery.data?.eligibleOrders ?? [];
  const dispatchHistory = suppliersQuery.data?.dispatchHistory ?? [];

  const filteredSuppliers = useMemo(() => {
    const raw = suppliersQuery.data?.suppliers ?? [];
    if (dispatchModeFilter === 'all') return raw;
    return raw.filter((s) => s.dispatchMode === dispatchModeFilter);
  }, [suppliersQuery.data?.suppliers, dispatchModeFilter]);

  const totalCount = filteredSuppliers.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedSuppliers = filteredSuppliers.slice(startIdx, startIdx + rowsPerPage);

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
    pagedSuppliers.length > 0 && pagedSuppliers.every((s) => selectedIds.has(s.id));

  const toggleAllOnPage = () => {
    const next = new Set(selectedIds);
    if (allOnPageSelected) pagedSuppliers.forEach((s) => next.delete(s.id));
    else pagedSuppliers.forEach((s) => next.add(s.id));
    setSelectedIds(next);
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const openCreateModal = () => {
    setEditingSupplier(null);
    reset({
      name: '',
      contactName: '',
      email: '',
      phone: '',
      city: '',
      leadTimeDays: 2,
      dispatchMode: 'email',
      tier: 'New',
      categoryName: 'Electronics',
      commissionPct: 10,
      rating: 4.5,
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEditModal = (s: SupplierWithMeta) => {
    setEditingSupplier(s);
    setOpenMenuId(null);
    reset({
      name: s.name,
      contactName: s.contactName,
      email: s.email,
      phone: s.phone,
      city: s.city,
      leadTimeDays: s.leadTimeDays,
      dispatchMode: s.dispatchMode,
      tier: s.tier ?? 'Standard',
      categoryName: s.categoryName ?? 'General',
      commissionPct: s.commissionPct ?? 10,
      rating: s.rating ?? 4.5,
      isActive: s.isActive,
    });
    setModalOpen(true);
  };

  const handleOrderSelect = (orderId: string) => {
    setSelectedOrderId(orderId);
    const ord = eligibleOrders.find((o) => o.id === orderId);
    if (ord && ord.items[0]?.supplierId) {
      setSelectedSupplierId(ord.items[0].supplierId);
      const sup = filteredSuppliers.find((s) => s.id === ord.items[0].supplierId);
      if (sup) setChannel(sup.dispatchMode);
    }
  };

  const handleExport = () => {
    downloadCsv(
      `shopverse-suppliers-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Supplier',
        'Tier',
        'Contact',
        'Email',
        'Phone',
        'City',
        'Products',
        'Category',
        'Commission %',
        'Rating',
        'Dispatch Mode',
        'Status',
      ],
      filteredSuppliers.map((s) => [
        s.name,
        s.tier,
        s.contactName,
        s.email,
        s.phone,
        s.city,
        s.linkedVariantsCount,
        s.categoryName,
        `${s.commissionPct}%`,
        s.rating.toFixed(1),
        s.dispatchMode,
        s.isActive ? 'Active' : 'Inactive',
      ])
    );
    addToast('info', 'Exported suppliers directory CSV.');
  };

  const activePct = summary.total > 0 ? Math.round((summary.active / summary.total) * 1000) / 10 : 0;

  const segmentTabs: {
    key: 'all' | 'active' | 'inactive' | 'preferred' | 'new';
    label: string;
    count: number;
  }[] = [
    { key: 'all', label: 'All Suppliers', count: summary.total },
    { key: 'active', label: 'Active', count: summary.active },
    { key: 'inactive', label: 'Inactive', count: summary.inactive },
    { key: 'preferred', label: 'Preferred', count: summary.preferred },
    { key: 'new', label: 'New', count: summary.newCount },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
            Suppliers
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage your product suppliers, catalog, pricing and performance
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Upload className="h-4 w-4 text-text-secondary" />
            Import Suppliers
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
            Add Supplier
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setSegment('all');
            setRatingFilter('0');
            setPage(1);
          }}
          aria-pressed={segment === 'all' && ratingFilter === '0'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            segment === 'all' && ratingFilter === '0'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-bg-main">
              <Store className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Total Suppliers</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.total)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted">onboarded partners</span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {formatNumberIN(summary.active)} active
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSegment('active');
            setRatingFilter('0');
            setPage(1);
          }}
          aria-pressed={segment === 'active' && ratingFilter === '0'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            segment === 'active' && ratingFilter === '0'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <Package className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Active Suppliers</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.active)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="tabular-nums truncate text-[11px] text-text-muted">
              {activePct}% of total
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {activePct}% live
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/admin/products')}
          className="flex h-full cursor-pointer flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 text-left transition-colors hover:border-primary/40"
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <ShoppingCart className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Total Product Listings</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.totalListings)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted">Linked active SKUs</span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {formatNumberIN(summary.total)} partners
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSegment('all');
            setRatingFilter('4');
            setPage(1);
          }}
          aria-pressed={segment === 'all' && ratingFilter === '4'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            segment === 'all' && ratingFilter === '4'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <Star className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Avg. Supplier Rating</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {summary.avgRating.toFixed(1)}{' '}
                <span className="text-base font-medium text-text-secondary">/ 5</span>
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2">
            <StarRow rating={summary.avgRating} />
          </div>
        </button>
      </div>

      {/* 5 Pill Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {segmentTabs.map((tab) => {
            const active = segment === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setSegment(tab.key);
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
              placeholder="Search by supplier name, email or product..."
              className="h-10 w-full rounded-xl border border-border-subtle bg-bg-card pr-3 pl-10 text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Status:</span>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as 'all' | 'active' | 'inactive');
                setPage(1);
              }}
              className="bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="all" className="bg-bg-card">
                All
              </option>
              <option value="active" className="bg-bg-card">
                Active
              </option>
              <option value="inactive" className="bg-bg-card">
                Inactive
              </option>
            </select>
          </div>

          <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Supplier Type:</span>
            <select
              value={tierFilter}
              onChange={(e) => {
                setTierFilter(e.target.value as 'all' | SupplierTier);
                setPage(1);
              }}
              className="bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="all" className="bg-bg-card">
                All
              </option>
              <option value="Preferred" className="bg-bg-card">
                Preferred
              </option>
              <option value="Standard" className="bg-bg-card">
                Standard
              </option>
              <option value="New" className="bg-bg-card">
                New
              </option>
            </select>
          </div>

          <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Rating:</span>
            <select
              value={ratingFilter}
              onChange={(e) => {
                setRatingFilter(e.target.value);
                setPage(1);
              }}
              className="bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="0" className="bg-bg-card">
                All
              </option>
              <option value="4.5" className="bg-bg-card">
                4.5+ Stars
              </option>
              <option value="4.0" className="bg-bg-card">
                4.0+ Stars
              </option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setMoreFiltersOpen((v) => !v)}
            className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
              moreFiltersOpen || dispatchModeFilter !== 'all'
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
              <span className="text-text-muted">Dispatch Channel:</span>
              <select
                value={dispatchModeFilter}
                onChange={(e) =>
                  setDispatchModeFilter(e.target.value as 'all' | 'api' | 'email' | 'manual')
                }
                className="rounded-lg border border-border-subtle bg-bg-main px-2.5 py-1 text-text-primary outline-none"
              >
                <option value="all">All Modes</option>
                <option value="api">API Webhook</option>
                <option value="email">Automated Email</option>
                <option value="manual">Manual Portal</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                setSegment('all');
                setStatusFilter('all');
                setTierFilter('all');
                setRatingFilter('0');
                setDispatchModeFilter('all');
                setSearch('');
              }}
              className="text-primary hover:underline"
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {/* Suppliers Directory Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div
          className={`overflow-x-auto ${
            openMenuId && pagedSuppliers.length <= 2 ? 'pb-24' : ''
          }`}
        >
          <table className="w-full min-w-[1000px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-10 py-3.5 pl-4">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleAllOnPage}
                    aria-label="Select all suppliers"
                    className="h-4 w-4 rounded border-border-subtle bg-bg-main accent-primary"
                  />
                </th>
                <th className="px-3 py-3.5">Supplier</th>
                <th className="px-3 py-3.5">Contact Details</th>
                <th className="px-3 py-3.5 text-center">Products</th>
                <th className="px-3 py-3.5">Category</th>
                <th className="px-3 py-3.5 text-center">Commission</th>
                <th className="px-3 py-3.5">Rating</th>
                <th className="px-3 py-3.5">Status</th>
                <th className="py-3.5 pr-4 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {suppliersQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-10 animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedSuppliers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-xs text-text-muted">
                    No suppliers match your filter selection.
                  </td>
                </tr>
              ) : (
                pagedSuppliers.map((sup, idx) => (
                  <tr
                    key={sup.id}
                    className="transition-colors hover:bg-bg-card-secondary/40"
                  >
                    <td className="py-3.5 pl-4 align-middle">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(sup.id)}
                        onChange={() => toggleOne(sup.id)}
                        aria-label={`Select ${sup.name}`}
                        className="h-4 w-4 rounded border-border-subtle bg-bg-main accent-primary align-middle"
                      />
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex items-center gap-3">
                        <div
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border-subtle text-xs font-bold text-bg-main"
                          style={{ backgroundColor: sup.brandColor || '#A8E66A' }}
                        >
                          {getInitials(sup.name)}
                        </div>
                        <div className="min-w-0 max-w-[175px]">
                          <div title={sup.name} className="truncate font-semibold text-text-primary">{sup.name}</div>
                          <div className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap">
                            <span className="inline-flex rounded bg-bg-card-secondary px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                              {sup.tier}
                            </span>
                            <span className="text-[10px] uppercase text-text-muted">
                              {sup.dispatchMode}
                            </span>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 align-middle text-xs">
                      <div className="flex items-center gap-1.5 text-text-secondary">
                        <Mail className="h-3.5 w-3.5 shrink-0 text-text-muted" />
                        <span title={sup.email} className="max-w-[185px] truncate">{sup.email}</span>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-text-muted whitespace-nowrap">
                        <Phone className="h-3.5 w-3.5 shrink-0" />
                        <span>{sup.phone}</span>
                      </div>
                    </td>
                    <td className="tabular-nums px-3 py-3.5 text-center align-middle font-semibold text-text-primary whitespace-nowrap">
                      {formatNumberIN(sup.linkedVariantsCount)}
                    </td>
                    <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-3 py-1 text-[11px] whitespace-nowrap ${getCategoryPillClass(
                          sup.categoryName
                        )}`}
                      >
                        {sup.categoryName}
                      </span>
                    </td>
                    <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                      {sup.commissionPct}%
                    </td>
                    <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <StarRow rating={sup.rating} />
                        <span className="tabular-nums text-xs font-semibold text-text-primary">
                          {sup.rating.toFixed(1)}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          toggleStatusMutation.mutate({ id: sup.id, isActive: !sup.isActive })
                        }
                        title="Click to toggle active status"
                        className={`inline-flex rounded-full px-3 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          sup.isActive
                            ? 'bg-primary text-bg-main hover:bg-primary-light'
                            : 'border border-border-subtle bg-bg-card-secondary text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        {sup.isActive ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td className="relative py-3.5 pr-4 pl-3 text-right align-middle whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setInspectSupplier(sup)}
                          title="Inspect supplier & linked SKUs"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(sup)}
                          title="Edit supplier"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenMenuId((cur) => (cur === sup.id ? null : sup.id))
                          }
                          aria-label="More supplier actions"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>

                      {openMenuId === sup.id && (
                        <div
                          className={`absolute right-4 z-30 w-44 rounded-xl border border-border-subtle bg-bg-card p-1.5 text-left text-xs shadow-2xl ${
                            idx >= pagedSuppliers.length - 2 && idx > 0 ? 'bottom-12' : 'top-12'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              setInspectSupplier(sup);
                            }}
                            className="block w-full rounded-lg px-3 py-2 text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            View Linked SKUs
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSupplierId(sup.id);
                              setChannel(sup.dispatchMode);
                              setOpenMenuId(null);
                              document
                                .getElementById('po-dispatch-section')
                                ?.scrollIntoView({ behavior: 'smooth' });
                            }}
                            className="block w-full rounded-lg px-3 py-2 text-primary hover:bg-bg-card-secondary"
                          >
                            Select for PO Dispatch
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              toggleStatusMutation.mutate({
                                id: sup.id,
                                isActive: !sup.isActive,
                              })
                            }
                            className="block w-full rounded-lg px-3 py-2 text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            {sup.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Pagination Bar */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card px-5 py-3.5 text-xs text-text-secondary sm:flex-row">
        <div className="tabular-nums">
          Showing {totalCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} suppliers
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

      {/* Purchase Order Dispatch & History (BRD Paid-Order Fulfillment Workflow) */}
      <div id="po-dispatch-section" className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
        <section className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2">
              <Truck className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold text-text-primary">
                Forward Paid Order to Supplier
              </h2>
            </div>
            <p className="mt-1 text-xs text-text-secondary">
              Only verified paid, unfulfilled orders appear below.
            </p>
          </div>

          {eligibleOrders.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-border-subtle bg-bg-main p-4 text-xs text-text-muted">
              All verified paid orders have already been dispatched to suppliers.
            </div>
          ) : (
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                dispatchMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Paid Order
                </label>
                <select
                  required
                  value={selectedOrderId}
                  onChange={(e) => handleOrderSelect(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  <option value="">Select paid order...</option>
                  {eligibleOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} · {o.customerName} ({formatINR(o.totalPaise)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                    Supplier
                  </label>
                  <select
                    required
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    <option value="">Select supplier...</option>
                    {filteredSuppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                    Channel
                  </label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as 'api' | 'email' | 'manual')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    <option value="email">Email PO</option>
                    <option value="api">API Webhook</option>
                    <option value="manual">Manual Portal</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                  Supplier PO / Order ID
                </label>
                <input
                  required
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <button
                type="submit"
                disabled={dispatchMutation.isPending}
                className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {dispatchMutation.isPending ? 'Dispatching...' : 'Dispatch PO'}
              </button>
            </form>
          )}
        </section>

        <section className="flex h-full min-w-0 flex-col overflow-hidden rounded-2xl border border-border-subtle bg-bg-card lg:col-span-7">
          <div className="border-b border-border-subtle px-5 py-4">
            <h2 className="text-base font-semibold text-text-primary">Supplier Dispatch History</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                  <th className="px-4 py-3">PO Number</th>
                  <th className="px-4 py-3">Order</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3 text-right">Supplier Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/70">
                {dispatchHistory.map((d) => (
                  <tr key={d.id} className="hover:bg-bg-card-secondary/40">
                    <td className="px-4 py-3 align-middle font-mono text-xs font-semibold text-text-primary whitespace-nowrap">
                      {d.poNumber}
                    </td>
                    <td className="px-4 py-3 align-middle whitespace-nowrap">
                      <Link
                        to={`/admin/orders/${d.orderId}`}
                        className="font-mono text-xs font-medium text-primary hover:underline whitespace-nowrap"
                      >
                        {d.orderNumber}
                      </Link>
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-text-primary">{d.supplierName}</td>
                    <td className="px-4 py-3 align-middle text-xs uppercase text-text-secondary whitespace-nowrap">{d.channel}</td>
                    <td className="tabular-nums px-4 py-3 text-right align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                      {formatINR(d.totalSupplierCostPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Add / Edit Supplier Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">
                {editingSupplier ? 'Edit Supplier' : 'Add Supplier'}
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
              className="mt-4 space-y-3 text-xs"
              onSubmit={handleSubmit((vals) => saveSupplierMutation.mutate(vals))}
            >
              <div>
                <label className="mb-1 block text-text-secondary">Supplier Name</label>
                <input
                  {...register('name')}
                  required
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-text-secondary">Contact Name</label>
                  <input
                    {...register('contactName')}
                    required
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">City / State</label>
                  <input
                    {...register('city')}
                    required
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-text-secondary">Email</label>
                  <input
                    type="email"
                    {...register('email')}
                    required
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Phone</label>
                  <input
                    {...register('phone')}
                    required
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-text-secondary">Category</label>
                  <input
                    {...register('categoryName')}
                    required
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Commission (%)</label>
                  <input
                    type="number"
                    step="0.5"
                    {...register('commissionPct')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Tier</label>
                  <select
                    {...register('tier')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  >
                    <option value="Preferred">Preferred</option>
                    <option value="Standard">Standard</option>
                    <option value="New">New</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-text-secondary">Lead Time (Days)</label>
                  <input
                    type="number"
                    {...register('leadTimeDays')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Dispatch Mode</label>
                  <select
                    {...register('dispatchMode')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  >
                    <option value="email">Email</option>
                    <option value="api">API</option>
                    <option value="manual">Manual</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Rating (1–5)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="1"
                    max="5"
                    {...register('rating')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-text-secondary">
                <input type="checkbox" {...register('isActive')} className="h-4 w-4 accent-primary" />
                Active supplier directory listing
              </label>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveSupplierMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 font-semibold text-bg-main"
                >
                  {editingSupplier ? 'Save Changes' : 'Save Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Inspect Supplier Modal */}
      {inspectSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">{inspectSupplier.name}</h2>
                <p className="text-xs text-text-muted">
                  {inspectSupplier.contactName} · {inspectSupplier.city}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectSupplier(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-xl border border-border-subtle bg-bg-main p-3">
                <div>
                  <div className="text-text-muted">Lead Time</div>
                  <div className="font-semibold text-text-primary">
                    {inspectSupplier.leadTimeDays} days
                  </div>
                </div>
                <div>
                  <div className="text-text-muted">Commission</div>
                  <div className="font-semibold text-text-primary">
                    {inspectSupplier.commissionPct}%
                  </div>
                </div>
                <div>
                  <div className="text-text-muted">Linked Orders</div>
                  <div className="font-semibold text-text-primary">
                    {inspectSupplier.linkedOrdersCount}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 font-semibold text-text-primary">
                  Linked Catalog SKUs ({inspectSupplier.linkedVariants.length})
                </div>
                {inspectSupplier.linkedVariants.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border-subtle p-3 text-text-muted">
                    No product variants currently mapped to this supplier.
                  </p>
                ) : (
                  <div className="max-h-56 space-y-2 overflow-y-auto">
                    {inspectSupplier.linkedVariants.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between rounded-xl border border-border-subtle bg-bg-main p-2.5"
                      >
                        <div>
                          <div className="font-mono font-semibold text-text-primary">{v.sku}</div>
                          <div className="text-[11px] text-text-muted">
                            Supplier SKU: {v.supplierSku} · {v.size} / {v.color}
                          </div>
                        </div>
                        <div className="tabular-nums text-right">
                          <div className="font-semibold text-primary">
                            {formatINR(v.supplierCostPaise)}
                          </div>
                          <div className="text-[10px] text-text-muted">Supplier Cost</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setInspectSupplier(null)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Suppliers CSV Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Import Suppliers via CSV</h2>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-xs text-text-secondary">
              Paste CSV rows using columns:{' '}
              <code className="font-mono text-primary">
                name,contactName,email,phone,city,categoryName,commissionPct,tier,dispatchMode
              </code>
            </p>
            <textarea
              rows={4}
              value={csvImportText}
              onChange={(e) => setCsvImportText(e.target.value)}
              className="mt-3 w-full rounded-xl border border-border-subtle bg-bg-main p-3 font-mono text-xs text-text-primary outline-none"
            />
            <CsvPreviewTable
              csvText={csvImportText}
              requiredColumns={['name', 'email']}
              validateCell={(col, val) => {
                if (col === 'email' && val && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) {
                  return 'Invalid email';
                }
                if (col === 'commissionPct' && val && (!Number.isFinite(Number(val)) || Number(val) < 0 || Number(val) > 100)) {
                  return 'Must be 0–100';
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
                  importMutation.isPending ||
                  (() => {
                    const p = parseAndValidateCsv(csvImportText, ['name', 'email']);
                    return p.errorCount > 0 || p.rows.length === 0;
                  })()
                }
                onClick={() => importMutation.mutate()}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main disabled:opacity-60"
              >
                {importMutation.isPending ? 'Importing...' : 'Import Suppliers'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
