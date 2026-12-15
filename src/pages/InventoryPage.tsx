import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Ban,
  Boxes,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Filter,
  History,
  Layers,
  MoreVertical,
  Package,
  PackagePlus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { ProductImage } from '../components/ProductImage';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatINR, formatNumberIN } from '../shared/format';
import type {
  CategoryRecord,
  ProductVariantRecord,
  StockStatus,
  SupplierRecord,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface InventoryRow extends ProductVariantRecord {
  productTitle: string;
  productSlug: string;
  productIsActive: boolean;
  categoryId: string;
  categoryName: string;
  leadTimeDays: number;
  stockQuantity: number;
  minStockThreshold: number;
  lastStockQuantity: number;
  outOfStockSince: string | null;
  stockStatus: StockStatus;
}

interface InventorySummary {
  total: number;
  totalProducts: number;
  available: number;
  inStock: number;
  lowStock: number;
  outOfStock: number;
  longLead: number;
  totalStockUnits: number;
  supplierCount?: number;
}

interface InventoryResponse {
  items: InventoryRow[];
  summary: InventorySummary;
}

export function InventoryPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const tabParam = searchParams.get('tab');
  const initialTab =
    tabParam === 'low_stock' || tabParam === 'out_of_stock' ? tabParam : 'all';

  const [availabilityFilter, setAvailabilityFilter] = useState<
    'all' | 'in_stock' | 'low_stock' | 'out_of_stock'
  >(initialTab);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'updated' | 'price_desc' | 'margin_desc' | 'sku' | 'stock_asc'>('updated');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const [editingRow, setEditingRow] = useState<InventoryRow | null>(null);
  const [editSellingRupees, setEditSellingRupees] = useState('');
  const [editCostRupees, setEditCostRupees] = useState('');
  const [editSupplierId, setEditSupplierId] = useState('');
  const [editSupplierSku, setEditSupplierSku] = useState('');
  const [editStockQty, setEditStockQty] = useState('');
  const [editMinThreshold, setEditMinThreshold] = useState('');
  const [editAvailable, setEditAvailable] = useState(true);

  const [restockRow, setRestockRow] = useState<InventoryRow | null>(null);
  const [restockQty, setRestockQty] = useState('25');
  const [restockSupplierId, setRestockSupplierId] = useState('');
  const [restockRef, setRestockRef] = useState('');
  const [restockDate, setRestockDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [restockNotes, setRestockNotes] = useState('');

  useEffect(() => {
    const nextTab = searchParams.get('tab');
    if (nextTab === 'low_stock' || nextTab === 'out_of_stock') {
      setAvailabilityFilter(nextTab);
      setPage(1);
    } else if (nextTab === null) {
      setAvailabilityFilter('all');
    }
  }, [searchParams]);

  const handleTabChange = (tab: 'all' | 'in_stock' | 'low_stock' | 'out_of_stock') => {
    setAvailabilityFilter(tab);
    setPage(1);
    if (tab === 'low_stock' || tab === 'out_of_stock') {
      setSearchParams({ tab }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<{ categories: CategoryRecord[] }>('/api/admin/categories'),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers-list'],
    queryFn: () => apiFetch<{ suppliers: SupplierRecord[] }>('/api/admin/suppliers'),
  });

  const inventoryQuery = useQuery({
    queryKey: ['inventory', availabilityFilter, categoryFilter, supplierFilter, dateFrom, dateTo, search],
    queryFn: () => {
      const params = new URLSearchParams({
        stockStatus: availabilityFilter,
        categoryId: categoryFilter,
        supplierId: supplierFilter,
        dateFrom,
        dateTo,
        search,
      });
      return apiFetch<InventoryResponse>(`/api/admin/inventory?${params.toString()}`);
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ variantId, isAvailable }: { variantId: string; isAvailable: boolean }) =>
      apiFetch(`/api/admin/inventory/${variantId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable }),
      }),
    onSuccess: () => {
      addToast('success', 'Supplier SKU availability updated.');
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const bulkAvailabilityMutation = useMutation({
    mutationFn: ({ variantIds, isAvailable }: { variantIds: string[]; isAvailable: boolean }) =>
      apiFetch('/api/admin/inventory/bulk', {
        method: 'PATCH',
        body: JSON.stringify({ variantIds, isAvailable }),
      }),
    onSuccess: (_data, vars) => {
      addToast(
        'success',
        `Updated ${vars.variantIds.length} SKU(s) to ${vars.isAvailable ? 'Available' : 'Out of Stock'}.`
      );
      setSelectedIds(new Set());
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const saveEditMutation = useMutation({
    mutationFn: () => {
      if (!editingRow) throw new Error('No SKU selected');
      const sellingPaise = Math.round(Number(editSellingRupees) * 100);
      const supplierCostPaise = Math.round(Number(editCostRupees) * 100);
      const stockQuantity = Math.max(0, Math.floor(Number(editStockQty)));
      const minStockThreshold = Math.max(0, Math.floor(Number(editMinThreshold)));
      if (!Number.isFinite(sellingPaise) || sellingPaise <= 0) {
        throw new Error('Selling price must be greater than ₹0.');
      }
      if (!Number.isFinite(supplierCostPaise) || supplierCostPaise < 0) {
        throw new Error('Supplier cost cannot be negative.');
      }
      if (!Number.isFinite(stockQuantity) || stockQuantity < 0) {
        throw new Error('Stock quantity cannot be negative.');
      }
      if (!Number.isFinite(minStockThreshold) || minStockThreshold < 0) {
        throw new Error('Minimum threshold cannot be negative.');
      }
      return apiFetch(`/api/admin/inventory/${editingRow.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          sellingPricePaise: sellingPaise,
          supplierCostPaise,
          supplierId: editSupplierId || undefined,
          supplierSku: editSupplierSku.trim() || undefined,
          stockQuantity,
          minStockThreshold,
          isAvailable: stockQuantity > 0 ? editAvailable : false,
        }),
      });
    },
    onSuccess: () => {
      addToast('success', 'SKU inventory & thresholds updated.');
      setEditingRow(null);
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-history'] });
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const restockMutation = useMutation({
    mutationFn: () => {
      if (!restockRow) throw new Error('No SKU selected for restock');
      const qty = Math.floor(Number(restockQty));
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error('Quantity to add must be greater than 0.');
      }
      return apiFetch(`/api/admin/inventory/${restockRow.id}/restock`, {
        method: 'POST',
        body: JSON.stringify({
          quantityToAdd: qty,
          supplierId: restockSupplierId || undefined,
          referenceNumber: restockRef.trim() || undefined,
          restockDate: restockDate || undefined,
          notes: restockNotes.trim() || undefined,
        }),
      });
    },
    onSuccess: () => {
      addToast('success', `Restocked ${restockRow?.sku} (+${restockQty} units).`);
      setRestockRow(null);
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      queryClient.invalidateQueries({ queryKey: ['inventory-history'] });
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['admin-notifications'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const openEditModal = (row: InventoryRow) => {
    setEditingRow(row);
    setEditSellingRupees((row.sellingPricePaise / 100).toFixed(0));
    setEditCostRupees((row.supplierCostPaise / 100).toFixed(0));
    setEditSupplierId(row.supplierId);
    setEditSupplierSku(row.supplierSku);
    setEditStockQty(String(row.stockQuantity));
    setEditMinThreshold(String(row.minStockThreshold));
    setEditAvailable(row.isAvailable);
    setOpenMenuId(null);
  };

  const openRestockModal = (row: InventoryRow) => {
    setRestockRow(row);
    setRestockQty(row.stockQuantity === 0 ? '25' : '15');
    setRestockSupplierId(row.supplierId);
    setRestockRef('');
    setRestockDate(new Date().toISOString().slice(0, 10));
    setRestockNotes('');
    setOpenMenuId(null);
  };

  const categories = categoriesQuery.data?.categories ?? [];
  const suppliers = suppliersQuery.data?.suppliers ?? [];
  const summary: InventorySummary = inventoryQuery.data?.summary ?? {
    total: 0,
    totalProducts: 0,
    available: 0,
    inStock: 0,
    lowStock: 0,
    outOfStock: 0,
    longLead: 0,
    totalStockUnits: 0,
  };

  const sortedItems = useMemo(() => {
    const list = [...(inventoryQuery.data?.items ?? [])];
    if (sortBy === 'price_desc') {
      list.sort((a, b) => b.sellingPricePaise - a.sellingPricePaise);
    } else if (sortBy === 'margin_desc') {
      list.sort(
        (a, b) =>
          b.sellingPricePaise - b.supplierCostPaise - (a.sellingPricePaise - a.supplierCostPaise)
      );
    } else if (sortBy === 'sku') {
      list.sort((a, b) => a.sku.localeCompare(b.sku));
    } else if (sortBy === 'stock_asc') {
      list.sort((a, b) => a.stockQuantity - b.stockQuantity);
    } else {
      list.sort((a, b) => b.lastAvailabilityUpdate.localeCompare(a.lastAvailabilityUpdate));
    }
    return list;
  }, [inventoryQuery.data?.items, sortBy]);

  const totalCount = sortedItems.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedItems = sortedItems.slice(startIdx, startIdx + rowsPerPage);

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

  const handleBulkAction = (isAvailable: boolean) => {
    if (selectedIds.size === 0) {
      addToast('info', 'Select one or more SKUs using the table checkboxes first.');
      return;
    }
    bulkAvailabilityMutation.mutate({
      variantIds: Array.from(selectedIds),
      isAvailable,
    });
  };

  const handleExportCsv = () => {
    const target =
      selectedIds.size > 0 ? sortedItems.filter((r) => selectedIds.has(r.id)) : sortedItems;
    downloadCsv(
      'shopverse-supplier-inventory.csv',
      [
        'Product',
        'Variant',
        'Store SKU',
        'Supplier SKU',
        'Category',
        'Supplier',
        'Lead Time (Days)',
        'Supplier Cost (INR)',
        'Selling Price (INR)',
        'Availability',
        'Last Updated',
      ],
      target.map((r) => [
        r.productTitle,
        `${r.size} / ${r.color}`,
        r.sku,
        r.supplierSku,
        r.categoryName,
        r.supplierName,
        r.leadTimeDays,
        (r.supplierCostPaise / 100).toFixed(2),
        (r.sellingPricePaise / 100).toFixed(2),
        r.isAvailable ? 'Available' : 'Out of Stock',
        new Date(r.lastAvailabilityUpdate).toLocaleString('en-IN'),
      ])
    );
    addToast('success', `Exported ${target.length} SKU records to CSV.`);
  };

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    const allChecked = pagedItems.length > 0 && pagedItems.every((r) => next.has(r.id));
    if (allChecked) pagedItems.forEach((r) => next.delete(r.id));
    else pagedItems.forEach((r) => next.add(r.id));
    setSelectedIds(next);
  };

  const toggleRow = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const kpiCards = [
    {
      label: 'Total Products',
      value: formatNumberIN(summary.totalProducts),
      subtext: `${formatNumberIN(summary.total)} tracked SKUs`,
      icon: Package,
      iconClass: 'bg-primary text-bg-main',
      isSelected: availabilityFilter === 'all',
      onClick: () => handleTabChange('all'),
    },
    {
      label: 'In Stock',
      value: formatNumberIN(summary.inStock),
      subtext: 'Above min threshold',
      icon: Boxes,
      iconClass: 'bg-bg-card-secondary text-status-success border border-border-subtle',
      isSelected: availabilityFilter === 'in_stock',
      onClick: () => handleTabChange('in_stock'),
    },
    {
      label: 'Low Stock',
      value: formatNumberIN(summary.lowStock),
      subtext: 'At or below threshold',
      icon: AlertTriangle,
      iconClass: 'bg-bg-card-secondary text-status-warning border border-border-subtle',
      isSelected: availabilityFilter === 'low_stock',
      onClick: () => handleTabChange('low_stock'),
    },
    {
      label: 'Out of Stock',
      value: formatNumberIN(summary.outOfStock),
      subtext: '0 units available',
      icon: Ban,
      iconClass: 'bg-bg-card-secondary text-status-error border border-border-subtle',
      isSelected: availabilityFilter === 'out_of_stock',
      onClick: () => handleTabChange('out_of_stock'),
    },
    {
      label: 'Total Stock Units',
      value: formatNumberIN(summary.totalStockUnits),
      subtext: `Across ${Math.max(suppliers.length, summary.supplierCount ?? 0)} suppliers`,
      icon: Layers,
      iconClass: 'bg-bg-card-secondary text-primary border border-border-subtle',
      isSelected: false,
      onClick: () => navigate('/admin/inventory/history'),
    },
  ];

  const isLowStockView = availabilityFilter === 'low_stock';
  const isOutOfStockView = availabilityFilter === 'out_of_stock';
  const hasActiveFilters =
    categoryFilter !== 'all' ||
    supplierFilter !== 'all' ||
    availabilityFilter !== 'all' ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(search);

  const resetAllFilters = () => {
    setCategoryFilter('all');
    setSupplierFilter('all');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    handleTabChange('all');
  };

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Inventory
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Track supplier availability, unit margins and SKU dispatch lead times
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={bulkAvailabilityMutation.isPending}
            onClick={() => handleBulkAction(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3.5 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <CheckCircle2 className="h-3.5 w-3.5 text-status-success" />
            <span>Mark Available</span>
          </button>

          <button
            type="button"
            disabled={bulkAvailabilityMutation.isPending}
            onClick={() => handleBulkAction(false)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3.5 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Ban className="h-3.5 w-3.5 text-status-error" />
            <span>Mark Out of Stock</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/admin/inventory/history')}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3.5 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <History className="h-3.5 w-3.5 text-primary" />
            <span>Stock History</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              await inventoryQuery.refetch();
              addToast('info', 'Inventory stock levels synced.');
            }}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3.5 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5 text-text-secondary" />
            <span>Sync</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/admin/products?new=1')}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Variant</span>
          </button>
        </div>
      </div>

      {/* 5 Summary KPI Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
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
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.iconClass}`}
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
              <div className="mt-3 text-[11px] text-text-muted">{card.subtext}</div>
            </button>
          );
        })}
      </div>

      {/* Pill-Bar Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {[
            { key: 'all' as const, label: 'All Inventory', count: summary.total },
            { key: 'in_stock' as const, label: 'In Stock', count: summary.inStock },
            { key: 'low_stock' as const, label: 'Low Stock', count: summary.lowStock },
            { key: 'out_of_stock' as const, label: 'Out of Stock', count: summary.outOfStock },
          ].map((tab) => {
            const active = availabilityFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleTabChange(tab.key)}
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
              placeholder="Search by product name, SKU..."
              className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Category: All</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  Category: {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by supplier"
              value={supplierFilter}
              onChange={(e) => {
                setSupplierFilter(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Supplier: All</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  Supplier: {s.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by stock status"
              value={availabilityFilter}
              onChange={(e) => handleTabChange(e.target.value as typeof availabilityFilter)}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Stock Status: All</option>
              <option value="in_stock">Stock Status: In Stock</option>
              <option value="low_stock">Stock Status: Low Stock</option>
              <option value="out_of_stock">Stock Status: Out of Stock</option>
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

        {(moreFiltersOpen || selectedIds.size > 0 || hasActiveFilters) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-card px-4 py-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="h-9 rounded-lg border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none"
              >
                <option value="updated">Sort: Recently Updated</option>
                <option value="stock_asc">Sort: Lowest Stock First</option>
                <option value="price_desc">Sort: Highest Selling Price</option>
                <option value="margin_desc">Sort: Highest Unit Margin</option>
                <option value="sku">Sort: Store SKU A–Z</option>
              </select>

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

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Reset Filters
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-3 text-xs font-semibold text-primary hover:bg-primary/25"
            >
              <Download className="h-3.5 w-3.5" />
              {selectedIds.size > 0 ? `Export Selected (${selectedIds.size})` : 'Export CSV'}
            </button>
          </div>
        )}
      </div>

      {/* Full-Width Inventory Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div
          className={`overflow-x-auto ${
            openMenuId && pagedItems.length <= 2 ? 'pb-24' : ''
          }`}
        >
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-10 pl-4 pr-2 py-3.5 align-middle">
                  <input
                    type="checkbox"
                    aria-label="Select all SKUs on page"
                    checked={
                      pagedItems.length > 0 && pagedItems.every((r) => selectedIds.has(r.id))
                    }
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                  />
                </th>
                <th className="px-3 py-3.5 align-middle">Product</th>
                <th className="px-3 py-3.5 align-middle">SKU</th>
                <th className="px-3 py-3.5 align-middle">Category</th>
                <th className="px-3 py-3.5 align-middle">Supplier</th>
                {isOutOfStockView ? (
                  <>
                    <th className="px-3 py-3.5 text-center align-middle">Last Stock Qty</th>
                    <th className="px-3 py-3.5 align-middle">Out of Stock Since</th>
                    <th className="px-3 py-3.5 text-center align-middle">Product Status</th>
                  </>
                ) : (
                  <>
                    <th className="px-3 py-3.5 text-center align-middle">Available Qty</th>
                    <th className="px-3 py-3.5 text-center align-middle">Min Threshold</th>
                    {!isLowStockView && (
                      <th className="px-3 py-3.5 text-right align-middle">Selling Price</th>
                    )}
                    <th className="px-3 py-3.5 text-center align-middle">Stock Status</th>
                    {!isLowStockView && (
                      <th className="px-3 py-3.5 align-middle">Last Updated</th>
                    )}
                  </>
                )}
                <th className="pl-2 pr-4 py-3.5 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {inventoryQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={11} className="px-4 py-4">
                      <div className="h-12 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-14 text-center text-sm text-text-muted">
                    <div>No SKUs match your current filters.</div>
                    <div className="mt-3 flex items-center justify-center gap-2">
                      {hasActiveFilters && (
                        <button
                          type="button"
                          onClick={resetAllFilters}
                          className="rounded-lg border border-border-subtle bg-bg-main px-3 py-1.5 text-xs font-medium text-primary hover:border-primary/40"
                        >
                          Reset Filters
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => navigate('/admin/products?new=1')}
                        className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-bg-main hover:bg-primary-light"
                      >
                        Add Variant
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedItems.map((row, idx) => {
                  const updated = new Date(row.lastAvailabilityUpdate);
                  const oosSince = row.outOfStockSince ? new Date(row.outOfStockSince) : updated;
                  const marginPaise = row.sellingPricePaise - row.supplierCostPaise;
                  const marginPct =
                    row.sellingPricePaise > 0
                      ? Math.round((marginPaise / row.sellingPricePaise) * 100)
                      : 0;
                  const statusBadgeClass =
                    row.stockStatus === 'out_of_stock'
                      ? 'bg-status-error/90 text-white'
                      : row.stockStatus === 'low_stock'
                        ? 'bg-status-warning text-bg-main'
                        : 'bg-status-success text-bg-main';
                  const statusLabel =
                    row.stockStatus === 'out_of_stock'
                      ? 'Out of Stock'
                      : row.stockStatus === 'low_stock'
                        ? 'Low Stock'
                        : 'In Stock';

                  return (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-bg-card-secondary/45"
                    >
                      <td className="w-10 pl-4 pr-2 py-3.5 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.sku}`}
                          checked={selectedIds.has(row.id)}
                          onChange={() => toggleRow(row.id)}
                          className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                        />
                      </td>

                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-3">
                          <ProductImage
                            src={row.imageUrl}
                            alt={row.productTitle}
                            className="h-10 w-10 shrink-0 rounded-xl"
                          />
                          <div className="min-w-0 max-w-[210px]">
                            <div
                              title={row.productTitle}
                              className="truncate text-xs font-semibold text-text-primary"
                            >
                              {row.productTitle}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-text-muted">
                              Size: {row.size}, Color: {row.color}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <div className="font-mono text-xs text-text-primary">{row.sku}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-text-muted">
                          {row.supplierSku}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span className="inline-flex whitespace-nowrap rounded-md border border-border-subtle bg-bg-card-secondary px-2.5 py-1 text-xs font-medium text-text-primary">
                          {row.categoryName}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-xs text-text-secondary whitespace-nowrap">
                        <span title={row.supplierName} className="block max-w-[165px] truncate">
                          {row.supplierName}
                        </span>
                      </td>

                      {isOutOfStockView ? (
                        <>
                          <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-semibold text-text-secondary whitespace-nowrap">
                            {formatNumberIN(row.lastStockQuantity)} units
                          </td>
                          <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                            <div className="font-medium text-text-primary">
                              {oosSince.toLocaleDateString('en-US', {
                                month: 'short',
                                day: '2-digit',
                                year: 'numeric',
                              })}
                            </div>
                            <div className="mt-0.5 text-[11px] text-text-muted">
                              {oosSince.toLocaleTimeString('en-US', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                            <span className="inline-flex whitespace-nowrap rounded-lg bg-status-error/90 px-3 py-1 text-xs font-semibold text-white">
                              Out of Stock
                            </span>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="tabular-nums px-3 py-3.5 text-center align-middle whitespace-nowrap">
                            <span
                              className={`inline-flex min-w-12 items-center justify-center rounded-md px-2.5 py-1 text-xs font-bold ${
                                row.stockStatus === 'out_of_stock'
                                  ? 'bg-status-error/20 text-status-error'
                                  : row.stockStatus === 'low_stock'
                                    ? 'bg-status-warning/20 text-status-warning'
                                    : 'bg-bg-card-secondary text-text-primary'
                              }`}
                            >
                              {formatNumberIN(row.stockQuantity)}
                            </span>
                          </td>

                          <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-medium text-text-secondary whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              title="Click to configure minimum stock threshold"
                              className="inline-flex items-center gap-1 rounded-md border border-border-subtle px-2 py-0.5 text-xs hover:border-primary/40 hover:text-text-primary"
                            >
                              <span>{formatNumberIN(row.minStockThreshold)}</span>
                              <SlidersHorizontal className="h-3 w-3 text-text-muted" />
                            </button>
                          </td>

                          {!isLowStockView && (
                            <td className="tabular-nums px-3 py-3.5 text-right align-middle whitespace-nowrap">
                              <div className="text-xs font-semibold text-text-primary">
                                {formatINR(row.sellingPricePaise)}
                              </div>
                              <div className="mt-0.5 text-[11px] text-primary">
                                {marginPct}% margin
                              </div>
                            </td>
                          )}

                          <td className="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                            <span
                              className={`inline-flex whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold ${statusBadgeClass}`}
                            >
                              {statusLabel}
                            </span>
                          </td>

                          {!isLowStockView && (
                            <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                              <div className="font-medium text-text-primary">
                                {updated.toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: '2-digit',
                                  year: 'numeric',
                                })}
                              </div>
                              <div className="mt-0.5 text-[11px] text-text-muted">
                                {updated.toLocaleTimeString('en-US', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                            </td>
                          )}
                        </>
                      )}

                      <td className="relative pl-2 pr-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openRestockModal(row)}
                            title="Restock variant"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary/40 bg-primary/15 px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/25"
                          >
                            <PackagePlus className="h-3.5 w-3.5" />
                            <span>Restock</span>
                          </button>

                          {isOutOfStockView && (
                            <button
                              type="button"
                              onClick={() =>
                                navigate(`/admin/products?q=${encodeURIComponent(row.sku)}`)
                              }
                              title="View Product"
                              aria-label={`View ${row.sku}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditModal(row)}
                            aria-label={`Edit ${row.sku}`}
                            title="Configure stock, threshold & pricing"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuId((cur) => (cur === row.id ? null : row.id))
                            }
                            aria-label={`More actions for ${row.sku}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>

                        {openMenuId === row.id && (
                          <div
                            className={`absolute right-4 z-30 w-48 rounded-xl border border-border-subtle bg-bg-card p-1.5 text-left shadow-xl ${
                              idx >= pagedItems.length - 2 && idx > 0 ? 'bottom-12' : 'top-12'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openRestockModal(row)}
                              className="flex w-full items-center rounded-lg px-3 py-2 text-xs font-medium text-primary hover:bg-bg-card-secondary"
                            >
                              Restock SKU
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                navigate(`/admin/inventory/history?sku=${encodeURIComponent(row.sku)}`);
                              }}
                              className="flex w-full items-center rounded-lg px-3 py-2 text-xs text-text-primary hover:bg-bg-card-secondary"
                            >
                              View Stock History
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              className="flex w-full items-center rounded-lg px-3 py-2 text-xs text-text-primary hover:bg-bg-card-secondary"
                            >
                              Update Threshold &amp; Price
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpenMenuId(null);
                                navigate(`/admin/products?q=${encodeURIComponent(row.sku)}`);
                              }}
                              className="flex w-full items-center rounded-lg px-3 py-2 text-xs text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              View Product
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
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} SKUs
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

      {/* Edit Variant Pricing & Supplier Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">Update SKU &amp; Pricing</h2>
                <p className="font-mono text-xs text-text-muted">{editingRow.sku}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Supplier
                </label>
                <select
                  value={editSupplierId}
                  onChange={(e) => setEditSupplierId(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.leadTimeDays}d lead)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Supplier SKU
                </label>
                <input
                  value={editSupplierSku}
                  onChange={(e) => setEditSupplierSku(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Supplier Cost (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editCostRupees}
                    onChange={(e) => setEditCostRupees(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Selling Price (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={editSellingRupees}
                    onChange={(e) => setEditSellingRupees(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Available Stock Qty
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editStockQty}
                    onChange={(e) => setEditStockQty(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Minimum Stock Threshold
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editMinThreshold}
                    onChange={(e) => setEditMinThreshold(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={editAvailable}
                  onChange={(e) => setEditAvailable(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                <span>Available from Supplier</span>
              </label>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setEditingRow(null)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saveEditMutation.isPending}
                  onClick={() => saveEditMutation.mutate()}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {saveEditMutation.isPending ? 'Saving...' : 'Save SKU'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Restock Variant Modal */}
      {restockRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">Restock Inventory</h2>
                <p className="text-xs text-text-muted">
                  Add units to {restockRow.size} · {restockRow.color}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRestockRow(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                restockMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Product Name
                </label>
                <input
                  readOnly
                  value={restockRow.productTitle}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main/60 px-3 py-2 text-xs text-text-secondary outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    SKU
                  </label>
                  <input
                    readOnly
                    value={restockRow.sku}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main/60 px-3 py-2 font-mono text-xs text-text-secondary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Current Available Stock
                  </label>
                  <input
                    readOnly
                    value={`${restockRow.stockQuantity} units`}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main/60 px-3 py-2 text-xs font-semibold text-text-primary outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Quantity to Add *
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={restockQty}
                    onChange={(e) => setRestockQty(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Restock Date
                  </label>
                  <input
                    type="date"
                    value={restockDate}
                    onChange={(e) => setRestockDate(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Live Stock Calculation */}
              <div className="rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-xs">
                <div className="flex items-center justify-between text-text-secondary">
                  <span>Current Stock:</span>
                  <span className="tabular-nums font-medium text-text-primary">
                    {formatNumberIN(restockRow.stockQuantity)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-text-secondary">
                  <span>Quantity to Add:</span>
                  <span className="tabular-nums font-medium text-primary">
                    +{formatNumberIN(Math.max(0, Math.floor(Number(restockQty) || 0)))}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between border-t border-primary/20 pt-1.5 font-semibold text-text-primary">
                  <span>New Available Stock:</span>
                  <span className="tabular-nums text-primary">
                    {formatNumberIN(
                      restockRow.stockQuantity + Math.max(0, Math.floor(Number(restockQty) || 0))
                    )}{' '}
                    units
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Supplier
                  </label>
                  <select
                    value={restockSupplierId}
                    onChange={(e) => setRestockSupplierId(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Purchase / Reference #
                  </label>
                  <input
                    value={restockRef}
                    onChange={(e) => setRestockRef(e.target.value)}
                    placeholder="e.g. PO-APX-9012"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Notes (optional)
                </label>
                <input
                  value={restockNotes}
                  onChange={(e) => setRestockNotes(e.target.value)}
                  placeholder="Batch received at warehouse..."
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRestockRow(null)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={restockMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {restockMutation.isPending ? 'Restocking...' : 'Confirm Restock'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
