import { Link } from 'react-router';
import { formatNumberIN } from '../../shared/format';
import type { CustomerInsightsResponse } from '../../shared/types';

interface CustomerInsightsChartProps {
  data?: CustomerInsightsResponse;
  isLoading: boolean;
}

export function CustomerInsightsChart({ data, isLoading }: CustomerInsightsChartProps) {
  const total = data?.totalRegistered ?? 0;
  const returningCount = data?.returningCustomers ?? 0;
  const newCount = data?.newCustomers ?? 0;
  const prospectCount = data?.prospectCustomers ?? 0;

  const segments = [
    {
      key: 'returning',
      label: 'Returning Customers',
      value: returningCount,
      color: 'var(--color-primary-muted)',
      swatch: 'bg-primary-muted',
    },
    {
      key: 'new',
      label: 'New Customers',
      value: newCount,
      color: 'var(--color-primary)',
      swatch: 'bg-primary',
    },
    {
      key: 'prospect',
      label: 'Earlier Signups',
      value: prospectCount,
      color: 'var(--color-primary-light)',
      swatch: 'bg-primary-light',
    },
  ];

  const sum = Math.max(1, total);
  const radius = 64;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <Link
      to="/admin/customers"
      className="print-card group flex h-full flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5 transition-all hover:border-primary/50 hover:bg-bg-card-secondary/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <div>
        <h2 className="text-lg font-semibold text-text-primary">Customer Insights</h2>
        <p className="mt-0.5 text-xs text-text-secondary">
          Registered customer distribution from verified accounts
        </p>
      </div>

      {isLoading ? (
        <div className="my-6 flex flex-col items-center gap-4">
          <div className="h-40 w-40 animate-pulse rounded-full bg-bg-card-secondary" />
          <div className="h-14 w-full animate-pulse rounded-xl bg-bg-card-secondary" />
        </div>
      ) : total === 0 ? (
        <div className="my-8 flex h-44 items-center justify-center rounded-xl border border-dashed border-border-subtle text-sm text-text-muted">
          No registered customers yet.
        </div>
      ) : (
        <>
          <div className="relative my-auto flex items-center justify-center py-4">
            <svg width="176" height="176" viewBox="0 0 176 176" className="-rotate-90">
              <circle
                cx="88"
                cy="88"
                r={radius}
                fill="none"
                stroke="var(--color-bg-card-secondary)"
                strokeWidth="22"
              />
              {segments.map((seg) => {
                if (seg.value === 0) return null;
                const segLength = (seg.value / sum) * circumference;
                const dashArray = `${Math.max(0, segLength - 2)} ${circumference}`;
                const dashOffset = -cumulativeOffset;
                cumulativeOffset += segLength;
                return (
                  <circle
                    key={seg.key}
                    cx="88"
                    cy="88"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="22"
                    strokeDasharray={dashArray}
                    strokeDashoffset={dashOffset}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(total)}
              </span>
              <span className="text-xs text-text-secondary">Registered</span>
            </div>
          </div>

          <div className="space-y-2.5 border-t border-border-subtle pt-4">
            {segments.map((seg) => (
              <div key={seg.key} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2.5 text-text-secondary">
                  <span className={`h-2.5 w-2.5 rounded-xs ${seg.swatch}`} />
                  <span>{seg.label}</span>
                </span>
                <span className="tabular-nums font-semibold text-text-primary">
                  {formatNumberIN(seg.value)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </Link>
  );
}
