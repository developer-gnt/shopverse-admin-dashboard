import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useUiStore } from '../store/useUiStore';

export function ToastContainer() {
  const { toasts, dismissToast } = useUiStore();
  if (toasts.length === 0) return null;

  return (
    <div className="no-print fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-border-subtle bg-bg-card px-4 py-3 text-sm text-text-primary shadow-lg"
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-status-success" />
          )}
          {toast.type === 'error' && (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-status-error" />
          )}
          {toast.type === 'info' && <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
          <span className="flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="text-text-muted hover:text-text-primary"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
