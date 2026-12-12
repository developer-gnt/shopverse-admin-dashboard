import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  Boxes,
  Layers,
  Package,
  Pencil,
  Plus,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { ProductImage } from '../components/ProductImage';
import { apiFetch } from '../lib/api';
import { calculateDiscountPct, formatINR, formatNumberIN } from '../shared/format';
import type {
  CategoryRecord,
  ProductVariantRecord,
  ProductWithVariants,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface VariantRow extends ProductVariantRecord {
  productTitle: string;
  productIsActive: boolean;
  productIsArchived: boolean;
  categoryId: string;
  categoryName: string;
  siblingCount: number;
}

export function ProductVariantsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [availabilityFilter, setAvailabilityFilter] = useState<'all' | 'available' | 'out_of_stock'>('all');

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => apiFetch<{ categories: CategoryRecord[] }>('/api/admin/categories'),
  });

  const productsQuery = useQuery({
    queryKey: ['products-variants-page'],
    queryFn: () => apiFetch<{ products: ProductWithVariants[] }>('/api/admin/products?status=all'),
  });

  const toggleAvailabilityMutation = useMutation({
    mutationFn: ({ variantId, isAvailable }: { variantId: string; isAvailable: boolean }) =>
      apiFetch(`/api/admin/inventory/${variantId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable }),
      }),
    onSuccess: () => {
      addToast('success', 'Variant availability updated.');
      queryClient.invalidateQueries({ queryKey: ['products-variants-page'] });
      queryClient.invalidateQueries({ queryKey: ['products-page'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const allVariants = useMemo<VariantRow[]>(() => {
    const products = productsQuery.data?.products ?? [];
    return products.flatMap((product) =>
      product.variants.map((variant) => ({
        ...variant,
        productTitle: product.title,
        productIsActive: product.isActive,
        productIsArchived: product.isArchived,
        categoryId: product.categoryId,
        categoryName: product.categoryName,
        siblingCount: product.variants.length,
      }))
    );
  }, [productsQuery.data?.products]);

  const filteredVariants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allVariants.filter((v) => {
      if (categoryFilter !== 'all' && v.categoryId !== categoryFilter) return false;
      if (availabilityFilter === 'available' && !v.isAvailable) return false;
      if (availabilityFilter === 'out_of_stock' && v.isAvailable) return false;
      if (!q) return true;
      return (
        v.productTitle.toLowerCase().includes(q) ||
        v.sku.toLowerCase().includes(q) ||
        v.supplierSku.toLowerCase().includes(q) ||
        v.size.toLowerCase().includes(q) ||
        v.color.toLowerCase().includes(q) ||
        v.supplierName.toLowerCase().includes(q)
      );
    });
  }, [allVariants, search, categoryFilter, availabilityFilter]);

  const totalVariants = allVariants.length;
  const availableVariants = allVariants.filter((v) => v.isAvailable).length;
  const outOfStockVariants = totalVariants - availableVariants;
  const multiVariantProducts = useMemo(() => {
    const products = productsQuery.data?.products ?? [];
    return products.filter((p) => p.variants.length > 1).length;
  }, [productsQuery.data?.products]);

  const categories = categoriesQuery.data?.categories ?? [];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Product Variants
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage size, color, SKU, and pricing variants across all products
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/admin/products?new=1')}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Add Product &amp; Variants</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setAvailabilityFilter('all');
            setCategoryFilter('all');
          }}
          aria-pressed={availabilityFilter === 'all' && categoryFilter === 'all'}
          className={`flex cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            availabilityFilter === 'all' && categoryFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-bg-main">
              <Layers className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Total Variants</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(totalVariants)}
              </div>
            </div>
          </div>
          <div className="mt-4 text-[11px] text-text-muted">
            Across {formatNumberIN(productsQuery.data?.products.length ?? 0)} products
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setAvailabilityFilter('available');
            setCategoryFilter('all');
          }}
          aria-pressed={availabilityFilter === 'available' && categoryFilter === 'all'}
          className={`flex cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            availabilityFilter === 'available' && categoryFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-status-success">
              <Boxes className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Available</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(availableVariants)}
              </div>
            </div>
          </div>
          <div className="mt-4 text-[11px] text-text-muted">Ready for storefront orders</div>
        </button>

        <button
          type="button"
          onClick={() => navigate('/admin/products')}
          className="flex cursor-pointer flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 text-left transition-colors hover:border-primary/40"
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <Package className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Multi-Variant Products</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(multiVariantProducts)}
              </div>
            </div>
          </div>
          <div className="mt-4 text-[11px] text-text-muted">Products with 2+ size/color options</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setAvailabilityFilter('out_of_stock');
            setCategoryFilter('all');
          }}
          aria-pressed={availabilityFilter === 'out_of_stock' && categoryFilter === 'all'}
          className={`flex cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            availabilityFilter === 'out_of_stock' && categoryFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-status-error">
              <Ban className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Out of Stock</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(outOfStockVariants)}
              </div>
            </div>
          </div>
          <div className="mt-4 text-[11px] text-text-muted">Unavailable at supplier</div>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <div className="flex h-10 flex-1 items-center rounded-xl border border-border-subtle bg-bg-card px-3.5 focus-within:border-primary/60">
          <Search className="mr-2.5 h-4 w-4 shrink-0 text-text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product, SKU, size, color, or supplier..."
            className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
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
            aria-label="Filter by availability"
            value={availabilityFilter}
            onChange={(e) => setAvailabilityFilter(e.target.value as typeof availabilityFilter)}
            className="h-10 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs text-text-primary outline-none focus:border-primary"
          >
            <option value="all">Availability: All</option>
            <option value="available">Availability: Available</option>
            <option value="out_of_stock">Availability: Out of Stock</option>
          </select>
        </div>
      </div>

      {/* Variants Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="pl-4 pr-3 py-3.5 align-middle">Product</th>
                <th className="px-3 py-3.5 align-middle">Variant (Size / Color)</th>
                <th className="px-3 py-3.5 align-middle">SKU</th>
                <th className="px-3 py-3.5 align-middle">Category</th>
                <th className="px-3 py-3.5 align-middle">Supplier</th>
                <th className="px-3 py-3.5 text-right align-middle">Price</th>
                <th className="px-3 py-3.5 text-center align-middle">Availability</th>
                <th className="pl-2 pr-4 py-3.5 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {productsQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="px-4 py-4">
                      <div className="h-12 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : filteredVariants.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-14 text-center text-sm text-text-muted">
                    <div>No product variants match your current filters.</div>
                    <div className="mt-3 flex items-center justify-center gap-2">
                      {(search || categoryFilter !== 'all' || availabilityFilter !== 'all') && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearch('');
                            setCategoryFilter('all');
                            setAvailabilityFilter('all');
                          }}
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
                        Add Product &amp; Variants
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredVariants.map((variant) => {
                  const discount = calculateDiscountPct(
                    variant.mrpPaise,
                    variant.sellingPricePaise
                  );

                  return (
                    <tr
                      key={variant.id}
                      className="transition-colors hover:bg-bg-card-secondary/45"
                    >
                      <td className="pl-4 pr-3 py-3.5 align-middle">
                        <div className="flex items-center gap-3">
                          <ProductImage
                            src={variant.imageUrl}
                            alt={variant.productTitle}
                            className="h-10 w-10 shrink-0 rounded-xl"
                          />
                          <div className="min-w-0 max-w-[220px]">
                            <div
                              title={variant.productTitle}
                              className="truncate text-xs font-semibold text-text-primary"
                            >
                              {variant.productTitle}
                            </div>
                            <div className="mt-0.5 text-[11px] text-text-muted whitespace-nowrap">
                              {variant.siblingCount}{' '}
                              {variant.siblingCount === 1 ? 'variant' : 'variants'}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <div className="text-xs font-medium text-text-primary">
                          {variant.size}
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-muted">{variant.color}</div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <div className="font-mono text-xs text-text-primary">{variant.sku}</div>
                        <div className="mt-0.5 font-mono text-[11px] text-text-muted">
                          {variant.supplierSku}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span className="inline-flex whitespace-nowrap rounded-md border border-border-subtle bg-bg-card-secondary px-2.5 py-1 text-xs font-medium text-text-primary">
                          {variant.categoryName}
                        </span>
                      </td>

                      <td className="px-3 py-3.5 align-middle text-xs text-text-secondary whitespace-nowrap">
                        <span title={variant.supplierName} className="block max-w-[165px] truncate">
                          {variant.supplierName}
                        </span>
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="text-xs font-semibold text-text-primary">
                          {formatINR(variant.sellingPricePaise)}
                        </div>
                        {discount > 0 && (
                          <div className="mt-0.5 text-[11px] text-text-muted whitespace-nowrap">
                            <span className="line-through">{formatINR(variant.mrpPaise)}</span>{' '}
                            <span className="text-primary">({discount}% off)</span>
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                        <button
                          type="button"
                          disabled={toggleAvailabilityMutation.isPending}
                          onClick={() =>
                            toggleAvailabilityMutation.mutate({
                              variantId: variant.id,
                              isAvailable: !variant.isAvailable,
                            })
                          }
                          title="Click to toggle availability"
                          className={`inline-flex whitespace-nowrap rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
                            variant.isAvailable
                              ? 'bg-status-success text-bg-main hover:opacity-90'
                              : 'bg-status-error/90 text-white hover:opacity-90'
                          }`}
                        >
                          {variant.isAvailable ? 'Available' : 'Out of Stock'}
                        </button>
                      </td>

                      <td className="pl-2 pr-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/admin/products?q=${encodeURIComponent(variant.sku)}`)
                          }
                          title="Edit in Products"
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-subtle px-2.5 text-xs font-medium text-text-secondary transition-colors hover:border-primary/40 hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
