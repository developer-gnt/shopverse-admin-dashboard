import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { formatINR } from '../../shared/format';
import type { RevenueSeriesPoint } from '../../shared/types';

export type GranularityOption = 'daily' | 'weekly' | 'monthly' | 'yearly';

interface RevenueGrowthChartProps {
  series: RevenueSeriesPoint[];
  granularity: GranularityOption;
  onGranularityChange: (g: GranularityOption) => void;
  isLoading: boolean;
}

function buildSmoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const tension = 0.22;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = p1.y + (p2.y - p0.y) * tension;
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export function RevenueGrowthChart({
  series,
  granularity,
  onGranularityChange,
  isLoading,
}: RevenueGrowthChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const width = 740;
  const height = 270;
  const pad = { top: 20, right: 20, bottom: 34, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(
    100000, // minimum ₹1,000 scale
    ...series.map((s) => Math.max(s.revenuePaise, s.profitPaise))
  );
  const niceMax = Math.ceil((maxVal * 1.15) / 50000) * 50000;

  const getX = (idx: number) => {
    if (series.length <= 1) return pad.left + plotW / 2;
    return pad.left + (idx / (series.length - 1)) * plotW;
  };
  const getY = (paise: number) => {
    const ratio = Math.min(1, Math.max(0, paise / niceMax));
    return pad.top + plotH - ratio * plotH;
  };

  const revenuePts = series.map((s, i) => ({ x: getX(i), y: getY(s.revenuePaise) }));
  const profitPts = series.map((s, i) => ({ x: getX(i), y: getY(s.profitPaise) }));

  const revPath = buildSmoothPath(revenuePts);
  const profPath = buildSmoothPath(profitPts);
  const revAreaPath =
    revenuePts.length > 1
      ? `${revPath} L ${revenuePts[revenuePts.length - 1].x.toFixed(2)} ${(pad.top + plotH).toFixed(2)} L ${revenuePts[0].x.toFixed(2)} ${(pad.top + plotH).toFixed(2)} Z`
      : '';

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
    value: Math.round(niceMax * t),
    y: pad.top + plotH - t * plotH,
  }));

  const activePoint = hoverIdx !== null && series[hoverIdx] ? series[hoverIdx] : null;
  const activeCoord = hoverIdx !== null && revenuePts[hoverIdx] ? revenuePts[hoverIdx] : null;

  const granularityLabels: Record<GranularityOption, string> = {
    daily: 'Daily',
    weekly: 'Weekly',
    monthly: 'Monthly',
    yearly: 'Yearly',
  };

  const hasAnyRevenue = series.some((s) => s.revenuePaise > 0);

  return (
    <section className="print-card relative flex h-full flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text-primary">Revenue Growth</h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Track your store&apos;s financial performance from paid orders &amp; cost snapshots
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-3 text-xs text-text-secondary sm:flex">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-primary" />
              Revenue
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-primary-muted" />
              Profit
            </span>
          </div>

          <div className="no-print relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-bg-card-secondary px-3 py-1.5 text-xs font-medium text-text-primary hover:border-primary/40"
            >
              <span>{granularityLabels[granularity]}</span>
              <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
            </button>
            {menuOpen && (
              <div className="absolute right-0 z-20 mt-1.5 w-32 rounded-xl border border-border-subtle bg-bg-card p-1 shadow-xl">
                {(['daily', 'weekly', 'monthly', 'yearly'] as GranularityOption[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => {
                      onGranularityChange(g);
                      setMenuOpen(false);
                    }}
                    className={`block w-full rounded-lg px-3 py-1.5 text-left text-xs font-medium ${
                      granularity === g
                        ? 'bg-primary/15 text-primary'
                        : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                    }`}
                  >
                    {granularityLabels[g]}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="relative mt-4 min-h-[260px] w-full">
        {isLoading ? (
          <div className="h-[260px] w-full animate-pulse rounded-xl bg-bg-card-secondary" />
        ) : series.length === 0 ? (
          <div className="flex h-[260px] items-center justify-center rounded-xl border border-dashed border-border-subtle text-sm text-text-muted">
            No paid revenue data available for this timeframe.
          </div>
        ) : (
          <div className="relative">
            {!hasAnyRevenue && (
              <div className="pointer-events-none absolute inset-x-0 top-6 z-10 text-center text-xs text-text-muted">
                No verified paid orders recorded in this window yet.
              </div>
            )}
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className="h-[260px] w-full overflow-visible"
              role="img"
              aria-label="Revenue and profit growth chart"
              onMouseLeave={() => setHoverIdx(null)}
            >
              <defs>
                <linearGradient id="svRevFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Horizontal Grid & Y Labels */}
              {yTicks.map((tick) => (
                <g key={tick.value}>
                  <line
                    x1={pad.left}
                    y1={tick.y}
                    x2={width - pad.right}
                    y2={tick.y}
                    stroke="var(--color-border-subtle)"
                    strokeOpacity="0.55"
                    strokeWidth="1"
                  />
                  <text
                    x={pad.left - 10}
                    y={tick.y + 4}
                    textAnchor="end"
                    fill="var(--color-text-muted)"
                    fontSize="11"
                    className="tabular-nums"
                  >
                    {tick.value === 0 ? '₹0' : formatINR(tick.value, { compact: true })}
                  </text>
                </g>
              ))}

              {/* Vertical Grid & X Labels */}
              {series.map((pt, i) => {
                const showLabel =
                  series.length <= 8 || i % 2 === 0 || i === series.length - 1;
                const x = getX(i);
                return (
                  <g key={pt.dateKey}>
                    <line
                      x1={x}
                      y1={pad.top}
                      x2={x}
                      y2={pad.top + plotH}
                      stroke="var(--color-border-subtle)"
                      strokeOpacity="0.3"
                      strokeWidth="1"
                    />
                    {showLabel && (
                      <text
                        x={x}
                        y={height - 8}
                        textAnchor="middle"
                        fill="var(--color-text-secondary)"
                        fontSize="11"
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Area + Spline Curves */}
              {revAreaPath && <path d={revAreaPath} fill="url(#svRevFill)" />}
              <path
                d={profPath}
                fill="none"
                stroke="var(--color-primary-muted)"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <path
                d={revPath}
                fill="none"
                stroke="var(--color-primary)"
                strokeWidth="2.6"
                strokeLinecap="round"
              />

              {/* Hover Indicator */}
              {activeCoord && hoverIdx !== null && (
                <g>
                  <line
                    x1={activeCoord.x}
                    y1={activeCoord.y}
                    x2={activeCoord.x}
                    y2={pad.top + plotH}
                    stroke="var(--color-text-secondary)"
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx={profitPts[hoverIdx].x}
                    cy={profitPts[hoverIdx].y}
                    r="4.5"
                    fill="var(--color-bg-card)"
                    stroke="var(--color-primary-muted)"
                    strokeWidth="2"
                  />
                  <circle
                    cx={activeCoord.x}
                    cy={activeCoord.y}
                    r="5.5"
                    fill="var(--color-bg-card)"
                    stroke="var(--color-primary)"
                    strokeWidth="2.5"
                  />
                </g>
              )}

              {/* Invisible Hit Areas */}
              {series.map((pt, i) => {
                const sliceW = plotW / Math.max(1, series.length);
                const x = getX(i) - sliceW / 2;
                return (
                  <rect
                    key={pt.dateKey}
                    x={Math.max(pad.left, x)}
                    y={pad.top}
                    width={sliceW}
                    height={plotH}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoverIdx(i)}
                    onClick={() => setHoverIdx(i)}
                  />
                );
              })}
            </svg>

            {activePoint && activeCoord && (
              <div
                style={{
                  left: `${Math.min(72, Math.max(8, (activeCoord.x / width) * 100))}%`,
                }}
                className="pointer-events-none absolute top-3 z-20 rounded-xl border border-border-subtle bg-bg-header/95 px-3.5 py-2.5 text-xs shadow-xl backdrop-blur"
              >
                <div className="font-medium text-text-secondary">
                  {activePoint.label} · {activePoint.paidOrdersCount} paid{' '}
                  {activePoint.paidOrdersCount === 1 ? 'order' : 'orders'}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="tabular-nums text-base font-bold text-text-primary">
                    {formatINR(activePoint.revenuePaise)}
                  </span>
                  <span className="text-[11px] text-primary">Revenue</span>
                </div>
                <div className="mt-0.5 flex items-baseline gap-2">
                  <span className="tabular-nums text-xs font-semibold text-primary-light">
                    {formatINR(activePoint.profitPaise)}
                  </span>
                  <span className="text-[11px] text-text-muted">Gross Profit</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
