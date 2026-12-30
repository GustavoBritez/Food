'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  LocateFixed,
  MapPin,
  Minus,
  Plus,
  Send,
  ShieldCheck,
  Store as StoreIcon,
  Trash2,
  Truck,
  XCircle,
} from 'lucide-react';
import { GhibliFoodIcon, GHIBLI_FOOD_CATALOG } from '@/components/map/GhibliFoodIcons';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import { DEMO_GASTRO_EVENTS } from '@/lib/demo';
import { buildMapTileUrl, MAP_ATTRIBUTION_TEXT } from '@/lib/map/tiles';
import type {
  GastroEvent,
  GastroMapMarker,
  GhibliFoodType,
  MapPinRequest,
  Store,
} from '@/lib/types';
import { cn, normalizeWhatsapp } from '@/lib/utils';

type Props = {
  store: Store;
  isDemo?: boolean;
};

const TILE_SIZE = 256;
const DEFAULT_CENTER = { lat: -34.5885, lng: -58.4295 };

function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

function latToWorldY(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * Math.pow(2, zoom);
}

function worldXToLng(wx: number, zoom: number): number {
  const raw = (wx / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180;
  return ((((raw + 180) % 360) + 360) % 360) - 180;
}

function worldYToLat(wy: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * wy) / (TILE_SIZE * Math.pow(2, zoom));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function suggestFoodIcon(categoryTag?: string | null): GhibliFoodType {
  const t = (categoryTag || '').toLowerCase();
  if (t.includes('café') || t.includes('cafe')) return 'coffee';
  if (t.includes('pizza')) return 'pizza';
  if (t.includes('cervez') || t.includes('bar')) return 'beer';
  if (t.includes('postre') || t.includes('helad') || t.includes('pastel')) return 'cake';
  if (t.includes('salud')) return 'salad';
  if (t.includes('sushi')) return 'sushi';
  return 'burger';
}

export function StoreMapEventsPanel({ store, isDemo = false }: Props) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapSize, setMapSize] = useState({ w: 480, h: 240 });
  const [zoom, setZoom] = useState(14);
  const [center, setCenter] = useState(DEFAULT_CENTER);

  const [myPin, setMyPin] = useState<GastroMapMarker | null>(null);
  const [pinCoords, setPinCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [foodType, setFoodType] = useState<GhibliFoodType>(() =>
    suggestFoodIcon(store.category_tag)
  );
  const [pinNote, setPinNote] = useState('');
  const [contactWhatsapp, setContactWhatsapp] = useState(store.whatsapp || '');

  const [myRequests, setMyRequests] = useState<MapPinRequest[]>([]);
  const [loadingPin, setLoadingPin] = useState(!isDemo);
  const [submittingPin, setSubmittingPin] = useState(false);
  const [removingPin, setRemovingPin] = useState(false);

  const [events, setEvents] = useState<GastroEvent[]>(() =>
    isDemo ? DEMO_GASTRO_EVENTS : []
  );
  const [loadingEvents, setLoadingEvents] = useState(!isDemo);
  const [joiningEventId, setJoiningEventId] = useState<string | null>(null);
  const [eventNotes, setEventNotes] = useState<Record<string, string>>({});
  const [moveTruckToEvent, setMoveTruckToEvent] = useState<boolean>(
    store.business_type === 'food_truck'
  );

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isFoodTruck =
    store.business_type === 'food_truck' ||
    (store.category_tag || '').toLowerCase().includes('truck');

  const dragState = useRef({
    dragging: false,
    moved: false,
    startX: 0,
    startY: 0,
    startWX: 0,
    startWY: 0,
  });

  useEffect(() => {
    setMoveTruckToEvent(isFoodTruck);
    setContactWhatsapp(store.whatsapp || '');
  }, [isFoodTruck, store.id, store.whatsapp]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    const updateSize = () => {
      if (!mapRef.current) return;
      setMapSize({
        w: mapRef.current.clientWidth || 480,
        h: mapRef.current.clientHeight || 240,
      });
    };
    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, []);

  const loadPinAndEvents = useCallback(async () => {
    if (isDemo) return;
    try {
      setLoadingPin(true);
      setLoadingEvents(true);
      const [pinRes, evRes, reqRes] = await Promise.all([
        fetch(`/api/map-markers?store_id=${encodeURIComponent(store.id)}`),
        fetch('/api/map-events'),
        fetch(`/api/map-requests?store_id=${encodeURIComponent(store.id)}`),
      ]);
      const [pinData, evData, reqData] = await Promise.all([
        pinRes.json().catch(() => ({})),
        evRes.json().catch(() => ({})),
        reqRes.json().catch(() => ({})),
      ]);

      const foundPin = (pinData.marker as GastroMapMarker | null) ?? null;
      setMyPin(foundPin);
      if (foundPin) {
        setPinCoords({ lat: foundPin.lat, lng: foundPin.lng });
        setCenter({ lat: foundPin.lat, lng: foundPin.lng });
        setFoodType(foundPin.food_type);
        setPinNote(foundPin.note || '');
      } else {
        setPinCoords(null);
        setFoodType(suggestFoodIcon(store.category_tag));
        setPinNote('');
      }

      if (Array.isArray(evData.events)) {
        setEvents(evData.events);
      }
      if (Array.isArray(reqData.requests)) {
        setMyRequests(reqData.requests);
      }
    } catch {
      /* noop */
    } finally {
      setLoadingPin(false);
      setLoadingEvents(false);
    }
  }, [store.id, store.category_tag, isDemo]);

  useEffect(() => {
    loadPinAndEvents();
  }, [loadPinAndEvents]);

  const centerWX = useMemo(() => lngToWorldX(center.lng, zoom), [center.lng, zoom]);
  const centerWY = useMemo(() => latToWorldY(center.lat, zoom), [center.lat, zoom]);

  const visibleTiles = useMemo(() => {
    const numTiles = Math.pow(2, zoom);
    const halfW = mapSize.w / 2;
    const halfH = mapSize.h / 2;
    const minX = Math.floor((centerWX - halfW) / TILE_SIZE) - 1;
    const maxX = Math.floor((centerWX + halfW) / TILE_SIZE) + 1;
    const minY = Math.max(0, Math.floor((centerWY - halfH) / TILE_SIZE) - 1);
    const maxY = Math.min(numTiles - 1, Math.floor((centerWY + halfH) / TILE_SIZE) + 1);

    const out: Array<{ key: string; url: string; left: number; top: number }> = [];
    for (let tx = minX; tx <= maxX; tx++) {
      const wrappedX = ((tx % numTiles) + numTiles) % numTiles;
      for (let ty = minY; ty <= maxY; ty++) {
        out.push({
          key: `${zoom}-${tx}-${ty}`,
          url: buildMapTileUrl(zoom, wrappedX, ty),
          left: tx * TILE_SIZE - (centerWX - halfW),
          top: ty * TILE_SIZE - (centerWY - halfH),
        });
      }
    }
    return out;
  }, [centerWX, centerWY, mapSize.w, mapSize.h, zoom]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('[data-mini-ui="true"]')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragState.current = {
      dragging: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      startWX: centerWX,
      startWY: centerWY,
    };
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragState.current.dragging) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragState.current.moved = true;
    const nextWX = dragState.current.startWX - dx;
    const maxW = TILE_SIZE * Math.pow(2, zoom);
    const nextWY = Math.max(0, Math.min(maxW, dragState.current.startWY - dy));
    setCenter({ lng: worldXToLng(nextWX, zoom), lat: worldYToLat(nextWY, zoom) });
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragState.current.dragging) return;
    const wasTap = !dragState.current.moved;
    dragState.current.dragging = false;
    if (wasTap && mapRef.current) {
      const rect = mapRef.current.getBoundingClientRect();
      const wx = centerWX - mapSize.w / 2 + (e.clientX - rect.left);
      const wy = centerWY - mapSize.h / 2 + (e.clientY - rect.top);
      setPinCoords({
        lat: Number(worldYToLat(wy, zoom).toFixed(6)),
        lng: Number(worldXToLng(wx, zoom).toFixed(6)),
      });
    }
  }

  function handleLocateGps() {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFeedback({ type: 'err', text: 'Tu navegador no soporta geolocalización GPS.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        };
        setCenter(coords);
        setPinCoords(coords);
        setZoom(16);
      },
      () => setFeedback({ type: 'err', text: 'No pudimos leer tu GPS. Tocá directamente en el mapa.' }),
      { enableHighAccuracy: true, timeout: 7000 }
    );
  }

  async function handleRequestPin() {
    if (!pinCoords) {
      setFeedback({
        type: 'err',
        text: 'Tocá en el mapa (o usá GPS) para marcar el punto exacto de tu negocio.',
      });
      return;
    }

    const cleanWp = normalizeWhatsapp(contactWhatsapp || store.whatsapp || '');
    if (!/^[0-9]{8,15}$/.test(cleanWp)) {
      setFeedback({
        type: 'err',
        text: 'Ingresá un WhatsApp de contacto válido (8 a 15 dígitos) para este negocio.',
      });
      return;
    }

    if (isDemo) {
      const demoReq: MapPinRequest = {
        id: `demo-mapreq-${Date.now()}`,
        store_id: store.id,
        created_by: 'demo-user',
        request_type: 'pin',
        lat: pinCoords.lat,
        lng: pinCoords.lng,
        food_type: foodType,
        title: store.name,
        note: pinNote.trim() || null,
        contact_whatsapp: cleanWp,
        status: 'pending',
        created_at: new Date().toISOString(),
      };
      setMyRequests((prev) => [demoReq, ...prev]);
      setFeedback({
        type: 'ok',
        text: '¡Solicitud enviada! Un administrador aprobará tu punto en el Paseo Gastronómico.',
      });
      return;
    }

    try {
      setSubmittingPin(true);
      const res = await fetch('/api/map-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_id: store.id,
          request_type: 'pin',
          lat: pinCoords.lat,
          lng: pinCoords.lng,
          food_type: foodType,
          title: store.name,
          note: pinNote.trim() || null,
          contact_whatsapp: cleanWp,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar la solicitud.');

      setMyRequests((prev) => [data.request as MapPinRequest, ...prev]);
      setFeedback({
        type: 'ok',
        text: `¡Solicitud enviada! Un administrador revisará la ubicación de "${store.name}" antes de publicarla en el Paseo Gastronómico.`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error enviando solicitud.',
      });
    } finally {
      setSubmittingPin(false);
    }
  }

  async function handleRemoveOwnPin() {
    if (!myPin) return;
    if (!confirm(`¿Retirar el punto actual de "${store.name}" del Paseo Gastronómico?`)) return;
    if (isDemo) {
      setMyPin(null);
      setPinCoords(null);
      setFeedback({ type: 'ok', text: 'Punto retirado del mapa.' });
      return;
    }

    try {
      setRemovingPin(true);
      const res = await fetch(
        `/api/map-markers?store_id=${encodeURIComponent(store.id)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('No se pudo retirar tu punto.');
      setMyPin(null);
      setPinCoords(null);
      setFeedback({ type: 'ok', text: 'Punto retirado del Paseo Gastronómico.' });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error retirando punto.',
      });
    } finally {
      setRemovingPin(false);
    }
  }

  async function handleRequestJoinEvent(ev: GastroEvent) {
    const cleanWp = normalizeWhatsapp(contactWhatsapp || store.whatsapp || '');
    if (!/^[0-9]{8,15}$/.test(cleanWp)) {
      setFeedback({
        type: 'err',
        text: 'Ingresá un WhatsApp de contacto válido arriba para que el admin pueda contactarte.',
      });
      return;
    }

    if (isDemo) {
      setFeedback({
        type: 'ok',
        text: `¡Solicitud enviada para unir "${store.name}" a "${ev.title}"!`,
      });
      return;
    }

    try {
      setJoiningEventId(ev.id);
      const res = await fetch('/api/map-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_id: store.id,
          request_type: 'event_join',
          event_id: ev.id,
          note: eventNotes[ev.id]?.trim() || null,
          remove_loose_pin: isFoodTruck && moveTruckToEvent && Boolean(myPin),
          contact_whatsapp: cleanWp,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar la solicitud.');

      setMyRequests((prev) => [data.request as MapPinRequest, ...prev]);
      setFeedback({
        type: 'ok',
        text: `¡Solicitud enviada! Cuando el administrador la apruebe, "${store.name}" aparecerá en "${ev.title}".`,
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al solicitar adhesión.',
      });
    } finally {
      setJoiningEventId(null);
    }
  }

  async function handleLeaveEvent(ev: GastroEvent) {
    if (isDemo) {
      setEvents((prev) =>
        prev.map((item) =>
          item.id === ev.id
            ? {
                ...item,
                participants: item.participants.filter((p) => p.store_id !== store.id),
              }
            : item
        )
      );
      return;
    }

    try {
      setJoiningEventId(ev.id);
      const res = await fetch(
        `/api/map-events/participants?event_id=${encodeURIComponent(
          ev.id
        )}&store_id=${encodeURIComponent(store.id)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('No se pudo retirar del evento.');
      setEvents((prev) =>
        prev.map((item) =>
          item.id === ev.id
            ? {
                ...item,
                participants: item.participants.filter((p) => p.store_id !== store.id),
              }
            : item
        )
      );
      setFeedback({ type: 'ok', text: `${store.name} salió del evento "${ev.title}".` });
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al salir del evento.',
      });
    } finally {
      setJoiningEventId(null);
    }
  }

  async function handleCancelRequest(reqId: string) {
    if (!confirm('¿Cancelar esta solicitud pendiente?')) return;
    if (isDemo || reqId.startsWith('demo-')) {
      setMyRequests((prev) => prev.filter((r) => r.id !== reqId));
      return;
    }
    const res = await fetch(`/api/map-requests?id=${encodeURIComponent(reqId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setMyRequests((prev) => prev.filter((r) => r.id !== reqId));
    }
  }

  return (
    <div className="space-y-5 animate-fade-in">
      {feedback && (
        <div
          className={cn(
            'rounded-2xl border px-3.5 py-2.5 text-xs font-semibold',
            feedback.type === 'ok'
              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-900'
              : 'border-red-200 bg-red-50 text-red-800'
          )}
        >
          {feedback.text}
        </div>
      )}

      {/* Aviso de moderación + WhatsApp de contacto por negocio */}
      <div className="rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] p-3.5 space-y-2.5">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
          <p className="text-[11.5px] leading-relaxed text-amber-950">
            Para mantener el <strong>Paseo Gastronómico</strong> verificado y libre de ubicaciones falsas, cada punto nuevo, cambio de lugar o adhesión a evento pasa por <strong>aprobación del administrador</strong>.
          </p>
        </div>

        <div>
          <label className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-ink">
            <WhatsAppIcon className="h-3.5 w-3.5 text-whatsapp" />
            WhatsApp de contacto de &ldquo;{store.name}&rdquo; (para el administrador)
          </label>
          <input
            type="tel"
            required
            placeholder="Ej: 5491123456789"
            value={contactWhatsapp}
            onChange={(e) => setContactWhatsapp(e.target.value)}
            className="input h-9 bg-white text-xs font-medium"
          />
        </div>
      </div>

      {/* =====================================================================
          1. SOLICITAR UBICACIÓN EN EL PASEO GASTRONÓMICO
         ===================================================================== */}
      <div className="space-y-3 rounded-2xl border border-black/[0.07] bg-canvas/50 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-1.5">
              {isFoodTruck ? (
                <Truck className="h-4 w-4 text-amber-600" />
              ) : (
                <StoreIcon className="h-4 w-4 text-ink" />
              )}
              <h3 className="text-sm font-bold text-ink">
                Solicitar punto en el Paseo Gastronómico
              </h3>
            </div>
            <p className="mt-0.5 text-[11.5px] text-muted">
              {myPin
                ? `Tu negocio ya tiene un punto aprobado en el mapa. Si lo movés, enviaremos la nueva ubicación para aprobación.`
                : `Marcá el punto exacto de "${store.name}" y enviá la solicitud para que el admin la apruebe.`}
            </p>
          </div>

          <Link
            href="/mapa"
            target="_blank"
            className="btn-secondary h-8 px-2.5 text-[11px] font-semibold"
          >
            <span>Abrir Paseo</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>

        {/* Mini mapa interactivo OpenStreetMap */}
        <div
          ref={mapRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className="relative h-56 sm:h-64 w-full select-none overflow-hidden rounded-2xl border border-black/10 bg-[#f4ebd9] cursor-crosshair touch-none"
        >
          <div
            className="pointer-events-none absolute inset-0"
            style={{ filter: 'sepia(0.18) saturate(1.12)' }}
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

          {events.map((ev) => {
            const ex = lngToWorldX(ev.lng, zoom) - (centerWX - mapSize.w / 2);
            const ey = latToWorldY(ev.lat, zoom) - (centerWY - mapSize.h / 2);
            if (ex < -30 || ex > mapSize.w + 30 || ey < -30 || ey > mapSize.h + 30) return null;
            return (
              <div
                key={ev.id}
                style={{ left: `${ex}px`, top: `${ey}px` }}
                className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2"
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-md">
                  🎪 {ev.title}
                </span>
              </div>
            );
          })}

          {pinCoords && (
            <div
              style={{
                left: `${lngToWorldX(pinCoords.lng, zoom) - (centerWX - mapSize.w / 2)}px`,
                top: `${latToWorldY(pinCoords.lat, zoom) - (centerWY - mapSize.h / 2)}px`,
              }}
              className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 drop-shadow-md"
            >
              <GhibliFoodIcon type={foodType} size={42} />
            </div>
          )}

          <div
            data-mini-ui="true"
            className="absolute right-2.5 top-2.5 z-30 flex flex-col gap-1.5"
          >
            <button
              type="button"
              onClick={handleLocateGps}
              className="grid h-8 w-8 place-items-center rounded-full bg-white text-ink shadow-md ring-1 ring-black/10 hover:bg-canvas"
              title="Usar mi ubicación GPS actual"
            >
              <LocateFixed className="h-4 w-4 text-emerald-700" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(18, z + 1))}
              className="grid h-8 w-8 place-items-center rounded-full bg-white text-ink shadow-md ring-1 ring-black/10"
              aria-label="Acercar"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(4, z - 1))}
              className="grid h-8 w-8 place-items-center rounded-full bg-white text-ink shadow-md ring-1 ring-black/10"
              aria-label="Alejar"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="pointer-events-none absolute bottom-2 left-2.5 z-20 rounded-full bg-black/70 px-2.5 py-1 text-[10.5px] font-semibold text-white backdrop-blur-sm">
            {pinCoords
              ? `Punto elegido (${pinCoords.lat.toFixed(4)}, ${pinCoords.lng.toFixed(4)})`
              : 'Tocá en el mapa para marcar tu ubicación'}
          </div>
          <div className="pointer-events-none absolute bottom-1 right-2.5 z-20 text-[9px] text-[#3d2c24]/65">
            {MAP_ATTRIBUTION_TEXT}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-[11px] font-semibold text-muted">
            Ícono de tu negocio en el mapa
          </span>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
            {GHIBLI_FOOD_CATALOG.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFoodType(item.id)}
                className={cn(
                  'flex shrink-0 flex-col items-center gap-1 rounded-xl px-2 py-1.5 text-[10px] font-semibold transition',
                  foodType === item.id
                    ? 'bg-amber-500/15 text-ink ring-2 ring-amber-600'
                    : 'bg-white text-muted ring-1 ring-black/5 hover:bg-canvas'
                )}
              >
                <GhibliFoodIcon type={item.id} size={28} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>

        <input
          type="text"
          maxLength={220}
          placeholder={
            isFoodTruck
              ? 'Nota (ej: Hoy estacionados frente al lago de 18 a 00 hs)'
              : 'Dirección o horario (ej: Av. Santa Fe 1234 · Todos los días)'
          }
          value={pinNote}
          onChange={(e) => setPinNote(e.target.value)}
          className="input h-10 text-xs"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={submittingPin || loadingPin}
            onClick={handleRequestPin}
            className="btn-primary h-9 flex-1 text-xs font-bold"
          >
            {submittingPin ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>
              {myPin ? 'Solicitar cambio de ubicación' : 'Solicitar punto en el mapa'}
            </span>
          </button>

          {myPin && (
            <button
              type="button"
              disabled={removingPin}
              onClick={handleRemoveOwnPin}
              className="btn-secondary h-9 px-3 text-xs font-semibold text-red-600 hover:bg-red-50"
            >
              {removingPin ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              <span>Quitar pin</span>
            </button>
          )}
        </div>
      </div>

      {/* =====================================================================
          2. SOLICITAR ADHESIÓN A EVENTOS ACTIVOS
         ===================================================================== */}
      <div className="space-y-3 rounded-2xl border border-black/[0.07] bg-white p-3.5 sm:p-4">
        <div>
          <div className="flex items-center gap-1.5">
            <CalendarDays className="h-4 w-4 text-fuchsia-600" />
            <h3 className="text-sm font-bold text-ink">
              Eventos en el Paseo Gastronómico
            </h3>
          </div>
          <p className="mt-0.5 text-[11.5px] text-muted">
            Enviá una solicitud para sumar a <strong>{store.name}</strong> a cualquier Punto de Evento activo.
          </p>
        </div>

        {isFoodTruck && myPin && events.length > 0 && (
          <label className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[11.5px] font-medium text-amber-950 cursor-pointer">
            <input
              type="checkbox"
              checked={moveTruckToEvent}
              onChange={(e) => setMoveTruckToEvent(e.target.checked)}
              className="h-4 w-4 rounded accent-amber-600"
            />
            <span>Al aprobarse, retirar mi pin suelto del mapa (trasladar Food Truck al evento)</span>
          </label>
        )}

        {loadingEvents ? (
          <div className="flex items-center justify-center py-6 text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : events.length === 0 ? (
          <p className="rounded-xl bg-canvas/70 px-4 py-6 text-center text-xs text-muted">
            Todavía no hay Puntos de Evento activos en el Paseo Gastronómico.
          </p>
        ) : (
          <div className="space-y-2.5">
            {events.map((ev) => {
              const joined = ev.participants.some((p) => p.store_id === store.id);
              const pendingForEvent = myRequests.some(
                (r) =>
                  r.request_type === 'event_join' &&
                  r.event_id === ev.id &&
                  r.status === 'pending'
              );
              const isBusy = joiningEventId === ev.id;
              return (
                <div
                  key={ev.id}
                  className={cn(
                    'rounded-2xl border p-3.5 space-y-2.5 transition',
                    joined
                      ? 'border-emerald-500/30 bg-emerald-500/[0.05]'
                      : 'border-black/[0.08] bg-canvas/40'
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-ink">🎪 {ev.title}</span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-muted ring-1 ring-black/5">
                          {ev.participants.length} adherido(s)
                        </span>
                      </div>
                      {ev.address_label && (
                        <p className="mt-0.5 text-[11px] font-medium text-muted">
                          📍 {ev.address_label}
                        </p>
                      )}
                      {ev.description && (
                        <p className="mt-1 text-[11.5px] text-ink/80">{ev.description}</p>
                      )}
                    </div>

                    {joined ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" /> Adherido
                      </span>
                    ) : pendingForEvent ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800">
                        <Clock className="h-3 w-3" /> Pendiente
                      </span>
                    ) : null}
                  </div>

                  {!joined && !pendingForEvent ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        maxLength={160}
                        placeholder="Nota del stand (opcional, ej: Stand #3 · Café y tortas)"
                        value={eventNotes[ev.id] || ''}
                        onChange={(e) =>
                          setEventNotes((prev) => ({ ...prev, [ev.id]: e.target.value }))
                        }
                        className="input h-9 flex-1 text-xs"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRequestJoinEvent(ev)}
                        className="btn-primary h-9 shrink-0 px-3.5 text-xs font-bold"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>Solicitar unirme</span>
                      </button>
                    </div>
                  ) : joined ? (
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setCenter({ lat: ev.lat, lng: ev.lng });
                          setZoom(15);
                        }}
                        className="text-[11px] font-semibold text-ink underline"
                      >
                        Ver ubicación del evento
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleLeaveEvent(ev)}
                        className="btn-secondary h-8 px-3 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                      >
                        {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Salir del evento'}
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* =====================================================================
          3. HISTORIAL DE SOLICITUDES DE MAPA / EVENTOS DE ESTE NEGOCIO
         ===================================================================== */}
      {myRequests.length > 0 && (
        <div className="space-y-2.5 rounded-2xl border border-black/[0.07] bg-white p-3.5 sm:p-4">
          <h4 className="text-xs font-bold text-ink">
            Mis solicitudes de Mapa y Eventos ({myRequests.length})
          </h4>

          <div className="space-y-2">
            {myRequests.map((req) => (
              <div
                key={req.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-black/[0.06] bg-canvas/50 p-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {req.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                        <Clock className="h-3 w-3" /> Pendiente
                      </span>
                    )}
                    {req.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" /> Aprobada
                      </span>
                    )}
                    {req.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[10.5px] font-bold text-red-700">
                        <XCircle className="h-3 w-3" /> Rechazada
                      </span>
                    )}

                    <span className="text-xs font-bold text-ink">
                      {req.request_type === 'event_join'
                        ? `🎪 Evento: ${req.event?.title || 'Evento'}`
                        : '📍 Ubicación en el Paseo'}
                    </span>
                  </div>

                  {req.note && <p className="truncate text-[11px] text-muted">{req.note}</p>}
                  {req.admin_notes && (
                    <p className="text-[11px] text-ink">
                      <strong>Nota del admin:</strong> {req.admin_notes}
                    </p>
                  )}
                </div>

                {req.status === 'pending' && (
                  <button
                    type="button"
                    onClick={() => handleCancelRequest(req.id)}
                    className="btn-ghost h-7 px-2 text-[11px] text-red-600"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
