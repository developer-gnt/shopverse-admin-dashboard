import type { FulfillmentStatus, PaymentStatus } from '../shared/types';

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const styles: Record<PaymentStatus, { label: string; cls: string }> = {
    pending: {
      label: 'Pending',
      cls: 'bg-status-warning/15 text-status-warning border-status-warning/30',
    },
    paid: {
      label: 'Paid',
      cls: 'bg-status-success/15 text-status-success border-status-success/30',
    },
    failed: {
      label: 'Failed',
      cls: 'bg-status-error/15 text-status-error border-status-error/30',
    },
    refunded: {
      label: 'Refunded',
      cls: 'bg-text-muted/15 text-text-secondary border-text-muted/30',
    },
  };

  const item = styles[status] ?? {
    label: status || 'Pending',
    cls: 'bg-text-muted/15 text-text-secondary border-text-muted/30',
  };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md border px-2.5 py-0.5 text-xs font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  );
}

export function FulfillmentStatusBadge({ status }: { status: FulfillmentStatus }) {
  const styles: Record<FulfillmentStatus, { label: string; cls: string }> = {
    unfulfilled: {
      label: 'Unfulfilled',
      cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    },
    sent_to_supplier: {
      label: 'Sent to Supplier',
      cls: 'bg-primary-light/15 text-primary-light border-primary-light/30',
    },
    shipped: {
      label: 'Shipped',
      cls: 'bg-status-success/15 text-status-success border-status-success/30',
    },
    delivered: {
      label: 'Delivered',
      cls: 'bg-primary/20 text-primary border-primary/40',
    },
    rto_returned: {
      label: 'RTO Returned',
      cls: 'bg-status-error/15 text-status-error border-status-error/30',
    },
  };

  const item = styles[status] ?? {
    label: String(status || 'Unfulfilled').replace(/_/g, ' '),
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-md border px-2.5 py-0.5 text-xs font-medium ${item.cls}`}
    >
      {item.label}
    </span>
  );
}
