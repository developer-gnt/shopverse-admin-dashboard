import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  Bell,
  Boxes,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Home,
  Layers,
  LogOut,
  MapPin,
  Menu,
  Package,
  RotateCcw,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Star,
  Tag,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { apiFetch } from '../lib/api';
import { getInitials } from '../shared/format';
import type {
  AdminNotification,
  DashboardOverviewResponse,
  OrderRecord,
  ProductRecord,
  PublicUser,
} from '../shared/types';
import { DATE_RANGE_LABELS, useUiStore, type DateRangeOption } from '../store/useUiStore';

interface SearchResponse {
  orders: OrderRecord[];
  products: ProductRecord[];
  customers: PublicUser[];
}

export function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    sidebarCollapsed,
    tableDensity,
    highContrast,
    mobileDrawerOpen,
    dateRange,
    toggleSidebar,
    setTableDensity,
    toggleHighContrast,
    setMobileDrawerOpen,
    setDateRange,
    addToast,
  } = useUiStore();

  const [productsMenuOpen, setProductsMenuOpen] = useState(
    location.pathname.startsWith('/admin/products')
  );
  const [inventoryMenuOpen, setInventoryMenuOpen] = useState(
    location.pathname.startsWith('/admin/inventory')
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const dateRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname, setMobileDrawerOpen]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (searchRef.current && !searchRef.current.contains(target)) setSearchFocused(false);
      if (dateRef.current && !dateRef.current.contains(target)) setDateOpen(false);
      if (notifRef.current && !notifRef.current.contains(target)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setProfileOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const authStatus = useQuery({
    queryKey: ['auth-status'],
    queryFn: () => apiFetch<{ user: PublicUser | null }>('/api/auth/status'),
  });

  const overviewQuery = useQuery({
    queryKey: ['dashboard-overview', dateRange],
    queryFn: () =>
      apiFetch<DashboardOverviewResponse>(`/api/admin/dashboard/overview?range=${dateRange}`),
  });

  const notifQuery = useQuery({
    queryKey: ['admin-notifications'],
    queryFn: () => apiFetch<{ notifications: AdminNotification[] }>('/api/admin/notifications'),
  });

  const searchQuery = useQuery({
    queryKey: ['admin-global-search', searchTerm],
    queryFn: () =>
      apiFetch<SearchResponse>(`/api/admin/search?q=${encodeURIComponent(searchTerm)}`),
    enabled: searchTerm.trim().length >= 2,
  });

  const logoutMutation = useMutation({
    mutationFn: () => apiFetch('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      queryClient.clear();
      addToast('info', 'Signed out of ShopVerse Admin.');
      queryClient.invalidateQueries({ queryKey: ['auth-status'] });
    },
  });

  const adminUser = authStatus.data?.user;
  const attentionCount = overviewQuery.data?.attentionCount ?? 0;
  const openReturnsCount = overviewQuery.data?.openReturnsCount ?? 0;
  const notifications = notifQuery.data?.notifications ?? [];

  const navItems = [
    { to: '/admin', label: 'Dashboard', icon: Home, end: true },
    {
      to: '/admin/orders',
      label: 'Orders',
      icon: ShoppingBag,
      badge: attentionCount > 0 ? attentionCount : undefined,
    },
    { to: '/admin/products', label: 'Products', icon: Package, hasSubmenu: true },
    { to: '/admin/categories', label: 'Categories', icon: Layers },
    { to: '/admin/inventory', label: 'Inventory', icon: Boxes, hasInventorySubmenu: true },
    { to: '/admin/customers', label: 'Customers', icon: Users },
    { to: '/admin/abandoned-carts', label: 'Abandoned Carts', icon: ShoppingCart },
    { to: '/admin/promotions', label: 'Promotions', icon: Tag },
    { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
    { to: '/admin/reviews', label: 'Reviews', icon: Star },
    {
      to: '/admin/returns',
      label: 'Returns & Refunds',
      icon: RotateCcw,
      badge: openReturnsCount > 0 ? openReturnsCount : undefined,
    },
    { to: '/admin/suppliers', label: 'Suppliers', icon: Truck },
    { to: '/admin/shipping', label: 'Shipping & Logistics', icon: MapPin },
    { to: '/admin/settings', label: 'Settings', icon: Settings },
  ];

  const SidebarContent = (
    <div className="flex h-full flex-col bg-bg-sidebar">
      {/* Brand Row */}
      <div className="flex h-[72px] items-center justify-between border-b border-border-subtle px-4">
        <Link to="/admin" className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-primary">
            <ShoppingBag className="h-4.5 w-4.5" />
          </div>
          {!sidebarCollapsed && (
            <span className="truncate text-lg font-bold tracking-tight whitespace-nowrap">
              <span className="text-text-primary">Shop</span>
              <span className="text-primary">Verse</span>
            </span>
          )}
        </Link>

        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-bg-card text-text-secondary transition-colors hover:border-primary/50 hover:text-text-primary lg:inline-flex"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setMobileDrawerOpen(false)}
          aria-label="Close navigation menu"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-bg-card text-text-secondary lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Admin Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          if (item.hasSubmenu) {
            const isProductsActive = location.pathname.startsWith('/admin/products');
            return (
              <div key={item.to} className="space-y-1">
                <div
                  className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    isProductsActive
                      ? 'bg-primary-muted/35 text-text-primary'
                      : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                  }`}
                >
                  <NavLink
                    to={item.to}
                    className="flex min-w-0 flex-1 items-center gap-3 whitespace-nowrap"
                  >
                    <Icon
                      className={`h-4.5 w-4.5 shrink-0 ${
                        isProductsActive ? 'text-primary' : 'text-text-secondary'
                      }`}
                    />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                  {!sidebarCollapsed && (
                    <button
                      type="button"
                      onClick={() => setProductsMenuOpen((v) => !v)}
                      aria-label="Toggle products submenu"
                      className="rounded p-0.5 text-text-muted hover:text-text-primary"
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${
                          productsMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </div>

                {!sidebarCollapsed && productsMenuOpen && (
                  <div className="ml-4 space-y-1 rounded-xl bg-bg-card/50 p-1.5">
                    <NavLink
                      to="/admin/products"
                      end
                      className={({ isActive }) => {
                        const params = new URLSearchParams(location.search);
                        const isSubAction = params.has('new') || params.has('import');
                        return `flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                          isActive && !isSubAction
                            ? 'bg-bg-card-secondary text-text-primary'
                            : 'text-text-muted hover:text-text-primary'
                        }`;
                      }}
                    >
                      {({ isActive }) => {
                        const params = new URLSearchParams(location.search);
                        const isSubAction = params.has('new') || params.has('import');
                        return (
                          <>
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                isActive && !isSubAction ? 'bg-primary' : 'bg-text-muted'
                              }`}
                            />
                            <span>All Products</span>
                          </>
                        );
                      }}
                    </NavLink>
                    <NavLink
                      to="/admin/products?new=1"
                      className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-text-muted transition-colors hover:text-text-primary"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-text-muted" />
                      <span>Add Product</span>
                    </NavLink>
                    <NavLink
                      to="/admin/products/variants"
                      className={({ isActive }) =>
                        `flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-bg-card-secondary text-text-primary'
                            : 'text-text-muted hover:text-text-primary'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive ? 'bg-primary' : 'bg-text-muted'
                            }`}
                          />
                          <span>Product Variants</span>
                        </>
                      )}
                    </NavLink>
                    <NavLink
                      to="/admin/products?import=1"
                      className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-text-muted transition-colors hover:text-text-primary"
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-text-muted" />
                      <span>Import / Export</span>
                    </NavLink>
                  </div>
                )}
              </div>
            );
          }

          if ('hasInventorySubmenu' in item && item.hasInventorySubmenu) {
            const isInventoryActive = location.pathname.startsWith('/admin/inventory');
            const currentTab = new URLSearchParams(location.search).get('tab');
            const isHistory = location.pathname === '/admin/inventory/history';
            const isAllInventory =
              location.pathname === '/admin/inventory' &&
              currentTab !== 'low_stock' &&
              currentTab !== 'out_of_stock';
            const isLowStock =
              location.pathname === '/admin/inventory' && currentTab === 'low_stock';
            const isOutOfStock =
              location.pathname === '/admin/inventory' && currentTab === 'out_of_stock';

            return (
              <div key={item.to} className="space-y-1">
                <div
                  className={`flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                    isInventoryActive
                      ? 'bg-primary-muted/35 text-text-primary'
                      : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                  }`}
                >
                  <NavLink
                    to={item.to}
                    className="flex min-w-0 flex-1 items-center gap-3 whitespace-nowrap"
                  >
                    <Icon
                      className={`h-4.5 w-4.5 shrink-0 ${
                        isInventoryActive ? 'text-primary' : 'text-text-secondary'
                      }`}
                    />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                  {!sidebarCollapsed && (
                    <button
                      type="button"
                      onClick={() => setInventoryMenuOpen((v) => !v)}
                      aria-label="Toggle inventory submenu"
                      className="rounded p-0.5 text-text-muted hover:text-text-primary"
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform ${
                          inventoryMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                  )}
                </div>

                {!sidebarCollapsed && inventoryMenuOpen && (
                  <div className="ml-4 space-y-1 rounded-xl bg-bg-card/50 p-1.5">
                    <NavLink
                      to="/admin/inventory"
                      className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        isAllInventory
                          ? 'bg-bg-card-secondary text-text-primary'
                          : 'text-text-muted hover:text-text-primary'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isAllInventory ? 'bg-primary' : 'bg-text-muted'
                        }`}
                      />
                      <span>All Inventory</span>
                    </NavLink>
                    <NavLink
                      to="/admin/inventory?tab=low_stock"
                      className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        isLowStock
                          ? 'bg-bg-card-secondary text-text-primary'
                          : 'text-text-muted hover:text-text-primary'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isLowStock ? 'bg-status-warning' : 'bg-text-muted'
                        }`}
                      />
                      <span>Low Stock</span>
                    </NavLink>
                    <NavLink
                      to="/admin/inventory?tab=out_of_stock"
                      className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        isOutOfStock
                          ? 'bg-bg-card-secondary text-text-primary'
                          : 'text-text-muted hover:text-text-primary'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isOutOfStock ? 'bg-status-error' : 'bg-text-muted'
                        }`}
                      />
                      <span>Out of Stock</span>
                    </NavLink>
                    <NavLink
                      to="/admin/inventory/history"
                      className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                        isHistory
                          ? 'bg-bg-card-secondary text-text-primary'
                          : 'text-text-muted hover:text-text-primary'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isHistory ? 'bg-primary' : 'bg-text-muted'
                        }`}
                      />
                      <span>Stock History</span>
                    </NavLink>
                  </div>
                )}
              </div>
            );
          }

          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              title={sidebarCollapsed ? item.label : undefined}
              className={({ isActive }) =>
                `flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-primary-muted/35 text-text-primary'
                    : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon
                      className={`h-4.5 w-4.5 shrink-0 ${
                        isActive ? 'text-primary' : 'text-text-secondary'
                      }`}
                    />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>
                  {!sidebarCollapsed && item.badge !== undefined && (
                    <span className="tabular-nums inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-status-error px-1.5 text-[11px] font-semibold text-white">
                      {item.badge > 99 ? '99+' : item.badge}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {/* Bottom Logout */}
      <div className="border-t border-border-subtle p-3">
        <button
          type="button"
          onClick={() => logoutMutation.mutate()}
          disabled={logoutMutation.isPending}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-card-secondary hover:text-text-primary"
        >
          <LogOut className="h-4.5 w-4.5 shrink-0" />
          {!sidebarCollapsed && <span>Logout</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen overflow-x-clip bg-bg-main text-text-primary">
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`no-print hidden shrink-0 border-r border-border-subtle transition-all duration-200 lg:sticky lg:top-0 lg:block lg:h-screen ${
          sidebarCollapsed ? 'lg:w-[76px]' : 'lg:w-[270px]'
        }`}
      >
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileDrawerOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65"
            onClick={() => setMobileDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-[270px] border-r border-border-subtle bg-bg-sidebar">
            {SidebarContent}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Sticky Navigation Header */}
        <header className="no-print sticky top-0 z-30 flex h-[72px] items-center justify-between gap-3 border-b border-border-subtle bg-bg-header px-4 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card text-text-secondary hover:text-text-primary lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Global Search */}
            <div ref={searchRef} className="relative min-w-0 w-full max-w-md">
              <div className="flex items-center rounded-xl border border-border-subtle bg-bg-card px-3.5 py-2 focus-within:border-primary/60">
                <input
                  type="search"
                  value={searchTerm}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setSearchFocused(true);
                  }}
                  placeholder="Search orders, products, customers..."
                  className="w-full bg-transparent text-sm text-text-primary placeholder:text-text-muted outline-none"
                />
                <Search className="ml-2 h-4 w-4 shrink-0 text-text-muted" />
              </div>

              {searchFocused && searchTerm.trim().length >= 2 && (
                <div className="absolute right-0 left-0 z-40 mt-2 max-h-96 overflow-y-auto rounded-xl border border-border-subtle bg-bg-card p-2 shadow-xl">
                  {searchQuery.isLoading ? (
                    <div className="px-3 py-4 text-xs text-text-muted">Searching catalog &amp; orders...</div>
                  ) : (
                    (() => {
                      const d = searchQuery.data;
                      const empty =
                        !d ||
                        (d.orders.length === 0 &&
                          d.products.length === 0 &&
                          d.customers.length === 0);
                      if (empty) {
                        return (
                          <div className="px-3 py-4 text-xs text-text-muted">
                            No orders, products, SKUs, or customers match &ldquo;{searchTerm}&rdquo;.
                          </div>
                        );
                      }
                      return (
                        <div className="space-y-2">
                          {d.orders.length > 0 && (
                            <div>
                              <div className="px-2.5 py-1 text-[11px] font-medium text-text-muted">
                                Orders
                              </div>
                              {d.orders.map((o) => (
                                <button
                                  key={o.id}
                                  type="button"
                                  onClick={() => {
                                    setSearchFocused(false);
                                    navigate(`/admin/orders/${o.id}`);
                                  }}
                                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-bg-card-secondary"
                                >
                                  <span className="font-mono font-medium text-primary">
                                    {o.orderNumber}
                                  </span>
                                  <span className="truncate pl-2 text-text-secondary">
                                    {o.customerName}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          {d.products.length > 0 && (
                            <div>
                              <div className="px-2.5 py-1 text-[11px] font-medium text-text-muted">
                                Products &amp; SKUs
                              </div>
                              {d.products.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    setSearchFocused(false);
                                    navigate(`/admin/products?q=${encodeURIComponent(p.title)}`);
                                  }}
                                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-bg-card-secondary"
                                >
                                  <span className="truncate font-medium text-text-primary">
                                    {p.title}
                                  </span>
                                  <span className="pl-2 text-text-muted">Product</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {d.customers.length > 0 && (
                            <div>
                              <div className="px-2.5 py-1 text-[11px] font-medium text-text-muted">
                                Customers
                              </div>
                              {d.customers.map((c) => (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    setSearchFocused(false);
                                    navigate(`/admin/customers?q=${encodeURIComponent(c.email)}`);
                                  }}
                                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs hover:bg-bg-card-secondary"
                                >
                                  <span className="truncate font-medium text-text-primary">
                                    {c.name}
                                  </span>
                                  <span className="truncate pl-2 text-text-muted">{c.email}</span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Header Controls */}
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Date Range Selector */}
            <div ref={dateRef} className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setDateOpen((v) => !v)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-border-subtle bg-bg-card px-3 text-xs font-medium text-text-primary transition-colors hover:border-primary/40 whitespace-nowrap"
              >
                <Calendar className="h-4 w-4 text-text-secondary" />
                <span>{DATE_RANGE_LABELS[dateRange]}</span>
                <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
              </button>

              {dateOpen && (
                <div className="absolute right-0 z-40 mt-2 w-44 rounded-xl border border-border-subtle bg-bg-card p-1.5 shadow-xl">
                  {(['7d', '30d', '90d', '1y'] as DateRangeOption[]).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setDateRange(opt);
                        setDateOpen(false);
                      }}
                      className={`flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                        dateRange === opt
                          ? 'bg-primary/15 text-primary'
                          : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                      }`}
                    >
                      {DATE_RANGE_LABELS[opt]}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="View operational alerts"
                className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border-subtle bg-bg-card text-text-secondary transition-colors hover:border-primary/40 hover:text-text-primary"
              >
                <Bell className="h-4.5 w-4.5" />
                {notifications.length > 0 && (
                  <span
                    aria-label={`${notifications.length} unread notifications`}
                    className="absolute top-2 right-2 h-2 w-2 rounded-full bg-primary"
                  />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-border-subtle bg-bg-card p-3 shadow-xl">
                  <div className="flex items-center justify-between border-b border-border-subtle pb-2">
                    <span className="text-xs font-semibold text-text-primary">
                      Operational Alerts
                    </span>
                    <span className="tabular-nums text-[11px] text-text-muted">
                      {notifications.length} active
                    </span>
                  </div>
                  <div className="mt-2 max-h-72 space-y-1.5 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-text-muted">
                        All paid orders and supplier SKUs are up to date.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            navigate(n.href);
                          }}
                          className="block w-full rounded-lg border border-transparent p-2 text-left transition-colors hover:border-border-subtle hover:bg-bg-card-secondary"
                        >
                          <div className="text-xs font-medium text-text-primary">{n.title}</div>
                          <div className="mt-0.5 text-[11px] text-text-secondary">
                            {n.description}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Admin Profile Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((v) => !v)}
                className="flex h-10 items-center gap-2.5 rounded-xl border border-border-subtle bg-bg-card px-2.5 text-left transition-colors hover:border-primary/40"
              >
                {adminUser?.avatarUrl ? (
                  <img
                    src={adminUser.avatarUrl}
                    alt={adminUser.name}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 shrink-0 rounded-full object-cover"
                  />
                ) : (
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-bg-card-secondary text-xs font-semibold text-primary">
                    {getInitials(adminUser?.name || 'Admin')}
                  </div>
                )}
                <div className="hidden max-w-[130px] leading-tight sm:block">
                  <div className="truncate text-xs font-semibold text-text-primary">
                    {adminUser?.name || 'Admin'}
                  </div>
                  <div className="text-[11px] text-text-muted">Admin</div>
                </div>
                <ChevronDown className="hidden h-3.5 w-3.5 text-text-muted sm:block" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 z-40 mt-2 w-56 rounded-xl border border-border-subtle bg-bg-card p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/admin/settings#profile');
                    }}
                    className="flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-medium text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                  >
                    My Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      navigate('/admin/settings');
                    }}
                    className="flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-medium text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                  >
                    Account Settings
                  </button>
                  <div className="my-1 border-t border-border-subtle" />
                  <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                    Display Preferences
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setTableDensity(tableDensity === 'compact' ? 'comfortable' : 'compact')
                    }
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                  >
                    <span>Compact Tables</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        tableDensity === 'compact'
                          ? 'bg-primary/20 text-primary'
                          : 'bg-bg-card-secondary text-text-muted'
                      }`}
                    >
                      {tableDensity === 'compact' ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={toggleHighContrast}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                  >
                    <span>High Contrast</span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                        highContrast
                          ? 'bg-primary/20 text-primary'
                          : 'bg-bg-card-secondary text-text-muted'
                      }`}
                    >
                      {highContrast ? 'ON' : 'OFF'}
                    </span>
                  </button>
                  <div className="my-1 border-t border-border-subtle" />
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      logoutMutation.mutate();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-status-error hover:bg-status-error/10"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Logout
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
