'use client';

import Image from 'next/image';
import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Inbox,
  Loader2,
  MapPin,
  Pencil,
  Pin,
  RefreshCw,
  Store as StoreIcon,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { GhibliFoodIcon } from '@/components/map/GhibliFoodIcons';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import type {
  AdminFeedPost,
  MapPinRequest,
  PromoPost,
  PublicationRequest,
  PublicationRequestStatus,
  PublicationTargetFeed,
} from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';

type NotifyFn = (type: 'ok' | 'err', text: string, href?: string, hrefLabel?: string) => void;

type Props = {
  tickets: PublicationRequest[];
  setTickets: React.Dispatch<React.SetStateAction<PublicationRequest[]>>;
  mapTickets: MapPinRequest[];
  setMapTickets: React.Dispatch<React.SetStateAction<MapPinRequest[]>>;
  setPromos: React.Dispatch<React.SetStateAction<PromoPost[]>>;
  setFeedPosts: React.Dispatch<React.SetStateAction<AdminFeedPost[]>>;
  loading: boolean;
  isDemo: boolean;
  onRefresh: () => void;
  notify: NotifyFn;
};

function formatShortDate(iso: string) {
  return new Intl.DateTimeFormat('es-AR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function TicketsInboxTab({
  tickets,
  setTickets,
  mapTickets,
  setMapTickets,
  setPromos,
  setFeedPosts,
  loading,
  isDemo,
  onRefresh,
  notify,
}: Props) {
  const [ticketCategory, setTicketCategory] = useState<'promos' | 'map'>('promos');
  const [ticketFilter, setTicketFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>(
    'pending'
  );
  const [busyId, setBusyId] = useState<string | null>(null);
  const [mapAdminNotes, setMapAdminNotes] = useState<Record<string, string>>({});

  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<PublicationTargetFeed>('explorar');
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewCaption, setReviewCaption] = useState('');
  const [reviewBadge, setReviewBadge] = useState('');
  const [reviewPrice, setReviewPrice] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewPinned, setReviewPinned] = useState(false);
  const [reviewDays, setReviewDays] = useState('15');

  function openTicketReview(ticket: PublicationRequest) {
    setReviewingId(ticket.id);
    setReviewTarget(ticket.target_feed);
    setReviewTitle(ticket.title || '');
    setReviewCaption(ticket.caption || '');
    setReviewBadge(ticket.badge_text || '');
    setReviewPrice(ticket.promo_price != null ? String(ticket.promo_price) : '');
    setReviewNotes(ticket.admin_notes || '');
    setReviewPinned(false);
    setReviewDays('15');
  }

  async function handleProcessTicket(ticket: PublicationRequest, action: 'approve' | 'reject') {
    const isOpenEditor = reviewingId === ticket.id;
    const payload = {
      id: ticket.id,
      action,
      target_feed: isOpenEditor ? reviewTarget : ticket.target_feed,
      title: isOpenEditor ? reviewTitle.trim() || null : ticket.title ?? null,
      caption: isOpenEditor ? reviewCaption.trim() : ticket.caption,
      badge_text: isOpenEditor ? reviewBadge.trim() || null : ticket.badge_text ?? null,
      promo_price: isOpenEditor
        ? reviewPrice.trim() === ''
          ? null
          : Number(reviewPrice)
        : ticket.promo_price ?? null,
      admin_notes: isOpenEditor ? reviewNotes.trim() || null : ticket.admin_notes ?? null,
      is_pinned: isOpenEditor ? reviewPinned : false,
      duration_days: isOpenEditor ? Number(reviewDays) || 15 : 15,
    };

    if (isDemo) {
      const nextStatus: PublicationRequestStatus =
        action === 'approve' ? 'approved' : 'rejected';
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? {
                ...t,
                status: nextStatus,
                target_feed: payload.target_feed,
                title: payload.title,
                caption: payload.caption,
                badge_text: payload.badge_text,
                promo_price: payload.promo_price,
                admin_notes: payload.admin_notes,
                reviewed_at: new Date().toISOString(),
              }
            : t
        )
      );
      setReviewingId(null);
      notify(
        'ok',
        action === 'approve' ? '¡Solicitud aprobada y publicada!' : 'Solicitud rechazada.'
      );
      return;
    }

    try {
      setBusyId(ticket.id);
      const res = await fetch('/api/publication-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo procesar el ticket.');
      }

      setTickets((prev) =>
        prev.map((t) => (t.id === ticket.id ? (data.request as PublicationRequest) : t))
      );
      if (data.promo) {
        setPromos((prev) => [data.promo as PromoPost, ...prev]);
      }
      if (data.feedPost) {
        setFeedPosts((prev) => [data.feedPost as AdminFeedPost, ...prev]);
      }
      setReviewingId(null);
      notify(
        'ok',
        action === 'approve'
          ? `¡Ticket de ${ticket.store?.name || 'local'} aprobado y publicado en vivo!`
          : 'Solicitud marcada como rechazada.'
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al procesar ticket.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteTicket(ticketId: string) {
    if (!confirm('¿Eliminar este registro de solicitud?')) return;
    if (isDemo || ticketId.startsWith('demo-')) {
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
      return;
    }

    try {
      setBusyId(ticketId);
      const res = await fetch(
        `/api/publication-requests?id=${encodeURIComponent(ticketId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('No se pudo eliminar el ticket.');
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar ticket.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleProcessMapTicket(req: MapPinRequest, action: 'approve' | 'reject') {
    try {
      setBusyId(req.id);
      const res = await fetch('/api/map-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: req.id,
          action,
          admin_notes: mapAdminNotes[req.id]?.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo procesar la solicitud.');

      setMapTickets((prev) =>
        prev.map((item) => (item.id === req.id ? (data.request as MapPinRequest) : item))
      );
      notify(
        'ok',
        action === 'approve'
          ? req.request_type === 'event_join'
            ? `¡${req.store?.name || 'Local'} aprobado en el evento!`
            : `¡Punto de ${req.store?.name || 'Local'} publicado en el Paseo Gastronómico!`
          : 'Solicitud de mapa marcada como rechazada.',
        action === 'approve' ? '/mapa' : undefined,
        action === 'approve' ? 'Ver Paseo' : undefined
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al procesar solicitud.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteMapTicket(reqId: string) {
    if (!confirm('¿Eliminar esta solicitud del historial?')) return;
    try {
      setBusyId(reqId);
      const res = await fetch(`/api/map-requests?id=${encodeURIComponent(reqId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('No se pudo eliminar.');
      setMapTickets((prev) => prev.filter((r) => r.id !== reqId));
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setBusyId(null);
    }
  }

  const pendingTicketsCount = tickets.filter((t) => t.status === 'pending').length;
  const approvedTicketsCount = tickets.filter((t) => t.status === 'approved').length;
  const rejectedTicketsCount = tickets.filter((t) => t.status === 'rejected').length;

  const pendingMapTicketsCount = mapTickets.filter((t) => t.status === 'pending').length;
  const approvedMapTicketsCount = mapTickets.filter((t) => t.status === 'approved').length;
  const rejectedMapTicketsCount = mapTickets.filter((t) => t.status === 'rejected').length;

  const filteredTickets = tickets.filter((t) =>
    ticketFilter === 'all' ? true : t.status === ticketFilter
  );
  const filteredMapTickets = mapTickets.filter((t) =>
    ticketFilter === 'all' ? true : t.status === ticketFilter
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-black/[0.06] bg-white p-1.5 shadow-soft sm:inline-flex">
        <button
          type="button"
          onClick={() => setTicketCategory('promos')}
          className={cn(
            'btn h-9 rounded-xl px-4 text-xs font-bold',
            ticketCategory === 'promos'
              ? 'bg-ink text-white shadow-sm'
              : 'text-muted hover:bg-canvas hover:text-ink'
          )}
        >
          <Flame className="h-3.5 w-3.5 shrink-0" />
          <span>Promos y Muros</span>
          {pendingTicketsCount > 0 && (
            <span className="ml-1 inline-flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-extrabold text-white">
              {pendingTicketsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setTicketCategory('map')}
          className={cn(
            'btn h-9 rounded-xl px-4 text-xs font-bold',
            ticketCategory === 'map'
              ? 'bg-ink text-white shadow-sm'
              : 'text-muted hover:bg-canvas hover:text-ink'
          )}
        >
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span>Mapa y Eventos</span>
          {pendingMapTicketsCount > 0 && (
            <span className="ml-1 inline-flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-extrabold text-neutral-950">
              {pendingMapTicketsCount}
            </span>
          )}
        </button>
      </div>

      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <Inbox className="h-4 w-4 text-ink" />
            <h3 className="text-base font-bold text-ink">
              {ticketCategory === 'promos'
                ? 'Solicitudes de Promociones y Publicaciones'
                : 'Solicitudes de Puntos en Mapa y Eventos'}
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {ticketCategory === 'promos'
              ? 'Revisá, contactá por WhatsApp si hace falta, y aprobá los tickets de promociones.'
              : 'Verificá ubicaciones antes de publicarlas en el Paseo Gastronómico y contactá al dueño por WhatsApp en 1 clic.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            ticketCategory === 'promos'
              ? ([
                  ['pending', `Pendientes (${pendingTicketsCount})`],
                  ['approved', `Aprobadas (${approvedTicketsCount})`],
                  ['rejected', `Rechazadas (${rejectedTicketsCount})`],
                  ['all', `Todas (${tickets.length})`],
                ] as const)
              : ([
                  ['pending', `Pendientes (${pendingMapTicketsCount})`],
                  ['approved', `Aprobadas (${approvedMapTicketsCount})`],
                  ['rejected', `Rechazadas (${rejectedMapTicketsCount})`],
                  ['all', `Todas (${mapTickets.length})`],
                ] as const)
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTicketFilter(key)}
              className={cn(
                'btn h-8 px-3 text-xs font-semibold',
                ticketFilter === key
                  ? 'bg-ink text-white'
                  : 'bg-canvas text-muted hover:text-ink'
              )}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={onRefresh}
            className="icon-btn h-8 w-8"
            title="Actualizar bandeja"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {ticketCategory === 'map' ? (
        loading ? (
          <div className="card flex items-center justify-center py-12 text-muted">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : filteredMapTickets.length === 0 ? (
          <div className="card p-10 text-center">
            <MapPin className="mx-auto h-8 w-8 text-subtle" />
            <p className="mt-2 text-sm font-semibold text-ink">
              No hay solicitudes de mapa en esta bandeja
            </p>
            <p className="mt-1 text-xs text-muted">
              Cuando un negocio pida ubicar su punto o sumarse a un evento, aparecerá aquí para que lo verifiques.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredMapTickets.map((req) => {
              const isBusy = busyId === req.id;
              const storeName = req.store?.name || 'Local';
              const storeSlug = req.store?.slug;
              const isTruck = req.store?.business_type === 'food_truck';
              const wpMsg = encodeURIComponent(
                `Hola! Te escribimos desde la administración de Carta App por tu solicitud en el Paseo Gastronómico para ${storeName}.`
              );

              return (
                <article
                  key={req.id}
                  className="card w-full min-w-0 overflow-hidden p-4 sm:p-5 space-y-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {req.request_type === 'pin' && req.food_type ? (
                        <GhibliFoodIcon type={req.food_type} size={40} />
                      ) : (
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fuchsia-600 text-lg text-white">
                          🎪
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-ink">
                            {isTruck ? '🚚 ' : '🏪 '}
                            {storeName}
                          </span>
                          {storeSlug && (
                            <a
                              href={`/p/${storeSlug}?view=catalogo`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 rounded-full bg-canvas px-2 py-0.5 font-mono text-[11px] text-muted hover:text-ink"
                            >
                              /p/{storeSlug} <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                        <p className="text-[11px] text-subtle">
                          {formatShortDate(req.created_at)} ·{' '}
                          <strong className="text-ink">
                            {req.request_type === 'event_join'
                              ? `Adhesión a evento: ${req.event?.title || 'Evento'}`
                              : 'Colocar / mover punto en Paseo Gastronómico'}
                          </strong>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {req.status === 'pending' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                          <Clock className="h-3 w-3" /> Pendiente
                        </span>
                      )}
                      {req.status === 'approved' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" /> Aprobada
                        </span>
                      )}
                      {req.status === 'rejected' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                          <XCircle className="h-3 w-3" /> Rechazada
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteMapTicket(req.id)}
                        className="icon-btn h-7 w-7 hover:text-red-600"
                        title="Eliminar registro"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-black/[0.06] bg-canvas/60 p-3 space-y-2 text-xs">
                    {req.request_type === 'pin' && req.lat != null && req.lng != null && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-muted">
                          📍 Coordenadas: {req.lat.toFixed(5)}, {req.lng.toFixed(5)}
                        </span>
                        <a
                          href={`https://www.google.com/maps?q=${req.lat},${req.lng}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-ink ring-1 ring-black/10 hover:bg-canvas"
                        >
                          <MapPin className="h-3 w-3 text-rose-600" />
                          Verificar en Google Maps
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </div>
                    )}

                    {req.request_type === 'event_join' && req.event && (
                      <p className="font-semibold text-fuchsia-900">
                        🎪 {req.event.title}
                        {req.event.address_label ? ` · ${req.event.address_label}` : ''}
                        {req.remove_loose_pin ? ' (retirará su pin suelto al aprobarse)' : ''}
                      </p>
                    )}

                    {req.note && (
                      <p className="text-ink/85">
                        <strong>Nota del dueño:</strong> {req.note}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2">
                      <span className="text-[11px] text-muted">
                        Contacto del negocio:{' '}
                        <strong className="font-mono text-ink">+{req.contact_whatsapp}</strong>
                      </span>
                      <a
                        href={`https://wa.me/${req.contact_whatsapp}?text=${wpMsg}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#25D366] px-3 text-[11px] font-bold text-neutral-950 shadow-xs transition hover:brightness-95"
                      >
                        <WhatsAppIcon className="h-3.5 w-3.5" />
                        <span>Contactar dueño por WhatsApp</span>
                      </a>
                    </div>
                  </div>

                  {req.admin_notes && req.status !== 'pending' && (
                    <p className="rounded-xl bg-canvas px-3 py-2 text-xs text-muted">
                      <strong className="text-ink">Respuesta enviada:</strong> {req.admin_notes}
                    </p>
                  )}

                  {req.status === 'pending' && (
                    <div className="space-y-2.5 border-t border-black/[0.06] pt-3">
                      <input
                        type="text"
                        maxLength={500}
                        value={mapAdminNotes[req.id] || ''}
                        onChange={(e) =>
                          setMapAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        placeholder="Nota opcional para el dueño (ej: Ubicación verificada / Por favor confirmá la altura)"
                        className="input h-9 text-xs"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleProcessMapTicket(req, 'approve')}
                          className="btn-primary h-9 bg-emerald-600 px-4 text-xs hover:bg-emerald-700"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>Aprobar y Publicar en el Mapa</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleProcessMapTicket(req, 'reject')}
                          className="btn-secondary h-9 border-red-200 px-3.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          <X className="h-3.5 w-3.5" /> Rechazar
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : loading ? (
        <div className="card flex items-center justify-center py-12 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="card p-10 text-center">
          <Inbox className="mx-auto h-8 w-8 text-subtle" />
          <p className="mt-2 text-sm font-semibold text-ink">No hay tickets en esta bandeja</p>
          <p className="mt-1 text-xs text-muted">
            Cuando un local envíe una solicitud desde su pestaña &ldquo;Promocionar&rdquo;, aparecerá aquí para que la apruebes.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredTickets.map((ticket) => {
            const isReviewing = reviewingId === ticket.id;
            const isBusy = busyId === ticket.id;
            const storeName = ticket.store?.name || 'Local';
            const storeSlug = ticket.store?.slug;

            return (
              <article
                key={ticket.id}
                className="card w-full min-w-0 overflow-hidden p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-ink text-white">
                      {ticket.store?.logo_url ? (
                        <Image
                          src={ticket.store.logo_url}
                          alt={storeName}
                          width={36}
                          height={36}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <StoreIcon className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-ink">{storeName}</span>
                        {storeSlug && (
                          <a
                            href={`/p/${storeSlug}?view=catalogo`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-0.5 rounded-full bg-canvas px-2 py-0.5 font-mono text-[11px] text-muted hover:text-ink"
                          >
                            /p/{storeSlug} <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        )}
                      </div>
                      <p className="text-[11px] text-subtle">
                        Enviado el {formatShortDate(ticket.created_at)} · Destino sugerido:{' '}
                        <strong className="text-ink">
                          {ticket.target_feed === 'explorar'
                            ? 'Explorar'
                            : ticket.target_feed === 'que_hacemos'
                            ? '¿Qué hacemos?'
                            : 'Ambos muros'}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {ticket.store?.whatsapp && (
                      <a
                        href={`https://wa.me/${ticket.store.whatsapp}?text=${encodeURIComponent(
                          `Hola! Te escribimos desde la administración de Carta App por tu solicitud de publicación para ${storeName}.`
                        )}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-[#25D366] px-2.5 text-[10.5px] font-bold text-neutral-950 transition hover:brightness-95"
                        title={`Contactar a ${storeName} por WhatsApp`}
                      >
                        <WhatsAppIcon className="h-3 w-3" />
                        <span>WhatsApp</span>
                      </a>
                    )}
                    {ticket.status === 'pending' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                        <Clock className="h-3 w-3" /> Pendiente
                      </span>
                    )}
                    {ticket.status === 'approved' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                        <CheckCircle2 className="h-3 w-3" /> Aprobado
                      </span>
                    )}
                    {ticket.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                        <XCircle className="h-3 w-3" /> Rechazado
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteTicket(ticket.id)}
                      className="icon-btn h-7 w-7 hover:text-red-600"
                      title="Eliminar ticket"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {ticket.image_urls?.length > 0 && (
                  <div className="grid grid-cols-3 gap-2 sm:max-w-md">
                    {ticket.image_urls.map((url, idx) => (
                      <a
                        key={`${ticket.id}-img-${idx}`}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="relative aspect-square overflow-hidden rounded-2xl border border-black/10 bg-neutral-900"
                      >
                        <Image
                          src={url}
                          alt={`Foto ${idx + 1}`}
                          fill
                          sizes="140px"
                          className="object-cover"
                        />
                      </a>
                    ))}
                  </div>
                )}

                {!isReviewing ? (
                  <div className="space-y-2">
                    {ticket.title && <p className="text-sm font-bold text-ink">{ticket.title}</p>}
                    <p className="whitespace-pre-line text-xs leading-relaxed text-ink/85">
                      {ticket.caption}
                    </p>
                    {(ticket.badge_text || ticket.promo_price != null) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {ticket.badge_text && (
                          <span className="rounded-md bg-ink px-2 py-0.5 text-[10.5px] font-bold uppercase text-white">
                            {ticket.badge_text}
                          </span>
                        )}
                        {ticket.promo_price != null && (
                          <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-emerald-800">
                            {formatPrice(ticket.promo_price)}
                          </span>
                        )}
                      </div>
                    )}
                    {ticket.admin_notes && (
                      <p className="rounded-xl bg-canvas px-3 py-2 text-xs text-muted">
                        <strong className="text-ink">Nota interna / respuesta:</strong>{' '}
                        {ticket.admin_notes}
                      </p>
                    )}

                    {ticket.status === 'pending' && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-3">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleProcessTicket(ticket, 'approve')}
                          className="btn-primary h-9 bg-emerald-600 px-4 text-xs hover:bg-emerald-700"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" />
                          )}
                          <span>Aprobar y Publicar directo</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openTicketReview(ticket)}
                          className="btn-secondary h-9 px-3.5 text-xs font-semibold"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Editar destino o texto antes de aprobar</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleProcessTicket(ticket, 'reject')}
                          className="btn-ghost h-9 px-3 text-xs font-semibold text-red-600 hover:bg-red-50"
                        >
                          <X className="h-3.5 w-3.5" /> Rechazar
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 rounded-2xl border border-black/10 bg-canvas/70 p-3.5 sm:p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink">
                        Revisión de Ticket antes de publicar
                      </span>
                      <button
                        type="button"
                        onClick={() => setReviewingId(null)}
                        className="text-xs font-semibold text-muted hover:text-ink"
                      >
                        Cerrar
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-muted">
                          Publicar en
                        </label>
                        <select
                          value={reviewTarget}
                          onChange={(e) =>
                            setReviewTarget(e.target.value as PublicationTargetFeed)
                          }
                          className="input h-9 text-xs font-semibold"
                        >
                          <option value="explorar">🔥 Solo en Explorar (15d)</option>
                          <option value="que_hacemos">✨ Solo en ¿Qué hacemos?</option>
                          <option value="ambos">🚀 En Ambos muros a la vez</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-muted">
                          Chapita
                        </label>
                        <input
                          type="text"
                          maxLength={30}
                          value={reviewBadge}
                          onChange={(e) => setReviewBadge(e.target.value)}
                          className="input h-9 text-xs"
                          placeholder="Ej: 2x1 MERIENDA"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-muted">
                          Precio ARS
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={reviewPrice}
                          onChange={(e) => setReviewPrice(e.target.value)}
                          className="input h-9 text-xs tabular-nums"
                          placeholder="Opcional"
                        />
                      </div>
                    </div>

                    <input
                      type="text"
                      maxLength={120}
                      value={reviewTitle}
                      onChange={(e) => setReviewTitle(e.target.value)}
                      placeholder="Título para ¿Qué hacemos? (opcional)"
                      className="input h-9 text-xs"
                    />

                    <textarea
                      rows={3}
                      maxLength={1000}
                      value={reviewCaption}
                      onChange={(e) => setReviewCaption(e.target.value)}
                      className="w-full rounded-xl border border-black/10 bg-white p-2.5 text-xs text-ink outline-none"
                    />

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <input
                        type="text"
                        maxLength={500}
                        value={reviewNotes}
                        onChange={(e) => setReviewNotes(e.target.value)}
                        placeholder="Nota para el dueño del local (opcional)"
                        className="input h-9 text-xs"
                      />

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setReviewPinned((v) => !v)}
                          className={cn(
                            'btn h-9 px-3 text-xs font-semibold',
                            reviewPinned
                              ? 'bg-amber-500/20 text-amber-900 ring-1 ring-amber-500/30'
                              : 'bg-white text-muted ring-1 ring-black/10'
                          )}
                        >
                          <Pin className="h-3.5 w-3.5" />
                          <span>{reviewPinned ? 'Fijar destacado' : 'Sin fijar'}</span>
                        </button>

                        {(reviewTarget === 'explorar' || reviewTarget === 'ambos') && (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={reviewDays}
                              onChange={(e) => setReviewDays(e.target.value)}
                              className="input h-9 w-16 text-center text-xs tabular-nums"
                            />
                            <span className="text-[11px] text-muted">días</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleProcessTicket(ticket, 'approve')}
                        className="btn-primary h-9 bg-emerald-600 px-4 text-xs hover:bg-emerald-700"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>Confirmar y Publicar</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleProcessTicket(ticket, 'reject')}
                        className="btn-secondary h-9 border-red-200 px-3.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>Rechazar con nota</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
