import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Download,
  History,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatNumberIN } from '../shared/format';
import type { StockMovementRecord, StockMovementType } from '../shared/types';
import { useUiStore } from '../store/useUiStore';

const MOVEMENT_BADGE: Record<StockMovementType, { label: string; classes: string }> = {
  stock_added: {
    label: 'Stock Added',
    classes: 'bg-status-success/15 text-status-success border-status-success/30',
  },
  stock_deducted: {
    label: 'Stock Deducted',
    classes: 'bg-status-error/15 text-status-error border-status-error/30',
  },
  order: {
    label: 'Order',
    classes: 'bg-primary/15 text-primary border-primary/30',
  },
  return: {
    label: 'Return',
    classes: 'bg-status-warning/15 text-status-warning border-status-warning/30',
  },
  adjustment: {
    label: 'Adjustment',
    classes: 'bg-bg-card-secondary text-text-secondary border-border-subtle',
  },
};

export function StockHistoryPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { addToast } = useUiStore();

  const [search, setSearch] = useState(searchParams.get('sku') || '');
  const [movementType, setMovementType] = useState<'all' | StockMovementType>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const historyQuery = useQuery({
    queryKey: ['inventory-history', movementType, search, dateFrom, dateTo],
    queryFn: () => {
      const params = new URLSearchParams({
        movementType,
        search,
        dateFrom,
        dateTo,
      });
      return apiFetch<{ movements: StockMovementRecord[] }>(
        `/api/admin/inventory/history?${params.toString()}`
      );
    },
  });

  const movements = useMemo(() => historyQuery.data?.movements ?? [], [historyQuery.data]);
  const totalCount = movements.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const paged = movements.slice(startIdx, startIdx + rowsPerPage);

  const handleReset = () => {
    setSearch('');
    setMovementType('all');
    setDateFrom('');
    setDateTo('');
    setPage(1);
  };

  const handleExport = () => {
    downloadCsv(
      'shopverse-stock-history.csv',
      [
        'Date & Time',
        'Product Name',
        'SKU',
        'Movement Type',
        'Previous Quantity',
        'Changed Quantity',
        'Updated Quantity',
        'Reference Number',
        'Updated By',
      ],
      movements.map((m) => [
        new Date(m.createdAt).toLocaleString('en-IN'),
        m.productTitle,
        m.sku,
        MOVEMENT_BADGE[m.movementType].label,
        m.previousQuantity,
        m.changedQuantity,
        m.updatedQuantity,
        m.referenceNumber || '',
        m.updatedBy,
      ])
    );
    addToast('success', `Exported ${movements.length} stock movement record(s).`);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/admin/inventory')}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-card text-text-secondary hover:border-primary/40 hover:text-text-primary"
              aria-label="Back to inventory"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
              Stock History
            </h1>
          </div>
          <p className="mt-1 text-sm text-text-secondary">
            Immutable audit trail of all inventory additions, deductions, orders, returns, and adjustments
          </p>
        </div>

        <button
          type="button"
          onClick={handleExport}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 text-primary" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-bg-card p-4 xl:flex-row xl:items-center">
        <div className="flex h-10 flex-1 items-center rounded-xl border border-border-subtle bg-bg-main px-3.5 focus-within:border-primary/60">
          <Search className="mr-2.5 h-4 w-4 shrink-0 text-text-muted" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by product name, SKU, reference number, or actor..."
            className="w-full bg-transparent text-xs text-text-primary placeholder:text-text-muted outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter by movement type"
            value={movementType}
            onChange={(e) => {
              setMovementType(e.target.value as 'all' | StockMovementType);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none focus:border-primary"
          >
            <option value="all">Movement: All Types</option>
            <option value="stock_added">Stock Added</option>
            <option value="stock_deducted">Stock Deducted</option>
            <option value="order">Order</option>
            <option value="return">Return</option>
            <option value="adjustment">Adjustment</option>
          </select>

          <input
            type="date"
            aria-label="From date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none focus:border-primary"
          />
          <input
            type="date"
            aria-label="To date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            className="h-10 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none focus:border-primary"
          />

          {(search || movementType !== 'all' || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={handleReset}
              className="h-10 rounded-xl border border-border-subtle px-3 text-xs font-medium text-primary hover:border-primary/40"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* History Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="pl-4 pr-3 py-3.5 align-middle">Date and Time</th>
                <th className="px-3 py-3.5 align-middle">Product Name</th>
                <th className="px-3 py-3.5 align-middle">SKU</th>
                <th className="px-3 py-3.5 align-middle">Movement Type</th>
                <th className="px-3 py-3.5 text-right align-middle">Previous Qty</th>
                <th className="px-3 py-3.5 text-right align-middle">Changed Qty</th>
                <th className="px-3 py-3.5 text-right align-middle">Updated Qty</th>
                <th className="px-3 py-3.5 align-middle">Reference Number</th>
                <th className="pl-3 pr-4 py-3.5 align-middle">Updated By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {historyQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-10 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-14 text-center text-sm text-text-muted">
                    <History className="mx-auto mb-2 h-6 w-6 text-text-muted" />
                    No stock movements match your current filters.
                  </td>
                </tr>
              ) : (
                paged.map((m) => {
                  const dt = new Date(m.createdAt);
                  const badge = MOVEMENT_BADGE[m.movementType];
                  return (
                    <tr key={m.id} className="transition-colors hover:bg-bg-card-secondary/45">
                      <td className="tabular-nums pl-4 pr-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        <div className="font-medium text-text-primary">
                          {dt.toLocaleDateString('en-US', {
                            month: 'short',
                            day: '2-digit',
                            year: 'numeric',
                          })}
                        </div>
                        <div className="mt-0.5 text-[11px] text-text-muted">
                          {dt.toLocaleTimeString('en-US', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </td>

                      <td className="px-3 py-3.5 align-middle">
                        <div
                          title={m.productTitle}
                          className="max-w-[220px] truncate text-xs font-semibold text-text-primary"
                        >
                          {m.productTitle}
                        </div>
                        {m.notes && (
                          <div
                            title={m.notes}
                            className="mt-0.5 max-w-[220px] truncate text-[11px] text-text-muted"
                          >
                            {m.notes}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-3.5 align-middle font-mono text-xs text-text-primary whitespace-nowrap">
                        {m.sku}
                      </td>

                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-md border px-2.5 py-1 text-[11px] font-semibold ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs text-text-secondary whitespace-nowrap">
                        {formatNumberIN(m.previousQuantity)}
                      </td>

                      <td
                        className={`tabular-nums px-3 py-3.5 text-right align-middle text-xs font-semibold whitespace-nowrap ${
                          m.changedQuantity > 0
                            ? 'text-status-success'
                            : m.changedQuantity < 0
                              ? 'text-status-error'
                              : 'text-text-secondary'
                        }`}
                      >
                        {m.changedQuantity > 0 ? `+${m.changedQuantity}` : m.changedQuantity}
                      </td>

                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs font-bold text-text-primary whitespace-nowrap">
                        {formatNumberIN(m.updatedQuantity)}
                      </td>

                      <td className="px-3 py-3.5 align-middle font-mono text-xs text-text-secondary whitespace-nowrap">
                        {m.referenceNumber || '—'}
                      </td>

                      <td className="pl-3 pr-4 py-3.5 align-middle text-xs text-text-primary whitespace-nowrap">
                        {m.updatedBy}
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
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} movements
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
    </div>
  );
}
