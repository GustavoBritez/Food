'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { MarketingStoresKpisCards } from '@/components/marketing/MarketingStoresKpis';
import { StoreCrmDrawer } from '@/components/marketing/StoreCrmDrawer';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import {
  CRM_STATUS_META,
  buildStoreWhatsAppLink,
  pickDefaultTemplateForStore,
  type CrmStatus,
  type MarketingStoreRow,
  type MarketingStoresKpis,
} from '@/lib/marketing/whatsappTemplates';
import { cn } from '@/lib/utils';

const EMPTY_KPIS: MarketingStoresKpis = {
  total_stores: 0,
  main_stores: 0,
  branches: 0,
  total_free: 0,
  small_free_total: 0,
  small_free_on_map: 0,
  free_without_map: 0,
  free_without_products: 0,
  paid_monthly: 0,
  paid_yearly: 0,
  expiring_3d: 0,
  expiring_7d: 0,
  expiring_15d: 0,
  recently_expired_15d: 0,
  by_neighborhood: [],
};

export function StoresCrmGrid() {
  const [kpis, setKpis] = useState<MarketingStoresKpis>(EMPTY_KPIS);
  const [items, setItems] = useState<MarketingStoreRow[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [mapFilter, setMapFilter] = useState('all');
  const [sizeFilter, setSizeFilter] = useState('all');
  const [neighborhood, setNeighborhood] = useState('all');
  const [crmStatus, setCrmStatus] = useState('all');
  const [sortBy, setSortBy] = useState('created_desc');
  const [page, setPage] = useState(1);
  const [quickPreset, setQuickPreset] = useState<string | null>('all');

  const [activeStore, setActiveStore] = useState<MarketingStoreRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const buildQueryString = useCallback(
    (extra?: Record<string, string>) => {
      const qs = new URLSearchParams();
      if (debouncedSearch.trim()) qs.set('search', debouncedSearch.trim());
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (planFilter !== 'all') qs.set('plan', planFilter);
      if (mapFilter !== 'all') qs.set('map', mapFilter);
      if (sizeFilter !== 'all') qs.set('size', sizeFilter);
      if (neighborhood !== 'all') qs.set('neighborhood', neighborhood);
      if (crmStatus !== 'all') qs.set('crmStatus', crmStatus);
      qs.set('sort', sortBy);
      qs.set('page', String(page));
      qs.set('pageSize', '30');
      if (extra) {
        Object.entries(extra).forEach(([k, v]) => qs.set(k, v));
      }
      return qs.toString();
    },
    [
      debouncedSearch,
      fromDate,
      toDate,
      planFilter,
      mapFilter,
      sizeFilter,
      neighborhood,
      crmStatus,
      sortBy,
      page,
    ]
  );

  const loadDirectory = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const res = await fetch(`/api/marketing/stores?${buildQueryString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo cargar el directorio de locales.');
      }
      if (data.kpis) setKpis(data.kpis);
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotalCount(Number(data.totalCount || 0));
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de red.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryString]);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  function applyQuickPreset(
    preset: 'all' | 'small_free_map' | 'free_no_map' | 'paid' | 'expiring'
  ) {
    setQuickPreset(preset);
    setPage(1);
    if (preset === 'all') {
      setPlanFilter('all');
      setMapFilter('all');
      setSizeFilter('all');
      setSortBy('created_desc');
    } else if (preset === 'small_free_map') {
      setPlanFilter('free');
      setMapFilter('on_map');
      setSizeFilter('small_free');
      setSortBy('visits_desc');
    } else if (preset === 'free_no_map') {
      setPlanFilter('free');
      setMapFilter('not_on_map');
      setSizeFilter('all');
      setSortBy('created_desc');
    } else if (preset === 'paid') {
      setPlanFilter('paid');
      setMapFilter('all');
      setSizeFilter('all');
      setSortBy('expiring_asc');
    } else if (preset === 'expiring') {
      setPlanFilter('expiring_15d');
      setMapFilter('all');
      setSizeFilter('all');
      setSortBy('expiring_asc');
    }
  }

  function handleCrmSaved(updated: Partial<MarketingStoreRow> & { id: string }) {
    setItems((prev) =>
      prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
    );
    setActiveStore((prev) =>
      prev && prev.id === updated.id ? { ...prev, ...updated } : prev
    );
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / 30));
  const csvHref = `/api/marketing/stores?${buildQueryString({ format: 'csv' })}`;

  return (
    <div className="space-y-5">
      <MarketingStoresKpisCards
        kpis={kpis}
        activeQuickPreset={quickPreset}
        onApplyPreset={applyQuickPreset}
      />

      {/* Resumen rápido de barrios con mayor densidad de pequeños locales Free en mapa */}
      {kpis.by_neighborhood.length > 0 && (
        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-bold text-ink">
              🗺️ Concentración territorial por Barrio (clic para filtrar)
            </span>
            {neighborhood !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setNeighborhood('all');
                  setPage(1);
                }}
                className="text-xs font-bold text-emerald-700 hover:underline"
              >
                Ver todos los barrios
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {kpis.by_neighborhood.slice(0, 10).map((nb) => {
              const isSelected =
                neighborhood.toLowerCase() === nb.neighborhood.toLowerCase();
              return (
                <button
                  key={nb.neighborhood}
                  type="button"
                  onClick={() => {
                    setNeighborhood(isSelected ? 'all' : nb.neighborhood);
                    setPage(1);
                  }}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold transition',
                    isSelected
                      ? 'bg-ink text-white'
                      : 'bg-canvas text-ink hover:bg-black/[0.08]'
                  )}
                >
                  {nb.neighborhood} · <strong>{nb.free_count} Free</strong>
                  {nb.free_on_map_count > 0 && (
                    <span className={cn('ml-1', isSelected ? 'text-emerald-300' : 'text-emerald-700')}>
                      ({nb.free_on_map_count} en mapa)
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Barra de filtros multidimensional */}
      <div className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar local, slug, barrio o WhatsApp..."
              className="input h-9 pl-9 text-xs"
            />
          </div>

          <div className="flex items-center gap-2">
            <a href={csvHref} className="btn-secondary h-9 px-3.5 text-xs font-bold">
              <Download className="h-3.5 w-3.5" />
              <span>Exportar CSV</span>
            </a>
            <button
              type="button"
              onClick={() => void loadDirectory()}
              className="icon-btn h-9 w-9"
              title="Actualizar listado"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <select
            value={planFilter}
            onChange={(e) => {
              setPlanFilter(e.target.value);
              setQuickPreset(null);
              setPage(1);
            }}
            className="input h-9 text-xs font-semibold"
          >
            <option value="all">Plan: Todos</option>
            <option value="free">Solo Free</option>
            <option value="paid">Pagos vigentes (Mensual + Anual)</option>
            <option value="monthly">Solo Mensual</option>
            <option value="yearly">Solo Anual</option>
            <option value="expiring_7d">Por vencer ≤ 7 días</option>
            <option value="expiring_15d">Por vencer ≤ 15 días</option>
            <option value="recently_expired">Recién vencidos (≤ 15d)</option>
          </select>

          <select
            value={mapFilter}
            onChange={(e) => {
              setMapFilter(e.target.value);
              setQuickPreset(null);
              setPage(1);
            }}
            className="input h-9 text-xs font-semibold"
          >
            <option value="all">Mapa: Todos</option>
            <option value="on_map">📍 Con pin en Mapa</option>
            <option value="not_on_map">Sin pin en Mapa</option>
          </select>

          <select
            value={sizeFilter}
            onChange={(e) => {
              setSizeFilter(e.target.value);
              setQuickPreset(null);
              setPage(1);
            }}
            className="input h-9 text-xs font-semibold"
          >
            <option value="all">Segmento: Todos</option>
            <option value="small_free">Pequeño local Free (≤20 platos)</option>
            <option value="empty_menu">Carta vacía (0 platos)</option>
            <option value="multi_branch">Con sucursales</option>
            <option value="food_truck">🚚 Food Trucks</option>
          </select>

          <select
            value={crmStatus}
            onChange={(e) => {
              setCrmStatus(e.target.value);
              setPage(1);
            }}
            className="input h-9 text-xs font-semibold"
          >
            <option value="all">CRM: Todos</option>
            {(Object.keys(CRM_STATUS_META) as CrmStatus[]).map((st) => (
              <option key={st} value={st}>
                {CRM_STATUS_META[st].label}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            title="Registrados desde"
            className="input h-9 text-xs"
          />

          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value);
              setPage(1);
            }}
            className="input h-9 text-xs font-semibold"
          >
            <option value="created_desc">Más recientes primero</option>
            <option value="created_asc">Más antiguos primero</option>
            <option value="visits_desc">Más visitas (30d)</option>
            <option value="expiring_asc">Próximos a vencer</option>
            <option value="name_asc">Nombre A–Z</option>
          </select>
        </div>

        {toDate && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <span>Hasta: {toDate}</span>
            <button
              type="button"
              onClick={() => setToDate('')}
              className="underline hover:text-ink"
            >
              Limpiar
            </button>
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          {errorMsg}
        </div>
      )}

      {/* Grilla de locales */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-black/[0.06] px-4 py-3 text-xs">
          <span className="font-bold text-ink">
            {totalCount} local(es) encontrado(s)
          </span>
          <span className="text-muted">
            Página {page} de {totalPages}
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-12 text-muted">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <p className="p-10 text-center text-xs text-muted">
            No hay locales que coincidan con los filtros seleccionados.
          </p>
        ) : (
          <div className="divide-y divide-black/[0.06]">
            {items.map((st) => {
              const crmMeta = CRM_STATUS_META[st.crm_status] ?? CRM_STATUS_META.sin_contactar;
              const tpl = pickDefaultTemplateForStore(st);
              const waHref = buildStoreWhatsAppLink(st.whatsapp, tpl, st);

              return (
                <div
                  key={st.id}
                  className="flex flex-col gap-3 p-4 hover:bg-canvas/40 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-ink">
                        {st.business_type === 'food_truck' ? '🚚 ' : '🏪 '}
                        {st.name}
                      </span>
                      <a
                        href={`/p/${st.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-0.5 rounded-full bg-canvas px-2 py-0.5 font-mono text-[11px] text-muted hover:text-ink"
                      >
                        /p/{st.slug} <ExternalLink className="h-2.5 w-2.5" />
                      </a>

                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10.5px] font-bold',
                          st.effective_plan === 'yearly'
                            ? 'bg-emerald-500/15 text-emerald-800'
                            : st.effective_plan === 'monthly'
                            ? 'bg-blue-500/15 text-blue-800'
                            : 'bg-neutral-200/70 text-neutral-700'
                        )}
                      >
                        {st.effective_plan === 'yearly'
                          ? 'Anual'
                          : st.effective_plan === 'monthly'
                          ? 'Mensual'
                          : 'Free'}
                      </span>

                      {st.is_on_map && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                          <MapPin className="h-3 w-3" /> En Mapa
                        </span>
                      )}

                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10.5px] font-bold',
                          crmMeta.badgeClass
                        )}
                      >
                        {crmMeta.label}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
                      <span>📍 {st.location || 'Sin barrio'}</span>
                      <span>
                        Alta: {st.created_at ? st.created_at.slice(0, 10) : '—'}
                      </span>
                      <span>🍽️ {st.products_count} platos</span>
                      <span className="font-semibold text-ink">
                        👀 {st.visits_30d} visitas (30d)
                      </span>
                      {st.days_until_expiration !== null && st.effective_plan !== 'free' && (
                        <span
                          className={cn(
                            'font-bold',
                            st.days_until_expiration <= 3
                              ? 'text-rose-700'
                              : st.days_until_expiration <= 15
                              ? 'text-amber-800'
                              : 'text-muted'
                          )}
                        >
                          Vence en {st.days_until_expiration}d
                        </span>
                      )}
                      {st.acquisition_campaign && (
                        <span className="font-mono text-[10.5px] text-emerald-800">
                          utm:{st.acquisition_campaign}
                        </span>
                      )}
                    </div>

                    {st.notes && (
                      <p className="line-clamp-1 text-[11px] italic text-subtle">
                        “{st.notes}”
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={waHref}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#25D366] px-3 text-[11px] font-bold text-neutral-950 transition hover:brightness-95"
                    >
                      <WhatsAppIcon className="h-3.5 w-3.5" />
                      <span>WhatsApp</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => setActiveStore(st)}
                      className="btn-secondary h-8 px-3 text-xs font-semibold"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      <span>CRM / Notas</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-black/[0.06] px-4 py-3">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn-secondary h-8 px-3 text-xs disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Anterior
            </button>
            <span className="text-xs font-semibold text-muted">
              Página {page} de {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="btn-secondary h-8 px-3 text-xs disabled:opacity-40"
            >
              Siguiente <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      <StoreCrmDrawer
        store={activeStore}
        onClose={() => setActiveStore(null)}
        onSaved={handleCrmSaved}
      />
    </div>
  );
}
