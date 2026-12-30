import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Lock, LogOut, ShieldAlert } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { useEffect, useState, type ReactNode } from 'react';
import { apiFetch } from '../lib/api';
import type { PublicUser } from '../shared/types';

interface AuthStatusResponse {
  needsSetup: boolean;
  envPasscodeActive: boolean;
  user: PublicUser | null;
}

export function AuthGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const resetFormFields = () => {
    setName('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setFormError(null);
  };

  const authQuery = useQuery({
    queryKey: ['auth-status'],
    queryFn: async () => {
      if (typeof window !== 'undefined' && window.location.hash.includes('token=')) {
        const hashParams = new URLSearchParams(window.location.hash.slice(1));
        const ssoToken = hashParams.get('token');
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        if (ssoToken) {
          try {
            await apiFetch('/api/auth/sso-exchange', {
              method: 'POST',
              body: JSON.stringify({ token: ssoToken }),
            });
          } catch {
            // If SSO token is invalid/expired, fall back to normal /api/auth/status check
          }
        }
      }
      return apiFetch<AuthStatusResponse>('/api/auth/status');
    },
    retry: false,
  });

  const setupMutation = useMutation({
    mutationFn: (payload: { name: string; email: string; password: string }) =>
      apiFetch<{ user: PublicUser }>('/api/auth/setup-admin', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      resetFormFields();
      queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const loginMutation = useMutation({
    mutationFn: (payload: { email: string; password: string }) =>
      apiFetch<{ user: PublicUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      resetFormFields();
      queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
    onError: (err: Error) => setFormError(err.message),
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiFetch('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      resetFormFields();
      queryClient.setQueryData<AuthStatusResponse>(['auth-status'], (prev) =>
        prev
          ? { ...prev, user: null }
          : { needsSetup: false, envPasscodeActive: false, user: null },
      );
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth-status',
      });
      void queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
  });

  useEffect(() => {
    if (authQuery.data && !authQuery.data.user) {
      resetFormFields();
    }
  }, [authQuery.data?.user]);

  if (authQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-main p-6">
        <div className="w-full max-w-md space-y-4 rounded-2xl border border-border-subtle bg-bg-card p-8">
          <div className="h-8 w-40 animate-pulse rounded-lg bg-bg-card-secondary" />
          <div className="h-4 w-64 animate-pulse rounded bg-bg-card-secondary" />
          <div className="h-11 w-full animate-pulse rounded-xl bg-bg-card-secondary" />
          <div className="h-11 w-full animate-pulse rounded-xl bg-bg-card-secondary" />
        </div>
      </div>
    );
  }

  if (authQuery.isError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-main p-6">
        <div className="w-full max-w-md rounded-2xl border border-status-error/40 bg-bg-card p-8 text-center">
          <p className="text-base font-semibold text-text-primary">Unable to verify admin session</p>
          <p className="mt-2 text-sm text-text-secondary">
            Check that the backend server is running and retry.
          </p>
          <button
            type="button"
            onClick={() => authQuery.refetch()}
            className="mt-5 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-bg-main hover:bg-primary-light"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const status = authQuery.data;

  // Customer accounts are explicitly blocked from the admin console (HTTP 403 defense in depth)
  if (status?.user && status.user.role !== 'admin') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg-main p-6">
        <div className="w-full max-w-md rounded-2xl border border-status-error/40 bg-bg-card p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-status-error/15 text-status-error">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold text-text-primary">Admin Access Required</h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Signed in as <span className="font-medium text-text-primary">{status.user.email}</span>{' '}
            (Customer). Customer accounts cannot access ShopVerse administration routes.
          </p>
          <button
            type="button"
            onClick={() => logoutMutation.mutate()}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2.5 text-sm font-medium text-text-primary hover:border-primary/40"
          >
            <LogOut className="h-4 w-4" />
            Sign Out &amp; Switch Account
          </button>
        </div>
      </div>
    );
  }

  if (status?.user && status.user.role === 'admin') {
    return <>{children}</>;
  }

  const isFirstRunSetup = Boolean(status?.needsSetup);

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg-main p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-border-subtle bg-bg-card p-6 sm:p-8">
        <BrandLogo size="lg" />

        <h1 className="mt-6 text-2xl font-semibold text-text-primary">
          {isFirstRunSetup ? 'Claim Store Admin Account' : 'Admin Sign In'}
        </h1>
        <p className="mt-1.5 text-sm text-text-secondary">
          {isFirstRunSetup
            ? 'Set up the primary ShopVerse administrator credentials. This one-time setup locks automatically once claimed.'
            : 'Sign in with your administrator credentials to manage orders, suppliers, and catalog.'}
        </p>

        {formError && (
          <div className="mt-4 rounded-xl border border-status-error/40 bg-status-error/10 px-3.5 py-2.5 text-sm text-status-error">
            {formError}
          </div>
        )}

        {isFirstRunSetup ? (
          <form
            className="mt-6 space-y-4"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              if (password.length < 8) {
                setFormError('Password must be at least 8 characters.');
                return;
              }
              if (password !== confirmPassword) {
                setFormError('Passwords do not match.');
                return;
              }
              setupMutation.mutate({ name, email, password });
            }}
          >
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                Admin Full Name
              </label>
              <input
                type="text"
                name="admin-setup-name"
                autoComplete="off"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-bg-main px-3.5 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                placeholder="Aarav Mehta"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                Admin Email
              </label>
              <input
                type="email"
                name="admin-setup-email"
                autoComplete="off"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-bg-main px-3.5 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                placeholder="admin@shopverse.in"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                Admin Password (min. 8 characters)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="admin-setup-password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main py-2.5 pl-3.5 pr-10 text-sm text-text-primary outline-none focus:border-primary"
                  placeholder="Create a strong password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 z-10 -translate-y-1/2 cursor-pointer p-1 text-text-secondary transition-colors hover:text-primary"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                Confirm Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="admin-setup-confirm-password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main py-2.5 pl-3.5 pr-10 text-sm text-text-primary outline-none focus:border-primary"
                  placeholder="Repeat password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 z-10 -translate-y-1/2 cursor-pointer p-1 text-text-secondary transition-colors hover:text-primary"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={setupMutation.isPending}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-bg-main transition-colors hover:bg-primary-light disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {setupMutation.isPending ? 'Securing Admin Account...' : 'Create Admin Account'}
            </button>
          </form>
        ) : (
          <form
            className="mt-6 space-y-4"
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              setFormError(null);
              loginMutation.mutate({ email, password });
            }}
          >
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                Email Address
              </label>
              <input
                type="email"
                name="admin-login-email"
                autoComplete="off"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-border-subtle bg-bg-main px-3.5 py-2.5 text-sm text-text-primary outline-none focus:border-primary"
                placeholder="admin@shopverse.in"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-text-secondary">
                Password {status?.envPasscodeActive ? 'or Admin Passcode' : ''}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="admin-login-password"
                  autoComplete="new-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-border-subtle bg-bg-main py-2.5 pl-3.5 pr-10 text-sm text-text-primary outline-none focus:border-primary"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 z-10 -translate-y-1/2 cursor-pointer p-1 text-text-secondary transition-colors hover:text-primary"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={loginMutation.isPending}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-bg-main transition-colors hover:bg-primary-light disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {loginMutation.isPending ? 'Signing In...' : 'Sign In to Dashboard'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
