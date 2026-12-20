'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  Loader2,
  LocateFixed,
  Minus,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { GhibliFoodIcon, GHIBLI_FOOD_CATALOG } from '@/components/map/GhibliFoodIcons';
import { PublicDrawer } from '@/components/navigation/PublicDrawer';
import type { GastroMapMarker, GhibliFoodType } from '@/lib/types';
import { cn } from '@/lib/utils';

type StoreOption = {
  id: string;
  name: string;
  slug: string;
};

type Props = {
  initialMarkers: GastroMapMarker[];
  isAdmin: boolean;
  stores?: StoreOption[];
};

const TILE_SIZE = 256;
const MIN_ZOOM = 4;
const MAX_ZOOM = 18;
// Centro inicial: Buenos Aires (Palermo)
const DEFAULT_CENTER = { lat: -34.5885, lng: -58.4295 };

/** Conversión Web Mercator estándar: longitud/latitud <-> píxeles globales a nivel de zoom */
function lngToWorldX(lng: number, zoom: number): number {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  return ((lng + 180) / 360) * scale;
}

function latToWorldY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  const scale = TILE_SIZE * Math.pow(2, zoom);
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale;
}

function worldXToLng(wx: number, zoom: number): number {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const raw = (wx / scale) * 360 - 180;
  return ((((raw + 180) % 360) + 360) % 360) - 180;
}

function worldYToLat(wy: number, zoom: number): number {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const n = Math.PI - (2 * Math.PI * wy) / scale;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function GastroMapClient({ initialMarkers, isAdmin, stores = [] }: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState({ w: 1024, h: 680 });

  const [markers, setMarkers] = useState<GastroMapMarker[]>(initialMarkers);
  const [center, setCenter] = useState(() =>
    initialMarkers[0]
      ? { lat: initialMarkers[0].lat, lng: initialMarkers[0].lng }
      : DEFAULT_CENTER
  );
  const [zoom, setZoom] = useState(14);

  const [selectedFoodFilter, setSelectedFoodFilter] = useState<GhibliFoodType | 'all'>('all');
  const [selectedMarker, setSelectedMarker] = useState<GastroMapMarker | null>(null);

  // Modo exclusivo Admin para colocar pines Ghibli en el mapa
  const [placingMode, setPlacingMode] = useState(false);
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [draftFood, setDraftFood] = useState<GhibliFoodType>('ramen');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftStoreId, setDraftStoreId] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Estado de arrastre del mapa
  const dragState = useRef<{
    dragging: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
  }>({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    startWorldX: 0,
    startWorldY: 0,
  });

  useEffect(() => {
    const updateSize = () => {
      const el = viewportRef.current;
      if (!el) return;
      setViewportSize({ w: el.clientWidth || 1024, h: el.clientHeight || 680 });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const centerWorldX = useMemo(() => lngToWorldX(center.lng, zoom), [center.lng, zoom]);
  const centerWorldY = useMemo(() => latToWorldY(center.lat, zoom), [center.lat, zoom]);

  // Calcular mosaicos visibles de calles reales (Carto Voyager con estética cálida Ghibli)
  const visibleTiles = useMemo(() => {
    const numTiles = Math.pow(2, zoom);
    const halfW = viewportSize.w / 2;
    const halfH = viewportSize.h / 2;

    const minTileX = Math.floor((centerWorldX - halfW) / TILE_SIZE) - 1;
    const maxTileX = Math.floor((centerWorldX + halfW) / TILE_SIZE) + 1;
    const minTileY = Math.max(0, Math.floor((centerWorldY - halfH) / TILE_SIZE) - 1);
    const maxTileY = Math.min(numTiles - 1, Math.floor((centerWorldY + halfH) / TILE_SIZE) + 1);

    const subdomains = ['a', 'b', 'c', 'd'];
    const tiles: Array<{ key: string; url: string; left: number; top: number }> = [];

    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % numTiles) + numTiles) % numTiles;
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        const sub = subdomains[Math.abs(tx + ty) % subdomains.length];
        const left = tx * TILE_SIZE - (centerWorldX - halfW);
        const top = ty * TILE_SIZE - (centerWorldY - halfH);
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          url: `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${zoom}/${wrappedX}/${ty}.png`,
          left,
          top,
        });
      }
    }
    return tiles;
  }, [centerWorldX, centerWorldY, viewportSize.w, viewportSize.h, zoom]);

  const visibleMarkers = useMemo(() => {
    if (selectedFoodFilter === 'all') return markers;
    return markers.filter((m) => m.food_type === selectedFoodFilter);
  }, [markers, selectedFoodFilter]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-map-ui="true"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragState.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: centerWorldX,
      startWorldY: centerWorldY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.dragging) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragState.current.moved = true;
    }
    const nextWX = dragState.current.startWorldX - dx;
    const maxWorld = TILE_SIZE * Math.pow(2, zoom);
    const nextWY = Math.max(0, Math.min(maxWorld, dragState.current.startWorldY - dy));

    setCenter({
      lng: worldXToLng(nextWX, zoom),
      lat: worldYToLat(nextWY, zoom),
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragState.current.dragging) return;
    const wasClick = !dragState.current.moved;
    dragState.current.dragging = false;

    if (wasClick && isAdmin && placingMode && viewportRef.current) {
      const rect = viewportRef.current.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const worldX = centerWorldX - viewportSize.w / 2 + clickX;
      const worldY = centerWorldY - viewportSize.h / 2 + clickY;
      setDraftCoords({
        lat: Number(worldYToLat(worldY, zoom).toFixed(6)),
        lng: Number(worldXToLng(worldX, zoom).toFixed(6)),
      });
      setSelectedMarker(null);
      setErrorMsg(null);
    } else if (wasClick) {
      setSelectedMarker(null);
    }
  };

  const handleWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    setZoom((z) => {
      const next = e.deltaY < 0 ? z + 1 : z - 1;
      return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next));
    });
  }, []);

  function locateMe() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCenter({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setZoom(15);
      },
      () => undefined,
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }

  async function handleSaveMarker(e: React.FormEvent) {
    e.preventDefault();
    if (!draftCoords || !isAdmin) return;

    const cleanTitle = draftTitle.trim();
    if (!cleanTitle) {
      setErrorMsg('Ingresá un nombre.');
      return;
    }

    const linkedStore = stores.find((s) => s.id === draftStoreId);

    try {
      setSaving(true);
      setErrorMsg(null);
      const res = await fetch('/api/map-markers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lat: draftCoords.lat,
          lng: draftCoords.lng,
          food_type: draftFood,
          title: cleanTitle,
          note: draftNote.trim() || null,
          store_id: linkedStore?.id ?? null,
          store_slug: linkedStore?.slug ?? null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo guardar.');
      }

      setMarkers((prev) => [data.marker as GastroMapMarker, ...prev]);
      setDraftCoords(null);
      setDraftTitle('');
      setDraftNote('');
      setDraftStoreId('');
      setPlacingMode(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMarker(id: string) {
    if (!isAdmin) return;
    if (id.startsWith('demo-')) {
      setMarkers((prev) => prev.filter((m) => m.id !== id));
      setSelectedMarker(null);
      return;
    }
    try {
      setDeletingId(id);
      const res = await fetch(`/api/map-markers?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setMarkers((prev) => prev.filter((m) => m.id !== id));
        setSelectedMarker(null);
      }
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#f4ebd9]">
      {/* Barra Superior Minimalista */}
      <header className="relative z-30 flex flex-col gap-2 border-b border-[#3d2c24]/10 bg-[#fdf8ee]/90 px-4 py-2.5 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <PublicDrawer variant="light" />
            <Logo />
            <span className="hidden sm:inline text-xs font-semibold text-[#6f5846]">
              · Mapa Gastronómico
            </span>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setPlacingMode((v) => !v);
                  setDraftCoords(null);
                }}
                className={cn(
                  'btn h-9 px-3.5 text-xs font-semibold',
                  placingMode
                    ? 'bg-amber-600 text-white shadow-md'
                    : 'bg-[#3d2c24] text-[#fdf8ee]'
                )}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{placingMode ? 'Tocá el mapa...' : 'Colocar comida'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Filtros estilo Ghibli por tipo de comida */}
        <div className="no-scrollbar mx-auto flex w-full max-w-6xl items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedFoodFilter('all')}
            className={cn(
              'btn h-8 shrink-0 px-3 text-xs font-semibold',
              selectedFoodFilter === 'all'
                ? 'bg-[#3d2c24] text-[#fdf8ee]'
                : 'bg-white/75 text-[#3d2c24] ring-1 ring-[#3d2c24]/10'
            )}
          >
            Todos ({markers.length})
          </button>

          {GHIBLI_FOOD_CATALOG.map((item) => {
            const active = selectedFoodFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedFoodFilter(active ? 'all' : item.id)}
                className={cn(
                  'btn h-8 shrink-0 gap-1.5 pl-1.5 pr-3 text-xs font-semibold',
                  active
                    ? 'bg-[#3d2c24] text-[#fdf8ee]'
                    : 'bg-white/75 text-[#3d2c24] ring-1 ring-[#3d2c24]/10'
                )}
              >
                <GhibliFoodIcon type={item.id} size={22} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Lienzo Geográfico Interactivo con Gradación Acuarela Ghibli */}
      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        className={cn(
          'relative flex-1 select-none overflow-hidden touch-none',
          placingMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        )}
      >
        {/* Capa de mosaicos reales con filtro cálido Ghibli */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            filter: 'sepia(0.22) saturate(1.18) contrast(0.96) brightness(1.01)',
          }}
        >
          {visibleTiles.map((t) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={t.key}
              src={t.url}
              alt=""
              draggable={false}
              style={{
                position: 'absolute',
                left: `${Math.round(t.left)}px`,
                top: `${Math.round(t.top)}px`,
                width: `${TILE_SIZE}px`,
                height: `${TILE_SIZE}px`,
              }}
              className="max-w-none select-none"
            />
          ))}
        </div>

        {/* Pines de comida estilo Ghibli */}
        {visibleMarkers.map((marker) => {
          const mx = lngToWorldX(marker.lng, zoom) - (centerWorldX - viewportSize.w / 2);
          const my = latToWorldY(marker.lat, zoom) - (centerWorldY - viewportSize.h / 2);

          if (mx < -60 || mx > viewportSize.w + 60 || my < -60 || my > viewportSize.h + 60) {
            return null;
          }

          const isSelected = selectedMarker?.id === marker.id;

          return (
            <button
              key={marker.id}
              type="button"
              data-map-ui="true"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedMarker(marker);
                setDraftCoords(null);
              }}
              style={{
                left: `${mx}px`,
                top: `${my}px`,
              }}
              className={cn(
                'group absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-300 hover:scale-110 active:scale-95',
                isSelected ? 'z-20 scale-115' : 'z-10'
              )}
              title={marker.title}
            >
              <div className="relative drop-shadow-[0_6px_10px_rgba(61,44,36,0.28)]">
                <GhibliFoodIcon type={marker.food_type} size={46} />
                <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-full border border-[#3d2c24]/15 bg-[#fdf8ee]/95 px-2.5 py-0.5 text-[11px] font-bold text-[#3d2c24] shadow-sm">
                  {marker.title}
                </span>
              </div>
            </button>
          );
        })}

        {/* Pin temporal cuando el Admin hizo clic para crear uno nuevo */}
        {isAdmin && draftCoords && (
          <div
            data-map-ui="true"
            style={{
              left: `${lngToWorldX(draftCoords.lng, zoom) - (centerWorldX - viewportSize.w / 2)}px`,
              top: `${latToWorldY(draftCoords.lat, zoom) - (centerWorldY - viewportSize.h / 2)}px`,
            }}
            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 animate-pop"
          >
            <GhibliFoodIcon type={draftFood} size={50} />
          </div>
        )}

        {/* Controles flotantes de Zoom y Ubicación */}
        <div
          data-map-ui="true"
          className="absolute bottom-6 right-4 z-20 flex flex-col gap-2"
        >
          <button
            type="button"
            onClick={locateMe}
            className="grid h-10 w-10 place-items-center rounded-full border border-[#3d2c24]/15 bg-[#fdf8ee]/95 text-[#3d2c24] shadow-lg transition hover:bg-white active:scale-95"
            title="Ir a mi ubicación"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z + 1))}
            className="grid h-10 w-10 place-items-center rounded-full border border-[#3d2c24]/15 bg-[#fdf8ee]/95 text-[#3d2c24] shadow-lg transition hover:bg-white active:scale-95"
            aria-label="Acercar"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z - 1))}
            className="grid h-10 w-10 place-items-center rounded-full border border-[#3d2c24]/15 bg-[#fdf8ee]/95 text-[#3d2c24] shadow-lg transition hover:bg-white active:scale-95"
            aria-label="Alejar"
          >
            <Minus className="h-4 w-4" />
          </button>
        </div>

        {/* Tarjeta emergente al tocar un marcador Ghibli */}
        {selectedMarker && (
          <div
            data-map-ui="true"
            className="absolute bottom-6 left-4 right-16 sm:right-auto sm:w-80 z-30 rounded-3xl border border-[#3d2c24]/15 bg-[#fdf8ee]/95 p-4 text-[#3d2c24] shadow-2xl backdrop-blur-xl animate-fade-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <GhibliFoodIcon type={selectedMarker.food_type} size={44} />
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold">{selectedMarker.title}</h3>
                  {selectedMarker.note && (
                    <p className="mt-0.5 text-xs text-[#6f5846] line-clamp-2">
                      {selectedMarker.note}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMarker(null)}
                className="icon-btn h-7 w-7 shrink-0"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3 flex items-center gap-2">
              {selectedMarker.store_slug && (
                <Link
                  href={`/p/${selectedMarker.store_slug}?view=catalogo`}
                  className="btn h-9 flex-1 bg-[#3d2c24] text-xs font-semibold text-[#fdf8ee]"
                >
                  <span>Ver carta</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              )}

              {isAdmin && (
                <button
                  type="button"
                  disabled={deletingId === selectedMarker.id}
                  onClick={() => handleDeleteMarker(selectedMarker.id)}
                  className="btn h-9 bg-red-500/10 px-3 text-xs font-semibold text-red-700 hover:bg-red-500/20"
                  title="Eliminar marcador"
                >
                  {deletingId === selectedMarker.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                </button>
              )}
            </div>
          </div>
        )}

        {/* Modal Admin: Crear nuevo marcador Ghibli en la coordenada clickeada */}
        {isAdmin && draftCoords && (
          <div
            data-map-ui="true"
            className="absolute bottom-6 left-4 right-4 sm:right-auto sm:w-96 z-30 rounded-3xl border border-[#3d2c24]/15 bg-white p-5 text-ink shadow-2xl animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Nuevo punto Ghibli</h3>
              <button
                type="button"
                onClick={() => setDraftCoords(null)}
                className="icon-btn h-7 w-7"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMarker} className="mt-3 space-y-3">
              {/* Selector de comida Ghibli */}
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto py-1">
                {GHIBLI_FOOD_CATALOG.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDraftFood(item.id)}
                    className={cn(
                      'flex shrink-0 flex-col items-center gap-1 rounded-2xl p-1.5 text-[10px] font-semibold transition',
                      draftFood === item.id
                        ? 'bg-amber-500/15 ring-2 ring-amber-600'
                        : 'bg-canvas hover:bg-black/5'
                    )}
                  >
                    <GhibliFoodIcon type={item.id} size={32} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              <input
                type="text"
                required
                maxLength={80}
                placeholder="Nombre del lugar"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="input h-10 text-sm"
              />

              <input
                type="text"
                maxLength={220}
                placeholder="Nota breve (opcional)"
                value={draftNote}
                onChange={(e) => setDraftNote(e.target.value)}
                className="input h-10 text-sm"
              />

              {stores.length > 0 && (
                <select
                  value={draftStoreId}
                  onChange={(e) => setDraftStoreId(e.target.value)}
                  className="input h-10 text-xs"
                >
                  <option value="">Sin vincular a carta (opcional)</option>
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (/p/{s.slug})
                    </option>
                  ))}
                </select>
              )}

              {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}

              <button
                type="submit"
                disabled={saving}
                className="btn-primary h-10 w-full text-xs"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar en el mapa'}
              </button>
            </form>
          </div>
        )}

        {/* Atribución legal OpenStreetMap discreta */}
        <div className="pointer-events-none absolute bottom-1.5 left-3 text-[10px] text-[#3d2c24]/55">
          © OpenStreetMap · Carto
        </div>
      </div>
    </div>
  );
}
