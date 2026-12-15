import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Calculator,
  CheckCircle2,
  ClipboardList,
  Globe,
  MapPin,
  PackageCheck,
  Pencil,
  Plus,
  Printer,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { apiFetch } from '../lib/api';
import { formatINR, formatNumberIN } from '../shared/format';
import type {
  CourierPartnerRecord,
  OrderWithItems,
  ShippingRateType,
  ShippingZoneRecord,
} from '../shared/types';
import { useUiStore } from '../store/useUiStore';

interface ShippingResponse {
  zones: ShippingZoneRecord[];
  couriers: CourierPartnerRecord[];
  dispatchOrders: OrderWithItems[];
}

interface RateCalcResult {
  serviceable: boolean;
  zone: ShippingZoneRecord | null;
  shippingPaise: number;
  freeShippingApplied: boolean;
  reason: string;
}

export function ShippingPage() {
  const queryClient = useQueryClient();
  const { addToast } = useUiStore();

  const [activeTab, setActiveTab] = useState<'zones' | 'couriers' | 'manifests'>('zones');

  // Zone modal state
  const [zoneModalOpen, setZoneModalOpen] = useState(false);
  const [editingZone, setEditingZone] = useState<ShippingZoneRecord | null>(null);
  const [zoneName, setZoneName] = useState('');
  const [zoneType, setZoneType] = useState<'domestic' | 'international'>('domestic');
  const [zoneRegions, setZoneRegions] = useState('');
  const [zonePincodes, setZonePincodes] = useState('');
  const [zoneRateType, setZoneRateType] = useState<ShippingRateType>('flat');
  const [zoneFlatRupees, setZoneFlatRupees] = useState('49');
  const [zonePerKgRupees, setZonePerKgRupees] = useState('35');
  const [zoneFreeRupees, setZoneFreeRupees] = useState('1999');
  const [zoneEstDays, setZoneEstDays] = useState('2–4 business days');
  const [zoneActive, setZoneActive] = useState(true);

  // Rate calculator state
  const [calcPin, setCalcPin] = useState('400001');
  const [calcState, setCalcState] = useState('Maharashtra');
  const [calcOrderRupees, setCalcOrderRupees] = useState('1499');
  const [calcWeightKg, setCalcWeightKg] = useState('1.5');
  const [calcResult, setCalcResult] = useState<RateCalcResult | null>(null);

  // Bulk labels & manifests state
  const [manifestFilter, setManifestFilter] = useState<'all' | 'awaiting_awb'>('all');
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [selectedCourierId, setSelectedCourierId] = useState('');
  const [printPreviewMode, setPrintPreviewMode] = useState<'labels' | 'manifest' | null>(null);

  const shippingQuery = useQuery({
    queryKey: ['shipping-logistics'],
    queryFn: () => apiFetch<ShippingResponse>('/api/admin/shipping'),
  });

  const zones = shippingQuery.data?.zones ?? [];
  const couriers = shippingQuery.data?.couriers ?? [];
  const dispatchOrders = shippingQuery.data?.dispatchOrders ?? [];
  const effectiveCourierId =
    selectedCourierId || couriers.find((c) => c.isDefault)?.id || couriers[0]?.id || '';

  const saveZoneMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: zoneName.trim(),
        zoneType,
        regions: zoneRegions
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        pincodePrefixes: zonePincodes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        rateType: zoneRateType,
        flatRatePaise: Math.max(0, Math.round(Number(zoneFlatRupees || 0) * 100)),
        perKgRatePaise: Math.max(0, Math.round(Number(zonePerKgRupees || 0) * 100)),
        freeShippingThresholdPaise:
          zoneFreeRupees.trim() === ''
            ? null
            : Math.max(0, Math.round(Number(zoneFreeRupees) * 100)),
        estimatedDays: zoneEstDays.trim(),
        isActive: zoneActive,
      };
      if (editingZone) {
        return apiFetch(`/api/admin/shipping/zones/${editingZone.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/api/admin/shipping/zones', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      addToast('success', editingZone ? 'Shipping zone updated.' : 'Shipping zone created.');
      setZoneModalOpen(false);
      queryClient.invalidateQueries({ queryKey: ['shipping-logistics'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const deleteZoneMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/admin/shipping/zones/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      addToast('info', 'Shipping zone deleted.');
      queryClient.invalidateQueries({ queryKey: ['shipping-logistics'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const calcMutation = useMutation({
    mutationFn: () =>
      apiFetch<RateCalcResult>('/api/admin/shipping/calculate', {
        method: 'POST',
        body: JSON.stringify({
          pincode: calcPin.trim(),
          state: calcState.trim(),
          orderTotalPaise: Math.max(0, Math.round(Number(calcOrderRupees || 0) * 100)),
          weightKg: Math.max(0.1, Number(calcWeightKg || 1)),
        }),
      }),
    onSuccess: (res) => setCalcResult(res),
    onError: (err: Error) => addToast('error', err.message),
  });

  const updateCourierMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      apiFetch(`/api/admin/shipping/couriers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      addToast('success', 'Courier partner settings updated.');
      queryClient.invalidateQueries({ queryKey: ['shipping-logistics'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const assignAwbMutation = useMutation({
    mutationFn: (orderIds: string[]) =>
      apiFetch<{ updatedCount: number }>('/api/admin/shipping/assign-awb', {
        method: 'POST',
        body: JSON.stringify({ orderIds, courierId: effectiveCourierId }),
      }),
    onSuccess: (res) => {
      addToast('success', `Assigned AWB tracking to ${res.updatedCount} order(s).`);
      queryClient.invalidateQueries({ queryKey: ['shipping-logistics'] });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    onError: (err: Error) => addToast('error', err.message),
  });

  const openCreateZone = () => {
    setEditingZone(null);
    setZoneName('');
    setZoneType('domestic');
    setZoneRegions('');
    setZonePincodes('');
    setZoneRateType('flat');
    setZoneFlatRupees('49');
    setZonePerKgRupees('35');
    setZoneFreeRupees('1999');
    setZoneEstDays('2–4 business days');
    setZoneActive(true);
    setZoneModalOpen(true);
  };

  const openEditZone = (z: ShippingZoneRecord) => {
    setEditingZone(z);
    setZoneName(z.name);
    setZoneType(z.zoneType);
    setZoneRegions(z.regions.join(', '));
    setZonePincodes(z.pincodePrefixes.join(', '));
    setZoneRateType(z.rateType);
    setZoneFlatRupees((z.flatRatePaise / 100).toFixed(0));
    setZonePerKgRupees((z.perKgRatePaise / 100).toFixed(0));
    setZoneFreeRupees(
      z.freeShippingThresholdPaise !== null
        ? (z.freeShippingThresholdPaise / 100).toFixed(0)
        : ''
    );
    setZoneEstDays(z.estimatedDays);
    setZoneActive(z.isActive);
    setZoneModalOpen(true);
  };

  const visibleDispatchOrders =
    manifestFilter === 'awaiting_awb'
      ? dispatchOrders.filter((o) => !o.trackingNumber)
      : dispatchOrders;

  const toggleSelectAllOrders = () => {
    if (
      visibleDispatchOrders.length > 0 &&
      visibleDispatchOrders.every((o) => selectedOrderIds.has(o.id))
    ) {
      setSelectedOrderIds(new Set());
    } else {
      setSelectedOrderIds(new Set(visibleDispatchOrders.map((o) => o.id)));
    }
  };

  const toggleOrder = (id: string) => {
    const next = new Set(selectedOrderIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedOrderIds(next);
  };

  const selectedOrders = visibleDispatchOrders.filter((o) => selectedOrderIds.has(o.id));
  const activeZonesCount = zones.filter((z) => z.isActive).length;
  const activeCouriersCount = couriers.filter((c) => c.isActive).length;
  const pendingAwbCount = dispatchOrders.filter((o) => !o.trackingNumber).length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-text-primary sm:text-3xl">
            Shipping &amp; Logistics
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Manage delivery zones, pin-code serviceability, courier partners, AWB labels, and manifests
          </p>
        </div>

        {activeTab === 'zones' && (
          <button
            type="button"
            onClick={openCreateZone}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-semibold text-bg-main transition-colors hover:bg-primary-light whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Add Shipping Zone</span>
          </button>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => setActiveTab('zones')}
          aria-pressed={activeTab === 'zones'}
          className={`cursor-pointer rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            activeTab === 'zones'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-bg-main">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-medium text-text-secondary">Active Zones</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(activeZonesCount)} / {formatNumberIN(zones.length)}
              </div>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('couriers')}
          aria-pressed={activeTab === 'couriers'}
          className={`cursor-pointer rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            activeTab === 'couriers'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-primary">
              <Truck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-medium text-text-secondary">Active Couriers</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(activeCouriersCount)}
              </div>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('manifests');
            setManifestFilter('awaiting_awb');
          }}
          aria-pressed={activeTab === 'manifests' && manifestFilter === 'awaiting_awb'}
          className={`cursor-pointer rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            activeTab === 'manifests' && manifestFilter === 'awaiting_awb'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-status-warning">
              <Tag className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-medium text-text-secondary">Awaiting AWB</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(pendingAwbCount)}
              </div>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('manifests');
            setManifestFilter('all');
          }}
          aria-pressed={activeTab === 'manifests' && manifestFilter === 'all'}
          className={`cursor-pointer rounded-2xl border bg-bg-card p-5 text-left transition-colors ${
            activeTab === 'manifests' && manifestFilter === 'all'
              ? 'border-primary ring-1 ring-primary/40'
              : 'border-border-subtle hover:border-primary/40'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-card-secondary text-status-success">
              <PackageCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-medium text-text-secondary">Dispatchable Orders</div>
              <div className="mt-1 tabular-nums text-2xl font-bold text-text-primary">
                {formatNumberIN(dispatchOrders.length)}
              </div>
            </div>
          </div>
        </button>
      </div>

      {/* Tabs */}
      <div className="overflow-x-auto rounded-2xl border border-border-subtle bg-bg-card p-1.5">
        <div className="flex min-w-max items-center gap-1">
          {[
            { key: 'zones' as const, label: 'Shipping Zones & Rates', icon: Globe },
            { key: 'couriers' as const, label: 'Courier Partners', icon: Truck },
            { key: 'manifests' as const, label: 'Bulk Labels & Manifests', icon: ClipboardList },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-primary text-bg-main font-semibold'
                    : 'text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 1: Shipping Zones & Rate Calculator */}
      {activeTab === 'zones' && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="xl:col-span-2 overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                    <th className="pl-4 pr-3 py-3.5 align-middle">Zone</th>
                    <th className="px-3 py-3.5 align-middle">Regions / Pin Prefixes</th>
                    <th className="px-3 py-3.5 align-middle">Rate Rule</th>
                    <th className="px-3 py-3.5 text-right align-middle">Free Above</th>
                    <th className="px-3 py-3.5 text-center align-middle">Status</th>
                    <th className="pl-2 pr-4 py-3.5 text-right align-middle">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/70">
                  {shippingQuery.isLoading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i}>
                        <td colSpan={6} className="px-4 py-4">
                          <div className="h-11 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                        </td>
                      </tr>
                    ))
                  ) : zones.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-xs text-text-muted">
                        <div>No shipping zones configured yet.</div>
                        <button
                          type="button"
                          onClick={openCreateZone}
                          className="mt-3 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-bg-main hover:bg-primary-light"
                        >
                          Add Shipping Zone
                        </button>
                      </td>
                    </tr>
                  ) : (
                    zones.map((z) => (
                    <tr key={z.id} className="hover:bg-bg-card-secondary/40">
                      <td className="pl-4 pr-3 py-3.5 align-middle">
                        <div className="text-xs font-semibold text-text-primary">{z.name}</div>
                        <div className="mt-0.5 text-[11px] text-text-muted capitalize">
                          {z.zoneType} · {z.estimatedDays}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-middle text-xs text-text-secondary">
                        <div className="max-w-[200px] truncate" title={z.regions.join(', ')}>
                          {z.regions.length > 0 ? z.regions.join(', ') : 'All regions'}
                        </div>
                        {z.pincodePrefixes.length > 0 && (
                          <div className="mt-0.5 font-mono text-[11px] text-text-muted">
                            PIN: {z.pincodePrefixes.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums px-3 py-3.5 align-middle text-xs whitespace-nowrap">
                        <div className="font-semibold text-text-primary">
                          {formatINR(z.flatRatePaise)}
                          {z.rateType === 'weight_based' ? ` + ${formatINR(z.perKgRatePaise)}/kg` : ''}
                        </div>
                        <div className="text-[11px] text-text-muted capitalize">
                          {z.rateType.replace('_', ' ')}
                        </div>
                      </td>
                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs text-text-primary whitespace-nowrap">
                        {z.freeShippingThresholdPaise !== null
                          ? formatINR(z.freeShippingThresholdPaise)
                          : '—'}
                      </td>
                      <td className="px-3 py-3.5 text-center align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            z.isActive
                              ? 'bg-status-success/15 text-status-success'
                              : 'bg-bg-card-secondary text-text-muted'
                          }`}
                        >
                          {z.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="pl-2 pr-4 py-3.5 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditZone(z)}
                            title="Edit zone"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-bg-card-secondary hover:text-text-primary"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteZoneMutation.mutate(z.id)}
                            title="Delete zone"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-status-error hover:bg-status-error/15"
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

          {/* Live Rate & Serviceability Calculator */}
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <div className="flex items-center gap-2 border-b border-border-subtle pb-3">
              <Calculator className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-semibold text-text-primary">
                Serviceability &amp; Rate Tester
              </h2>
            </div>

            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                calcMutation.mutate();
              }}
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Pin Code
                </label>
                <input
                  value={calcPin}
                  onChange={(e) => setCalcPin(e.target.value)}
                  placeholder="e.g. 400001"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  State / Country
                </label>
                <input
                  value={calcState}
                  onChange={(e) => setCalcState(e.target.value)}
                  placeholder="e.g. Maharashtra"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Order Value (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={calcOrderRupees}
                    onChange={(e) => setCalcOrderRupees(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Weight (kg)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    value={calcWeightKg}
                    onChange={(e) => setCalcWeightKg(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={calcMutation.isPending}
                className="w-full rounded-xl bg-primary py-2.5 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
              >
                {calcMutation.isPending ? 'Calculating...' : 'Calculate Shipping Rate'}
              </button>
            </form>

            {calcResult && (
              <div className="mt-4 rounded-xl border border-border-subtle bg-bg-main p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-text-muted">Serviceable:</span>
                  <span
                    className={`font-semibold ${
                      calcResult.serviceable ? 'text-status-success' : 'text-status-error'
                    }`}
                  >
                    {calcResult.serviceable ? 'Yes' : 'No'}
                  </span>
                </div>
                {calcResult.zone && (
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="text-text-muted">Matched Zone:</span>
                    <span className="font-medium text-text-primary">{calcResult.zone.name}</span>
                  </div>
                )}
                <div className="mt-1.5 flex items-center justify-between">
                  <span className="text-text-muted">Shipping Fee:</span>
                  <span className="tabular-nums font-bold text-primary">
                    {calcResult.freeShippingApplied
                      ? 'FREE (₹0)'
                      : formatINR(calcResult.shippingPaise)}
                  </span>
                </div>
                <p className="mt-2 text-[11px] text-text-muted">{calcResult.reason}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Courier Partners */}
      {activeTab === 'couriers' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {couriers.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-2xl border border-border-subtle bg-bg-card p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-semibold text-text-primary">
                        {c.displayName}
                      </h3>
                      {c.isDefault && (
                        <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[10px] font-semibold text-primary">
                          Default
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-text-muted">
                      Service: {c.defaultService} · Provider: {c.provider.toUpperCase()}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      updateCourierMutation.mutate({
                        id: c.id,
                        body: { isActive: !c.isActive },
                      })
                    }
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      c.isActive
                        ? 'bg-status-success/15 text-status-success'
                        : 'bg-bg-card-secondary text-text-muted'
                    }`}
                  >
                    {c.isActive ? 'Active' : 'Inactive'}
                  </button>
                </div>

                <div className="mt-4 space-y-2 rounded-xl border border-border-subtle bg-bg-main p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">Integration Mode</span>
                    <select
                      aria-label={`Mode for ${c.displayName}`}
                      value={c.mode}
                      onChange={(e) =>
                        updateCourierMutation.mutate({
                          id: c.id,
                          body: { mode: e.target.value },
                        })
                      }
                      className="rounded-lg border border-border-subtle bg-bg-card px-2.5 py-1 text-xs text-text-primary outline-none"
                    >
                      <option value="manual">Manual AWB</option>
                      <option value="api">Carrier API</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-text-muted">API Credentials</span>
                    <span
                      className={`font-semibold ${
                        c.apiConfigured ? 'text-status-success' : 'text-status-warning'
                      }`}
                    >
                      {c.apiConfigured ? 'Configured' : 'Not Configured (Manual Mode Ready)'}
                    </span>
                  </div>

                  <div className="truncate font-mono text-[11px] text-text-muted">
                    {c.trackingUrlTemplate}
                  </div>
                </div>
              </div>

              <div className="mt-4 flex justify-end gap-2">
                {!c.isDefault && (
                  <button
                    type="button"
                    onClick={() =>
                      updateCourierMutation.mutate({
                        id: c.id,
                        body: { isDefault: true, isActive: true },
                      })
                    }
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-subtle px-3 text-xs font-medium text-text-primary hover:border-primary/40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                    <span>Set as Default</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 3: Bulk Labels & Manifests */}
      {activeTab === 'manifests' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-card p-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl border border-border-subtle bg-bg-main p-0.5">
                <button
                  type="button"
                  onClick={() => setManifestFilter('all')}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    manifestFilter === 'all'
                      ? 'bg-primary text-bg-main font-semibold'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  All ({formatNumberIN(dispatchOrders.length)})
                </button>
                <button
                  type="button"
                  onClick={() => setManifestFilter('awaiting_awb')}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    manifestFilter === 'awaiting_awb'
                      ? 'bg-primary text-bg-main font-semibold'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  Awaiting AWB ({formatNumberIN(pendingAwbCount)})
                </button>
              </div>

              <select
                aria-label="Select courier for AWB assignment"
                value={effectiveCourierId}
                onChange={(e) => setSelectedCourierId(e.target.value)}
                className="h-9 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs text-text-primary outline-none"
              >
                {couriers
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      Courier: {c.displayName} ({c.mode.toUpperCase()})
                    </option>
                  ))}
              </select>

              <button
                type="button"
                disabled={selectedOrderIds.size === 0 || assignAwbMutation.isPending}
                onClick={() => assignAwbMutation.mutate(Array.from(selectedOrderIds))}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-3.5 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-50"
              >
                <Tag className="h-3.5 w-3.5" />
                <span>
                  Assign AWB ({selectedOrderIds.size})
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedOrderIds.size === 0}
                onClick={() => setPrintPreviewMode('labels')}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs font-medium text-text-primary hover:border-primary/40 disabled:opacity-50"
              >
                <Printer className="h-3.5 w-3.5 text-primary" />
                <span>Print Bulk Labels</span>
              </button>
              <button
                type="button"
                disabled={selectedOrderIds.size === 0}
                onClick={() => setPrintPreviewMode('manifest')}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border-subtle bg-bg-main px-3 text-xs font-medium text-text-primary hover:border-primary/40 disabled:opacity-50"
              >
                <ClipboardList className="h-3.5 w-3.5 text-primary" />
                <span>Print Manifest</span>
              </button>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-card">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border-subtle text-xs font-medium text-text-secondary whitespace-nowrap">
                    <th className="w-10 pl-4 pr-2 py-3.5 align-middle">
                      <input
                        type="checkbox"
                        aria-label="Select all dispatchable orders"
                        checked={
                          visibleDispatchOrders.length > 0 &&
                          visibleDispatchOrders.every((o) => selectedOrderIds.has(o.id))
                        }
                        onChange={toggleSelectAllOrders}
                        className="h-4 w-4 rounded accent-primary align-middle"
                      />
                    </th>
                    <th className="px-3 py-3.5 align-middle">Order</th>
                    <th className="px-3 py-3.5 align-middle">Destination</th>
                    <th className="px-3 py-3.5 align-middle">Courier</th>
                    <th className="px-3 py-3.5 align-middle">AWB / Tracking</th>
                    <th className="px-3 py-3.5 text-right align-middle">Order Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle/70">
                  {shippingQuery.isLoading ? (
                    Array.from({ length: 4 }).map((_, i) => (
                      <tr key={i}>
                        <td colSpan={6} className="px-4 py-4">
                          <div className="h-11 w-full animate-pulse rounded-lg bg-bg-card-secondary" />
                        </td>
                      </tr>
                    ))
                  ) : visibleDispatchOrders.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-12 text-center text-xs text-text-muted">
                        {manifestFilter === 'awaiting_awb'
                          ? 'No orders awaiting AWB assignment.'
                          : 'No paid orders awaiting dispatch.'}
                      </td>
                    </tr>
                  ) : (
                    visibleDispatchOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-bg-card-secondary/40">
                      <td className="w-10 pl-4 pr-2 py-3.5 align-middle">
                        <input
                          type="checkbox"
                          aria-label={`Select ${o.orderNumber}`}
                          checked={selectedOrderIds.has(o.id)}
                          onChange={() => toggleOrder(o.id)}
                          className="h-4 w-4 rounded accent-primary align-middle"
                        />
                      </td>
                      <td className="px-3 py-3.5 align-middle whitespace-nowrap">
                        <Link
                          to={`/admin/orders/${o.id}`}
                          className="font-mono text-xs font-semibold text-primary hover:underline"
                        >
                          {o.orderNumber}
                        </Link>
                        <div className="text-[11px] text-text-muted">{o.customerName}</div>
                      </td>
                      <td className="px-3 py-3.5 align-middle text-xs text-text-secondary">
                        {o.shippingAddress.city}, {o.shippingAddress.state}{' '}
                        <span className="font-mono text-text-muted">
                          ({o.shippingAddress.postalCode})
                        </span>
                      </td>
                      <td className="px-3 py-3.5 align-middle text-xs text-text-primary whitespace-nowrap">
                        {o.courierName || 'Unassigned'}
                      </td>
                      <td className="px-3 py-3.5 align-middle font-mono text-xs text-text-primary whitespace-nowrap">
                        {o.trackingNumber || '—'}
                      </td>
                      <td className="tabular-nums px-3 py-3.5 text-right align-middle text-xs font-semibold text-text-primary whitespace-nowrap">
                        {formatINR(o.totalPaise)}
                      </td>
                    </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Zone Create / Edit Modal */}
      {zoneModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-border-subtle bg-bg-card p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <h2 className="text-lg font-semibold text-text-primary">
                {editingZone ? 'Edit Shipping Zone' : 'Add Shipping Zone'}
              </h2>
              <button
                type="button"
                onClick={() => setZoneModalOpen(false)}
                className="text-text-muted hover:text-text-primary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                saveZoneMutation.mutate();
              }}
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Zone Name *
                  </label>
                  <input
                    required
                    value={zoneName}
                    onChange={(e) => setZoneName(e.target.value)}
                    placeholder="e.g. Metro Express"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Zone Type
                  </label>
                  <select
                    value={zoneType}
                    onChange={(e) => setZoneType(e.target.value as 'domestic' | 'international')}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none"
                  >
                    <option value="domestic">Domestic</option>
                    <option value="international">International</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  States / Countries (comma-separated)
                </label>
                <input
                  value={zoneRegions}
                  onChange={(e) => setZoneRegions(e.target.value)}
                  placeholder="Maharashtra, Karnataka, Delhi"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">
                  Pin-Code Prefixes (comma-separated)
                </label>
                <input
                  value={zonePincodes}
                  onChange={(e) => setZonePincodes(e.target.value)}
                  placeholder="400, 560, 110"
                  className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 font-mono text-xs text-text-primary outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Rate Type
                  </label>
                  <select
                    value={zoneRateType}
                    onChange={(e) => setZoneRateType(e.target.value as ShippingRateType)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none"
                  >
                    <option value="flat">Flat Rate</option>
                    <option value="weight_based">Weight Based</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Base Rate (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={zoneFlatRupees}
                    onChange={(e) => setZoneFlatRupees(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Per Extra Kg (₹)
                  </label>
                  <input
                    type="number"
                    min="0"
                    disabled={zoneRateType === 'flat'}
                    value={zonePerKgRupees}
                    onChange={(e) => setZonePerKgRupees(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Free Shipping Above (₹, optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={zoneFreeRupees}
                    onChange={(e) => setZoneFreeRupees(e.target.value)}
                    placeholder="e.g. 1999"
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-text-secondary">
                    Estimated Delivery
                  </label>
                  <input
                    value={zoneEstDays}
                    onChange={(e) => setZoneEstDays(e.target.value)}
                    className="w-full rounded-xl border border-border-subtle bg-bg-main px-3 py-2 text-xs text-text-primary outline-none"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={zoneActive}
                  onChange={(e) => setZoneActive(e.target.checked)}
                  className="h-4 w-4 rounded accent-primary"
                />
                <span>Zone is Active</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setZoneModalOpen(false)}
                  className="rounded-xl border border-border-subtle bg-bg-card-secondary px-4 py-2 text-xs text-text-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveZoneMutation.isPending}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main hover:bg-primary-light disabled:opacity-60"
                >
                  {saveZoneMutation.isPending ? 'Saving...' : 'Save Zone'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Bulk Print Preview Modal (Labels / Manifest) */}
      {printPreviewMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-border-subtle bg-white p-6 text-slate-900 shadow-2xl">
            <div className="no-print mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
              <h2 className="text-base font-bold">
                {printPreviewMode === 'labels'
                  ? `Bulk Shipping Labels (${selectedOrders.length})`
                  : `Pickup Manifest (${selectedOrders.length} Shipments)`}
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print / Save PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPrintPreviewMode(null)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Close
                </button>
              </div>
            </div>

            {printPreviewMode === 'labels' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {selectedOrders.map((ord) => (
                  <div key={ord.id} className="rounded-xl border-2 border-slate-800 p-4 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-300 pb-2">
                      <span className="font-bold">SHOPVERSE PREPAID</span>
                      <span className="font-mono font-bold">{ord.orderNumber}</span>
                    </div>
                    <div className="mt-2">
                      <div className="text-[10px] uppercase text-slate-500">Ship To</div>
                      <div className="font-bold">{ord.shippingAddress.recipientName}</div>
                      <div>{ord.shippingAddress.line1}</div>
                      <div>
                        {ord.shippingAddress.city}, {ord.shippingAddress.state} -{' '}
                        <span className="font-mono font-bold">
                          {ord.shippingAddress.postalCode}
                        </span>
                      </div>
                      <div>Phone: {ord.shippingAddress.phone}</div>
                    </div>
                    <div className="mt-3 border-t border-dashed border-slate-300 pt-2">
                      <div className="text-[10px] uppercase text-slate-500">
                        Courier: {ord.courierName || 'Unassigned'}
                      </div>
                      <div className="font-mono text-sm font-bold tracking-wider">
                        AWB: {ord.trackingNumber || 'PENDING-AWB'}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-600">
                        Items: {ord.items.reduce((s, i) => s + i.quantity, 0)} · Value:{' '}
                        {formatINR(ord.totalPaise)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs">
                <div className="mb-3 flex justify-between border-b border-slate-300 pb-2">
                  <div>
                    <div className="text-base font-bold">ShopVerse Dispatch Manifest</div>
                    <div className="text-slate-500">
                      Generated: {new Date().toLocaleString('en-IN')}
                    </div>
                  </div>
                  <div className="text-right font-semibold">
                    Total Shipments: {selectedOrders.length}
                  </div>
                </div>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-slate-300 text-[11px] uppercase text-slate-600">
                      <th className="py-2">Order</th>
                      <th className="py-2">Customer &amp; City</th>
                      <th className="py-2">Courier</th>
                      <th className="py-2">AWB</th>
                      <th className="py-2 text-right">Items</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {selectedOrders.map((ord) => (
                      <tr key={ord.id}>
                        <td className="py-2 font-mono font-semibold">{ord.orderNumber}</td>
                        <td className="py-2">
                          {ord.customerName} · {ord.shippingAddress.city} (
                          {ord.shippingAddress.postalCode})
                        </td>
                        <td className="py-2">{ord.courierName || '—'}</td>
                        <td className="py-2 font-mono">{ord.trackingNumber || 'Pending'}</td>
                        <td className="py-2 text-right">
                          {ord.items.reduce((s, i) => s + i.quantity, 0)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
