import { create } from 'zustand';

export type DateRangeOption = '7d' | '30d' | '90d' | '1y';
export type TableDensity = 'comfortable' | 'compact';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

const STORAGE_KEY = 'shopverse_ui_prefs_v1';

interface PersistedUiPrefs {
  sidebarCollapsed: boolean;
  tableDensity: TableDensity;
  highContrast: boolean;
}

function loadPersistedPrefs(): PersistedUiPrefs {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedUiPrefs>;
      return {
        sidebarCollapsed: Boolean(parsed.sidebarCollapsed),
        tableDensity: parsed.tableDensity === 'compact' ? 'compact' : 'comfortable',
        highContrast: Boolean(parsed.highContrast),
      };
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
  return {
    sidebarCollapsed: false,
    tableDensity: 'comfortable',
    highContrast: false,
  };
}

function applyDomPrefs(prefs: PersistedUiPrefs) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.density = prefs.tableDensity;
  document.documentElement.dataset.contrast = prefs.highContrast ? 'high' : 'normal';
}

function savePersistedPrefs(prefs: PersistedUiPrefs) {
  applyDomPrefs(prefs);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage errors
  }
}

const initialPrefs = loadPersistedPrefs();
applyDomPrefs(initialPrefs);

interface UiState {
  sidebarCollapsed: boolean;
  tableDensity: TableDensity;
  highContrast: boolean;
  mobileDrawerOpen: boolean;
  dateRange: DateRangeOption;
  toasts: ToastItem[];
  toggleSidebar: () => void;
  setTableDensity: (density: TableDensity) => void;
  toggleHighContrast: () => void;
  setMobileDrawerOpen: (open: boolean) => void;
  setDateRange: (range: DateRangeOption) => void;
  addToast: (type: ToastItem['type'], message: string) => void;
  dismissToast: (id: string) => void;
}

export const DATE_RANGE_LABELS: Record<DateRangeOption, string> = {
  '7d': 'Last 7 Days',
  '30d': 'Last 30 Days',
  '90d': 'Last 90 Days',
  '1y': 'Last 12 Months',
};

export const useUiStore = create<UiState>((set) => ({
  sidebarCollapsed: initialPrefs.sidebarCollapsed,
  tableDensity: initialPrefs.tableDensity,
  highContrast: initialPrefs.highContrast,
  mobileDrawerOpen: false,
  dateRange: '30d',
  toasts: [],
  toggleSidebar: () =>
    set((s) => {
      const next = !s.sidebarCollapsed;
      savePersistedPrefs({
        sidebarCollapsed: next,
        tableDensity: s.tableDensity,
        highContrast: s.highContrast,
      });
      return { sidebarCollapsed: next };
    }),
  setTableDensity: (tableDensity) =>
    set((s) => {
      savePersistedPrefs({
        sidebarCollapsed: s.sidebarCollapsed,
        tableDensity,
        highContrast: s.highContrast,
      });
      return { tableDensity };
    }),
  toggleHighContrast: () =>
    set((s) => {
      const next = !s.highContrast;
      savePersistedPrefs({
        sidebarCollapsed: s.sidebarCollapsed,
        tableDensity: s.tableDensity,
        highContrast: next,
      });
      return { highContrast: next };
    }),
  setMobileDrawerOpen: (open) => set({ mobileDrawerOpen: open }),
  setDateRange: (dateRange) => set({ dateRange }),
  addToast: (type, message) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts, { id, type, message }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4200);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
