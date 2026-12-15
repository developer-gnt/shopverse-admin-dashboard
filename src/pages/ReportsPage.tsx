import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Clock,
  Download,
  Eye,
  FileText,
  Info,
  MoreVertical,
  Package,
  Plus,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import type { GranularityOption } from '../components/charts/RevenueGrowthChart';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatINR, formatNumberIN } from '../shared/format';
import type {
  GeneratedReportRecord,
  ReportTypeKey,
  RevenueSeriesPoint,
} from '../shared/types';
import { DATE_RANGE_LABELS, useUiStore, type DateRangeOption } from '../store/useUiStore';

interface CategorySalesItem {
  categoryId: string;
  name: string;
  revenuePaise: number;
  sharePct: number;
}

interface ReportsResponse {
  range: string;
  summary: {
    totalPaidOrders: number;
    totalCustomers: number;
    totalRevenuePaise: number;
    avgOrderValuePaise: number;
    totalSupplierCostPaise: number;
    grossProductMarginPaise: number;
    grossMarginPct: number;
  };
  paymentDistribution: Record<'paid' | 'pending' | 'failed' | 'refunded', number>;
  fulfillmentDistribution: Record<
    'unfulfilled' | 'sent_to_supplier' | 'shipped' | 'delivered' | 'rto_returned',
    number
  >;
  salesByCategory: CategorySalesItem[];
  productPerformance: {
    productId: string;
    title: string;
    sku: string;
    unitsSold: number;
    revenuePaise: number;
    supplierCostPaise: number;
    grossMarginPaise: number;
  }[];
  recentReports: GeneratedReportRecord[];
}

const DONUT_COLORS = ['#A8E66A', '#A78BFA', '#60A5FA', '#F4C96B', '#F472B6', '#789B65'];

const REPORT_TYPE_CARDS: {
  type: ReportTypeKey;
  title: string;
  desc: string;
  badgeClass: string;
  badgeLabel: string;
  icon: typeof ShoppingCart;
}[] = [
  {
    type: 'sales',
    title: 'Sales Report',
    desc: 'Revenue, orders and sales performance',
    badgeClass: 'bg-primary text-bg-main',
    badgeLabel: 'Sales',
    icon: ShoppingCart,
  },
  {
    type: 'product',
    title: 'Product Report',
    desc: 'Top products, sales and availability',
    badgeClass: 'bg-sky-300 text-bg-main',
    badgeLabel: 'Product',
    icon: Package,
  },
  {
    type: 'customer',
    title: 'Customer Report',
    desc: 'Customer growth, orders and LTV',
    badgeClass: 'bg-emerald-300 text-bg-main',
    badgeLabel: 'Customer',
    icon: Users,
  },
  {
    type: 'promotion',
    title: 'Promotion Report',
    desc: 'Coupon usage and campaign performance',
    badgeClass: 'bg-purple-300 text-bg-main',
    badgeLabel: 'Promotion',
    icon: Tag,
  },
  {
    type: 'category',
    title: 'Category Report',
    desc: 'Category-wise sales and trends',
    badgeClass: 'bg-amber-300 text-bg-main',
    badgeLabel: 'Category',
    icon: BarChart3,
  },
];

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

export function ReportsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { dateRange, addToast } = useUiStore();

  const [granularity, setGranularity] = useState<GranularityOption>('daily');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [previewReportType, setPreviewReportType] = useState<ReportTypeKey | null>(null);
  const [showAllRecent, setShowAllRecent] = useState(false);

  const [generateOpen, setGenerateOpen] = useState(false);
  const [genName, setGenName] = useState('Executive Sales & Margin Report');
  const [genType, setGenType] = useState<ReportTypeKey>('sales');
  const [genRange, setGenRange] = useState<DateRangeOption>(dateRange);

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedEmail, setSchedEmail] = useState('ops@shopverse.in');
  const [schedFrequency, setSchedFrequency] = useState('Weekly (Monday 9:00 AM)');
  const [schedType, setSchedType] = useState<ReportTypeKey>('sales');

  const reportsQuery = useQuery({
    queryKey: ['reports', dateRange],
    queryFn: () => apiFetch<ReportsResponse>(`/api/admin/reports?range=${dateRange}`),
  });

  const revenueQuery = useQuery({
    queryKey: ['dashboard-revenue', granularity],
    queryFn: () =>
      apiFetch<{ granularity: string; series: RevenueSeriesPoint[] }>(
        `/api/admin/dashboard/revenue?granularity=${granularity}`
      ),
  });

  const generateMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ report: GeneratedReportRecord }>('/api/admin/reports/generate', {
        method: 'POST',
        body: JSON.stringify({
          name: genName.trim(),
          type: genType,
          rangeKey: genRange,
          dateRangeLabel: DATE_RANGE_LABELS[genRange],
        }),
      }),
    onSuccess: (res) => {
      addToast('success', `Report "${res.report.name}" generated.`);
      setGenerateOpen(false);
      queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const scheduleMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ report: GeneratedReportRecord }>('/api/admin/reports/schedule', {
        method: 'POST',
        body: JSON.stringify({
          type: schedType,
          frequency: schedFrequency,
          email: schedEmail.trim(),
        }),
      }),
    onSuccess: () => {
      setScheduleOpen(false);
      addToast(
        'success',
        `Scheduled ${schedType} report (${schedFrequency}) for ${schedEmail.trim()}.`
      );
      queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const data = reportsQuery.data;
  const series = revenueQuery.data?.series ?? [];
  const salesByCategory = data?.salesByCategory ?? [];
  const recentReports = data?.recentReports ?? [];
  const visibleRecent = showAllRecent ? recentReports : recentReports.slice(0, 5);

  const downloadReportCsv = (type: ReportTypeKey, label = DATE_RANGE_LABELS[dateRange]) => {
    if (!data) return;
    if (type === 'category') {
      downloadCsv(
        `shopverse-category-report-${dateRange}.csv`,
        ['Category', 'Paid Revenue (INR)', 'Share (%)'],
        data.salesByCategory.map((c) => [c.name, (c.revenuePaise / 100).toFixed(2), `${c.sharePct}%`])
      );
    } else {
      downloadCsv(
        `shopverse-${type}-report-${dateRange}.csv`,
        [
          'Product Title',
          'SKU',
          'Units Sold (Paid)',
          'Paid Revenue (INR)',
          'Historical Supplier Cost (INR)',
          'Gross Product Margin (INR)',
          'Period',
        ],
        data.productPerformance.map((p) => [
          p.title,
          p.sku,
          p.unitsSold,
          (p.revenuePaise / 100).toFixed(2),
          (p.supplierCostPaise / 100).toFixed(2),
          (p.grossMarginPaise / 100).toFixed(2),
          label,
        ])
      );
    }
    addToast('success', `Exported ${type} report CSV.`);
  };

  // Sales Trend SVG coordinates
  const W = 680;
  const H = 230;
  const padL = 56;
  const padR = 16;
  const padT = 16;
  const padB = 30;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const maxRevPaise = Math.max(100_000, ...series.map((s) => s.revenuePaise));
  const maxOrders = Math.max(1, ...series.map((s) => s.paidOrdersCount));

  const salesPoints = useMemo(
    () =>
      series.map((pt, i) => ({
        x: padL + (series.length <= 1 ? innerW / 2 : (i / (series.length - 1)) * innerW),
        y: padT + innerH - (pt.revenuePaise / maxRevPaise) * innerH,
      })),
    [series, innerW, innerH, maxRevPaise]
  );

  const ordersPoints = useMemo(
    () =>
      series.map((pt, i) => ({
        x: padL + (series.length <= 1 ? innerW / 2 : (i / (series.length - 1)) * innerW),
        y: padT + innerH - (pt.paidOrdersCount / maxOrders) * (innerH * 0.65),
      })),
    [series, innerW, innerH, maxOrders]
  );

  const salesPath = buildSmoothPath(salesPoints);
  const ordersPath = buildSmoothPath(ordersPoints);
  const salesArea =
    salesPoints.length > 0
      ? `${salesPath} L ${salesPoints[salesPoints.length - 1].x.toFixed(1)} ${(padT + innerH).toFixed(1)} L ${salesPoints[0].x.toFixed(1)} ${(padT + innerH).toFixed(1)} Z`
      : '';

  const activeIdx =
    hoverIdx !== null && series[hoverIdx]
      ? hoverIdx
      : series.length > 0
        ? series.reduce((best, cur, idx, arr) =>
            cur.revenuePaise >= arr[best].revenuePaise ? idx : best
          , 0)
        : null;

  // Donut Chart geometry
  const radius = 64;
  const circumference = 2 * Math.PI * radius;
  const donutSegments = useMemo(() => {
    let cumulative = 0;
    return salesByCategory.slice(0, 6).map((cat, idx) => {
      const length = (cat.sharePct / 100) * circumference;
      const offset = -cumulative;
      cumulative += length;
      return {
        ...cat,
        color: DONUT_COLORS[idx % DONUT_COLORS.length],
        dashArray: `${length} ${circumference}`,
        dashOffset: offset,
      };
    });
  }, [salesByCategory, circumference]);

  const kpiCards = [
    {
      label: 'Total Sales',
      value: data ? formatINR(data.summary.totalRevenuePaise) : '—',
      delta: `${data ? data.summary.grossMarginPct : 0}% margin`,
      subtext: 'verified paid orders',
      icon: ShoppingCart,
      iconClass: 'bg-primary text-bg-main',
      onClick: () => setPreviewReportType('sales'),
    },
    {
      label: 'Total Orders',
      value: data ? formatNumberIN(data.summary.totalPaidOrders) : '—',
      delta: 'paid orders',
      subtext: DATE_RANGE_LABELS[dateRange],
      icon: ShoppingBag,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      onClick: () => navigate('/admin/orders'),
    },
    {
      label: 'Total Customers',
      value: data ? formatNumberIN(data.summary.totalCustomers) : '—',
      delta: 'registered',
      subtext: 'storefront accounts',
      icon: Users,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      onClick: () => navigate('/admin/customers'),
    },
    {
      label: 'Avg. Order Value',
      value: data ? formatINR(data.summary.avgOrderValuePaise) : '—',
      delta: data ? formatINR(data.summary.grossProductMarginPaise) : '—',
      subtext: 'gross product margin',
      icon: BarChart3,
      iconClass: 'bg-bg-card-secondary text-text-primary border border-border-subtle',
      onClick: () => setPreviewReportType('product'),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Reports
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Get detailed insights into your sales, orders, customers and performance
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setScheduleOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Clock className="h-3.5 w-3.5 text-text-secondary" />
            <span>Schedule Report</span>
          </button>

          <button
            type="button"
            onClick={() => downloadReportCsv('sales')}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-text-secondary" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={() => setGenerateOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Generate Report</span>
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
              className="flex h-full cursor-pointer flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 text-left transition-colors hover:border-primary/40"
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

      {/* 2-Column Charts Row */}
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
        {/* Left: Sales Trend */}
        <section className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-text-primary">Sales Trend</h2>

            <div className="flex items-center gap-4">
              <div className="flex items-center gap-3 text-xs text-text-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  Sales
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-primary-muted" />
                  Orders
                </span>
              </div>

              <select
                aria-label="Sales trend granularity"
                value={granularity}
                onChange={(e) => setGranularity(e.target.value as GranularityOption)}
                className="h-8 rounded-lg border border-border-subtle bg-bg-card-secondary px-2.5 text-xs text-text-primary outline-none"
              >
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
          </div>

          <div className="relative mt-4">
            <svg viewBox={`0 0 ${W} ${H}`} className="w-full overflow-visible">
              <defs>
                <linearGradient id="salesTrendGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#A8E66A" stopOpacity="0.26" />
                  <stop offset="100%" stopColor="#A8E66A" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = padT + innerH * (1 - t);
                const val = Math.round((maxRevPaise * t) / 100);
                return (
                  <g key={t}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={W - padR}
                      y2={y}
                      stroke="#293B32"
                      strokeDasharray="3 4"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-text-muted text-[10px]"
                    >
                      ₹{val >= 1000 ? `${Math.round(val / 1000)}K` : val}
                    </text>
                  </g>
                );
              })}

              {salesArea && <path d={salesArea} fill="url(#salesTrendGrad)" />}
              {ordersPath && (
                <path
                  d={ordersPath}
                  fill="none"
                  stroke="#789B65"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              )}
              {salesPath && (
                <path
                  d={salesPath}
                  fill="none"
                  stroke="#A8E66A"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
              )}

              {activeIdx !== null && salesPoints[activeIdx] && (
                <g>
                  <line
                    x1={salesPoints[activeIdx].x}
                    y1={padT}
                    x2={salesPoints[activeIdx].x}
                    y2={padT + innerH}
                    stroke="#A8E66A"
                    strokeDasharray="3 3"
                    strokeOpacity="0.55"
                  />
                  <circle
                    cx={salesPoints[activeIdx].x}
                    cy={salesPoints[activeIdx].y}
                    r="5"
                    fill="#A8E66A"
                    stroke="#07120F"
                    strokeWidth="2"
                  />
                </g>
              )}

              {series.map((pt, i) => {
                const x = salesPoints[i]?.x ?? padL;
                const showLabel = series.length <= 8 || i % 2 === 0 || i === series.length - 1;
                return (
                  <g key={pt.dateKey}>
                    {showLabel && (
                      <text
                        x={x}
                        y={H - 6}
                        textAnchor="middle"
                        className="fill-text-muted text-[10px]"
                      >
                        {pt.label}
                      </text>
                    )}
                    <rect
                      x={x - innerW / Math.max(1, series.length * 2)}
                      y={padT}
                      width={innerW / Math.max(1, series.length)}
                      height={innerH}
                      fill="transparent"
                      onMouseEnter={() => setHoverIdx(i)}
                      onMouseLeave={() => setHoverIdx(null)}
                    />
                  </g>
                );
              })}
            </svg>

            {activeIdx !== null && series[activeIdx] && (
              <div className="pointer-events-none absolute top-2 left-16 rounded-xl border border-border-subtle bg-bg-card-secondary/95 px-3 py-2 text-xs shadow-lg">
                <div className="font-medium text-text-secondary">{series[activeIdx].label}</div>
                <div className="mt-1 flex items-center gap-1.5 text-text-primary">
                  <span className="h-2 w-2 rounded-full bg-primary" />
                  <span className="tabular-nums font-semibold">
                    Sales: {formatINR(series[activeIdx].revenuePaise)}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-text-secondary">
                  <span className="h-2 w-2 rounded-full bg-primary-muted" />
                  <span className="tabular-nums">
                    Orders: {series[activeIdx].paidOrdersCount}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Right: Sales by Category Donut */}
        <section className="flex h-full min-w-0 flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 lg:col-span-5">
          <h2 className="text-base font-semibold text-text-primary">Sales by Category</h2>

          {salesByCategory.length === 0 ? (
            <div className="flex flex-1 items-center justify-center py-12 text-xs text-text-muted">
              No paid category sales recorded in this period.
            </div>
          ) : (
            <div className="mt-4 flex flex-col items-center justify-between gap-6 sm:flex-row">
              <div className="relative flex h-44 w-44 shrink-0 items-center justify-center">
                <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90">
                  <circle
                    cx="80"
                    cy="80"
                    r={radius}
                    fill="none"
                    stroke="#192A22"
                    strokeWidth="22"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.categoryId}
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="22"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="tabular-nums text-sm font-bold text-text-primary">
                    {data ? formatINR(data.summary.totalRevenuePaise) : '—'}
                  </span>
                  <span className="text-[11px] text-text-muted">Total Sales</span>
                </div>
              </div>

              <div className="w-full flex-1 space-y-2.5">
                {donutSegments.map((seg) => (
                  <div
                    key={seg.categoryId}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="truncate text-text-secondary">{seg.name}</span>
                    </div>
                    <span className="tabular-nums font-semibold text-text-primary">
                      {seg.sharePct}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-border-subtle bg-bg-card-secondary/50 px-3 py-2 text-[11px] text-text-muted">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
            <span>
              Gross product margin reflects paid order revenue minus historical supplier product cost.
            </span>
          </div>
        </section>
      </div>

      {/* Report Types 5-Card Strip */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-text-primary">Report Types</h2>
          <button
            type="button"
            onClick={() => setShowAllRecent((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <span>{showAllRecent ? 'Show Fewer Reports' : 'View All Reports'}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {REPORT_TYPE_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.type}
                onClick={() => setPreviewReportType(card.type)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setPreviewReportType(card.type);
                }}
                className="group flex h-full cursor-pointer flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-4 transition-colors hover:border-primary/50"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-bg-card-secondary text-primary">
                  <Icon className="h-4.5 w-4.5" />
                </div>
                <div className="mt-3 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-text-primary">{card.title}</div>
                    <p className="mt-1 text-[11px] leading-snug text-text-muted">{card.desc}</p>
                  </div>
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-text-primary text-bg-main transition-colors group-hover:bg-primary">
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Recent Reports Table */}
      <section className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="border-b border-border-subtle px-5 py-4">
          <h2 className="text-base font-semibold text-text-primary">Recent Reports</h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                <th className="px-5 py-3.5">Report Name</th>
                <th className="px-5 py-3.5">Type</th>
                <th className="px-5 py-3.5">Date Range</th>
                <th className="px-5 py-3.5">Generated On</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70">
              {visibleRecent.map((rep) => {
                const meta =
                  REPORT_TYPE_CARDS.find((c) => c.type === rep.type) ?? REPORT_TYPE_CARDS[0];
                const genDate = new Date(rep.generatedAt);
                return (
                  <tr key={rep.id} className="hover:bg-bg-card-secondary/45">
                    <td className="px-5 py-3.5 align-middle">
                      <div className="flex items-center gap-2.5 text-xs font-semibold text-text-primary">
                        <FileText className="h-4 w-4 shrink-0 text-text-muted" />
                        <span title={rep.name} className="max-w-[240px] truncate">{rep.name}</span>
                      </div>
                    </td>

                    <td className="px-5 py-3.5 align-middle whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-3 py-0.5 text-[11px] font-semibold whitespace-nowrap ${meta.badgeClass}`}
                      >
                        {meta.badgeLabel}
                      </span>
                    </td>

                    <td className="px-5 py-3.5 align-middle text-xs text-text-secondary whitespace-nowrap">
                      {rep.dateRangeLabel}
                    </td>

                    <td className="tabular-nums px-5 py-3.5 align-middle text-xs text-text-secondary whitespace-nowrap">
                      {genDate.toLocaleDateString('en-US', {
                        month: 'short',
                        day: '2-digit',
                        year: 'numeric',
                      })}
                      ,{' '}
                      {genDate.toLocaleTimeString('en-US', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>

                    <td className="px-5 py-3.5 align-middle whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-3 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                          rep.status === 'Scheduled'
                            ? 'bg-primary/20 text-primary'
                            : 'bg-status-success text-bg-main'
                        }`}
                      >
                        {rep.status}
                      </span>
                    </td>

                    <td className="px-5 py-3.5 text-right align-middle whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => downloadReportCsv(rep.type, rep.dateRangeLabel)}
                          aria-label={`Download ${rep.name}`}
                          title="Download CSV"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <Download className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewReportType(rep.type)}
                          aria-label={`Preview ${rep.name}`}
                          title="Preview breakdown"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadReportCsv(rep.type, rep.dateRangeLabel)}
                          aria-label={`More actions for ${rep.name}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <MoreVertical className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Report Breakdown Preview Modal */}
      {previewReportType && data && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h2 className="text-lg font-semibold text-text-primary">
                  {REPORT_TYPE_CARDS.find((c) => c.type === previewReportType)?.title || 'Report Breakdown'}
                </h2>
                <p className="text-xs text-text-muted">
                  Historical snapshot margin &amp; paid-order metrics ({DATE_RANGE_LABELS[dateRange]})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReportType(null)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-border-subtle bg-bg-main p-3.5">
                <div className="text-[11px] text-text-muted">Paid Revenue</div>
                <div className="tabular-nums mt-1 text-base font-bold text-text-primary">
                  {formatINR(data.summary.totalRevenuePaise)}
                </div>
              </div>
              <div className="rounded-xl border border-border-subtle bg-bg-main p-3.5">
                <div className="text-[11px] text-text-muted">Supplier Cost</div>
                <div className="tabular-nums mt-1 text-base font-bold text-text-primary">
                  {formatINR(data.summary.totalSupplierCostPaise)}
                </div>
              </div>
              <div className="rounded-xl border border-border-subtle bg-bg-main p-3.5">
                <div className="text-[11px] text-text-muted">Gross Product Margin</div>
                <div className="tabular-nums mt-1 text-base font-bold text-primary">
                  {formatINR(data.summary.grossProductMarginPaise)} ({data.summary.grossMarginPct}%)
                </div>
              </div>
            </div>

            <div className="mt-4 overflow-x-auto rounded-xl border border-border-subtle">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle bg-bg-main text-text-secondary whitespace-nowrap">
                    <th className="px-4 py-2.5 align-middle">Product</th>
                    <th className="px-4 py-2.5 align-middle">SKU</th>
                    <th className="px-4 py-2.5 text-right align-middle">Units</th>
                    <th className="px-4 py-2.5 text-right align-middle">Revenue</th>
                    <th className="px-4 py-2.5 text-right align-middle">Gross Margin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/70">
                  {data.productPerformance.map((p) => (
                    <tr key={p.productId}>
                      <td className="px-4 py-2.5 align-middle font-medium text-text-primary">{p.title}</td>
                      <td className="px-4 py-2.5 align-middle font-mono text-text-muted whitespace-nowrap">{p.sku}</td>
                      <td className="tabular-nums px-4 py-2.5 text-right align-middle text-text-primary whitespace-nowrap">
                        {p.unitsSold}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right align-middle text-text-primary whitespace-nowrap">
                        {formatINR(p.revenuePaise)}
                      </td>
                      <td className="tabular-nums px-4 py-2.5 text-right align-middle font-semibold text-primary whitespace-nowrap">
                        {formatINR(p.grossMarginPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => downloadReportCsv(previewReportType)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Generate Report Modal */}
      {generateOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Generate Report</h2>
              <button
                type="button"
                onClick={() => setGenerateOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                generateMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Report Name
                </label>
                <input
                  required
                  value={genName}
                  onChange={(e) => setGenName(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Report Type
                  </label>
                  <select
                    value={genType}
                    onChange={(e) => setGenType(e.target.value as ReportTypeKey)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    {REPORT_TYPE_CARDS.map((c) => (
                      <option key={c.type} value={c.type}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Date Range
                  </label>
                  <select
                    value={genRange}
                    onChange={(e) => setGenRange(e.target.value as DateRangeOption)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  >
                    {(['7d', '30d', '90d', '1y'] as DateRangeOption[]).map((opt) => (
                      <option key={opt} value={opt}>
                        {DATE_RANGE_LABELS[opt]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setGenerateOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={generateMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {generateMutation.isPending ? 'Generating...' : 'Generate Now'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Schedule Report Modal */}
      {scheduleOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Schedule Automated Report</h2>
              <button
                type="button"
                onClick={() => setScheduleOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                scheduleMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Report Type
                </label>
                <select
                  value={schedType}
                  onChange={(e) => setSchedType(e.target.value as ReportTypeKey)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  {REPORT_TYPE_CARDS.map((c) => (
                    <option key={c.type} value={c.type}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Delivery Cadence
                </label>
                <select
                  value={schedFrequency}
                  onChange={(e) => setSchedFrequency(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                >
                  <option value="Daily (8:00 AM IST)">Daily (8:00 AM IST)</option>
                  <option value="Weekly (Monday 9:00 AM)">Weekly (Monday 9:00 AM)</option>
                  <option value="Monthly (1st of Month)">Monthly (1st of Month)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Recipient Email
                </label>
                <input
                  type="email"
                  required
                  value={schedEmail}
                  onChange={(e) => setSchedEmail(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setScheduleOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light"
                >
                  Save Schedule
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
