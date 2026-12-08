const inrFormatter0 = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrFormatter2 = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatterIN = new Intl.NumberFormat('en-IN');

export function formatINR(
  paise: number,
  options: { showDecimals?: boolean; compact?: boolean } = {}
): string {
  const rupees = Number.isFinite(paise) ? paise / 100 : 0;

  if (options.compact) {
    const abs = Math.abs(rupees);
    const sign = rupees < 0 ? '-' : '';
    if (abs >= 10000000) {
      return `${sign}₹${(abs / 10000000).toFixed(2).replace(/\.00$/, '')}Cr`;
    }
    if (abs >= 100000) {
      return `${sign}₹${(abs / 100000).toFixed(2).replace(/\.00$/, '')}L`;
    }
    if (abs >= 1000) {
      return `${sign}₹${(abs / 1000).toFixed(1).replace(/\.0$/, '')}K`;
    }
  }

  const hasFractional = Math.round(paise) % 100 !== 0;
  if (options.showDecimals || hasFractional) {
    return inrFormatter2.format(rupees);
  }
  return inrFormatter0.format(rupees);
}

export function formatNumberIN(value: number): string {
  return numberFormatterIN.format(Number.isFinite(value) ? value : 0);
}

export function calculateDiscountPct(mrpPaise: number, sellingPricePaise: number): number {
  if (!mrpPaise || mrpPaise <= sellingPricePaise || mrpPaise <= 0) return 0;
  return Math.round(((mrpPaise - sellingPricePaise) / mrpPaise) * 100);
}

export function formatCartCount(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  return safe > 99 ? '99+' : String(safe);
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function sanitizeExternalUrl(url: string | undefined | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}
