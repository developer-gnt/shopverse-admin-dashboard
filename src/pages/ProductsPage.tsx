import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  EyeOff,
  Filter,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { z } from 'zod';
import { ProductImage } from '../components/ProductImage';
import { CsvPreviewTable, parseAndValidateCsv } from '../components/CsvPreviewTable';
import { apiFetch, downloadCsv } from '../lib/api';
import {
  calculateDiscountPct,
  formatINR,
  formatNumberIN,
  slugify,
} from '../shared/format';
import type {
  CategoryRecord,
  ProductWithVariants,
  SupplierRecord,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface ProductsSummary {
  total: number;
  active: number;
  inactive: number;
  outOfStockSkus: number;
  categoryCounts: Record<string, number>;
}

interface ProductsResponse {
  products: ProductWithVariants[];
  summary: ProductsSummary;
}

const variantFormSchema = z.object({
  id: z.string().optional(),
  sku: z.string().trim().min(2, 'SKU required'),
  supplierSku: z.string().trim().min(2, 'Supplier SKU required'),
  supplierId: z.string().trim().min(1, 'Supplier required'),
  size: z.string().trim().min(1, 'Size required'),
  color: z.string().trim().min(1, 'Color required'),
  mrpRupees: z.coerce.number().positive('MRP must be > 0'),
  sellingRupees: z.coerce.number().positive('Selling price must be > 0'),
  costRupees: z.coerce.number().nonnegative('Supplier cost >= 0'),
  isAvailable: z.boolean(),
  imageUrl: z.string().trim().min(1, 'Image URL required'),
});

const productFormSchema = z.object({
  title: z.string().trim().min(2, 'Product title required'),
  slug: z.string().trim().optional(),
  description: z.string().trim().min(4, 'Description required'),
  categoryId: z.string().trim().min(1, 'Category required'),
  gstRatePct: z.coerce.number().min(0).max(28),
  isActive: z.boolean(),
  primaryImage: z.string().trim().min(1, 'Product image required'),
  variants: z.array(variantFormSchema).min(1, 'At least one variant is required'),
});

type ProductFormValues = z.infer<typeof productFormSchema>;

export function ProductsPage() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { addToast } = useUiStore();

  const [search, setSearch] = useState(searchParams.get('q') || '');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'archived'>(
    'all'
  );
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'out_of_stock'>(
    'all'
  );
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [sortBy, setSortBy] = useState<'updated' | 'price_desc' | 'price_asc' | 'title'>('updated');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [modalOpen, setModalOpen] = useState(searchParams.get('new') === '1');
  const [importModalOpen, setImportModalOpen] = useState(searchParams.get('import') === '1');
  const [editingProduct, setEditingProduct] = useState<ProductWithVariants | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [csvImportText, setCsvImportText] = useState(
    'title,categorySlug,gstRatePct,sku,supplierSku,size,color,mrpRupees,sellingRupees,costRupees\nAeroFit Mesh Training Shoes,footwear,12,SV-FIT-01,APX-FIT-01,UK 9,Charcoal,5999,3999,2400'
  );

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<{ categories: CategoryRecord[] }>('/api/admin/categories'),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers-list'],
    queryFn: () => apiFetch<{ suppliers: SupplierRecord[] }>('/api/admin/suppliers'),
  });

  const productsQuery = useQuery({
    queryKey: ['products-page', categoryFilter, statusFilter, availabilityFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({
        categoryId: categoryFilter,
        status: statusFilter,
        availability: availabilityFilter,
        includeArchived: String(statusFilter === 'archived'),
        search,
      });
      return apiFetch<ProductsResponse>(`/api/admin/products?${params.toString()}`);
    },
  });

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema) as never,
    defaultValues: {
      title: '',
      slug: '',
      description: '',
      categoryId: '',
      gstRatePct: 18,
      isActive: true,
      primaryImage: '/src/assets/images/product_sneakers_1796638115324.jpg',
      variants: [
        {
          sku: 'SV-NEW-001',
          supplierSku: 'SUP-NEW-001',
          supplierId: '',
          size: 'Standard',
          color: 'Matte Black',
          mrpRupees: 2999,
          sellingRupees: 1999,
          costRupees: 1150,
          isAvailable: true,
          imageUrl: '/src/assets/images/product_sneakers_1796638115324.jpg',
        },
      ],
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'variants' });
  const primaryImageValue = watch('primaryImage');

  useEffect(() => {
    const q = searchParams.get('q');
    if (q !== null) {
      setSearch(q);
      setPage(1);
    }
    if (searchParams.get('new') === '1') {
      openCreateModal();
      searchParams.delete('new');
      setSearchParams(searchParams, { replace: true });
    } else if (searchParams.get('import') === '1') {
      setImportModalOpen(true);
      searchParams.delete('import');
      setSearchParams(searchParams, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const openCreateModal = () => {
    const firstCat = categoriesQuery.data?.categories[0]?.id || '';
    const firstSup = suppliersQuery.data?.suppliers[0]?.id || '';
    setEditingProduct(null);
    reset({
      title: '',
      slug: '',
      description: '',
      categoryId: firstCat,
      gstRatePct: 18,
      isActive: true,
      primaryImage: '/src/assets/images/product_sneakers_1796638115324.jpg',
      variants: [
        {
          sku: `SV-${Date.now().toString().slice(-5)}`,
          supplierSku: `SUP-${Date.now().toString().slice(-5)}`,
          supplierId: firstSup,
          size: 'Standard',
          color: 'Matte Black',
          mrpRupees: 2999,
          sellingRupees: 1999,
          costRupees: 1150,
          isAvailable: true,
          imageUrl: '/src/assets/images/product_sneakers_1796638115324.jpg',
        },
      ],
    });
    setModalOpen(true);
  };

  const openEditModal = (product: ProductWithVariants) => {
    setEditingProduct(product);
    reset({
      title: product.title,
      slug: product.slug,
      description: product.description,
      categoryId: product.categoryId,
      gstRatePct: product.gstRatePct,
      isActive: product.isActive,
      primaryImage: product.images[0] || '',
      variants: product.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        supplierSku: v.supplierSku,
        supplierId: v.supplierId,
        size: v.size,
        color: v.color,
        mrpRupees: v.mrpPaise / 100,
        sellingRupees: v.sellingPricePaise / 100,
        costRupees: v.supplierCostPaise / 100,
        isAvailable: v.isAvailable,
        imageUrl: v.imageUrl,
      })),
    });
    setModalOpen(true);
  };

  const saveProductMutation = useMutation({
    mutationFn: (values: ProductFormValues) => {
      const payload = {
        title: values.title,
        slug: values.slug || slugify(values.title),
        description: values.description,
        categoryId: values.categoryId,
        gstRatePct: values.gstRatePct,
        isActive: values.isActive,
        images: [values.primaryImage],
        variants: values.variants.map((v) => ({
          id: v.id,
          sku: v.sku,
          supplierSku: v.supplierSku,
          supplierId: v.supplierId,
          size: v.size,
          color: v.color,
          mrpPaise: Math.round(v.mrpRupees * 100),
          sellingPricePaise: Math.round(v.sellingRupees * 100),
          supplierCostPaise: Math.round(v.costRupees * 100),
          isAvailable: v.isAvailable,
          imageUrl: v.imageUrl || values.primaryImage,
        })),
      };

      if (editingProduct) {
        return apiFetch(`/api/admin/products/${editingProduct.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      addToast('success', editingProduct ? 'Product updated.' : 'Product created.');
      setModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/admin/products/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: () => {
      addToast('success', 'Product visibility updated.');
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const duplicateMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/admin/products/${id}/duplicate`, { method: 'POST' }),
    onSuccess: () => {
      addToast('success', 'Product duplicated as inactive draft.');
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const archiveMutation = useMutation({
    mutationFn: (productId: string) =>
      apiFetch(`/api/admin/products/${productId}`, { method: 'DELETE' }),
    onSuccess: () => {
      addToast('info', 'Product archive status updated.');
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const importCsvMutation = useMutation({
    mutationFn: async () => {
      const lines = csvImportText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) throw new Error('Provide a header row and at least one product row.');
      const categoriesList = categoriesQuery.data?.categories ?? [];
      const suppliersList = suppliersQuery.data?.suppliers ?? [];
      const defaultCatId = categoriesList[0]?.id;
      const defaultSupId = suppliersList[0]?.id;
      if (!defaultCatId || !defaultSupId) {
        throw new Error('Categories and suppliers must exist before importing.');
      }

      let importedCount = 0;
      for (const row of lines.slice(1)) {
        const cols = row.split(',').map((c) => c.trim());
        const [
          title,
          categorySlug,
          gstRatePct,
          sku,
          supplierSku,
          size,
          color,
          mrpRupees,
          sellingRupees,
          costRupees,
        ] = cols;
        if (!title || !sku) continue;
        const matchedCat = categoriesList.find(
          (c) => c.slug.toLowerCase() === (categorySlug || '').toLowerCase()
        );
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify({
            title,
            description: `${title} — Imported via ShopVerse catalog CSV.`,
            categoryId: matchedCat?.id || defaultCatId,
            gstRatePct: Number(gstRatePct) || 18,
            isActive: true,
            images: ['/src/assets/images/product_sneakers_1796638115324.jpg'],
            variants: [
              {
                sku,
                supplierSku: supplierSku || sku,
                supplierId: defaultSupId,
                size: size || 'Standard',
                color: color || 'Black',
                mrpPaise: Math.round((Number(mrpRupees) || 1999) * 100),
                sellingPricePaise: Math.round((Number(sellingRupees) || 1499) * 100),
                supplierCostPaise: Math.round((Number(costRupees) || 900) * 100),
                isAvailable: true,
                imageUrl: '/src/assets/images/product_sneakers_1796638115324.jpg',
              },
            ],
          }),
        });
        importedCount += 1;
      }
      return importedCount;
    },
    onSuccess: (count) => {
      addToast('success', `Imported ${count} product${count === 1 ? '' : 's'} into catalog.`);
      setImportModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      addToast('error', 'Only JPEG, PNG, and WebP images are supported.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      addToast('error', 'Image must be 5MB or smaller.');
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
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
      });

      const uploaded = await apiFetch<{ url: string }>('/api/admin/uploads/local', {
        method: 'POST',
        body: JSON.stringify({ key: presign.objectKey, dataBase64: base64 }),
      });

      setValue('primaryImage', uploaded.url, { shouldValidate: true });
      addToast('success', 'Image uploaded via signed upload endpoint.');
    } catch (err) {
      addToast('error', err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const categories = categoriesQuery.data?.categories ?? [];
  const suppliers = suppliersQuery.data?.suppliers ?? [];
  const summary: ProductsSummary = productsQuery.data?.summary ?? {
    total: 0,
    active: 0,
    inactive: 0,
    outOfStockSkus: 0,
    categoryCounts: {},
  };

  const sortedProducts = useMemo(() => {
    const list = [...(productsQuery.data?.products ?? [])];
    if (sortBy === 'price_desc') {
      list.sort(
        (a, b) =>
          (b.variants[0]?.sellingPricePaise ?? 0) - (a.variants[0]?.sellingPricePaise ?? 0)
      );
    } else if (sortBy === 'price_asc') {
      list.sort(
        (a, b) =>
          (a.variants[0]?.sellingPricePaise ?? 0) - (b.variants[0]?.sellingPricePaise ?? 0)
      );
    } else if (sortBy === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    } else {
      list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return list;
  }, [productsQuery.data?.products, sortBy]);

  const totalCount = sortedProducts.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedProducts = sortedProducts.slice(startIdx, startIdx + rowsPerPage);

  const handleExportCsv = (subset?: ProductWithVariants[]) => {
    const target = subset && subset.length > 0 ? subset : sortedProducts;
    downloadCsv(
      'shopverse-products-catalog.csv',
      [
        'Title',
        'Category',
        'Primary SKU',
        'Supplier SKU',
        'Supplier',
        'MRP (INR)',
        'Selling Price (INR)',
        'Supplier Cost (INR)',
        'Available Variants',
        'Status',
        'Updated At',
      ],
      target.map((p) => {
        const v = p.variants[0];
        const availCount = p.variants.filter((x) => x.isAvailable).length;
        return [
          p.title,
          p.categoryName,
          v?.sku || '',
          v?.supplierSku || '',
          v?.supplierName || '',
          v ? (v.mrpPaise / 100).toFixed(2) : '',
          v ? (v.sellingPricePaise / 100).toFixed(2) : '',
          v ? (v.supplierCostPaise / 100).toFixed(2) : '',
          `${availCount}/${p.variants.length}`,
          p.isArchived ? 'Archived' : p.isActive ? 'Active' : 'Inactive',
          new Date(p.updatedAt).toLocaleString('en-IN'),
        ];
      })
    );
    addToast('success', `Exported ${target.length} products to CSV.`);
  };

  const toggleSelectAll = () => {
    const next = new Set(selectedIds);
    const allChecked = pagedProducts.length > 0 && pagedProducts.every((p) => next.has(p.id));
    if (allChecked) pagedProducts.forEach((p) => next.delete(p.id));
    else pagedProducts.forEach((p) => next.add(p.id));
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
      value: formatNumberIN(summary.total),
      delta: `${categories.length} categories`,
      positive: true,
      subtext: 'active catalog items',
      icon: Package,
      iconClass: 'bg-primary text-bg-main',
    },
    {
      label: 'Active Products',
      value: formatNumberIN(summary.active),
      delta: `${summary.total > 0 ? Math.round((summary.active / summary.total) * 100) : 0}% live`,
      positive: true,
      subtext: 'visible on storefront',
      icon: CheckCircle2,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
    },
    {
      label: 'Inactive Products',
      value: formatNumberIN(summary.inactive),
      delta: `${summary.inactive} paused`,
      positive: summary.inactive === 0,
      subtext: 'hidden from buyers',
      icon: EyeOff,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
    },
    {
      label: 'Out of Stock SKUs',
      value: formatNumberIN(summary.outOfStockSkus),
      delta: summary.outOfStockSkus > 0 ? 'needs sync' : 'all in stock',
      positive: summary.outOfStockSkus === 0,
      subtext: 'supplier availability flags',
      icon: AlertTriangle,
      iconClass: 'bg-bg-card-secondary text-status-warning border border-border-subtle',
    },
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
            Products
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage your product catalog, supplier availability and pricing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-text-secondary" />
            <span>Import</span>
          </button>

          <button
            type="button"
            onClick={() => handleExportCsv()}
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
            <span>Add Product</span>
          </button>
        </div>
      </div>

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="flex h-full flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 transition-colors hover:border-primary/40"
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
            </div>
          );
        })}
      </div>

      {/* Category Pill-Bar Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setPage(1);
            }}
            className={`rounded-full px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
              categoryFilter === 'all'
                ? 'bg-primary text-bg-main font-semibold'
                : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
            }`}
          >
            <span className="tabular-nums">All Products ({formatNumberIN(summary.total)})</span>
          </button>

          {categories.map((cat) => {
            const count = summary.categoryCounts[cat.id] ?? 0;
            const isActive = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  setCategoryFilter(cat.id);
                  setPage(1);
                }}
                className={`rounded-full px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-primary text-bg-main font-semibold'
                    : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                }`}
              >
                <span className="tabular-nums">
                  {cat.name} ({formatNumberIN(count)})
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
              <option value="archived">Status: Archived</option>
            </select>

            <select
              aria-label="Filter by availability"
              value={availabilityFilter}
              onChange={(e) => {
                setAvailabilityFilter(e.target.value as typeof availabilityFilter);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
            >
              <option value="all">Availability: All</option>
              <option value="available">Availability: Available</option>
              <option value="out_of_stock">Availability: Out of Stock</option>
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
                <option value="price_desc">Sort: Highest Price</option>
                <option value="price_asc">Sort: Lowest Price</option>
                <option value="title">Sort: Title A–Z</option>
              </select>

              {(categoryFilter !== 'all' ||
                statusFilter !== 'all' ||
                availabilityFilter !== 'all' ||
                search) && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setStatusFilter('all');
                    setAvailabilityFilter('all');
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
                onClick={() =>
                  handleExportCsv(sortedProducts.filter((p) => selectedIds.has(p.id)))
                }
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-3 text-xs font-semibold text-primary hover:bg-primary/25"
              >
                <Download className="h-3.5 w-3.5" />
                Export Selected ({selectedIds.size})
              </button>
            )}
          </div>
        )}
      </div>

      {/* Full-Width Products Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-10 pl-4 pr-2 py-3.5 align-middle">
                  <input
                    type="checkbox"
                    aria-label="Select all products on page"
                    checked={
                      pagedProducts.length > 0 &&
                      pagedProducts.every((p) => selectedIds.has(p.id))
                    }
                    onChange={toggleSelectAll}
                    className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                  />
                </th>
                <th className="px-3 py-3.5 align-middle">Product</th>
                <th className="px-3 py-3.5 align-middle">SKU</th>
                <th className="px-3 py-3.5 align-middle">Category</th>
                <th className="px-3 py-3.5 text-right align-middle">Price</th>
                <th className="px-3 py-3.5 align-middle">Availability</th>
                <th className="px-3 py-3.5 align-middle">Status</th>
                <th className="px-3 py-3.5 align-middle">Updated</th>
                <th className="pl-2 pr-4 py-3.5 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {productsQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-12 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedProducts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-sm text-text-muted">
                    No products match your current filters.
                  </td>
                </tr>
              ) : (
                pagedProducts.map((product) => {
                  const lead = product.variants[0];
                  const availCount = product.variants.filter((v) => v.isAvailable).length;
                  const totalVarCount = product.variants.length;
                  const allOut = totalVarCount > 0 && availCount === 0;
                  const partialOut = availCount > 0 && availCount < totalVarCount;
                  const discount = lead
                    ? calculateDiscountPct(lead.mrpPaise, lead.sellingPricePaise)
                    : 0;
                  const updated = new Date(product.updatedAt);

                  return (
                    <tr
                      key={product.id}
                      className="transition-colors hover:bg-bg-card-secondary/45"
                    >
                      <td className="w-10 pl-4 pr-2 py-3.5 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select ${product.title}`}
                          checked={selectedIds.has(product.id)}
                          onChange={() => toggleRow(product.id)}
                          className="h-4 w-4 rounded border-border-subtle accent-primary align-middle"
                        />
                      </td>

                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-3">
                          <ProductImage
                            src={product.images[0]}
                            alt={product.title}
                            className="h-11 w-11 shrink-0 rounded-xl"
                          />
                          <div className="min-w-0 max-w-[240px]">
                            <div
                              title={product.title}
                              className="line-clamp-2 text-xs font-semibold text-text-primary"
                            >
                              {product.title}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-text-muted">
                              {product.description}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <div className="font-mono text-xs text-text-primary">
                          {lead?.sku || '—'}
                        </div>
                        {totalVarCount > 1 && (
                          <div className="mt-0.5 text-[11px] text-text-muted">
                            +{totalVarCount - 1} variants
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span className="inline-flex whitespace-nowrap rounded-md border border-border-subtle bg-bg-card-secondary px-2.5 py-1 text-xs font-medium text-text-primary">
                          {product.categoryName}
                        </span>
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle whitespace-nowrap">
                        {lead ? (
                          <div>
                            <div className="text-xs font-semibold text-text-primary">
                              {formatINR(lead.sellingPricePaise)}
                            </div>
                            {discount > 0 && (
                              <div className="mt-0.5 text-[11px] text-text-muted whitespace-nowrap">
                                <span className="line-through">{formatINR(lead.mrpPaise)}</span>{' '}
                                <span className="text-primary">({discount}% off)</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span
                          className={`tabular-nums inline-flex whitespace-nowrap rounded-md border px-2.5 py-1 text-xs font-semibold ${
                            allOut
                              ? 'border-status-error/30 bg-status-error/15 text-status-error'
                              : partialOut
                                ? 'border-status-warning/30 bg-status-warning/15 text-status-warning'
                                : 'border-status-success/30 bg-status-success/15 text-status-success'
                          }`}
                        >
                          {allOut
                            ? 'Out of Stock'
                            : partialOut
                              ? `Partial (${availCount}/${totalVarCount})`
                              : `Available (${availCount}/${totalVarCount})`}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={product.isActive}
                          aria-label={`Toggle active status for ${product.title}`}
                          disabled={product.isArchived || toggleStatusMutation.isPending}
                          onClick={() =>
                            toggleStatusMutation.mutate({
                              id: product.id,
                              isActive: !product.isActive,
                            })
                          }
                          className="inline-flex items-center gap-2.5 whitespace-nowrap disabled:opacity-50"
                        >
                          <span
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                              product.isActive ? 'bg-primary' : 'bg-bg-card-secondary border border-border-subtle'
                            }`}
                          >
                            <span
                              className={`inline-block h-4.5 w-4.5 transform rounded-full bg-bg-main transition-transform ${
                                product.isActive ? 'translate-x-5.5 bg-white' : 'translate-x-1 bg-text-secondary'
                              }`}
                            />
                          </span>
                          <span className="text-xs font-medium text-text-primary">
                            {product.isArchived
                              ? 'Archived'
                              : product.isActive
                                ? 'Active'
                                : 'Inactive'}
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

                      <td className="pl-2 pr-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(product)}
                            aria-label={`Edit ${product.title}`}
                            title="Edit product"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => duplicateMutation.mutate(product.id)}
                            aria-label={`Duplicate ${product.title}`}
                            title="Duplicate product"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => archiveMutation.mutate(product.id)}
                            aria-label={
                              product.isArchived
                                ? `Restore ${product.title}`
                                : `Archive ${product.title}`
                            }
                            title={product.isArchived ? 'Restore product' : 'Archive product'}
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
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} products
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

      {/* CSV Import Modal */}
      {importModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Import Products via CSV</h2>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-xs text-text-secondary">
              Paste CSV rows using columns:{' '}
              <code className="font-mono text-primary">
                title,categorySlug,gstRatePct,sku,supplierSku,size,color,mrpRupees,sellingRupees,costRupees
              </code>
            </p>
            <textarea
              rows={5}
              value={csvImportText}
              onChange={(e) => setCsvImportText(e.target.value)}
              className="mt-3 w-full rounded-xl border border-border-subtle bg-bg-main p-3 font-mono text-xs text-text-primary outline-none focus:border-primary"
            />
            <CsvPreviewTable
              csvText={csvImportText}
              requiredColumns={['title', 'sku', 'sellingRupees']}
              validateCell={(col, val) => {
                if (
                  (col === 'mrpRupees' || col === 'sellingRupees' || col === 'costRupees' || col === 'gstRatePct') &&
                  val &&
                  (!Number.isFinite(Number(val)) || Number(val) < 0)
                ) {
                  return 'Must be a valid number';
                }
                return null;
              }}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  importCsvMutation.isPending ||
                  (() => {
                    const p = parseAndValidateCsv(csvImportText, ['title', 'sku', 'sellingRupees']);
                    return p.errorCount > 0 || p.rows.length === 0;
                  })()
                }
                onClick={() => importCsvMutation.mutate()}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {importCsvMutation.isPending ? 'Importing...' : 'Import Products'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-4">
              <h2 className="text-lg font-semibold text-text-primary">
                {editingProduct ? 'Edit Product & Variants' : 'Add Dropshipping Product'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-text-muted hover:text-text-primary"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-5 space-y-5"
              onSubmit={handleSubmit((vals) => saveProductMutation.mutate(vals))}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Product Title
                  </label>
                  <input
                    {...register('title')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-sm text-text-primary outline-none focus:border-primary"
                    placeholder="Air Stride Carbon Pro Running Sneakers"
                  />
                  {errors.title && (
                    <p className="mt-1 text-xs text-status-error">{errors.title.message}</p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Slug (auto-generated if blank)
                  </label>
                  <input
                    {...register('slug')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                    placeholder="air-stride-carbon-pro"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-text-secondary">
                      Category
                    </label>
                    <select
                      {...register('categoryId')}
                      className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                    >
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-text-secondary">
                      GST Rate (%)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      {...register('gstRatePct')}
                      className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Description
                  </label>
                  <textarea
                    rows={3}
                    {...register('description')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Primary Product Image (Signed Upload or Asset Path)
                  </label>
                  <div className="flex flex-wrap items-center gap-3">
                    <ProductImage
                      src={primaryImageValue}
                      alt="Product preview"
                      className="h-12 w-12 rounded-xl"
                    />
                    <input
                      {...register('primaryImage')}
                      className="min-w-[220px] flex-1 rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                    />
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-card-secondary px-3 py-2 text-xs font-medium text-text-primary hover:border-primary/40">
                      <Upload className="h-3.5 w-3.5" />
                      <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handleImageFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    {...register('isActive')}
                    className="h-4 w-4 rounded accent-primary"
                  />
                  <span>Active on Storefront</span>
                </label>
              </div>

              {/* Variants Section */}
              <div className="border-t border-border-subtle pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-text-primary">
                    Product Variants &amp; Supplier Mapping
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      append({
                        sku: `SV-${Date.now().toString().slice(-5)}`,
                        supplierSku: `SUP-${Date.now().toString().slice(-5)}`,
                        supplierId: suppliers[0]?.id || '',
                        size: 'Standard',
                        color: 'Black',
                        mrpRupees: 2999,
                        sellingRupees: 1999,
                        costRupees: 1150,
                        isAvailable: true,
                        imageUrl: primaryImageValue,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Variant
                  </button>
                </div>

                <div className="mt-3 space-y-3">
                  {fields.map((field, index) => (
                    <div
                      key={field.id}
                      className="rounded-xl border border-border-subtle bg-bg-main p-3.5"
                    >
                      <div className="flex items-center justify-between pb-2">
                        <span className="text-xs font-semibold text-text-secondary">
                          Variant #{index + 1}
                        </span>
                        {fields.length > 1 && (
                          <button
                            type="button"
                            onClick={() => remove(index)}
                            className="text-xs text-status-error hover:underline"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div>
                          <label className="mb-1 block text-[11px] text-text-muted">SKU</label>
                          <input
                            {...register(`variants.${index}.sku`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 font-mono text-xs text-text-primary outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-muted">
                            Supplier SKU
                          </label>
                          <input
                            {...register(`variants.${index}.supplierSku`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 font-mono text-xs text-text-primary outline-none"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="mb-1 block text-[11px] text-text-muted">Supplier</label>
                          <select
                            {...register(`variants.${index}.supplierId`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
                          >
                            {suppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] text-text-muted">Size</label>
                          <input
                            {...register(`variants.${index}.size`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-muted">Color</label>
                          <input
                            {...register(`variants.${index}.color`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-muted">MRP (₹)</label>
                          <input
                            type="number"
                            step="0.01"
                            {...register(`variants.${index}.mrpRupees`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-muted">
                            Selling Price (₹)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            {...register(`variants.${index}.sellingRupees`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-muted">
                            Supplier Cost (₹)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            {...register(`variants.${index}.costRupees`)}
                            className="w-full rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1.5 text-xs text-text-primary outline-none"
                          />
                        </div>
                        <div className="col-span-2 flex items-end pb-1.5">
                          <label className="flex items-center gap-2 text-xs text-text-secondary">
                            <input
                              type="checkbox"
                              {...register(`variants.${index}.isAvailable`)}
                              className="h-4 w-4 rounded accent-primary"
                            />
                            <span>Available from Supplier</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2.5 border-t border-border-subtle pt-4">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs font-medium text-text-secondary hover:text-text-primary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveProductMutation.isPending}
                  className="rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {saveProductMutation.isPending
                    ? 'Saving...'
                    : editingProduct
                      ? 'Save Changes'
                      : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
