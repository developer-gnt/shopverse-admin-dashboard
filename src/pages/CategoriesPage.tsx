import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  GitFork,
  Layers,
  LayoutGrid,
  List,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { z } from 'zod';
import { ProductImage } from '../components/ProductImage';
import { CsvPreviewTable, parseAndValidateCsv } from '../components/CsvPreviewTable';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatNumberIN, slugify } from '../shared/format';
import type { CategoryRecord } from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface CategoryEnriched extends CategoryRecord {
  productCount: number;
  subcategoryCount: number;
  parentName: string | null;
  parentSlug: string | null;
}

interface CategoriesSummary {
  total: number;
  parents: number;
  subcategories: number;
  active: number;
  inactive: number;
  assignedProducts: number;
}

interface CategoriesResponse {
  categories: CategoryEnriched[];
  summary: CategoriesSummary;
}

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Category name required'),
  slug: z.string().trim().optional(),
  description: z.string().trim().optional(),
  imageUrl: z.string().trim().optional(),
  parentId: z.string().trim().nullable().optional(),
  isActive: z.boolean(),
});

type CategoryFormValues = z.infer<typeof categorySchema>;

export function CategoriesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [typeFilter, setTypeFilter] = useState<'all' | 'parent' | 'subcategory'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryEnriched | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  const [reorderOpen, setReorderOpen] = useState(false);
  const [reorderList, setReorderList] = useState<CategoryEnriched[]>([]);

  const [importOpen, setImportOpen] = useState(false);
  const [csvImportText, setCsvImportText] = useState(
    'name,slug,parentSlug,description,isActive\nRunning Gear,running-gear,footwear,Lightweight road and trail essentials,true'
  );

  const categoriesQuery = useQuery({
    queryKey: ['categories-page', typeFilter, statusFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({
        type: typeFilter,
        status: statusFilter,
        search,
      });
      return apiFetch<CategoriesResponse>(`/api/admin/categories?${params.toString()}`);
    },
  });

  // Always keep full list for parent dropdown & reorder modal
  const allCategoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<CategoriesResponse>('/api/admin/categories'),
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categorySchema) as never,
    defaultValues: {
      name: '',
      slug: '',
      description: '',
      imageUrl: '',
      parentId: '',
      isActive: true,
    },
  });

  const watchedImage = watch('imageUrl');

  const openCreate = (presetParentId = '') => {
    setEditing(null);
    reset({
      name: '',
      slug: '',
      description: '',
      imageUrl: '',
      parentId: presetParentId,
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (cat: CategoryEnriched) => {
    setEditing(cat);
    reset({
      name: cat.name,
      slug: cat.slug,
      description: cat.description || '',
      imageUrl: cat.imageUrl || '',
      parentId: cat.parentId || '',
      isActive: cat.isActive,
    });
    setModalOpen(true);
  };

  const openReorder = () => {
    const list = [...(allCategoriesQuery.data?.categories ?? categoriesQuery.data?.categories ?? [])];
    setReorderList(list);
    setReorderOpen(true);
  };

  const moveReorderItem = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    if (target < 0 || target >= reorderList.length) return;
    const copy = [...reorderList];
    const [removed] = copy.splice(idx, 1);
    copy.splice(target, 0, removed);
    setReorderList(copy);
  };

  const saveMutation = useMutation({
    mutationFn: (vals: CategoryFormValues) => {
      const payload = {
        name: vals.name,
        slug: vals.slug || slugify(vals.name),
        description: vals.description || '',
        imageUrl: vals.imageUrl || undefined,
        parentId: vals.parentId ? vals.parentId : null,
        isActive: vals.isActive,
      };
      if (editing) {
        return apiFetch(`/api/admin/categories/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      addToast('success', editing ? 'Category updated.' : 'Category created.');
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['categories-page'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/admin/categories/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      addToast('success', 'Category status updated.');
      queryClient.invalidateQueries({ queryKey: ['categories-page'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const archiveMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/categories/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      addToast('info', 'Category visibility toggled.');
      queryClient.invalidateQueries({ queryKey: ['categories-page'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const reorderMutation = useMutation({
    mutationFn: (orderedIds: string[]) =>
      apiFetch('/api/admin/categories/reorder', {
        method: 'PATCH',
        body: JSON.stringify({ orderedIds }),
      }),
    onSuccess: () => {
      addToast('success', 'Category display order saved.');
      setReorderOpen(false);
      queryClient.invalidateQueries({ queryKey: ['categories-page'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const importCsvMutation = useMutation({
    mutationFn: async () => {
      const lines = csvImportText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) throw new Error('Provide a header row and at least one category row.');
      const existing = allCategoriesQuery.data?.categories ?? [];
      let count = 0;
      for (const row of lines.slice(1)) {
        const [name, slugVal, parentSlug, description, isActiveRaw] = row
          .split(',')
          .map((c) => c.trim());
        if (!name) continue;
        const parent = parentSlug
          ? existing.find((c) => c.slug.toLowerCase() === parentSlug.toLowerCase())
          : undefined;
        await apiFetch('/api/admin/categories', {
          method: 'POST',
          body: JSON.stringify({
            name,
            slug: slugVal || slugify(name),
            parentId: parent?.id ?? null,
            description: description || '',
            isActive: isActiveRaw ? isActiveRaw.toLowerCase() !== 'false' : true,
          }),
        });
        count += 1;
      }
      return count;
    },
    onSuccess: (count) => {
      addToast('success', `Imported ${count} categor${count === 1 ? 'y' : 'ies'}.`);
      setImportOpen(false);
      queryClient.invalidateQueries({ queryKey: ['categories-page'] });
      queryClient.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      addToast('error', 'Only JPEG, PNG, and WebP images are supported.');
      return;
    }
    setUploadingImage(true);
    try {
      const presign = await apiFetch<{ objectKey: string }>('/api/admin/uploads/presign', {
        method: 'POST',
        body: JSON.stringify({ filename: file.name, contentType: file.type }),
      });
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(file);
      });
      const uploaded = await apiFetch<{ url: string }>('/api/admin/uploads/local', {
        method: 'POST',
        body: JSON.stringify({ key: presign.objectKey, dataBase64: base64 }),
      });
      setValue('imageUrl', uploaded.url);
      addToast('success', 'Category thumbnail uploaded.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const categories = categoriesQuery.data?.categories ?? [];
  const allCategories = allCategoriesQuery.data?.categories ?? categories;
  const summary: CategoriesSummary = categoriesQuery.data?.summary ?? {
    total: 0,
    parents: 0,
    subcategories: 0,
    active: 0,
    inactive: 0,
    assignedProducts: 0,
  };

  const totalCount = categories.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedCategories = categories.slice(startIdx, startIdx + rowsPerPage);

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
      selectedIds.size > 0 ? categories.filter((c) => selectedIds.has(c.id)) : categories;
    downloadCsv(
      'shopverse-categories.csv',
      ['Name', 'Slug', 'Type', 'Parent', 'Subcategories', 'Products', 'Status', 'Updated'],
      target.map((c) => [
        c.name,
        c.parentSlug ? `${c.parentSlug}/${c.slug}` : c.slug,
        c.parentId ? 'Subcategory' : 'Parent',
        c.parentName || 'Top Level',
        c.subcategoryCount,
        c.productCount,
        c.isActive ? 'Active' : 'Inactive',
        new Date(c.updatedAt).toLocaleString('en-IN'),
      ])
    );
    addToast('success', `Exported ${target.length} categories to CSV.`);
  };

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    const allChecked = pagedCategories.length > 0 && pagedCategories.every((c) => next.has(c.id));
    if (allChecked) pagedCategories.forEach((c) => next.delete(c.id));
    else pagedCategories.forEach((c) => next.add(c.id));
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
      label: 'Total Categories',
      value: formatNumberIN(summary.total),
      delta: `${summary.active} active`,
      subtext: 'storefront taxonomy',
      icon: Layers,
      iconClass: 'bg-primary text-bg-main',
      isSelected: typeFilter === 'all',
      onClick: () => {
        setTypeFilter('all');
        setPage(1);
      },
    },
    {
      label: 'Parent Categories',
      value: formatNumberIN(summary.parents),
      delta: `${summary.total > 0 ? Math.round((summary.parents / summary.total) * 100) : 0}% root`,
      subtext: 'top-level collections',
      icon: LayoutGrid,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: typeFilter === 'parent',
      onClick: () => {
        setTypeFilter('parent');
        setPage(1);
      },
    },
    {
      label: 'Subcategories',
      value: formatNumberIN(summary.subcategories),
      delta: `${summary.subcategories} nested`,
      subtext: 'child collections',
      icon: GitFork,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: typeFilter === 'subcategory',
      onClick: () => {
        setTypeFilter('subcategory');
        setPage(1);
      },
    },
    {
      label: 'Assigned Products',
      value: formatNumberIN(summary.assignedProducts),
      delta: 'catalog linked',
      subtext: 'active storefront SKUs',
      icon: Package,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      isSelected: false,
      onClick: () => navigate('/admin/products'),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Categories
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Organize your products with categories and subcategories
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openReorder}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <ArrowUpDown className="h-3.5 w-3.5 text-text-secondary" />
            <span>Reorder</span>
          </button>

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
            onClick={() => openCreate('')}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Category</span>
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
            { key: 'all' as const, label: 'All Categories', count: summary.total },
            { key: 'parent' as const, label: 'Parent Categories', count: summary.parents },
            { key: 'subcategory' as const, label: 'Subcategories', count: summary.subcategories },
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
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="flex h-10 flex-1 items-center rounded-xl border border-border-subtle bg-bg-card px-3.5 focus-within:border-primary/60">
          <Search className="mr-2.5 h-4 w-4 shrink-0 text-text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search category by name..."
            className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
          />
        </div>

        <div className="flex items-center gap-2.5">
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

          <div className="inline-flex h-10 items-center rounded-xl border border-border-subtle bg-bg-card p-1">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Table view"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                viewMode === 'table'
                  ? 'bg-primary text-bg-main'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
                viewMode === 'grid'
                  ? 'bg-primary text-bg-main'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Table or Grid View */}
      {viewMode === 'grid' ? (
        <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {pagedCategories.map((cat) => (
            <div
              key={cat.id}
              className="flex h-full flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 transition-colors hover:border-primary/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <ProductImage
                    src={cat.imageUrl}
                    alt={cat.name}
                    className="h-12 w-12 rounded-xl"
                  />
                  <div>
                    <div className="text-sm font-semibold text-text-primary">{cat.name}</div>
                    <div className="font-mono text-[11px] text-text-muted">
                      {cat.parentSlug ? `${cat.parentSlug}/${cat.slug}` : cat.slug}
                    </div>
                  </div>
                </div>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    cat.parentId
                      ? 'border-border-subtle bg-bg-card-secondary text-text-secondary'
                      : 'border-primary/25 bg-primary-muted/30 text-primary-light'
                  }`}
                >
                  {cat.parentId ? 'Subcategory' : 'Parent'}
                </span>
              </div>

              {cat.description && (
                <p className="mt-3 line-clamp-2 text-xs text-text-secondary">{cat.description}</p>
              )}

              <div className="mt-4 flex items-center justify-between border-t border-border-subtle pt-3 text-xs">
                <span className="tabular-nums text-text-secondary">
                  {cat.productCount} products · {cat.parentId ? 'Child' : `${cat.subcategoryCount} sub`}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(cat)}
                    className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                    aria-label={`Edit ${cat.name}`}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => archiveMutation.mutate(cat.id)}
                    className="rounded-lg p-1.5 text-text-secondary hover:bg-bg-card-secondary hover:text-status-error"
                    aria-label={`Toggle archive ${cat.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                  <th className="w-11 px-4 py-3.5 align-middle">
                    <input
                      type="checkbox"
                      aria-label="Select all categories on page"
                      checked={
                        pagedCategories.length > 0 &&
                        pagedCategories.every((c) => selectedIds.has(c.id))
                      }
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                    />
                  </th>
                  <th className="px-3 py-3.5 align-middle">Category</th>
                  <th className="px-3 py-3.5 align-middle">Type</th>
                  <th className="px-3 py-3.5 text-center align-middle">Subcategories</th>
                  <th className="px-3 py-3.5 text-center align-middle">Products</th>
                  <th className="px-3 py-3.5 align-middle">Status</th>
                  <th className="px-3 py-3.5 align-middle">Updated</th>
                  <th className="px-4 py-3.5 text-right align-middle">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle/70">
                {categoriesQuery.isLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={8} className="px-4 py-4">
                        <div className="h-11 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                      </td>
                    </tr>
                  ))
                ) : pagedCategories.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-12 text-center text-sm text-text-muted">
                      No categories match your current filters.
                    </td>
                  </tr>
                ) : (
                  pagedCategories.map((cat) => {
                    const updated = new Date(cat.updatedAt);
                    return (
                      <tr
                        key={cat.id}
                        className="transition-colors hover:bg-bg-card-secondary/45"
                      >
                        <td className="px-4 py-3.5 align-middle">
                          <input
                            type="checkbox"
                            aria-label={`Select ${cat.name}`}
                            checked={selectedIds.has(cat.id)}
                            onChange={() => toggleRow(cat.id)}
                            className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                          />
                        </td>

                        <td className="px-3 py-3.5 align-middle">
                          <div className="flex items-center gap-3">
                            <ProductImage
                              src={cat.imageUrl}
                              alt={cat.name}
                              className="h-10 w-10 shrink-0 rounded-xl"
                            />
                            <div className="min-w-0 max-w-[220px]">
                              <div title={cat.name} className="truncate text-xs font-semibold text-text-primary">
                                {cat.name}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-text-muted whitespace-nowrap">
                                {cat.parentSlug ? `${cat.parentSlug}/${cat.slug}` : cat.slug}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                          <span
                            className={`inline-flex whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-medium ${
                              cat.parentId
                                ? 'border-border-subtle bg-bg-card-secondary text-text-secondary'
                                : 'border-primary/25 bg-primary-muted/30 text-primary-light'
                            }`}
                          >
                            {cat.parentId ? 'Subcategory' : 'Parent'}
                          </span>
                        </td>

                        <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-medium text-text-primary whitespace-nowrap">
                          {cat.parentId ? '—' : formatNumberIN(cat.subcategoryCount)}
                        </td>

                        <td className="tabular-nums px-3 py-3.5 text-center align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                          {formatNumberIN(cat.productCount)}
                        </td>

                        <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={cat.isActive}
                            aria-label={`Toggle active status for ${cat.name}`}
                            disabled={toggleStatusMutation.isPending}
                            onClick={() =>
                              toggleStatusMutation.mutate({
                                id: cat.id,
                                isActive: !cat.isActive,
                              })
                            }
                            className="inline-flex items-center gap-2.5 whitespace-nowrap disabled:opacity-50"
                          >
                            <span
                              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                                cat.isActive
                                  ? 'bg-primary'
                                  : 'border border-border-subtle bg-bg-card-secondary'
                              }`}
                            >
                              <span
                                className={`inline-block h-4.5 w-4.5 transform rounded-full transition-transform ${
                                  cat.isActive
                                    ? 'translate-x-5.5 bg-white'
                                    : 'translate-x-1 bg-text-secondary'
                                }`}
                              />
                            </span>
                            <span className="text-xs font-medium text-text-primary whitespace-nowrap">
                              {cat.isActive ? 'Active' : 'Inactive'}
                            </span>
                          </button>
                        </td>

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

                        <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(cat)}
                              aria-label={`Edit ${cat.name}`}
                              title="Edit category"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openCreate(cat.parentId || cat.id)}
                              aria-label={`Add subcategory under ${cat.name}`}
                              title="Add subcategory"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                            >
                              <FolderPlus className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => archiveMutation.mutate(cat.id)}
                              aria-label={`Toggle visibility for ${cat.name}`}
                              title={cat.isActive ? 'Deactivate category' : 'Activate category'}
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
      )}

      {/* Bottom Pagination Bar */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card px-5 py-3.5 text-xs text-text-secondary sm:flex-row">
        <div className="tabular-nums">
          Showing {totalCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} categories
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

      {/* Create / Edit Category Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">
                {editing ? 'Edit Category' : 'Add Category'}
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
              className="mt-4 space-y-4"
              onSubmit={handleSubmit((vals) => saveMutation.mutate(vals))}
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Category Name
                </label>
                <input
                  {...register('name')}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-sm text-text-primary outline-none focus:border-primary"
                />
                {errors.name && (
                  <p className="mt-1 text-xs text-status-error">{errors.name.message}</p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Slug (auto-generated if blank)
                </label>
                <input
                  {...register('slug')}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Parent Category
                </label>
                <select
                  {...register('parentId')}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  <option value="">None (Parent Category)</option>
                  {allCategories
                    .filter((c) => c.id !== editing?.id && !c.parentId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Category Thumbnail
                </label>
                <div className="flex items-center gap-2.5">
                  <ProductImage
                    src={watchedImage}
                    alt="Category preview"
                    className="h-10 w-10 rounded-lg"
                  />
                  <input
                    {...register('imageUrl')}
                    placeholder="Paste image URL or upload..."
                    className="flex-1 rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-border-subtle bg-bg-card-secondary px-3 py-2 text-xs font-medium text-text-primary hover:border-primary/40">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{uploadingImage ? '...' : 'Upload'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Description
                </label>
                <textarea
                  rows={2}
                  {...register('description')}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  {...register('isActive')}
                  className="h-4 w-4 rounded accent-primary"
                />
                <span>Active on Storefront</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs font-medium text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {saveMutation.isPending ? 'Saving...' : 'Save Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reorder Categories Modal */}
      {reorderOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Reorder Categories</h2>
              <button
                type="button"
                onClick={() => setReorderOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 max-h-80 space-y-2 overflow-y-auto pr-1">
              {reorderList.map((cat, idx) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between rounded-xl border border-border-subtle bg-bg-main px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    <span className="tabular-nums text-xs font-semibold text-text-muted">
                      #{idx + 1}
                    </span>
                    <span className="text-xs font-medium text-text-primary">{cat.name}</span>
                    {cat.parentName && (
                      <span className="text-[11px] text-text-muted">({cat.parentName})</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveReorderItem(idx, -1)}
                      aria-label={`Move ${cat.name} up`}
                      className="rounded-lg border border-border-subtle bg-bg-card p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-40"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === reorderList.length - 1}
                      onClick={() => moveReorderItem(idx, 1)}
                      aria-label={`Move ${cat.name} down`}
                      className="rounded-lg border border-border-subtle bg-bg-card p-1.5 text-text-secondary hover:text-text-primary disabled:opacity-40"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReorderOpen(false)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={reorderMutation.isPending}
                onClick={() => reorderMutation.mutate(reorderList.map((c) => c.id))}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {reorderMutation.isPending ? 'Saving...' : 'Save Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Import Categories via CSV</h2>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs text-text-secondary">
              Columns:{' '}
              <code className="font-mono text-primary">
                name,slug,parentSlug,description,isActive
              </code>
            </p>
            <textarea
              rows={4}
              value={csvImportText}
              onChange={(e) => setCsvImportText(e.target.value)}
              className="mt-3 w-full rounded-xl border border-border-subtle bg-bg-main p-3 font-mono text-xs text-text-primary outline-none focus:border-primary"
            />
            <CsvPreviewTable
              csvText={csvImportText}
              requiredColumns={['name', 'slug']}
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
                    const p = parseAndValidateCsv(csvImportText, ['name', 'slug']);
                    return p.errorCount > 0 || p.rows.length === 0;
                  })()
                }
                onClick={() => importCsvMutation.mutate()}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {importCsvMutation.isPending ? 'Importing...' : 'Import Categories'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
