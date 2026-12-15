import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  MessageSquareWarning,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { apiFetch, downloadCsv } from '../lib/api';
import { formatNumberIN } from '../shared/format';
import { useUiStore } from '../store/useUiStore';

interface ComplaintRecord {
  id: string;
  ticketNumber: string;
  customerName: string;
  customerEmail: string;
  orderNumber: string | null;
  category: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority: 'low' | 'medium' | 'high';
  adminNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ComplaintsResponse {
  complaints: ComplaintRecord[];
  summary: {
    total: number;
    open: number;
    in_progress: number;
    resolved: number;
    closed: number;
  };
}

const STATUS_BADGES: Record<string, string> = {
  open: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  in_progress: 'border-sky-500/30 bg-sky-500/15 text-sky-300',
  resolved: 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300',
  closed: 'border-border-subtle bg-bg-card-secondary text-text-muted',
};

const PRIORITY_BADGES: Record<string, string> = {
  high: 'border-rose-500/30 bg-rose-500/15 text-rose-300',
  medium: 'border-amber-500/30 bg-amber-500/15 text-amber-300',
  low: 'border-border-subtle bg-bg-card-secondary text-text-secondary',
};

export function ComplaintsPage() {
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'in_progress' | 'resolved' | 'closed'>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | 'low' | 'medium' | 'high'>('all');
  const [search, setSearch] = useState('');
  const [selectedComplaint, setSelectedComplaint] = useState<ComplaintRecord | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<ComplaintRecord['status']>('open');
  const [priorityDraft, setPriorityDraft] = useState<ComplaintRecord['priority']>('medium');

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newOrderNumber, setNewOrderNumber] = useState('');
  const [newCategory, setNewCategory] = useState('Order & Delivery');
  const [newSubject, setNewSubject] = useState('');
  const [newMessage, setNewMessage] = useState('');

  const complaintsQuery = useQuery({
    queryKey: ['complaints-page', statusFilter, priorityFilter, search],
    queryFn: () => {
      const params = new URLSearchParams({
        status: statusFilter,
        priority: priorityFilter,
        search,
      });
      return apiFetch<ComplaintsResponse>(`/api/admin/complaints?${params.toString()}`);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      status,
      priority,
      adminNotes,
    }: {
      id: string;
      status?: string;
      priority?: string;
      adminNotes?: string;
    }) =>
      apiFetch(`/api/admin/complaints/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, priority, adminNotes }),
      }),
    onSuccess: () => {
      addToast('success', 'Complaint updated.');
      setSelectedComplaint(null);
      queryClient.invalidateQueries({ queryKey: ['complaints-page'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/complaints', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          orderNumber: newOrderNumber || undefined,
          category: newCategory,
          subject: newSubject,
          message: newMessage,
        }),
      }),
    onSuccess: () => {
      addToast('success', 'Complaint logged.');
      setCreateOpen(false);
      setNewName('');
      setNewEmail('');
      setNewOrderNumber('');
      setNewSubject('');
      setNewMessage('');
      queryClient.invalidateQueries({ queryKey: ['complaints-page'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/admin/complaints/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      addToast('info', 'Complaint deleted.');
      queryClient.invalidateQueries({ queryKey: ['complaints-page'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const list = complaintsQuery.data?.complaints ?? [];
  const summary = complaintsQuery.data?.summary ?? {
    total: 0,
    open: 0,
    in_progress: 0,
    resolved: 0,
    closed: 0,
  };

  const openDetailModal = (c: ComplaintRecord) => {
    setSelectedComplaint(c);
    setStatusDraft(c.status);
    setPriorityDraft(c.priority);
    setNotesDraft(c.adminNotes || '');
  };

  const handleExport = () => {
    downloadCsv(
      'shopverse-complaints.csv',
      ['Ticket', 'Customer', 'Email', 'Order', 'Category', 'Subject', 'Status', 'Priority', 'Created'],
      list.map((c) => [
        c.ticketNumber,
        c.customerName,
        c.customerEmail,
        c.orderNumber || '',
        c.category,
        c.subject,
        c.status,
        c.priority,
        c.createdAt,
      ])
    );
  };

  const kpiCards = [
    {
      label: 'Total Complaints',
      value: formatNumberIN(summary.total),
      subtext: 'all customer tickets',
      icon: MessageSquareWarning,
      iconClass: 'bg-primary text-bg-main',
      active: statusFilter === 'all',
      onClick: () => setStatusFilter('all'),
    },
    {
      label: 'Open Tickets',
      value: formatNumberIN(summary.open),
      subtext: 'awaiting review',
      icon: AlertCircle,
      iconClass: 'bg-bg-card-secondary text-amber-300 border border-border-subtle',
      active: statusFilter === 'open',
      onClick: () => setStatusFilter('open'),
    },
    {
      label: 'In Progress',
      value: formatNumberIN(summary.in_progress),
      subtext: 'being investigated',
      icon: Clock,
      iconClass: 'bg-bg-card-secondary text-sky-300 border border-border-subtle',
      active: statusFilter === 'in_progress',
      onClick: () => setStatusFilter('in_progress'),
    },
    {
      label: 'Resolved',
      value: formatNumberIN(summary.resolved),
      subtext: `${summary.closed} closed`,
      icon: CheckCircle2,
      iconClass: 'bg-bg-card-secondary text-emerald-300 border border-border-subtle',
      active: statusFilter === 'resolved',
      onClick: () => setStatusFilter('resolved'),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Complaints &amp; Support
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage customer complaints and support tickets submitted from the storefront Help Center
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-4 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-text-secondary" />
            <span>Export</span>
          </button>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Log Complaint</span>
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.label}
              type="button"
              onClick={card.onClick}
              className={`flex cursor-pointer flex-col justify-between rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
                card.active
                  ? 'border-primary ring-1 ring-primary/40'
                  : 'border-border-subtle hover:border-primary/40'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${card.iconClass}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-text-secondary">{card.label}</p>
                  <p className="mt-1 text-2xl font-bold text-text-primary tabular-nums">
                    {card.value}
                  </p>
                </div>
              </div>
              <p className="mt-4 text-xs text-text-muted">{card.subtext}</p>
            </button>
          );
        })}
      </div>

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by ticket #, customer, email, order #, or subject..."
            className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main pl-9 pr-3 text-xs text-text-primary placeholder:text-text-muted outline-none focus:border-primary"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="h-10 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none focus:border-primary"
          >
            <option value="all">Status: All</option>
            <option value="open">Status: Open</option>
            <option value="in_progress">Status: In Progress</option>
            <option value="resolved">Status: Resolved</option>
            <option value="closed">Status: Closed</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as typeof priorityFilter)}
            className="h-10 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none focus:border-primary"
          >
            <option value="all">Priority: All</option>
            <option value="high">Priority: High</option>
            <option value="medium">Priority: Medium</option>
            <option value="low">Priority: Low</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-border-subtle text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                <th className="px-4 py-3.5">Ticket</th>
                <th className="px-3 py-3.5">Customer</th>
                <th className="px-3 py-3.5">Subject &amp; Category</th>
                <th className="px-3 py-3.5">Order</th>
                <th className="px-3 py-3.5">Priority</th>
                <th className="px-3 py-3.5">Status</th>
                <th className="px-3 py-3.5">Created</th>
                <th className="px-4 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle/70 text-xs">
              {complaintsQuery.isLoading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-text-muted">
                    Loading complaints...
                  </td>
                </tr>
              ) : list.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-text-muted">
                    No complaints match your current filters.
                  </td>
                </tr>
              ) : (
                list.map((c) => (
                  <tr key={c.id} className="transition-colors hover:bg-bg-card-secondary/50">
                    <td className="px-4 py-3.5 font-mono font-semibold text-primary whitespace-nowrap">
                      {c.ticketNumber}
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="font-medium text-text-primary">{c.customerName}</div>
                      <div className="text-[11px] text-text-muted">{c.customerEmail}</div>
                    </td>
                    <td className="px-3 py-3.5 max-w-[260px]">
                      <div className="truncate font-medium text-text-primary" title={c.subject}>
                        {c.subject}
                      </div>
                      <div className="text-[11px] text-text-muted">{c.category}</div>
                    </td>
                    <td className="px-3 py-3.5 font-mono text-text-secondary whitespace-nowrap">
                      {c.orderNumber || '—'}
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize ${
                          PRIORITY_BADGES[c.priority] ?? PRIORITY_BADGES.medium
                        }`}
                      >
                        {c.priority}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-md border px-2.5 py-0.5 text-[11px] font-medium capitalize ${
                          STATUS_BADGES[c.status] ?? STATUS_BADGES.open
                        }`}
                      >
                        {c.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-3 py-3.5 text-text-muted whitespace-nowrap">
                      {new Date(c.createdAt).toLocaleString('en-IN', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetailModal(c)}
                          title="View & manage complaint"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(c.id)}
                          title="Delete complaint"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-status-error"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* View / Update Modal */}
      {selectedComplaint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-border-subtle pb-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-primary">
                    {selectedComplaint.ticketNumber}
                  </span>
                  <span
                    className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize ${
                      STATUS_BADGES[selectedComplaint.status] ?? STATUS_BADGES.open
                    }`}
                  >
                    {selectedComplaint.status.replace('_', ' ')}
                  </span>
                  <span
                    className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium capitalize ${
                      PRIORITY_BADGES[selectedComplaint.priority] ?? PRIORITY_BADGES.medium
                    }`}
                  >
                    {selectedComplaint.priority}
                  </span>
                </div>
                <h2 className="mt-1 break-words text-lg font-semibold text-text-primary">
                  {selectedComplaint.subject}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedComplaint(null)}
                className="shrink-0 text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 rounded-xl border border-border-subtle bg-bg-main p-3.5 text-xs sm:grid-cols-2">
              <div>
                <div className="text-[11px] text-text-muted">Customer</div>
                <div className="mt-0.5 font-medium text-text-primary break-words">
                  {selectedComplaint.customerName}
                </div>
                <div className="text-text-secondary break-all">{selectedComplaint.customerEmail}</div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">Order &amp; Category</div>
                <div className="mt-0.5 font-mono font-medium text-text-primary">
                  {selectedComplaint.orderNumber || 'No order #'}
                </div>
                <div className="capitalize text-text-secondary">
                  {selectedComplaint.category.replace(/_/g, ' ')}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">Submitted On</div>
                <div className="mt-0.5 text-text-primary">
                  {new Date(selectedComplaint.createdAt).toLocaleString('en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-muted">Last Updated</div>
                <div className="mt-0.5 text-text-primary">
                  {new Date(selectedComplaint.updatedAt).toLocaleString('en-IN', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-border-subtle bg-bg-main p-3.5">
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-text-muted">
                Complaint Details
              </div>
              <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-text-primary">
                {selectedComplaint.message}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Status</label>
                <select
                  value={statusDraft}
                  onChange={(e) => setStatusDraft(e.target.value as ComplaintRecord['status'])}
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-primary"
                >
                  <option value="open" className="bg-bg-card text-text-primary">Open</option>
                  <option value="in_progress" className="bg-bg-card text-text-primary">In Progress</option>
                  <option value="resolved" className="bg-bg-card text-text-primary">Resolved</option>
                  <option value="closed" className="bg-bg-card text-text-primary">Closed</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Priority</label>
                <select
                  value={priorityDraft}
                  onChange={(e) => setPriorityDraft(e.target.value as ComplaintRecord['priority'])}
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-primary"
                >
                  <option value="low" className="bg-bg-card text-text-primary">Low</option>
                  <option value="medium" className="bg-bg-card text-text-primary">Medium</option>
                  <option value="high" className="bg-bg-card text-text-primary">High</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">
                Resolution / Admin Notes
              </label>
              <textarea
                rows={3}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Add internal resolution notes..."
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white placeholder:text-white/40 outline-none focus:border-primary"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSelectedComplaint(null)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updateMutation.isPending}
                onClick={() =>
                  updateMutation.mutate({
                    id: selectedComplaint.id,
                    status: statusDraft,
                    priority: priorityDraft,
                    adminNotes: notesDraft,
                  })
                }
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Log Complaint Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Log Customer Complaint</h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Customer Name</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Customer Email</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-primary"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-primary"
                >
                  <option className="bg-bg-card text-text-primary">Order &amp; Delivery</option>
                  <option className="bg-bg-card text-text-primary">Returns &amp; Refunds</option>
                  <option className="bg-bg-card text-text-primary">Payment &amp; Billing</option>
                  <option className="bg-bg-card text-text-primary">Product Inquiry</option>
                  <option className="bg-bg-card text-text-primary">Account &amp; Technical</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">Order Number (optional)</label>
                <input
                  value={newOrderNumber}
                  onChange={(e) => setNewOrderNumber(e.target.value)}
                  placeholder="SV-104201"
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white placeholder:text-white/40 outline-none focus:border-primary"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Subject</label>
              <input
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-primary"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-text-secondary">Message</label>
              <textarea
                rows={3}
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-primary"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={createMutation.isPending}
                onClick={() => createMutation.mutate()}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {createMutation.isPending ? 'Saving...' : 'Save Complaint'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
