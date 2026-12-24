import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  KeyRound,
  Lock,
  Mail,
  Monitor,
  Save,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Trash2,
  User,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { apiFetch } from '../lib/api';
import { formatNumberIN, getInitials } from '../shared/format';
import type { PublicUser, StoreSettingsRecord } from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface SettingsResponse {
  settings: StoreSettingsRecord;
  integrations: {
    razorpayConfigured: boolean;
    razorpayWebhookConfigured: boolean;
    storageConfigured: boolean;
    emailConfigured: boolean;
    adminEnvPasscodeActive: boolean;
  };
}

interface ActivityEntry {
  id: string;
  category: 'dispatch' | 'order' | 'return' | 'report';
  title: string;
  detail: string;
  actor: string;
  timestamp: string;
}

type ProfileTabKey = 'profile' | 'security' | 'notifications' | 'activity' | 'preferences';

const TIMEZONE_OPTIONS = [
  '(GMT+05:30) India Standard Time',
  '(GMT+00:00) Coordinated Universal Time',
  '(GMT+04:00) Gulf Standard Time',
  '(GMT+08:00) Singapore Standard Time',
];

const LANGUAGE_OPTIONS = ['English', 'Hindi', 'English (India)'];

export function SettingsPage() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const { addToast } = useUiStore();

  const [activeTab, setActiveTab] = useState<ProfileTabKey>('profile');

  useEffect(() => {
    const hash = location.hash.replace('#', '') as ProfileTabKey;
    if (
      hash === 'profile' ||
      hash === 'security' ||
      hash === 'notifications' ||
      hash === 'activity' ||
      hash === 'preferences'
    ) {
      setActiveTab(hash);
    }
  }, [location.hash]);

  const authQuery = useQuery({
    queryKey: ['auth-status'],
    queryFn: () => apiFetch<{ user: PublicUser | null }>('/api/auth/status'),
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => apiFetch<SettingsResponse>('/api/admin/settings'),
  });

  const activityQuery = useQuery({
    queryKey: ['admin-activity-log'],
    queryFn: () => apiFetch<{ entries: ActivityEntry[] }>('/api/admin/activity-log'),
    enabled: activeTab === 'activity',
  });

  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [profilePhone, setProfilePhone] = useState('+91 98765 43210');
  const [timezone, setTimezone] = useState('(GMT+05:30) India Standard Time');
  const [language, setLanguage] = useState('English');
  const [bio, setBio] = useState('Administrator for ShopVerse e-commerce store.');
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [devicesModalOpen, setDevicesModalOpen] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [storeForm, setStoreForm] = useState<Omit<StoreSettingsRecord, 'currency' | 'updatedAt'>>({
    storeName: 'ShopVerse',
    legalEntityName: '',
    supportEmail: '',
    supportPhone: '',
    gstin: '',
    businessAddress: '',
    autoForwardPaidOrders: false,
    notifyOnUnfulfilledOrders: true,
    notifyOnOutOfStock: true,
    notifyOnRtoReturn: true,
  });

  useEffect(() => {
    const u = authQuery.data?.user;
    if (u) {
      setProfileName(u.name || 'Admin');
      setProfileEmail(u.email || '');
      setProfilePhone(u.phone || '+91 98765 43210');
      setTimezone(u.timezone || '(GMT+05:30) India Standard Time');
      setLanguage(u.language || 'English');
      setBio(u.bio ?? 'Administrator for ShopVerse e-commerce store.');
      setTwoFactorEnabled(Boolean(u.twoFactorEnabled));
    }
  }, [authQuery.data?.user]);

  useEffect(() => {
    if (settingsQuery.data?.settings) {
      const s = settingsQuery.data.settings;
      setStoreForm({
        storeName: s.storeName,
        legalEntityName: s.legalEntityName,
        supportEmail: s.supportEmail,
        supportPhone: s.supportPhone,
        gstin: s.gstin,
        businessAddress: s.businessAddress,
        autoForwardPaidOrders: s.autoForwardPaidOrders,
        notifyOnUnfulfilledOrders: s.notifyOnUnfulfilledOrders,
        notifyOnOutOfStock: s.notifyOnOutOfStock,
        notifyOnRtoReturn: s.notifyOnRtoReturn,
      });
    }
  }, [settingsQuery.data?.settings]);

  const profileMutation = useMutation({
    mutationFn: (override?: { twoFactorEnabled?: boolean; avatarUrl?: string }) =>
      apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name: profileName.trim(),
          email: profileEmail.trim(),
          phone: profilePhone.trim(),
          timezone,
          language,
          bio: bio.slice(0, 250),
          twoFactorEnabled: override?.twoFactorEnabled ?? twoFactorEnabled,
          ...(override?.avatarUrl ? { avatarUrl: override.avatarUrl } : {}),
        }),
      }),
    onSuccess: () => {
      addToast('success', 'Profile details saved.');
      queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const passwordMutation = useMutation({
    mutationFn: () => {
      if (newPassword !== confirmPassword) {
        throw new Error('New passwords do not match.');
      }
      return apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
    },
    onSuccess: () => {
      addToast('success', 'Account password updated.');
      setPasswordModalOpen(false);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const storeMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(storeForm),
      }),
    onSuccess: () => {
      addToast('success', 'Store settings & preferences saved.');
      queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const handleDownloadMyData = () => {
    const snapshot = {
      exportedAt: new Date().toISOString(),
      account: authQuery.data?.user ?? null,
      storeSettings: settingsQuery.data?.settings ?? null,
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `shopverse-admin-data-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast('info', 'Downloaded account & store configuration JSON.');
  };

  const user = authQuery.data?.user;
  const integrations = settingsQuery.data?.integrations;

  const tabs: { key: ProfileTabKey; label: string; icon: typeof User }[] = [
    { key: 'profile', label: 'Profile', icon: User },
    { key: 'security', label: 'Security', icon: ShieldCheck },
    { key: 'notifications', label: 'Notifications', icon: Bell },
    { key: 'activity', label: 'Activity Log', icon: Clock },
    { key: 'preferences', label: 'Preferences', icon: SlidersHorizontal },
  ];

  const joinedLabel = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString('en-IN', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '—';

  const lastLoginLabel = user?.lastLoginAt
    ? new Date(user.lastLoginAt).toLocaleString('en-IN', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Active Session';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
            My Profile
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage your account, security and preferences
          </p>
        </div>
        {import.meta.env.DEV && (
          <Link
            to="/dev/ui-stress"
            className="inline-flex h-9 items-center self-start rounded-xl border border-border-subtle bg-bg-card px-3.5 text-xs font-medium text-text-secondary hover:border-primary/40 hover:text-text-primary"
          >
            Open UI Resilience Lab
          </Link>
        )}
      </div>

      {/* 5 Top Pill Tabs */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'border-primary bg-primary text-bg-main'
                  : 'border-border-subtle bg-bg-card text-text-secondary hover:border-primary/40 hover:text-text-primary'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'profile' && (
        <div className="space-y-5">
          {/* Identity Summary Banner */}
          <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
              <div className="flex items-center gap-4">
                <div className="relative shrink-0">
                  {user?.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.name}
                      referrerPolicy="no-referrer"
                      className="h-20 w-20 rounded-full border-2 border-primary/40 object-cover"
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-full bg-text-primary/85 text-2xl font-bold text-bg-main">
                      {getInitials(user?.name || 'Admin')}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const nextUrl =
                        user?.avatarUrl === '/src/assets/images/avatar_admin_portrait_1796638116248.jpg'
                          ? ''
                          : '/src/assets/images/avatar_admin_portrait_1796638116248.jpg';
                      if (nextUrl) profileMutation.mutate({ avatarUrl: nextUrl });
                      else addToast('info', 'Using admin studio portrait avatar.');
                    }}
                    title="Update profile avatar"
                    className="absolute right-0 bottom-0 flex h-7 w-7 items-center justify-center rounded-full border border-border-subtle bg-bg-main text-text-primary hover:border-primary"
                  >
                    <Camera className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="text-xl font-bold text-text-primary">
                      {user?.name || 'Admin'}
                    </h2>
                    <span className="rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-semibold text-bg-main">
                      Admin
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-text-secondary">
                    <Mail className="h-3.5 w-3.5 text-text-muted" />
                    <span>{user?.email || 'admin@shopverse.in'}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-text-muted">
                    <span className="h-2 w-2 rounded-full bg-primary" />
                    <span>Last login: {lastLoginLabel}</span>
                  </div>
                </div>
              </div>

              {/* Right 3 Stats */}
              <div className="grid grid-cols-1 gap-4 border-t border-border-subtle pt-4 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border-subtle lg:border-t-0 lg:border-l lg:pt-0 lg:pl-6">
                <div className="sm:px-4 sm:first:pl-0">
                  <Clock className="h-4 w-4 text-primary" />
                  <div className="tabular-nums mt-2 text-lg font-bold text-text-primary">
                    {formatNumberIN(user?.loginCount ?? 1)}
                  </div>
                  <div className="text-[11px] text-text-muted">Total Logins</div>
                </div>
                <div className="sm:px-4">
                  <Calendar className="h-4 w-4 text-primary" />
                  <div className="mt-2 text-lg font-bold text-text-primary whitespace-nowrap">
                    {joinedLabel}
                  </div>
                  <div className="text-[11px] text-text-muted">Joined On</div>
                </div>
                <div className="sm:px-4 sm:last:pr-0">
                  <ShieldCheck className="h-4 w-4 text-primary" />
                  <div className="mt-2 text-lg font-bold text-primary">Active</div>
                  <div className="text-[11px] text-text-muted">Account Status</div>
                </div>
              </div>
            </div>
          </section>

          {/* Main 2-Column Content */}
          <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
            {/* Left: Profile Information */}
            <section
              id="profile"
              className="flex h-full min-w-0 flex-col rounded-2xl border border-border-subtle bg-bg-card p-5 lg:col-span-7"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                  <User className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-text-primary">Profile Information</h3>
                  <p className="text-xs text-text-secondary">
                    Update your personal and contact details
                  </p>
                </div>
              </div>

              <form
                className="mt-5 flex flex-1 flex-col space-y-4 text-xs"
                onSubmit={(e) => {
                  e.preventDefault();
                  profileMutation.mutate(undefined);
                }}
              >
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-text-secondary">
                      Full Name <span className="text-status-error">*</span>
                    </label>
                    <input
                      required
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3.5 text-sm text-text-primary outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-text-secondary">
                      Email Address <span className="text-status-error">*</span>
                    </label>
                    <input
                      type="email"
                      required
                      value={profileEmail}
                      onChange={(e) => setProfileEmail(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3.5 text-sm text-text-primary outline-none focus:border-primary"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block font-medium text-text-secondary">
                      Phone Number
                    </label>
                    <div className="flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-main px-3 focus-within:border-primary">
                      <span className="text-xs font-semibold text-text-secondary">IN</span>
                      <input
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        className="w-full bg-transparent text-sm text-text-primary outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-text-secondary">Role</label>
                    <select
                      disabled
                      value="admin"
                      className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main/60 px-3.5 text-sm text-text-muted outline-none"
                    >
                      <option value="admin">Admin</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block font-medium text-text-secondary">
                      Timezone
                    </label>
                    <select
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3.5 text-sm text-text-primary outline-none focus:border-primary"
                    >
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <option key={tz} value={tz}>
                          {tz}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-text-secondary">
                      Language
                    </label>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3.5 text-sm text-text-primary outline-none focus:border-primary"
                    >
                      {LANGUAGE_OPTIONS.map((lang) => (
                        <option key={lang} value={lang}>
                          {lang}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block font-medium text-text-secondary">
                    Bio (Optional)
                  </label>
                  <textarea
                    rows={3}
                    maxLength={250}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main p-3.5 text-sm text-text-primary outline-none focus:border-primary"
                  />
                  <div className="tabular-nums mt-1 text-right text-[11px] text-text-muted">
                    {bio.length} / 250
                  </div>
                </div>

                <div className="mt-auto pt-2">
                  <button
                    type="submit"
                    disabled={profileMutation.isPending}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light disabled:opacity-60"
                  >
                    <Save className="h-4 w-4" />
                    {profileMutation.isPending ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </section>

            {/* Right: Account Security + Quick Actions */}
            <div className="flex h-full min-w-0 flex-col gap-5 lg:col-span-5">
              <section className="flex-1 rounded-2xl border border-border-subtle bg-bg-card p-5">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                    <ShieldCheck className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-text-primary">Account Security</h3>
                    <p className="text-xs text-text-secondary">Keep your account secure</p>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  <button
                    type="button"
                    onClick={() => setPasswordModalOpen(true)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-main p-3.5 text-left transition-colors hover:border-primary/40"
                  >
                    <div className="flex items-center gap-3">
                      <KeyRound className="h-4 w-4 text-text-secondary" />
                      <div>
                        <div className="text-xs font-semibold text-text-primary">
                          Change Password
                        </div>
                        <div className="text-[11px] text-text-muted">
                          Update your account password
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-text-muted" />
                  </button>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-main p-3.5">
                    <div className="flex items-center gap-3">
                      <Lock className="h-4 w-4 text-text-secondary" />
                      <div>
                        <div className="text-xs font-semibold text-text-primary">
                          Two-Factor Authentication (2FA)
                        </div>
                        <div className="text-[11px] text-text-muted">
                          Add an extra layer of security
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={twoFactorEnabled}
                      aria-label="Toggle Two-Factor Authentication"
                      onClick={() => {
                        const next = !twoFactorEnabled;
                        setTwoFactorEnabled(next);
                        profileMutation.mutate({ twoFactorEnabled: next });
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        twoFactorEnabled ? 'bg-primary' : 'bg-bg-card-secondary'
                      }`}
                    >
                      <span
                        className={`inline-block h-4.5 w-4.5 transform rounded-full transition-transform ${
                          twoFactorEnabled
                            ? 'translate-x-5.5 bg-bg-main'
                            : 'translate-x-1 bg-text-secondary'
                        }`}
                      />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setDevicesModalOpen(true)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-main p-3.5 text-left transition-colors hover:border-primary/40"
                  >
                    <div className="flex items-center gap-3">
                      <Monitor className="h-4 w-4 text-text-secondary" />
                      <div>
                        <div className="text-xs font-semibold text-text-primary">
                          Manage Devices
                        </div>
                        <div className="text-[11px] text-text-muted">
                          View and manage your logged-in devices
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-text-muted" />
                  </button>
                </div>
              </section>

              <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
                <div className="flex items-center gap-2">
                  <Zap className="h-4 w-4 text-primary" />
                  <h3 className="text-base font-semibold text-text-primary">Quick Actions</h3>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={handleDownloadMyData}
                    className="flex items-start gap-3 rounded-xl border border-border-subtle bg-bg-main p-3.5 text-left transition-colors hover:border-primary/40"
                  >
                    <Download className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" />
                    <div>
                      <div className="text-xs font-semibold text-text-primary">
                        Download My Data
                      </div>
                      <div className="mt-0.5 text-[11px] text-text-muted">
                        Export your account data
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteModalOpen(true)}
                    className="flex items-start gap-3 rounded-xl border border-status-error/30 bg-bg-main p-3.5 text-left transition-colors hover:border-status-error/60"
                  >
                    <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-status-error" />
                    <div>
                      <div className="text-xs font-semibold text-status-error">Delete Account</div>
                      <div className="mt-0.5 text-[11px] text-text-muted">
                        Permanently remove your account
                      </div>
                    </div>
                  </button>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'security' && (
        <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
          <section className="h-full min-w-0 rounded-2xl border border-border-subtle bg-bg-card p-5 lg:col-span-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold text-text-primary">
                Integration &amp; Environment Readiness
              </h2>
            </div>
            <p className="mt-1 text-xs text-text-secondary">
              Secrets are read exclusively from server-side environment variables and never exposed to the browser.
            </p>
            <div className="mt-4 divide-y divide-border-subtle text-xs">
              {[
                {
                  name: 'Razorpay Checkout Keys',
                  configured: integrations?.razorpayConfigured,
                  fallback: 'Reconciliation mode ready (set RAZORPAY_KEY_ID & SECRET)',
                },
                {
                  name: 'Razorpay Webhook Signature',
                  configured: integrations?.razorpayWebhookConfigured,
                  fallback: 'Set RAZORPAY_WEBHOOK_SECRET in server environment',
                },
                {
                  name: 'S3 / Cloudflare R2 Object Storage',
                  configured: integrations?.storageConfigured,
                  fallback: 'Using local signed upload storage (/uploads/products)',
                },
                {
                  name: 'Resend Transactional Email',
                  configured: integrations?.emailConfigured,
                  fallback: 'Tracking & PO emails logged until RESEND_API_KEY is set',
                },
              ].map((item) => (
                <div key={item.name} className="flex items-start justify-between gap-3 py-3">
                  <div>
                    <div className="font-medium text-text-primary">{item.name}</div>
                    <div className="mt-0.5 text-[11px] text-text-muted">
                      {item.configured ? 'Configured via server secrets' : item.fallback}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      item.configured
                        ? 'border-status-success/40 bg-status-success/15 text-status-success'
                        : 'border-border-subtle bg-bg-card-secondary text-text-secondary'
                    }`}
                  >
                    {item.configured ? 'Connected' : 'Standby'}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="flex h-full min-w-0 flex-col justify-between space-y-4 rounded-2xl border border-border-subtle bg-bg-card p-5 lg:col-span-6">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" />
              <h2 className="text-base font-semibold text-text-primary">Active Platform Safeguards</h2>
            </div>
            <ul className="space-y-2.5 text-xs text-text-secondary">
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" />
                <span>HttpOnly + SameSite=None + Partitioned JWT session cookies</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" />
                <span>Role enforcement (customer tokens receive HTTP 403 on admin APIs)</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" />
                <span>Server-side scrypt salted password hashing &amp; CSRF origin checks</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" />
                <span>Paid-only gating enforced before supplier PO dispatch</span>
              </li>
            </ul>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setPasswordModalOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main hover:bg-primary-light"
              >
                <KeyRound className="h-4 w-4" />
                Change Password
              </button>
            </div>
          </section>
        </div>
      )}

      {activeTab === 'notifications' && (
        <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold text-text-primary">
              Operational Alerts &amp; Automation
            </h2>
          </div>
          <p className="mt-1 text-xs text-text-secondary">
            Configure when ShopVerse raises operational alerts and supplier automation triggers.
          </p>

          <form
            className="mt-4 space-y-3 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              storeMutation.mutate();
            }}
          >
            {[
              {
                key: 'notifyOnUnfulfilledOrders' as const,
                title: 'Highlight paid unfulfilled orders',
                desc: 'Show attention counter on Orders navigation when paid orders await dispatch',
              },
              {
                key: 'notifyOnOutOfStock' as const,
                title: 'Supplier SKU unavailability alerts',
                desc: 'Raise notification when a linked supplier variant becomes out of stock',
              },
              {
                key: 'notifyOnRtoReturn' as const,
                title: 'RTO & return escalation alerts',
                desc: 'Notify admin immediately on courier Return-to-Origin shipments',
              },
              {
                key: 'autoForwardPaidOrders' as const,
                title: 'Auto-stage verified paid orders for supplier dispatch',
                desc: 'Automatically queue verified Razorpay payments for supplier fulfillment',
              },
            ].map((item) => (
              <label
                key={item.key}
                className="flex items-center justify-between gap-4 rounded-xl border border-border-subtle bg-bg-main p-4"
              >
                <div>
                  <div className="font-semibold text-text-primary">{item.title}</div>
                  <div className="mt-0.5 text-[11px] text-text-muted">{item.desc}</div>
                </div>
                <input
                  type="checkbox"
                  checked={storeForm[item.key]}
                  onChange={(e) => setStoreForm({ ...storeForm, [item.key]: e.target.checked })}
                  className="h-4 w-4 accent-primary"
                />
              </label>
            ))}

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={storeMutation.isPending}
                className="rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-bg-main hover:bg-primary-light"
              >
                Save Notification Rules
              </button>
            </div>
          </form>
        </section>
      )}

      {activeTab === 'activity' && (
        <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold text-text-primary">Admin &amp; Operations Activity Log</h2>
          </div>
          <div className="mt-4 divide-y divide-border-subtle">
            {activityQuery.isLoading ? (
              <div className="py-6 text-xs text-text-muted">Loading audit events...</div>
            ) : (activityQuery.data?.entries ?? []).length === 0 ? (
              <div className="py-6 text-xs text-text-muted">No recent activity recorded.</div>
            ) : (
              (activityQuery.data?.entries ?? []).map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-col justify-between gap-2 py-3 text-xs sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="font-semibold text-text-primary">{entry.title}</div>
                    <div className="text-text-secondary">{entry.detail}</div>
                  </div>
                  <div className="tabular-nums text-right text-[11px] text-text-muted whitespace-nowrap">
                    <div>{entry.actor}</div>
                    <div>{new Date(entry.timestamp).toLocaleString('en-IN')}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      )}

      {activeTab === 'preferences' && (
        <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
          <div className="flex items-center gap-2">
            <Store className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold text-text-primary">
              Storefront &amp; GSTIN Preferences
            </h2>
          </div>

          <form
            className="mt-4 space-y-4 text-xs"
            onSubmit={(e) => {
              e.preventDefault();
              storeMutation.mutate();
            }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-text-secondary">Store Name</label>
                <input
                  required
                  value={storeForm.storeName}
                  onChange={(e) => setStoreForm({ ...storeForm, storeName: e.target.value })}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-secondary">Legal Entity</label>
                <input
                  required
                  value={storeForm.legalEntityName}
                  onChange={(e) => setStoreForm({ ...storeForm, legalEntityName: e.target.value })}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-secondary">Support Email</label>
                <input
                  type="email"
                  required
                  value={storeForm.supportEmail}
                  onChange={(e) => setStoreForm({ ...storeForm, supportEmail: e.target.value })}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-secondary">Support Phone</label>
                <input
                  required
                  value={storeForm.supportPhone}
                  onChange={(e) => setStoreForm({ ...storeForm, supportPhone: e.target.value })}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-secondary">GSTIN</label>
                <input
                  required
                  value={storeForm.gstin}
                  onChange={(e) => setStoreForm({ ...storeForm, gstin: e.target.value })}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 font-mono text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-secondary">Currency</label>
                <input
                  disabled
                  value="INR (₹)"
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main/50 px-3 text-text-muted"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-text-secondary">Business Address</label>
              <textarea
                rows={2}
                required
                value={storeForm.businessAddress}
                onChange={(e) => setStoreForm({ ...storeForm, businessAddress: e.target.value })}
                className="w-full rounded-xl border border-border-subtle bg-bg-main p-3 text-text-primary outline-none focus:border-primary"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={storeMutation.isPending}
                className="rounded-xl bg-primary px-5 py-2.5 text-xs font-semibold text-bg-main hover:bg-primary-light"
              >
                Save Store Preferences
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Change Password Modal */}
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Change Password</h2>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3 text-xs"
              onSubmit={(e) => {
                e.preventDefault();
                passwordMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-text-secondary">Current Password</label>
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-secondary">New Password (8+ chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="mb-1 block text-text-secondary">Confirm New Password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="h-10 w-full rounded-xl border border-border-subtle bg-bg-main px-3 text-text-primary outline-none focus:border-primary"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={passwordMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 font-semibold text-bg-main"
                >
                  Update Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Devices Modal */}
      {devicesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">Logged-in Devices</h2>
              <button
                type="button"
                onClick={() => setDevicesModalOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-primary/40 bg-bg-main p-3.5">
                <div className="flex items-center gap-3">
                  <Monitor className="h-5 w-5 text-primary" />
                  <div>
                    <div className="font-semibold text-text-primary">Current Browser Session</div>
                    <div className="text-[11px] text-text-muted">
                      HttpOnly Signed JWT · Last active {lastLoginLabel}
                    </div>
                  </div>
                </div>
                <span className="rounded-full bg-primary/20 px-2.5 py-0.5 text-[10px] font-semibold text-primary">
                  Active
                </span>
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setDevicesModalOpen(false)}
                className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Account Guard Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-2xl border border-status-error/40 bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-status-error">Delete Admin Account</h2>
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-text-secondary">
              ShopVerse requires at least one active store administrator to manage orders, supplier POs, and Razorpay reconciliations. To transfer ownership or rotate credentials, update your email or change your password instead.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main"
              >
                Keep Account Active
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
