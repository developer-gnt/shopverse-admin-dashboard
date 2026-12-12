export class ApiError extends Error {
  public status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const RAW_API_BASE = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

export function resolveApiUrl(url: string): string {
  if (!RAW_API_BASE || /^https?:\/\//i.test(url)) {
    return url;
  }
  const normalizedPath = url.startsWith('/') ? url : `/${url}`;
  if (RAW_API_BASE.endsWith('/api') && normalizedPath.startsWith('/api')) {
    return `${RAW_API_BASE.slice(0, -4)}${normalizedPath}`;
  }
  return `${RAW_API_BASE}${normalizedPath}`;
}

export function resolveMediaUrl(src?: string): string | undefined {
  if (!src) return src;
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  if (src.startsWith('/uploads/') && /^https?:\/\//i.test(RAW_API_BASE)) {
    try {
      return `${new URL(RAW_API_BASE).origin}${src}`;
    } catch {
      return src;
    }
  }
  return src;
}

export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const method = (init.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('X-Requested-With', 'ShopVerse-Admin');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
  }

  const res = await fetch(resolveApiUrl(url), {
    ...init,
    credentials: 'include',
    headers,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string; message?: string };
      if (payload?.message) message = Array.isArray(payload.message) ? payload.message[0] : payload.message;
      else if (payload?.error) message = payload.error;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, message);
  }

  return res.json() as Promise<T>;
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    if (/[",\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
