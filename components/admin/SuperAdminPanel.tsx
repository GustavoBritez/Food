'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Clock,
  ExternalLink,
  Flame,
  Globe2,
  Inbox,
  Loader2,
  Map as MapIcon,
  Megaphone,
  RefreshCw,
  Search,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  Users,
} from 'lucide-react';
import type {
  ManagedAccountGroup,
  ManagedBusinessItem,
  StoreTrafficMetrics,
} from '@/app/api/admin/overview/route';
import type {
  PublicationsBundle,
  StoreOption,
} from '@/components/admin/PublicationsControlCenter';
import { GhibliFoodIcon } from '@/components/map/GhibliFoodIcons';
import {
  DEMO_GASTRO_EVENTS,
  DEMO_MAP_MARKERS,
  DEMO_PUBLICATION_REQUESTS,
} from '@/lib/demo';
import type { GastroEvent, GastroMapMarker, Store } from '@/lib/types';
import { cn } from '@/lib/utils';

const PublicationsControlCenter = dynamic(
  () =>
    import('@/components/admin/PublicationsControlCenter').then(
      (m) => m.PublicationsControlCenter
    ),
  {
    loading: () => (
      <div className="card flex items-center justify-center py-12 text-muted">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    ),
  }
);

type Props = {
  stores: Store[];
  userId: string;
  isDemo?: boolean;
};

type SubTab = 'metrics' | 'tickets' | 'feed' | 'promos' | 'map';

function buildDemoOverview(): {
  totals: {
    accountsCount: number;
    businessesCount: number;
    paidAccountsCount: number;
    annualAccountsCount: number;
    globalTraffic: StoreTrafficMetrics;
  };
  accounts: ManagedAccountGroup[];
} {
  const today = new Date();
  const makeDays = (mult: number) => {
    const out: Record<string, number> = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86_400_000).toISOString().slice(0, 10);
      out[d] = Math.max(4, Math.round((14 + ((i * 7) % 19)) * mult));
    }
    return out;
  };

  const hoursMain = [
    4, 2, 1, 0, 0, 0, 1, 3, 8, 12, 15, 24, 42, 38, 19, 14, 16, 22, 31, 48, 64, 59, 36, 15,
  ];
  const hoursTruck = [
    6, 4, 1, 0, 0, 0, 0, 1, 2, 4, 7, 14, 22, 19, 10, 8, 11, 18, 29, 39, 45, 41, 28, 12,
  ];

  const mainByDay = makeDays(1.5);
  const truckByDay = makeDays(0.9);
  const sumVals = (obj: Record<string, number>) =>
    Object.values(obj).reduce((a, b) => a + b, 0);

  const mainTotal = sumVals(mainByDay);
  const truckTotal = sumVals(truckByDay);

  const globalByDay: Record<string, number> = {};
  Object.keys(mainByDay).forEach((k) => {
    globalByDay[k] = (mainByDay[k] || 0) + (truckByDay[k] || 0);
  });

  return {
    totals: {
      accountsCount: 2,
      businessesCount: 3,
      paidAccountsCount: 1,
      annualAccountsCount: 1,
      globalTraffic: {
        totalVisits: mainTotal + truckTotal,
        uniqueVisitors: Math.round((mainTotal + truckTotal) * 0.78),
        byDay: globalByDay,
        byHour: hoursMain.map((v, idx) => v + hoursTruck[idx]),
        byTimezone: {
          'America/Argentina/Buenos_Aires': Math.round((mainTotal + truckTotal) * 0.86),
          'America/Argentina/Cordoba': Math.round((mainTotal + truckTotal) * 0.09),
          'America/Montevideo': Math.round((mainTotal + truckTotal) * 0.05),
        },
      },
    },
    accounts: [
      {
        ownerId: 'demo-user',
        ownerEmail: 'demo@cartaapp.com.ar',
        ownerCreatedAt: new Date(Date.now() - 25 * 86_400_000).toISOString(),
        lastSignInAt: new Date().toISOString(),
        effectiveTier: 'yearly',
        currentPeriodEnd: new Date(Date.now() + 310 * 86_400_000).toISOString(),
        businessesCount: 2,
        totalAccountVisits: mainTotal + truckTotal,
        totalAccountUniqueVisitors: Math.round((mainTotal + truckTotal) * 0.78),
        businesses: [
          {
            id: 'demo-store',
            name: 'Restaurante de Prueba',
            slug: 'demo',
            whatsapp: '5491100000000',
            location: 'Palermo, CABA',
            isBranch: false,
            parentStoreId: null,
            isPublicActive: true,
            createdAt: new Date(Date.now() - 25 * 86_400_000).toISOString(),
            traffic: {
              totalVisits: mainTotal,
              uniqueVisitors: Math.round(mainTotal * 0.8),
              byDay: mainByDay,
              byHour: hoursMain,
              byTimezone: {
                'America/Argentina/Buenos_Aires': Math.round(mainTotal * 0.88),
                'America/Argentina/Cordoba': Math.round(mainTotal * 0.12),
              },
            },
          },
          {
            id: 'demo-truck',
            name: 'Food Truck Plaza',
            slug: 'demo-truck',
            whatsapp: '5491100000000',
            location: 'Plaza Serrano, CABA',
            isBranch: true,
            parentStoreId: 'demo-store',
            isPublicActive: true,
            createdAt: new Date(Date.now() - 12 * 86_400_000).toISOString(),
            traffic: {
              totalVisits: truckTotal,
              uniqueVisitors: Math.round(truckTotal * 0.75),
              byDay: truckByDay,
              byHour: hoursTruck,
              byTimezone: {
                'America/Argentina/Buenos_Aires': Math.round(truckTotal * 0.84),
                'America/Montevideo': Math.round(truckTotal * 0.16),
              },
            },
          },
        ],
      },
      {
        ownerId: 'demo-free-owner',
        ownerEmail: 'cafebotanico@ejemplo.com',
        ownerCreatedAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
        lastSignInAt: new Date(Date.now() - 86_400_000).toISOString(),
        effectiveTier: 'free',
        currentPeriodEnd: null,
        businessesCount: 1,
        totalAccountVisits: 84,
        totalAccountUniqueVisitors: 69,
        businesses: [
          {
            id: 'demo-free-1',
            name: 'Café Botánico',
            slug: 'demo',
            whatsapp: '5491123456789',
            location: 'Recoleta, CABA',
            isBranch: false,
            parentStoreId: null,
            isPublicActive: true,
            createdAt: new Date(Date.now() - 6 * 86_400_000).toISOString(),
            traffic: {
              totalVisits: 84,
              uniqueVisitors: 69,
              byDay: makeDays(0.3),
              byHour: hoursMain.map((h) => Math.round(h * 0.2)),
              byTimezone: { 'America/Argentina/Buenos_Aires': 84 },
            },
          },
        ],
      },
    ],
  };
}

export function SuperAdminPanel({ stores, userId, isDemo = false }: Props) {
  const [subTab, setSubTab] = useState<SubTab>('metrics');
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(!isDemo);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const [accounts, setAccounts] = useState<ManagedAccountGroup[]>(
    () => (isDemo ? buildDemoOverview().accounts : [])
  );
  const [totals, setTotals] = useState(() =>
    isDemo
      ? buildDemoOverview().totals
      : {
          accountsCount: 0,
          businessesCount: 0,
          paidAccountsCount: 0,
          annualAccountsCount: 0,
          globalTraffic: {
            totalVisits: 0,
            uniqueVisitors: 0,
            byDay: {} as Record<string, number>,
            byHour: Array.from({ length: 24 }, () => 0),
            byTimezone: {} as Record<string, number>,
          },
        }
  );

  const [selectedBusinessId, setSelectedBusinessId] = useState<string | null>(null);

  // Estado compartido de publicaciones para evitar fetch duplicado al cambiar de pestaña
  const [publicationsBundle, setPublicationsBundle] = useState<PublicationsBundle | null>(null);
  const [pendingTicketsCount, setPendingTicketsCount] = useState<number>(() =>
    isDemo ? DEMO_PUBLICATION_REQUESTS.filter((r) => r.status === 'pending').length : 0
  );
  const [activeFeedCount, setActiveFeedCount] = useState<number | null>(null);
  const [activePromosCount, setActivePromosCount] = useState<number | null>(null);

  const [mapMarkers, setMapMarkers] = useState<GastroMapMarker[]>(() =>
    isDemo ? DEMO_MAP_MARKERS : []
  );
  const [mapEvents, setMapEvents] = useState<GastroEvent[]>(() =>
    isDemo ? DEMO_GASTRO_EVENTS : []
  );
  const [busyMapActionId, setBusyMapActionId] = useState<string | null>(null);
  const [mapActionError, setMapActionError] = useState<string | null>(null);

  const handleCountsChange = useCallback(
    ({
      pendingTickets,
      activeFeed,
      activePromos,
    }: {
      pendingTickets: number;
      activeFeed: number;
      activePromos: number;
    }) => {
      setPendingTicketsCount(pendingTickets);
      setActiveFeedCount(activeFeed);
      setActivePromosCount(activePromos);
    },
    []
  );

  const loadOverview = useCallback(async () => {
    if (isDemo) {
      const demo = buildDemoOverview();
      setAccounts(demo.accounts);
      setTotals(demo.totals);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`/api/admin/overview?days=${days}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudieron cargar las métricas.');
      }
      setAccounts(data.accounts ?? []);
      if (data.totals) setTotals(data.totals);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error de red.');
    } finally {
      setLoading(false);
    }
  }, [days, isDemo]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  // Carga única de contadores + datos de publicaciones reutilizables por PublicationsControlCenter
  useEffect(() => {
    if (isDemo) return;
    let cancelled = false;

    Promise.all([
      fetch('/api/publication-requests?scope=admin').then((r) => r.json()).catch(() => ({})),
      fetch('/api/map-requests?scope=admin').then((r) => r.json()).catch(() => ({})),
      fetch('/api/feed-posts?scope=admin').then((r) => r.json()).catch(() => ({})),
      fetch('/api/admin/promos').then((r) => r.json()).catch(() => ({})),
    ]).then(([reqData, mapReqData, feedData, promoData]) => {
      if (cancelled) return;

      const tickets = Array.isArray(reqData?.requests) ? reqData.requests : [];
      const mapTickets = Array.isArray(mapReqData?.requests) ? mapReqData.requests : [];
      const feedPosts = Array.isArray(feedData?.posts) ? feedData.posts : [];
      const promos = Array.isArray(promoData?.promos) ? promoData.promos : [];
      const mergedStores: StoreOption[] =
        (Array.isArray(promoData?.stores) && promoData.stores.length > 0
          ? promoData.stores
          : Array.isArray(feedData?.stores) && feedData.stores.length > 0
          ? feedData.stores
          : stores) as StoreOption[];

      setPublicationsBundle({
        tickets,
        mapTickets,
        feedPosts,
        promos,
        allStores: mergedStores,
      });

      const pendingPromo =
        typeof reqData?.counts?.pending === 'number'
          ? reqData.counts.pending
          : tickets.filter((t: { status?: string }) => t.status === 'pending').length;
      const pendingMap =
        typeof mapReqData?.counts?.pending === 'number'
          ? mapReqData.counts.pending
          : mapTickets.filter((t: { status?: string }) => t.status === 'pending').length;

      setPendingTicketsCount(pendingPromo + pendingMap);
      setActiveFeedCount(
        feedPosts.filter((p: { is_active?: boolean }) => p.is_active !== false).length
      );
      setActivePromosCount(
        promos.filter((p: { is_active?: boolean }) => p.is_active !== false).length
      );
    });

    return () => {
      cancelled = true;
    };
  }, [isDemo, stores]);

  useEffect(() => {
    if (isDemo) return;
    if (subTab === 'map') {
      Promise.all([
        fetch('/api/map-markers').then((r) => r.json()).catch(() => ({})),
        fetch('/api/map-events?scope=admin').then((r) => r.json()).catch(() => ({})),
      ]).then(([mData, eData]) => {
        if (Array.isArray(mData.markers)) setMapMarkers(mData.markers);
        if (Array.isArray(eData.events)) setMapEvents(eData.events);
      });
    }
  }, [subTab, isDemo]);

  const allBusinessesMap = useMemo(() => {
    const map = new Map<string, { business: ManagedBusinessItem; ownerEmail: string }>();
    accounts.forEach((acc) => {
      acc.businesses.forEach((b) => {
        map.set(b.id, { business: b, ownerEmail: acc.ownerEmail });
      });
    });
    return map;
  }, [accounts]);

  const activeSelection = selectedBusinessId
    ? allBusinessesMap.get(selectedBusinessId) ?? null
    : null;
  const displayedTraffic: StoreTrafficMetrics = activeSelection
    ? activeSelection.business.traffic
    : totals.globalTraffic;

  const dailySeries = useMemo(() => {
    const entries = Object.entries(displayedTraffic.byDay).sort(([a], [b]) =>
      a.localeCompare(b)
    );
    return entries.slice(-14);
  }, [displayedTraffic.byDay]);

  const maxDayVal = Math.max(1, ...dailySeries.map(([, v]) => v));
  const maxHourVal = Math.max(1, ...displayedTraffic.byHour);

  const peakHour = useMemo(() => {
    let bestHour = 0;
    let bestCount = 0;
    displayedTraffic.byHour.forEach((count, hr) => {
      if (count > bestCount) {
        bestCount = count;
        bestHour = hr;
      }
    });
    return bestCount > 0 ? `${String(bestHour).padStart(2, '0')}:00 hs` : '—';
  }, [displayedTraffic.byHour]);

  const timezoneEntries = useMemo(() => {
    return Object.entries(displayedTraffic.byTimezone).sort((a, b) => b[1] - a[1]);
  }, [displayedTraffic.byTimezone]);

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter(
      (a) =>
        a.ownerEmail.toLowerCase().includes(q) ||
        a.businesses.some(
          (b) => b.name.toLowerCase().includes(q) || b.slug.toLowerCase().includes(q)
        )
    );
  }, [accounts, search]);

  async function handleDeleteMapMarker(id: string) {
    if (!confirm('¿Quitar este pin del Paseo Gastronómico?')) return;
    if (isDemo || id.startsWith('demo-')) {
      setMapMarkers((prev) => prev.filter((m) => m.id !== id));
      return;
    }
    try {
      setBusyMapActionId(id);
      setMapActionError(null);
      const res = await fetch(`/api/map-markers?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo quitar el pin del mapa.');
      }
      setMapMarkers((prev) => prev.filter((m) => m.id !== id));
    } catch (err: unknown) {
      setMapActionError(err instanceof Error ? err.message : 'Error al quitar pin.');
    } finally {
      setBusyMapActionId(null);
    }
  }

  async function handleToggleMapEvent(ev: GastroEvent) {
    const nextActive = !ev.is_active;
    if (isDemo || ev.id.startsWith('demo-')) {
      setMapEvents((prev) =>
        prev.map((item) => (item.id === ev.id ? { ...item, is_active: nextActive } : item))
      );
      return;
    }
    try {
      setBusyMapActionId(ev.id);
      setMapActionError(null);
      const res = await fetch('/api/map-events', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: ev.id, is_active: nextActive }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo actualizar el estado del evento.');
      }
      setMapEvents((prev) =>
        prev.map((item) => (item.id === ev.id ? { ...item, is_active: nextActive } : item))
      );
    } catch (err: unknown) {
      setMapActionError(err instanceof Error ? err.message : 'Error al actualizar evento.');
    } finally {
      setBusyMapActionId(null);
    }
  }

  async function handleDeleteMapEvent(id: string) {
    if (!confirm('¿Eliminar este Punto de Evento del Paseo Gastronómico?')) return;
    if (isDemo || id.startsWith('demo-')) {
      setMapEvents((prev) => prev.filter((e) => e.id !== id));
      return;
    }
    try {
      setBusyMapActionId(id);
      setMapActionError(null);
      const res = await fetch(`/api/map-events?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo eliminar el evento.');
      }
      setMapEvents((prev) => prev.filter((e) => e.id !== id));
    } catch (err: unknown) {
      setMapActionError(err instanceof Error ? err.message : 'Error al eliminar evento.');
    } finally {
      setBusyMapActionId(null);
    }
  }

  return (
    <div className="w-full min-w-0 space-y-5 animate-fade-in">
      {/* Navegación interna de Gestionar + acceso rápido a Marketing y CRM */}
      <div className="flex flex-col gap-2.5 rounded-3xl border border-black/[0.06] bg-white p-2.5 shadow-soft sm:flex-row sm:items-center sm:justify-between">
        <div className="grid w-full grid-cols-2 gap-1 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('metrics')}
            className={cn(
              'btn h-9 px-3 sm:px-4 text-xs font-semibold',
              subTab === 'metrics' ? 'bg-ink text-white' : 'text-muted hover:bg-canvas hover:text-ink'
            )}
          >
            <BarChart3 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Cuentas y Tráfico</span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('tickets')}
            className={cn(
              'btn h-9 px-3 sm:px-4 text-xs font-semibold',
              subTab === 'tickets'
                ? 'bg-ink text-white'
                : 'text-muted hover:bg-canvas hover:text-ink'
            )}
          >
            <Inbox className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Solicitudes</span>
            {pendingTicketsCount > 0 && (
              <span
                className={cn(
                  'ml-0.5 inline-flex h-4.5 min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-extrabold tabular-nums',
                  subTab === 'tickets'
                    ? 'bg-amber-400 text-neutral-950'
                    : 'bg-rose-600 text-white'
                )}
              >
                {pendingTicketsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('feed')}
            className={cn(
              'btn h-9 px-3 sm:px-4 text-xs font-semibold',
              subTab === 'feed' ? 'bg-ink text-white' : 'text-muted hover:bg-canvas hover:text-ink'
            )}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">¿Qué hacemos?</span>
            {activeFeedCount !== null && (
              <span
                className={cn(
                  'ml-0.5 inline-flex h-4.5 min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums',
                  subTab === 'feed' ? 'bg-white/20 text-white' : 'bg-black/[0.06] text-muted'
                )}
              >
                {activeFeedCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('promos')}
            className={cn(
              'btn h-9 px-3 sm:px-4 text-xs font-semibold',
              subTab === 'promos' ? 'bg-ink text-white' : 'text-muted hover:bg-canvas hover:text-ink'
            )}
          >
            <Flame className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Explorar</span>
            {activePromosCount !== null && (
              <span
                className={cn(
                  'ml-0.5 inline-flex h-4.5 min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold tabular-nums',
                  subTab === 'promos' ? 'bg-white/20 text-white' : 'bg-black/[0.06] text-muted'
                )}
              >
                {activePromosCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setSubTab('map')}
            className={cn(
              'btn h-9 px-3 sm:px-4 text-xs font-semibold',
              subTab === 'map' ? 'bg-ink text-white' : 'text-muted hover:bg-canvas hover:text-ink'
            )}
          >
            <MapIcon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Mapa</span>
          </button>

          <Link
            href="/marketing"
            className="btn h-9 bg-emerald-500/12 px-3 sm:px-4 text-xs font-bold text-emerald-800 hover:bg-emerald-500/20"
          >
            <Megaphone className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Marketing & CRM</span>
          </Link>
        </div>

        {subTab === 'metrics' && (
          <div className="flex items-center gap-1.5">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={cn(
                  'btn h-8 px-3 text-xs font-semibold',
                  days === d ? 'bg-canvas text-ink ring-1 ring-black/10' : 'text-muted hover:text-ink'
                )}
              >
                {d}d
              </button>
            ))}
            <button
              type="button"
              onClick={loadOverview}
              className="icon-btn h-8 w-8"
              title="Actualizar métricas"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            </button>
          </div>
        )}
      </div>

      {subTab === 'metrics' && (
        <div className="space-y-6">
          {error && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="card p-4">
              <p className="text-xs text-muted">Cuentas creadas</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
                {totals.accountsCount}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-muted">Negocios totales</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
                {totals.businessesCount}
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-muted">Planes pagos / Anuales</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
                {totals.paidAccountsCount}{' '}
                <span className="text-xs font-medium text-emerald-600">
                  ({totals.annualAccountsCount} anual)
                </span>
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-muted">Visitas ({days}d)</p>
              <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
                {totals.globalTraffic.totalVisits}
              </p>
            </div>
          </div>

          <div className="card p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-ink">
                    {activeSelection
                      ? `Tráfico · ${activeSelection.business.name}`
                      : 'Tráfico Global de Cartas'}
                  </h3>
                  {activeSelection && (
                    <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                      /p/{activeSelection.business.slug}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {displayedTraffic.totalVisits} entradas · {displayedTraffic.uniqueVisitors}{' '}
                  personas únicas · Hora pico: <strong className="text-ink">{peakHour}</strong>
                </p>
              </div>

              {activeSelection && (
                <button
                  type="button"
                  onClick={() => setSelectedBusinessId(null)}
                  className="btn-secondary h-8 px-3 text-xs font-semibold"
                >
                  Ver total global
                </button>
              )}
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl bg-canvas/70 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-semibold text-ink">Personas por día</span>
                  <span className="text-[11px] text-muted">Últimos días con tráfico</span>
                </div>

                {dailySeries.length === 0 ? (
                  <p className="py-10 text-center text-xs text-subtle">
                    Sin visitas registradas en este período.
                  </p>
                ) : (
                  <div className="flex h-36 items-end gap-1.5 pt-4">
                    {dailySeries.map(([dateStr, count]) => {
                      const heightPct = Math.max(8, Math.round((count / maxDayVal) * 100));
                      const shortDay = dateStr.slice(5);
                      return (
                        <div
                          key={dateStr}
                          className="group flex flex-1 flex-col items-center gap-1"
                          title={`${dateStr}: ${count} visitas`}
                        >
                          <span className="text-[10px] font-semibold tabular-nums text-muted opacity-0 transition group-hover:opacity-100">
                            {count}
                          </span>
                          <div className="flex h-24 w-full items-end justify-center">
                            <div
                              style={{ height: `${heightPct}%` }}
                              className="w-full max-w-[22px] rounded-t-lg bg-ink transition-all duration-300 group-hover:bg-emerald-600"
                            />
                          </div>
                          <span className="text-[9.5px] tabular-nums text-subtle">{shortDay}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-canvas/70 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Clock className="h-3.5 w-3.5" /> Concurrencia por hora (00h – 23h)
                  </span>
                  <span className="text-[11px] text-muted">Hora local del visitante</span>
                </div>

                <div className="flex h-36 items-end gap-1 pt-4">
                  {displayedTraffic.byHour.map((count, hr) => {
                    const heightPct =
                      count === 0 ? 4 : Math.max(10, Math.round((count / maxHourVal) * 100));
                    return (
                      <div
                        key={hr}
                        className="group flex flex-1 flex-col items-center gap-1"
                        title={`${String(hr).padStart(2, '0')}:00 hs · ${count} visitas`}
                      >
                        <div className="flex h-24 w-full items-end justify-center">
                          <div
                            style={{ height: `${heightPct}%` }}
                            className={cn(
                              'w-full rounded-t-md transition-all duration-300',
                              count === 0 ? 'bg-black/10' : 'bg-emerald-600 group-hover:bg-ink'
                            )}
                          />
                        </div>
                        <span className="text-[9px] tabular-nums text-subtle">
                          {hr % 3 === 0 ? `${hr}h` : ''}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {timezoneEntries.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.05] pt-3">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted">
                  <Globe2 className="h-3.5 w-3.5" /> Zonas horarias:
                </span>
                {timezoneEntries.map(([tz, count]) => {
                  const pct =
                    displayedTraffic.totalVisits > 0
                      ? Math.round((count / displayedTraffic.totalVisits) * 100)
                      : 0;
                  return (
                    <span
                      key={tz}
                      className="rounded-full bg-canvas px-3 py-1 text-xs font-medium text-ink"
                    >
                      {tz} · <strong>{count}</strong> ({pct}%)
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.06] px-5 py-4">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-ink" />
                <h3 className="text-sm font-bold text-ink">
                  Cuentas y tráfico por negocio individual
                </h3>
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar cuenta o negocio..."
                  className="input h-9 pl-9 text-xs"
                />
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center py-12 text-muted">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : filteredAccounts.length === 0 ? (
              <p className="py-10 text-center text-xs text-muted">No se encontraron cuentas.</p>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {filteredAccounts.map((acc) => (
                  <div key={acc.ownerId} className="p-4 sm:px-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-ink">{acc.ownerEmail}</span>
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                            acc.effectiveTier === 'yearly'
                              ? 'bg-emerald-500/10 text-emerald-700'
                              : acc.effectiveTier === 'monthly'
                              ? 'bg-blue-500/10 text-blue-700'
                              : 'bg-canvas text-muted'
                          )}
                        >
                          {acc.effectiveTier === 'yearly'
                            ? 'Anual'
                            : acc.effectiveTier === 'monthly'
                            ? 'Mensual'
                            : 'Free'}
                        </span>
                        <span className="text-xs text-muted">
                          · {acc.businessesCount} negocio(s)
                        </span>
                      </div>

                      <div className="text-xs font-semibold tabular-nums text-ink">
                        Total cuenta: {acc.totalAccountVisits} entradas ({acc.totalAccountUniqueVisitors} únicas)
                      </div>
                    </div>

                    {acc.businesses.length === 0 ? (
                      <p className="text-xs italic text-subtle">
                        Cuenta registrada sin negocio creado aún.
                      </p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {acc.businesses.map((biz, idx) => {
                          const isSelected = selectedBusinessId === biz.id;
                          return (
                            <div
                              key={biz.id}
                              className={cn(
                                'flex items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 transition-all duration-200',
                                isSelected
                                  ? 'border-ink bg-ink text-white shadow-sm'
                                  : 'border-black/[0.06] bg-canvas/60 text-ink hover:bg-canvas'
                              )}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <StoreIcon className="h-3.5 w-3.5 shrink-0 opacity-75" />
                                  <span className="truncate text-xs font-bold">
                                    Negocio #{idx + 1}: {biz.name}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-2 text-[11px] opacity-75">
                                  <a
                                    href={`/p/${biz.slug}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-0.5 underline"
                                  >
                                    /p/{biz.slug} <ExternalLink className="h-2.5 w-2.5" />
                                  </a>
                                  <span>·</span>
                                  <span className="font-semibold tabular-nums">
                                    {biz.traffic.totalVisits} entradas ({biz.traffic.uniqueVisitors}{' '}
                                    personas)
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedBusinessId(isSelected ? null : biz.id)
                                }
                                className={cn(
                                  'btn h-7 shrink-0 px-3 text-[11px] font-semibold',
                                  isSelected
                                    ? 'bg-white text-ink'
                                    : 'bg-white text-ink ring-1 ring-black/10'
                                )}
                              >
                                {isSelected ? 'Viendo' : 'Métricas'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {(subTab === 'tickets' || subTab === 'feed' || subTab === 'promos') && (
        <PublicationsControlCenter
          section={subTab}
          stores={stores}
          userId={userId}
          isDemo={isDemo}
          initialBundle={publicationsBundle}
          onBundleChange={setPublicationsBundle}
          onPendingCountChange={setPendingTicketsCount}
          onCountsChange={handleCountsChange}
        />
      )}

      {subTab === 'map' && (
        <div className="space-y-4">
          {mapActionError && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
              {mapActionError}
            </div>
          )}

          <div className="card flex flex-wrap items-center justify-between gap-3 p-5">
            <div>
              <h3 className="text-base font-bold text-ink">
                Paseo Gastronómico · Eventos y Pines
              </h3>
              <p className="text-xs text-muted">
                Abrí el mapa en modo editor para crear Puntos de Evento (donde los locales y food trucks se adhieren) o colocar pines destacados.
              </p>
            </div>
            <Link href="/mapa" className="btn-primary h-10 px-4 text-xs">
              <MapIcon className="h-4 w-4" /> Abrir Paseo en modo Editor
            </Link>
          </div>

          <div className="card p-4 sm:p-5 space-y-3">
            <h4 className="text-sm font-bold text-ink">
              🎪 Puntos de Evento ({mapEvents.length})
            </h4>
            {mapEvents.length === 0 ? (
              <p className="text-xs text-muted">
                Todavía no creaste Puntos de Evento. Abrí el Paseo en modo Editor y tocá &ldquo;Crear Evento&rdquo;.
              </p>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {mapEvents.map((ev) => {
                  const isBusy = busyMapActionId === ev.id;
                  return (
                    <div
                      key={ev.id}
                      className={cn(
                        'rounded-2xl border p-3.5 space-y-2',
                        ev.is_active
                          ? 'border-fuchsia-500/20 bg-fuchsia-500/[0.04]'
                          : 'border-dashed border-black/15 bg-canvas/70 opacity-75'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink">🎪 {ev.title}</p>
                          <p className="truncate text-xs text-muted">
                            {ev.address_label || `${ev.lat.toFixed(4)}, ${ev.lng.toFixed(4)}`} ·{' '}
                            <strong>{ev.participants.length} local(es) adherido(s)</strong>
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleMapEvent(ev)}
                            className="btn-secondary h-7 px-2.5 text-[11px] font-semibold"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : ev.is_active ? (
                              'Pausar'
                            ) : (
                              'Activar'
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDeleteMapEvent(ev.id)}
                            className="icon-btn h-7 w-7 hover:text-red-600"
                            title="Eliminar evento"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {ev.participants.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {ev.participants.map((p) => (
                            <span
                              key={p.id}
                              className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-ink ring-1 ring-black/5"
                            >
                              {p.store.business_type === 'food_truck' ? '🚚 ' : '🏪 '}
                              {p.store.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {mapMarkers.map((m) => {
              const isBusy = busyMapActionId === m.id;
              return (
                <div
                  key={m.id}
                  className="card flex items-center justify-between gap-3 p-4"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <GhibliFoodIcon type={m.food_type} size={40} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink">
                        {m.business_type === 'food_truck' ? '🚚 ' : ''}
                        {m.title}
                      </p>
                      <p className="truncate text-xs text-muted">
                        {m.note || `${m.lat.toFixed(4)}, ${m.lng.toFixed(4)}`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleDeleteMapMarker(m.id)}
                    className="icon-btn h-8 w-8 shrink-0 hover:text-red-600"
                    title="Quitar del mapa"
                  >
                    {isBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
