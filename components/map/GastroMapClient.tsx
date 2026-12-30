'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  Check,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { GhibliFoodIcon, GHIBLI_FOOD_CATALOG } from '@/components/map/GhibliFoodIcons';
import { PublicDrawer } from '@/components/navigation/PublicDrawer';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import { buildMapTileUrl, MAP_ATTRIBUTION_TEXT } from '@/lib/map/tiles';
import { trackEvent } from '@/lib/marketing/track';
import type {
  BusinessType,
  GastroEvent,
  GastroMapMarker,
  GhibliFoodType,
} from '@/lib/types';
import { cn } from '@/lib/utils';

type StoreOption = {
  id: string;
  name: string;
  slug: string;
  whatsapp?: string;
  business_type?: BusinessType;
};

type Props = {
  initialMarkers: GastroMapMarker[];
  initialEvents?: GastroEvent[];
  isAdmin: boolean;
  stores?: StoreOption[];
  ownedStores?: StoreOption[];
};

const TILE_SIZE = 256;
const MIN_ZOOM = 4;
const MAX_ZOOM = 18;
const DEFAULT_CENTER = { lat: -34.5885, lng: -58.4295 };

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

function formatEventDateRange(startsAt?: string | null, endsAt?: string | null) {
  if (!startsAt && !endsAt) return null;
  const fmt = new Intl.DateTimeFormat('es-AR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Argentina/Buenos_Aires',
  });
  if (startsAt && endsAt) {
    return `${fmt.format(new Date(startsAt))} – ${fmt.format(new Date(endsAt))}`;
  }
  return fmt.format(new Date((startsAt || endsAt)!));
}

export function GastroMapClient({
  initialMarkers,
  initialEvents = [],
  isAdmin,
  stores = [],
  ownedStores = [],
}: Props) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportSize, setViewportSize] = useState({ w: 1024, h: 680 });

  const [markers, setMarkers] = useState<GastroMapMarker[]>(initialMarkers);
  const [events, setEvents] = useState<GastroEvent[]>(initialEvents);

  const [center, setCenter] = useState(() => {
    if (initialEvents[0]) {
      return { lat: initialEvents[0].lat, lng: initialEvents[0].lng };
    }
    if (initialMarkers[0]) {
      return { lat: initialMarkers[0].lat, lng: initialMarkers[0].lng };
    }
    return DEFAULT_CENTER;
  });
  const [zoom, setZoom] = useState(14);

  const [selectedFoodFilter, setSelectedFoodFilter] = useState<
    GhibliFoodType | 'all' | 'events'
  >('all');
  const [selectedMarker, setSelectedMarker] = useState<GastroMapMarker | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  // Modo Admin en el mapa: colocar pin gastronómico o crear Punto de Evento
  const [placingMode, setPlacingMode] = useState<'none' | 'marker' | 'event'>('none');
  const [draftCoords, setDraftCoords] = useState<{ lat: number; lng: number } | null>(null);

  // Formulario pin
  const [draftFood, setDraftFood] = useState<GhibliFoodType>('ramen');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftNote, setDraftNote] = useState('');
  const [draftStoreId, setDraftStoreId] = useState('');

  // Formulario Punto de Evento (solo Admin)
  const [eventTitle, setEventTitle] = useState('');
  const [eventAddress, setEventAddress] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventStartsAt, setEventStartsAt] = useState('');
  const [eventEndsAt, setEventEndsAt] = useState('');

  // Adhesión rápida del dueño directamente desde el evento abierto
  const [joinStoreId, setJoinStoreId] = useState<string>(ownedStores[0]?.id || '');
  const [joinNote, setJoinNote] = useState('');
  const [joiningBusy, setJoiningBusy] = useState(false);
  const [joinSuccessMsg, setJoinSuccessMsg] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dragState = useRef({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    startWorldX: 0,
    startWorldY: 0,
  });

  // Punteros activos para soporte de pinch-to-zoom con dos dedos en móviles
  const activePointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchState = useRef<{ initialDist: number; initialZoom: number } | null>(null);
  const wheelAccumRef = useRef({ delta: 0, lastStepMs: 0 });

  useEffect(() => {
    setJoinSuccessMsg(null);
    setErrorMsg(null);
  }, [selectedEventId, selectedMarker?.id]);

  // Listener nativo no-pasivo de rueda/trackpad con acumulador suave para no saltar 4 niveles de golpe
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement | null)?.closest('[data-map-ui="true"]')) {
        return;
      }
      e.preventDefault();
      const now = Date.now();
      wheelAccumRef.current.delta += e.deltaY;

      if (
        Math.abs(wheelAccumRef.current.delta) >= 45 &&
        now - wheelAccumRef.current.lastStepMs >= 130
      ) {
        const step = wheelAccumRef.current.delta < 0 ? 1 : -1;
        wheelAccumRef.current.delta = 0;
        wheelAccumRef.current.lastStepMs = now;
        setZoom((z) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z + step)));
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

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

  const visibleTiles = useMemo(() => {
    const numTiles = Math.pow(2, zoom);
    const halfW = viewportSize.w / 2;
    const halfH = viewportSize.h / 2;

    const minTileX = Math.floor((centerWorldX - halfW) / TILE_SIZE) - 1;
    const maxTileX = Math.floor((centerWorldX + halfW) / TILE_SIZE) + 1;
    const minTileY = Math.max(0, Math.floor((centerWorldY - halfH) / TILE_SIZE) - 1);
    const maxTileY = Math.min(numTiles - 1, Math.floor((centerWorldY + halfH) / TILE_SIZE) + 1);

    const tiles: Array<{ key: string; url: string; left: number; top: number }> = [];

    for (let tx = minTileX; tx <= maxTileX; tx++) {
      const wrappedX = ((tx % numTiles) + numTiles) % numTiles;
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        tiles.push({
          key: `${zoom}-${tx}-${ty}`,
          url: buildMapTileUrl(zoom, wrappedX, ty),
          left: tx * TILE_SIZE - (centerWorldX - halfW),
          top: ty * TILE_SIZE - (centerWorldY - halfH),
        });
      }
    }
    return tiles;
  }, [centerWorldX, centerWorldY, viewportSize.w, viewportSize.h, zoom]);

  const visibleMarkers = useMemo(() => {
    if (selectedFoodFilter === 'events') return [];
    if (selectedFoodFilter === 'all') return markers;
    return markers.filter((m) => m.food_type === selectedFoodFilter);
  }, [markers, selectedFoodFilter]);

  const visibleEvents = useMemo(() => {
    if (selectedFoodFilter === 'all' || selectedFoodFilter === 'events') {
      return events;
    }
    return [];
  }, [events, selectedFoodFilter]);

  const getTwoPointerDistance = () => {
    const pts = Array.from(activePointers.current.values());
    if (pts.length < 2) return 0;
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-map-ui="true"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.current.size === 2) {
      dragState.current.dragging = false;
      dragState.current.moved = true;
      pinchState.current = {
        initialDist: Math.max(20, getTwoPointerDistance()),
        initialZoom: zoom,
      };
      return;
    }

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
    if (activePointers.current.has(e.pointerId)) {
      activePointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointers.current.size === 2 && pinchState.current) {
      const dist = getTwoPointerDistance();
      if (dist > 10) {
        const ratio = dist / pinchState.current.initialDist;
        const deltaZoom = Math.round(Math.log2(ratio));
        const targetZoom = Math.max(
          MIN_ZOOM,
          Math.min(MAX_ZOOM, pinchState.current.initialZoom + deltaZoom)
        );
        if (targetZoom !== zoom) {
          setZoom(targetZoom);
        }
      }
      return;
    }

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
    activePointers.current.delete(e.pointerId);
    if (activePointers.current.size < 2) {
      pinchState.current = null;
    }

    if (!dragState.current.dragging) return;
    const wasClick = !dragState.current.moved;
    dragState.current.dragging = false;

    if (wasClick && isAdmin && placingMode !== 'none' && viewportRef.current) {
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
      setSelectedEventId(null);
      setErrorMsg(null);
    } else if (wasClick) {
      setSelectedMarker(null);
      setSelectedEventId(null);
    }
  };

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
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.');

      setMarkers((prev) => [data.marker as GastroMapMarker, ...prev]);
      setDraftCoords(null);
      setDraftTitle('');
      setDraftNote('');
      setDraftStoreId('');
      setPlacingMode('none');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!draftCoords || !isAdmin) return;

    const cleanTitle = eventTitle.trim();
    if (cleanTitle.length < 2) {
      setErrorMsg('Ingresá el nombre del evento.');
      return;
    }

    try {
      setSaving(true);
      setErrorMsg(null);
      const res = await fetch('/api/map-events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: cleanTitle,
          address_label: eventAddress.trim() || null,
          description: eventDescription.trim() || null,
          lat: draftCoords.lat,
          lng: draftCoords.lng,
          starts_at: eventStartsAt ? new Date(eventStartsAt).toISOString() : null,
          ends_at: eventEndsAt ? new Date(eventEndsAt).toISOString() : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo crear el evento.');

      const created = data.event as GastroEvent;
      setEvents((prev) => [created, ...prev]);
      setDraftCoords(null);
      setEventTitle('');
      setEventAddress('');
      setEventDescription('');
      setEventStartsAt('');
      setEventEndsAt('');
      setPlacingMode('none');
      setSelectedEventId(created.id);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al crear el evento.');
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

  async function handleDeleteEvent(id: string) {
    if (!isAdmin) return;
    if (!confirm('¿Eliminar este Punto de Evento del Paseo Gastronómico?')) return;
    if (id.startsWith('demo-')) {
      setEvents((prev) => prev.filter((ev) => ev.id !== id));
      setSelectedEventId(null);
      return;
    }
    try {
      setDeletingId(id);
      const res = await fetch(`/api/map-events?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setEvents((prev) => prev.filter((ev) => ev.id !== id));
        setSelectedEventId(null);
      }
    } finally {
      setDeletingId(null);
    }
  }

  async function handleQuickJoinEvent(ev: GastroEvent) {
    if (!joinStoreId) return;
    try {
      setJoiningBusy(true);
      setErrorMsg(null);
      setJoinSuccessMsg(null);
      const chosen = ownedStores.find((s) => s.id === joinStoreId);

      // Si es Super-Admin, adhiere directo; si es dueño regular, envía ticket con aprobación
      if (isAdmin) {
        const res = await fetch('/api/map-events/participants', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            event_id: ev.id,
            store_id: joinStoreId,
            note: joinNote.trim() || null,
            remove_loose_pin: chosen?.business_type === 'food_truck',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'No se pudo adherir.');

        setEvents((prev) =>
          prev.map((item) =>
            item.id === ev.id
              ? {
                  ...item,
                  participants: [
                    ...item.participants.filter((p) => p.store_id !== joinStoreId),
                    data.participant,
                  ],
                }
              : item
          )
        );
        if (chosen?.business_type === 'food_truck') {
          setMarkers((prev) =>
            prev.filter((m) => !(m.store_id === joinStoreId && m.owner_managed))
          );
        }
        setJoinNote('');
        setJoinSuccessMsg('¡Negocio adherido al evento!');
      } else {
        const res = await fetch('/api/map-requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            store_id: joinStoreId,
            request_type: 'event_join',
            event_id: ev.id,
            note: joinNote.trim() || null,
            remove_loose_pin: chosen?.business_type === 'food_truck',
            contact_whatsapp: chosen?.whatsapp || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'No se pudo enviar la solicitud.');
        setJoinNote('');
        setJoinSuccessMsg(
          '¡Solicitud enviada! Un administrador la revisará antes de publicar tu local en el evento.'
        );
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al enviar solicitud.');
    } finally {
      setJoiningBusy(false);
    }
  }

  async function handleQuickLeaveEvent(ev: GastroEvent, storeId: string) {
    if (!confirm('¿Retirar este negocio del Punto de Evento?')) return;
    try {
      setJoiningBusy(true);
      setErrorMsg(null);
      const res = await fetch(
        `/api/map-events/participants?event_id=${encodeURIComponent(
          ev.id
        )}&store_id=${encodeURIComponent(storeId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'No se pudo retirar el negocio del evento.');
      }
      setEvents((prev) =>
        prev.map((item) =>
          item.id === ev.id
            ? {
                ...item,
                participants: item.participants.filter((p) => p.store_id !== storeId),
              }
            : item
        )
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al salir del evento.');
    } finally {
      setJoiningBusy(false);
    }
  }

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-[#f4ebd9]">
      {/* Barra Superior Minimalista */}
      <header className="relative z-30 flex flex-col gap-2 border-b border-[#3d2c24]/10 bg-[#fdf8ee]/95 px-3.5 py-2.5 backdrop-blur-xl sm:px-4">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <PublicDrawer variant="light" />
            <Logo />
            <span className="hidden truncate sm:inline text-xs font-semibold text-[#6f5846]">
              · Paseo Gastronómico
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPlacingMode((m) => (m === 'event' ? 'none' : 'event'));
                    setDraftCoords(null);
                  }}
                  className={cn(
                    'btn h-9 px-3 text-xs font-semibold',
                    placingMode === 'event'
                      ? 'bg-fuchsia-600 text-white shadow-md'
                      : 'bg-fuchsia-600/10 text-fuchsia-900 ring-1 ring-fuchsia-600/20 hover:bg-fuchsia-600/15'
                  )}
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  <span>{placingMode === 'event' ? 'Tocá el mapa...' : 'Crear Evento'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPlacingMode((m) => (m === 'marker' ? 'none' : 'marker'));
                    setDraftCoords(null);
                  }}
                  className={cn(
                    'btn h-9 px-3 text-xs font-semibold',
                    placingMode === 'marker'
                      ? 'bg-amber-600 text-white shadow-md'
                      : 'bg-[#3d2c24] text-[#fdf8ee]'
                  )}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">
                    {placingMode === 'marker' ? 'Tocá el mapa...' : 'Colocar pin'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Filtros por Eventos y tipo de comida */}
        <div className="no-scrollbar mx-auto flex w-full max-w-6xl items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedFoodFilter('all')}
            className={cn(
              'btn h-8 shrink-0 px-3 text-xs font-semibold',
              selectedFoodFilter === 'all'
                ? 'bg-[#3d2c24] text-[#fdf8ee]'
                : 'bg-white/80 text-[#3d2c24] ring-1 ring-[#3d2c24]/10'
            )}
          >
            Todos ({markers.length + events.length})
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedFoodFilter((f) => (f === 'events' ? 'all' : 'events'));
              if (events[0]) {
                setCenter({ lat: events[0].lat, lng: events[0].lng });
              }
            }}
            className={cn(
              'btn h-8 shrink-0 gap-1 px-3 text-xs font-bold',
              selectedFoodFilter === 'events'
                ? 'bg-fuchsia-600 text-white shadow-sm'
                : 'bg-fuchsia-50 text-fuchsia-900 ring-1 ring-fuchsia-600/20'
            )}
          >
            <span>🎪 Eventos ({events.length})</span>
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
                    : 'bg-white/80 text-[#3d2c24] ring-1 ring-[#3d2c24]/10'
                )}
              >
                <GhibliFoodIcon type={item.id} size={22} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Lienzo Geográfico Interactivo */}
      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={cn(
          'relative flex-1 select-none overflow-hidden touch-none',
          placingMode !== 'none' ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        )}
      >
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

        {/* PUNTOS DE EVENTO (visibles en Todos o Eventos) */}
        {visibleEvents.map((ev) => {
          const ex = lngToWorldX(ev.lng, zoom) - (centerWorldX - viewportSize.w / 2);
          const ey = latToWorldY(ev.lat, zoom) - (centerWorldY - viewportSize.h / 2);
          if (ex < -80 || ex > viewportSize.w + 80 || ey < -80 || ey > viewportSize.h + 80) {
            return null;
          }
          const isSelected = selectedEventId === ev.id;
          return (
            <button
              key={ev.id}
              type="button"
              data-map-ui="true"
              onClick={(e) => {
                e.stopPropagation();
                setSelectedEventId(ev.id);
                setSelectedMarker(null);
                setDraftCoords(null);
                trackEvent({
                  eventName: 'event_view',
                  audience: 'b2c',
                  neighborhood: ev.address_label ?? null,
                });
              }}
              style={{ left: `${ex}px`, top: `${ey}px` }}
              className={cn(
                'group absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-300 hover:scale-105 active:scale-95',
                isSelected ? 'z-30 scale-110' : 'z-20'
              )}
              title={ev.title}
            >
              <div className="flex flex-col items-center">
                <div className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-gradient-to-tr from-fuchsia-600 via-rose-500 to-amber-500 text-xl shadow-[0_8px_20px_rgba(192,38,211,0.45)]">
                  <span>🎪</span>
                  <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-[20px] place-items-center rounded-full bg-neutral-950 px-1 text-[10px] font-black text-white ring-2 ring-white">
                    {ev.participants.length}
                  </span>
                </div>
                <span className="mt-1 max-w-[170px] truncate rounded-full bg-fuchsia-700 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-md">
                  {ev.title}
                </span>
              </div>
            </button>
          );
        })}

        {/* Pines de locales y Food Trucks individuales */}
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
                setSelectedEventId(null);
                setDraftCoords(null);
                trackEvent({
                  eventName: 'map_pin_click',
                  audience: 'b2c',
                  storeId: marker.store_id ?? null,
                });
              }}
              style={{ left: `${mx}px`, top: `${my}px` }}
              className={cn(
                'group absolute -translate-x-1/2 -translate-y-1/2 transition-transform duration-300 hover:scale-110 active:scale-95',
                isSelected ? 'z-20 scale-115' : 'z-10'
              )}
              title={marker.title}
            >
              <div className="relative drop-shadow-[0_6px_10px_rgba(61,44,36,0.28)]">
                <GhibliFoodIcon type={marker.food_type} size={46} />
                <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-full border border-[#3d2c24]/15 bg-[#fdf8ee]/95 px-2.5 py-0.5 text-[11px] font-bold text-[#3d2c24] shadow-sm">
                  {marker.business_type === 'food_truck' ? '🚚 ' : ''}
                  {marker.title}
                </span>
              </div>
            </button>
          );
        })}

        {/* Pin temporal cuando el Admin tocó para crear marcador o evento */}
        {isAdmin && draftCoords && (
          <div
            data-map-ui="true"
            style={{
              left: `${lngToWorldX(draftCoords.lng, zoom) - (centerWorldX - viewportSize.w / 2)}px`,
              top: `${latToWorldY(draftCoords.lat, zoom) - (centerWorldY - viewportSize.h / 2)}px`,
            }}
            className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 animate-pop"
          >
            {placingMode === 'event' ? (
              <div className="grid h-12 w-12 place-items-center rounded-full border-2 border-white bg-fuchsia-600 text-xl shadow-xl">
                🎪
              </div>
            ) : (
              <GhibliFoodIcon type={draftFood} size={50} />
            )}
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

        {/* =====================================================================
            TARJETA DE EVENTO AL TOCAR UN PUNTO DE EVENTO (MUESTRA TODOS LOS LOCALES ADHERIDOS)
           ===================================================================== */}
        {selectedEvent && (
          <div
            data-map-ui="true"
            className="absolute bottom-4 left-3 right-3 sm:bottom-6 sm:left-4 sm:right-auto sm:w-[420px] max-h-[72dvh] overflow-y-auto z-30 rounded-3xl border border-fuchsia-500/25 bg-white/98 p-4 sm:p-5 text-ink shadow-2xl backdrop-blur-xl animate-fade-in space-y-3.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-500/12 px-2.5 py-0.5 text-[10.5px] font-bold text-fuchsia-800">
                  🎪 Punto de Evento · {selectedEvent.participants.length} lugar(es)
                </span>
                <h3 className="mt-1 text-base font-extrabold tracking-tight text-ink">
                  {selectedEvent.title}
                </h3>
                {selectedEvent.address_label && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-muted">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-fuchsia-600" />
                    {selectedEvent.address_label}
                  </p>
                )}
                {formatEventDateRange(selectedEvent.starts_at, selectedEvent.ends_at) && (
                  <p className="mt-0.5 text-[11px] font-semibold text-fuchsia-800">
                    📅 {formatEventDateRange(selectedEvent.starts_at, selectedEvent.ends_at)}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {isAdmin && (
                  <button
                    type="button"
                    disabled={deletingId === selectedEvent.id}
                    onClick={() => handleDeleteEvent(selectedEvent.id)}
                    className="icon-btn h-8 w-8 text-red-600 hover:bg-red-50"
                    title="Eliminar evento"
                  >
                    {deletingId === selectedEvent.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedEventId(null)}
                  className="icon-btn h-8 w-8"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {selectedEvent.description && (
              <p className="text-xs leading-relaxed text-muted">{selectedEvent.description}</p>
            )}

            {/* Lista de locales y Food Trucks adheridos con botón directo a su Carta */}
            <div className="space-y-2 border-t border-black/[0.06] pt-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-subtle">
                Lugares de comida en este evento
              </p>

              {selectedEvent.participants.length === 0 ? (
                <p className="rounded-2xl bg-canvas px-3.5 py-4 text-center text-xs text-muted">
                  Aún no se adhirieron locales ni food trucks a este evento.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedEvent.participants.map((p) => {
                    const isOwnerOfThis = ownedStores.some((s) => s.id === p.store_id);
                    const isTruck = p.store.business_type === 'food_truck';
                    return (
                      <div
                        key={p.id}
                        className="flex items-center justify-between gap-2.5 rounded-2xl border border-black/[0.07] bg-canvas/60 p-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="relative grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-neutral-900 text-white">
                            {p.store.logo_url ? (
                              <Image
                                src={p.store.logo_url}
                                alt={p.store.name}
                                fill
                                sizes="40px"
                                className="object-cover"
                              />
                            ) : isTruck ? (
                              <Truck className="h-4.5 w-4.5" />
                            ) : (
                              <StoreIcon className="h-4.5 w-4.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate text-xs font-bold text-ink">
                                {p.store.name}
                              </p>
                              <span className="shrink-0 rounded-full bg-white px-1.5 py-0.5 text-[9.5px] font-semibold text-muted ring-1 ring-black/5">
                                {isTruck ? '🚚 Truck' : '🏪 Local'}
                              </span>
                            </div>
                            <p className="truncate text-[11px] text-muted">
                              {p.note || p.store.tagline || p.store.category_tag || 'Carta digital'}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <Link
                            href={`/p/${p.store.slug}?view=catalogo`}
                            className="btn-primary h-8 px-2.5 text-[11px] font-bold"
                          >
                            <span>Ver carta</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                          {p.store.whatsapp && (
                            <a
                              href={`https://wa.me/${p.store.whatsapp}`}
                              target="_blank"
                              rel="noreferrer"
                              className="icon-btn h-8 w-8 bg-white text-whatsapp-dark ring-1 ring-black/5"
                              title="WhatsApp"
                            >
                              <WhatsAppIcon className="h-3.5 w-3.5 text-whatsapp" />
                            </a>
                          )}
                          {(isOwnerOfThis || isAdmin) && (
                            <button
                              type="button"
                              disabled={joiningBusy}
                              onClick={() => handleQuickLeaveEvent(selectedEvent, p.store_id)}
                              className="icon-btn h-8 w-8 text-red-600 hover:bg-red-50"
                              title="Retirar del evento"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Si el usuario logueado es dueño de negocio(s), puede adherirse directo desde aquí */}
            {ownedStores.length > 0 && (
              <div className="space-y-2 border-t border-black/[0.06] pt-3">
                <p className="text-[11px] font-bold text-ink">
                  ¿Participás en este evento con tu negocio o Food Truck?
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <select
                    value={joinStoreId}
                    onChange={(e) => setJoinStoreId(e.target.value)}
                    className="input h-9 flex-1 text-xs font-semibold"
                  >
                    {ownedStores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.business_type === 'food_truck' ? '🚚 ' : '🏪 '}
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={joiningBusy || !joinStoreId}
                    onClick={() => handleQuickJoinEvent(selectedEvent)}
                    className="btn-primary h-9 shrink-0 bg-fuchsia-600 px-3 text-xs font-bold hover:bg-fuchsia-700"
                  >
                    {joiningBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    <span>{isAdmin ? 'Sumar directo' : 'Solicitar unirme'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={160}
                  value={joinNote}
                  onChange={(e) => setJoinNote(e.target.value)}
                  placeholder="Nota opcional (ej: Stand #4 · Café de especialidad)"
                  className="input h-8.5 text-xs"
                />
                {joinSuccessMsg && (
                  <p className="text-[11px] font-semibold text-emerald-700">{joinSuccessMsg}</p>
                )}
                {errorMsg && <p className="text-[11px] text-red-600">{errorMsg}</p>}
              </div>
            )}
          </div>
        )}

        {/* Tarjeta emergente al tocar un marcador individual */}
        {selectedMarker && (
          <div
            data-map-ui="true"
            className="absolute bottom-6 left-4 right-16 sm:right-auto sm:w-80 z-30 rounded-3xl border border-[#3d2c24]/15 bg-[#fdf8ee]/95 p-4 text-[#3d2c24] shadow-2xl backdrop-blur-xl animate-fade-in"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <GhibliFoodIcon type={selectedMarker.food_type} size={44} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="truncate text-sm font-bold">{selectedMarker.title}</h3>
                    {selectedMarker.business_type === 'food_truck' && (
                      <span className="shrink-0 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        🚚 Truck
                      </span>
                    )}
                  </div>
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

        {/* Modal Admin: Crear Punto de Evento en la coordenada clickeada */}
        {isAdmin && draftCoords && placingMode === 'event' && (
          <div
            data-map-ui="true"
            className="absolute bottom-6 left-4 right-4 sm:right-auto sm:w-96 z-30 rounded-3xl border border-fuchsia-500/25 bg-white p-5 text-ink shadow-2xl animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">🎪 Nuevo Punto de Evento</h3>
              <button
                type="button"
                onClick={() => setDraftCoords(null)}
                className="icon-btn h-7 w-7"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEvent} className="mt-3 space-y-2.5">
              <input
                type="text"
                required
                maxLength={100}
                placeholder="Nombre del evento (ej: Feria de Food Trucks Palermo)"
                value={eventTitle}
                onChange={(e) => setEventTitle(e.target.value)}
                className="input h-10 text-xs font-semibold"
              />

              <input
                type="text"
                maxLength={120}
                placeholder="Dirección o lugar (ej: Plaza Armenia)"
                value={eventAddress}
                onChange={(e) => setEventAddress(e.target.value)}
                className="input h-9 text-xs"
              />

              <textarea
                rows={2}
                maxLength={400}
                placeholder="Descripción o detalles para los comensales (opcional)"
                value={eventDescription}
                onChange={(e) => setEventDescription(e.target.value)}
                className="w-full rounded-xl border border-black/10 bg-white p-2.5 text-xs text-ink outline-none"
              />

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10.5px] font-semibold text-muted">
                    Inicio (opc.)
                  </label>
                  <input
                    type="datetime-local"
                    value={eventStartsAt}
                    onChange={(e) => setEventStartsAt(e.target.value)}
                    className="input h-9 px-2 text-[11px]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10.5px] font-semibold text-muted">
                    Fin (opc.)
                  </label>
                  <input
                    type="datetime-local"
                    value={eventEndsAt}
                    onChange={(e) => setEventEndsAt(e.target.value)}
                    className="input h-9 px-2 text-[11px]"
                  />
                </div>
              </div>

              {errorMsg && <p className="text-xs text-red-600">{errorMsg}</p>}

              <button
                type="submit"
                disabled={saving}
                className="btn-primary h-10 w-full bg-fuchsia-600 text-xs hover:bg-fuchsia-700"
              >
                {saving ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Publicar Punto de Evento'
                )}
              </button>
            </form>
          </div>
        )}

        {/* Modal Admin: Crear nuevo pin gastronómico */}
        {isAdmin && draftCoords && placingMode === 'marker' && (
          <div
            data-map-ui="true"
            className="absolute bottom-6 left-4 right-4 sm:right-auto sm:w-96 z-30 rounded-3xl border border-[#3d2c24]/15 bg-white p-5 text-ink shadow-2xl animate-fade-in"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Nuevo punto gastronómico</h3>
              <button
                type="button"
                onClick={() => setDraftCoords(null)}
                className="icon-btn h-7 w-7"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMarker} className="mt-3 space-y-3">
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

              <button type="submit" disabled={saving} className="btn-primary h-10 w-full text-xs">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar en el mapa'}
              </button>
            </form>
          </div>
        )}

        <div className="pointer-events-none absolute bottom-1.5 left-3 text-[10px] text-[#3d2c24]/65">
          {MAP_ATTRIBUTION_TEXT}
        </div>
      </div>
    </div>
  );
}
