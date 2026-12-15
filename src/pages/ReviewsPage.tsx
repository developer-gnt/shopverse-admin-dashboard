import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Filter,
  Pencil,
  Search,
  Settings,
  Star,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatNumberIN, getInitials } from '../shared/format';
import type {
  ReviewRecord,
  ReviewSettingsRecord,
  ReviewStatus,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface ReviewsResponse {
  reviews: ReviewRecord[];
  summary: {
    total: number;
    published: number;
    pending: number;
    rejected: number;
    reported: number;
    verified: number;
    verifiedPct: number;
    avgRating: number;
    ratingBreakdown: { stars: number; count: number }[];
  };
  products: { id: string; title: string }[];
  reviewSettings: ReviewSettingsRecord;
}

const STATUS_BADGE: Record<ReviewStatus, { label: string; classes: string }> = {
  published: {
    label: 'Published',
    classes: 'bg-primary text-bg-main font-semibold',
  },
  pending: {
    label: 'Pending',
    classes: 'bg-status-warning/25 text-status-warning border border-status-warning/40 font-semibold',
  },
  rejected: {
    label: 'Rejected',
    classes: 'bg-status-error/25 text-status-error border border-status-error/40 font-semibold',
  },
  reported: {
    label: 'Reported',
    classes: 'bg-purple-500/20 text-purple-300 border border-purple-500/40 font-semibold',
  },
};

function StarRow({ rating, size = 'sm' }: { rating: number; size?: 'sm' | 'md' }) {
  const cls = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  const rounded = Math.round(rating);
  return (
    <div className="inline-flex items-center gap-0.5" aria-label={`${rating} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${cls} ${
            star <= rounded
              ? 'fill-amber-400 text-amber-400'
              : 'fill-bg-card-secondary text-text-muted/50'
          }`}
        />
      ))}
    </div>
  );
}

export function ReviewsPage() {
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [statusTab, setStatusTab] = useState<'all' | ReviewStatus>('all');
  const [ratingFilter, setRatingFilter] = useState<string>('all');
  const [productFilter, setProductFilter] = useState<string>('all');
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [withMedia, setWithMedia] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'rating_desc' | 'rating_asc'>('recent');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [inspectReview, setInspectReview] = useState<ReviewRecord | null>(null);
  const [editingReview, setEditingReview] = useState<ReviewRecord | null>(null);
  const [editRating, setEditRating] = useState(5);
  const [editComment, setEditComment] = useState('');
  const [editStatus, setEditStatus] = useState<ReviewStatus>('published');
  const [editVerified, setEditVerified] = useState(true);

  const [settingsDraft, setSettingsDraft] = useState<ReviewSettingsRecord>({
    autoPublishVerified: true,
    minAutoPublishRating: 4,
    allowMediaUploads: true,
  });

  const reviewsQuery = useQuery({
    queryKey: [
      'admin-reviews',
      statusTab,
      ratingFilter,
      productFilter,
      verifiedOnly,
      withMedia,
      search,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        status: statusTab,
        rating: ratingFilter,
        productId: productFilter,
        verifiedOnly: String(verifiedOnly),
        withMedia: String(withMedia),
        search,
      });
      return apiFetch<ReviewsResponse>(`/api/admin/reviews?${params.toString()}`);
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ReviewStatus }) =>
      apiFetch(`/api/admin/reviews/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (_res, vars) => {
      addToast('success', `Review marked as ${vars.status}.`);
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const editMutation = useMutation({
    mutationFn: () => {
      if (!editingReview) throw new Error('No review selected');
      return apiFetch(`/api/admin/reviews/${editingReview.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          rating: editRating,
          comment: editComment,
          status: editStatus,
          verifiedPurchase: editVerified,
        }),
      });
    },
    onSuccess: () => {
      addToast('success', 'Review updated.');
      setEditingReview(null);
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/admin/reviews/${id}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      addToast('success', 'Review deleted.');
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const saveSettingsMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/reviews/settings', {
        method: 'PATCH',
        body: JSON.stringify(settingsDraft),
      }),
    onSuccess: () => {
      addToast('success', 'Review moderation settings saved.');
      setSettingsOpen(false);
      queryClient.invalidateQueries({ queryKey: ['admin-reviews'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const summary = reviewsQuery.data?.summary ?? {
    total: 0,
    published: 0,
    pending: 0,
    rejected: 0,
    reported: 0,
    verified: 0,
    verifiedPct: 0,
    avgRating: 0,
    ratingBreakdown: [],
  };
  const products = reviewsQuery.data?.products ?? [];

  const sortedReviews = useMemo(() => {
    const list = [...(reviewsQuery.data?.reviews ?? [])];
    if (sortBy === 'rating_desc') {
      list.sort((a, b) => b.rating - a.rating);
    } else if (sortBy === 'rating_asc') {
      list.sort((a, b) => a.rating - b.rating);
    } else {
      list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }
    return list;
  }, [reviewsQuery.data?.reviews, sortBy]);

  const totalCount = sortedReviews.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / rowsPerPage));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * rowsPerPage;
  const pagedReviews = sortedReviews.slice(startIdx, startIdx + rowsPerPage);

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
    pagedReviews.length > 0 && pagedReviews.every((r) => selectedIds.has(r.id));

  const toggleAllOnPage = () => {
    const next = new Set(selectedIds);
    if (allOnPageSelected) {
      pagedReviews.forEach((r) => next.delete(r.id));
    } else {
      pagedReviews.forEach((r) => next.add(r.id));
    }
    setSelectedIds(next);
  };

  const toggleOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const openEditModal = (rev: ReviewRecord) => {
    setEditingReview(rev);
    setEditRating(rev.rating);
    setEditComment(rev.comment);
    setEditStatus(rev.status);
    setEditVerified(rev.verifiedPurchase);
  };

  const openSettingsModal = () => {
    if (reviewsQuery.data?.reviewSettings) {
      setSettingsDraft(reviewsQuery.data.reviewSettings);
    }
    setSettingsOpen(true);
  };

  const handleExport = () => {
    downloadCsv(
      `shopverse-reviews-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Review ID', 'Customer', 'Email', 'Verified', 'Product', 'SKU', 'Rating', 'Comment', 'Status', 'Date'],
      sortedReviews.map((r) => [
        r.id,
        r.customerName,
        r.customerEmail,
        r.verifiedPurchase ? 'Yes' : 'No',
        r.productTitle,
        r.sku,
        r.rating.toFixed(1),
        r.comment,
        r.status,
        new Date(r.createdAt).toLocaleString('en-IN'),
      ])
    );
    addToast('info', 'Exported reviews CSV.');
  };

  const statusTabs: { key: 'all' | ReviewStatus; label: string; count: number }[] = [
    { key: 'all', label: 'All Reviews', count: summary.total },
    { key: 'published', label: 'Published', count: summary.published },
    { key: 'pending', label: 'Pending', count: summary.pending },
    { key: 'rejected', label: 'Rejected', count: summary.rejected },
    { key: 'reported', label: 'Reported', count: summary.reported },
  ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
            Reviews &amp; Ratings
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage customer reviews, ratings and product feedback
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <BarChart3 className="h-4 w-4 text-text-secondary" />
            Review Report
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
            onClick={openSettingsModal}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Settings className="h-4 w-4" />
            Review Settings
          </button>
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setStatusTab('all');
            setVerifiedOnly(false);
            setRatingFilter('all');
            setPage(1);
          }}
          aria-pressed={statusTab === 'all' && !verifiedOnly && ratingFilter === 'all'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            statusTab === 'all' && !verifiedOnly && ratingFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-bg-main">
              <Star className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Total Reviews</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.total)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted">all customer feedback</span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {formatNumberIN(summary.verified)} verified
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusTab('published');
            setVerifiedOnly(false);
            setRatingFilter('all');
            setPage(1);
          }}
          aria-pressed={statusTab === 'published' && !verifiedOnly && ratingFilter === 'all'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            statusTab === 'published' && !verifiedOnly && ratingFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <Users className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Average Rating</div>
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

        <button
          type="button"
          onClick={() => {
            setStatusTab('all');
            setVerifiedOnly(true);
            setRatingFilter('all');
            setPage(1);
          }}
          aria-pressed={statusTab === 'all' && verifiedOnly && ratingFilter === 'all'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            statusTab === 'all' && verifiedOnly && ratingFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <ThumbsUp className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Verified Reviews</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.verified)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="tabular-nums truncate text-[11px] text-text-muted">
              {summary.verifiedPct}% of total
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-status-success whitespace-nowrap">
              <ArrowUpRight className="h-3.5 w-3.5" />
              {summary.verifiedPct}% share
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setStatusTab('pending');
            setVerifiedOnly(false);
            setRatingFilter('all');
            setPage(1);
          }}
          aria-pressed={statusTab === 'pending' && !verifiedOnly && ratingFilter === 'all'}
          className={`flex h-full cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            statusTab === 'pending' && !verifiedOnly && ratingFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-text-primary">
              <Clock className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text-secondary">Pending Reviews</div>
              <div className="tabular-nums mt-1 truncate text-2xl font-bold text-text-primary">
                {formatNumberIN(summary.pending)}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-[11px] text-text-muted">Needs moderation</span>
            <span
              className={`inline-flex shrink-0 items-center gap-0.5 font-semibold whitespace-nowrap ${
                summary.pending > 0 ? 'text-status-warning' : 'text-status-success'
              }`}
            >
              <ArrowDownRight className="h-3.5 w-3.5" />
              {summary.pending > 0 ? 'Queue active' : 'Clear'}
            </span>
          </div>
        </button>
      </div>

      {/* Status Pill Tabs */}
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
              placeholder="Search by review, product or customer..."
              className="h-10 w-full rounded-xl border border-border-subtle bg-bg-card pr-3 pl-10 text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-primary"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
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
              <option value="all" className="bg-bg-card">
                All
              </option>
              {[5, 4, 3, 2, 1].map((s) => (
                <option key={s} value={String(s)} className="bg-bg-card">
                  {s} Stars
                </option>
              ))}
            </select>
          </div>

          <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Status:</span>
            <select
              value={statusTab}
              onChange={(e) => {
                setStatusTab(e.target.value as 'all' | ReviewStatus);
                setPage(1);
              }}
              className="bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="all" className="bg-bg-card">
                All
              </option>
              <option value="published" className="bg-bg-card">
                Published
              </option>
              <option value="pending" className="bg-bg-card">
                Pending
              </option>
              <option value="rejected" className="bg-bg-card">
                Rejected
              </option>
              <option value="reported" className="bg-bg-card">
                Reported
              </option>
            </select>
          </div>

          <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs">
            <span className="text-text-muted">Product:</span>
            <select
              value={productFilter}
              onChange={(e) => {
                setProductFilter(e.target.value);
                setPage(1);
              }}
              className="max-w-[160px] truncate bg-transparent font-medium text-text-primary outline-none"
            >
              <option value="all" className="bg-bg-card">
                All
              </option>
              {products.map((p) => (
                <option key={p.id} value={p.id} className="bg-bg-card">
                  {p.title}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setMoreFiltersOpen((v) => !v)}
            className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
              moreFiltersOpen || verifiedOnly || withMedia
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
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-text-secondary">
                <input
                  type="checkbox"
                  checked={verifiedOnly}
                  onChange={(e) => {
                    setVerifiedOnly(e.target.checked);
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded accent-primary"
                />
                Verified buyers only
              </label>
              <label className="flex items-center gap-2 text-text-secondary">
                <input
                  type="checkbox"
                  checked={withMedia}
                  onChange={(e) => {
                    setWithMedia(e.target.checked);
                    setPage(1);
                  }}
                  className="h-4 w-4 rounded accent-primary"
                />
                Has photo attachments
              </label>
              <div className="flex items-center gap-2">
                <span className="text-text-muted">Sort:</span>
                <select
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'recent' | 'rating_desc' | 'rating_asc')
                  }
                  className="rounded-lg border border-border-subtle bg-bg-main px-2.5 py-1 text-text-primary outline-none"
                >
                  <option value="recent">Newest First</option>
                  <option value="rating_desc">Highest Rated</option>
                  <option value="rating_asc">Lowest Rated</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setStatusTab('all');
                setRatingFilter('all');
                setProductFilter('all');
                setVerifiedOnly(false);
                setWithMedia(false);
                setSearch('');
              }}
              className="text-primary hover:underline"
            >
              Reset filters
            </button>
          </div>
        )}
      </div>

      {/* Reviews Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="w-10 py-3.5 pl-4 pr-2 align-middle">
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleAllOnPage}
                    aria-label="Select all reviews on page"
                    className="h-4 w-4 rounded border-border-subtle bg-bg-main accent-primary align-middle"
                  />
                </th>
                <th className="px-3 py-3.5 align-middle">Review</th>
                <th className="px-3 py-3.5 align-middle">Product</th>
                <th className="px-3 py-3.5 align-middle">Rating</th>
                <th className="px-3 py-3.5 align-middle">Review &amp; Media</th>
                <th className="px-3 py-3.5 align-middle">Date</th>
                <th className="px-3 py-3.5 text-center align-middle">Status</th>
                <th className="py-3.5 pr-4 pl-2 text-right align-middle">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {reviewsQuery.isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={8} className="px-4 py-4">
                      <div className="h-10 animate-pulse rounded-lg bg-bg-card-secondary" />
                    </td>
                  </tr>
                ))
              ) : pagedReviews.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-xs text-text-muted">
                    No customer reviews match the current filters.
                  </td>
                </tr>
              ) : (
                pagedReviews.map((rev) => {
                  const badge = STATUS_BADGE[rev.status];
                  const dt = new Date(rev.createdAt);
                  return (
                    <tr
                      key={rev.id}
                      className="transition-colors hover:bg-bg-card-secondary/40"
                    >
                      <td className="w-10 py-3.5 pl-4 pr-2 align-middle">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(rev.id)}
                          onChange={() => toggleOne(rev.id)}
                          aria-label={`Select review by ${rev.customerName}`}
                          className="h-4 w-4 rounded border-border-subtle bg-bg-main accent-primary align-middle"
                        />
                      </td>
                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-card-secondary text-xs font-semibold text-text-primary">
                            {getInitials(rev.customerName)}
                          </div>
                          <div className="min-w-0 max-w-[190px]">
                            <div className="flex items-center gap-1.5">
                              <span title={rev.customerName} className="truncate text-xs font-semibold text-text-primary">
                                {rev.customerName}
                              </span>
                              {rev.verifiedPurchase && (
                                <span className="shrink-0 whitespace-nowrap rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                  Verified
                                </span>
                              )}
                            </div>
                            <div title={rev.customerEmail} className="truncate text-[11px] text-text-muted">
                              {rev.customerEmail}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-middle">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={rev.productImageUrl}
                            alt={rev.productTitle}
                            referrerPolicy="no-referrer"
                            className="h-9 w-9 shrink-0 rounded-lg border border-border-subtle bg-bg-card-secondary object-cover"
                          />
                          <div className="min-w-0 max-w-[210px]">
                            <div title={rev.productTitle} className="truncate text-xs font-medium text-text-primary">
                              {rev.productTitle}
                            </div>
                            <div className="font-mono text-[11px] text-text-muted whitespace-nowrap">
                              SKU: {rev.sku}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <div className="space-y-1">
                          <StarRow rating={rev.rating} />
                          <div className="tabular-nums text-xs font-semibold text-text-primary">
                            {rev.rating.toFixed(1)}
                          </div>
                        </div>
                      </td>
                      <td className="max-w-[300px] px-3 py-3.5 align-middle">
                        <p className="line-clamp-2 text-xs leading-relaxed text-text-secondary">
                          &ldquo;{rev.comment}&rdquo;
                        </p>
                        {rev.mediaUrls.length > 0 && (
                          <div className="mt-2 flex items-center gap-1.5">
                            {rev.mediaUrls.map((url, idx) => (
                              <img
                                key={idx}
                                src={url}
                                alt="Customer review attachment"
                                referrerPolicy="no-referrer"
                                className="h-9 w-9 shrink-0 rounded-lg border border-border-subtle object-cover"
                              />
                            ))}
                          </div>
                        )}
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
                      <td className="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-3 py-1 text-[11px] whitespace-nowrap ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3.5 pr-4 pl-2 align-middle text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setInspectReview(rev)}
                            title="View review details"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Eye className="h-4 w-4" />
                          </button>

                          {rev.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  statusMutation.mutate({ id: rev.id, status: 'published' })
                                }
                                title="Approve & Publish"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-status-success hover:bg-status-success/15"
                              >
                                <Check className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  statusMutation.mutate({ id: rev.id, status: 'rejected' })
                                }
                                title="Reject review"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-status-error hover:bg-status-error/15"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(rev)}
                                title="Edit review"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteMutation.mutate(rev.id)}
                                title="Delete review"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-status-error/15 hover:text-status-error"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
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

      {/* Bottom Pagination Bar */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card px-5 py-3.5 text-xs text-text-secondary sm:flex-row">
        <div className="tabular-nums">
          Showing {totalCount === 0 ? 0 : startIdx + 1} –{' '}
          {Math.min(startIdx + rowsPerPage, totalCount)} of {formatNumberIN(totalCount)} reviews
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

      {/* Review Settings Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Review Moderation Settings</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-main p-3">
                <div>
                  <div className="font-semibold text-text-primary">Auto-publish Verified Buyers</div>
                  <div className="mt-0.5 text-[11px] text-text-muted">
                    Skip manual queue when a verified purchase meets the minimum rating
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settingsDraft.autoPublishVerified}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, autoPublishVerified: e.target.checked })
                  }
                  className="h-4 w-4 accent-primary"
                />
              </label>

              <div>
                <label className="mb-1 block text-text-secondary">
                  Minimum Auto-Publish Rating (Stars)
                </label>
                <select
                  value={settingsDraft.minAutoPublishRating}
                  onChange={(e) =>
                    setSettingsDraft({
                      ...settingsDraft,
                      minAutoPublishRating: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} Stars &amp; Above
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-main p-3">
                <div>
                  <div className="font-semibold text-text-primary">Allow Customer Photo Media</div>
                  <div className="mt-0.5 text-[11px] text-text-muted">
                    Permit image attachments on storefront product reviews
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settingsDraft.allowMediaUploads}
                  onChange={(e) =>
                    setSettingsDraft({ ...settingsDraft, allowMediaUploads: e.target.checked })
                  }
                  className="h-4 w-4 accent-primary"
                />
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saveSettingsMutation.isPending}
                onClick={() => saveSettingsMutation.mutate()}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review Report Modal */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Rating Breakdown Report</h2>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              {summary.ratingBreakdown.map((row) => {
                const pct = summary.total > 0 ? Math.round((row.count / summary.total) * 100) : 0;
                return (
                  <div key={row.stars} className="flex items-center gap-3">
                    <span className="tabular-nums w-12 font-medium text-text-primary">
                      {row.stars} Star
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-bg-card-secondary">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="tabular-nums w-16 text-right text-text-secondary">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inspect Review Modal */}
      {inspectReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Customer Review Details</h2>
              <button
                type="button"
                onClick={() => setInspectReview(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-text-primary">
                    {inspectReview.customerName}
                  </div>
                  <div className="text-text-muted">{inspectReview.customerEmail}</div>
                </div>
                <StarRow rating={inspectReview.rating} size="md" />
              </div>

              <div className="flex items-center gap-3 rounded-xl border border-border-subtle bg-bg-main p-3">
                <img
                  src={inspectReview.productImageUrl}
                  alt={inspectReview.productTitle}
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-lg object-cover"
                />
                <div>
                  <div className="font-semibold text-text-primary">
                    {inspectReview.productTitle}
                  </div>
                  <div className="font-mono text-[11px] text-text-muted">
                    SKU: {inspectReview.sku}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-border-subtle bg-bg-main p-3.5 text-sm leading-relaxed text-text-primary">
                &ldquo;{inspectReview.comment}&rdquo;
              </div>

              {inspectReview.mediaUrls.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {inspectReview.mediaUrls.map((url, idx) => (
                    <img
                      key={idx}
                      src={url}
                      alt="Attachment"
                      referrerPolicy="no-referrer"
                      className="h-20 w-20 rounded-xl border border-border-subtle object-cover"
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-between gap-2">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    statusMutation.mutate({ id: inspectReview.id, status: 'published' });
                    setInspectReview(null);
                  }}
                  className="rounded-xl bg-primary px-3.5 py-2 text-xs font-semibold text-bg-main"
                >
                  Publish
                </button>
                <button
                  type="button"
                  onClick={() => {
                    statusMutation.mutate({ id: inspectReview.id, status: 'rejected' });
                    setInspectReview(null);
                  }}
                  className="rounded-xl border border-status-error/40 bg-status-error/15 px-3.5 py-2 text-xs font-semibold text-status-error"
                >
                  Reject
                </button>
              </div>
              <button
                type="button"
                onClick={() => setInspectReview(null)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Review Modal */}
      {editingReview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Moderate / Edit Review</h2>
              <button
                type="button"
                onClick={() => setEditingReview(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3 text-xs"
              onSubmit={(e) => {
                e.preventDefault();
                editMutation.mutate();
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-text-secondary">Rating</label>
                  <select
                    value={editRating}
                    onChange={(e) => setEditRating(Number(e.target.value))}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  >
                    {[5, 4, 3, 2, 1].map((n) => (
                      <option key={n} value={n}>
                        {n} Stars
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-text-secondary">Status</label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as ReviewStatus)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                  >
                    <option value="published">Published</option>
                    <option value="pending">Pending</option>
                    <option value="rejected">Rejected</option>
                    <option value="reported">Reported</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-text-secondary">Comment</label>
                <textarea
                  rows={3}
                  required
                  value={editComment}
                  onChange={(e) => setEditComment(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-text-primary outline-none"
                />
              </div>

              <label className="flex items-center gap-2 text-text-secondary">
                <input
                  type="checkbox"
                  checked={editVerified}
                  onChange={(e) => setEditVerified(e.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                Verified buyer badge
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingReview(null)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editMutation.isPending}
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
