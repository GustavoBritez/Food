'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Flame,
  ImagePlus,
  Loader2,
  Megaphone,
  Send,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { DEMO_PUBLICATION_REQUESTS } from '@/lib/demo';
import { cleanupUnusedMediaClient, uploadImage } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type {
  PublicationRequest,
  PublicationTargetFeed,
  Store,
} from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';

type Props = {
  activeStore: Store;
  stores: Store[];
  userId: string;
  isDemo?: boolean;
};

const TARGET_OPTIONS: Array<{
  id: PublicationTargetFeed;
  label: string;
  desc: string;
  icon: typeof Flame;
}> = [
  {
    id: 'explorar',
    label: 'Explorar (Promos 15d)',
    desc: 'Carrusel principal de promociones',
    icon: Flame,
  },
  {
    id: 'que_hacemos',
    label: '¿Qué hacemos?',
    desc: 'Muro editorial con hasta 3 fotos',
    icon: Sparkles,
  },
  {
    id: 'ambos',
    label: 'Ambos muros',
    desc: 'Promoción + nota destacada',
    icon: Megaphone,
  },
];

function targetBadgeLabel(target: PublicationTargetFeed) {
  if (target === 'explorar') return 'Explorar';
  if (target === 'que_hacemos') return '¿Qué hacemos?';
  return 'Explorar + ¿Qué hacemos?';
}

export function StorePromoRequestPanel({
  activeStore,
  stores,
  userId,
  isDemo = false,
}: Props) {
  const [selectedStoreId, setSelectedStoreId] = useState<string>(activeStore.id);
  const [targetFeed, setTargetFeed] = useState<PublicationTargetFeed>('explorar');
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [badgeText, setBadgeText] = useState('');
  const [promoPrice, setPromoPrice] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);

  const [requests, setRequests] = useState<PublicationRequest[]>(() =>
    isDemo ? DEMO_PUBLICATION_REQUESTS : []
  );
  const [loadingList, setLoadingList] = useState(!isDemo);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSelectedStoreId(activeStore.id);
  }, [activeStore.id]);

  const loadRequests = useCallback(async () => {
    if (isDemo) return;
    try {
      setLoadingList(true);
      const res = await fetch('/api/publication-requests');
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.requests)) {
        setRequests(data.requests);
      }
    } catch {
      /* noop */
    } finally {
      setLoadingList(false);
    }
  }, [isDemo]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const maxPhotos = targetFeed === 'explorar' ? 1 : 3;
    const remaining = maxPhotos - imageUrls.length;
    if (remaining <= 0) {
      setError(
        maxPhotos === 1
          ? 'Para Explorar se usa 1 foto principal. Elegí "¿Qué hacemos?" o "Ambos" si querés subir hasta 3 fotos.'
          : 'Máximo 3 fotos por solicitud.'
      );
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    const toUpload = files.slice(0, remaining);

    if (isDemo) {
      const demoUrls = [
        'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1080&q=80',
        'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1080&q=80',
        'https://images.unsplash.com/photo-1565123409695-7b5ef63a2efb?auto=format&fit=crop&w=1080&q=80',
      ];
      setImageUrls((prev) => [
        ...prev,
        ...toUpload.map((_, idx) => demoUrls[(prev.length + idx) % demoUrls.length]),
      ]);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }

    try {
      setUploading(true);
      setError(null);
      const supabase = createClient();
      const uploaded: string[] = [];
      for (const file of toUpload) {
        const url = await uploadImage(supabase, userId, file);
        uploaded.push(url);
      }
      setImageUrls((prev) => [...prev, ...uploaded].slice(0, 3));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo subir la imagen.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function handleRemoveDraftPhoto(idx: number) {
    const targetUrl = imageUrls[idx];
    if (!isDemo && targetUrl) {
      cleanupUnusedMediaClient([targetUrl]);
    }
    setImageUrls((prev) => prev.filter((_, i) => i !== idx));
  }

  function handleSelectTargetFeed(nextTarget: PublicationTargetFeed) {
    setTargetFeed(nextTarget);
    // Si pasa a Explorar (máximo 1 foto), recortar fotos extra y limpiarlas de Storage
    if (nextTarget === 'explorar' && imageUrls.length > 1) {
      const extras = imageUrls.slice(1);
      if (!isDemo && extras.length > 0) {
        cleanupUnusedMediaClient(extras);
      }
      setImageUrls((prev) => prev.slice(0, 1));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (imageUrls.length === 0) {
      setError('Subí al menos 1 foto o flyer de la promoción.');
      return;
    }

    const cleanCaption = caption.trim();
    if (cleanCaption.length < 3) {
      setError('Escribí el detalle de la promoción.');
      return;
    }

    const chosenStore = stores.find((s) => s.id === selectedStoreId) || activeStore;

    if (isDemo) {
      const demoTicket: PublicationRequest = {
        id: `demo-req-${Date.now()}`,
        store_id: chosenStore.id,
        created_by: userId,
        target_feed: targetFeed,
        title: title.trim() || null,
        caption: cleanCaption,
        image_urls: imageUrls,
        promo_price: promoPrice ? Number(promoPrice) : null,
        badge_text: badgeText.trim() || null,
        status: 'pending',
        created_at: new Date().toISOString(),
        store: {
          id: chosenStore.id,
          name: chosenStore.name,
          slug: chosenStore.slug,
          whatsapp: chosenStore.whatsapp,
          logo_url: chosenStore.logo_url,
        },
      };
      setRequests((prev) => [demoTicket, ...prev]);
      setTitle('');
      setCaption('');
      setBadgeText('');
      setPromoPrice('');
      setImageUrls([]);
      setSuccessMsg('¡Solicitud enviada! Un administrador revisará tu ticket.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch('/api/publication-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_id: chosenStore.id,
          target_feed: targetFeed,
          title: title.trim() || null,
          caption: cleanCaption,
          badge_text: badgeText.trim() || null,
          promo_price: promoPrice ? Number(promoPrice) : null,
          image_urls: imageUrls,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo enviar la solicitud.');
      }

      setRequests((prev) => [data.request as PublicationRequest, ...prev]);
      setTitle('');
      setCaption('');
      setBadgeText('');
      setPromoPrice('');
      setImageUrls([]);
      setSuccessMsg(
        '¡Ticket enviado! Cuando el administrador lo apruebe aparecerá publicado automáticamente.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al enviar la solicitud.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelPending(ticketId: string) {
    if (!confirm('¿Cancelar esta solicitud pendiente?')) return;

    if (isDemo || ticketId.startsWith('demo-')) {
      setRequests((prev) => prev.filter((r) => r.id !== ticketId));
      return;
    }

    const res = await fetch(
      `/api/publication-requests?id=${encodeURIComponent(ticketId)}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setRequests((prev) => prev.filter((r) => r.id !== ticketId));
    }
  }

  const maxAllowedPhotos = targetFeed === 'explorar' ? 1 : 3;

  return (
    <div className="w-full min-w-0 space-y-5 animate-fade-in">
      {/* Formulario compacto de envío de ticket para el dueño del negocio */}
      <div className="card w-full min-w-0 overflow-hidden p-4 sm:p-6 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-ink">
              Solicitar Publicación o Promoción
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Enviá tu promo como ticket para que el administrador la apruebe y publique en{' '}
              <strong>Explorar</strong> o <strong>¿Qué hacemos?</strong>.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
            Incluido
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {stores.length > 1 && (
            <div>
              <label className="label text-xs font-semibold text-ink">
                Negocio que publica
              </label>
              <select
                value={selectedStoreId}
                onChange={(e) => setSelectedStoreId(e.target.value)}
                className="input h-10 text-xs font-semibold"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (/p/{s.slug})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Selector del muro sugerido */}
          <div>
            <span className="label text-xs font-semibold text-ink">
              ¿Dónde te gustaría aparecer?
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {TARGET_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = targetFeed === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectTargetFeed(opt.id)}
                    className={cn(
                      'flex items-start gap-2.5 rounded-2xl border p-3 text-left transition-all',
                      active
                        ? 'border-ink bg-ink text-white shadow-sm'
                        : 'border-black/10 bg-canvas/60 text-ink hover:bg-canvas'
                    )}
                  >
                    <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold">{opt.label}</p>
                      <p
                        className={cn(
                          'mt-0.5 text-[11px] leading-snug',
                          active ? 'text-white/75' : 'text-muted'
                        )}
                      >
                        {opt.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Subida de fotos (1 para Explorar, hasta 3 para ¿Qué hacemos? / Ambos) */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-ink">
                Fotos de la publicación ({imageUrls.length}/{maxAllowedPhotos})
              </span>
              <span className="text-[11px] text-muted">Optimización WebP automática</span>
            </div>

            {imageUrls.length > 0 && (
              <div className="mb-2.5 grid grid-cols-3 gap-2">
                {imageUrls.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="relative aspect-square overflow-hidden rounded-2xl border border-black/10 bg-canvas"
                  >
                    <Image
                      src={url}
                      alt={`Imagen ${idx + 1}`}
                      fill
                      sizes="140px"
                      className="object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveDraftPhoto(idx)}
                      className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/75 text-white hover:bg-black"
                      aria-label="Quitar imagen"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple={maxAllowedPhotos > 1}
              onChange={handleFilesSelected}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading || imageUrls.length >= maxAllowedPhotos}
              onClick={() => fileRef.current?.click()}
              className="btn-secondary h-10 w-full text-xs font-semibold"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Subiendo imagen...
                </>
              ) : (
                <>
                  <ImagePlus className="h-4 w-4" />
                  <span>
                    {imageUrls.length >= maxAllowedPhotos
                      ? 'Fotos completas'
                      : maxAllowedPhotos === 1
                      ? 'Subir flyer / foto de la promo'
                      : 'Subir fotos (hasta 3)'}
                  </span>
                </>
              )}
            </button>
          </div>

          {(targetFeed === 'que_hacemos' || targetFeed === 'ambos') && (
            <div>
              <label className="label text-xs font-semibold text-ink">
                Título para ¿Qué hacemos? (opcional)
              </label>
              <input
                type="text"
                maxLength={120}
                placeholder={`Ej: Nueva carta de temporada en ${activeStore.name}`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="input h-10 text-sm"
              />
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label text-xs font-semibold text-ink">
                Chapita / Etiqueta (opcional)
              </label>
              <input
                type="text"
                maxLength={30}
                placeholder="Ej: 2x1 MERIENDA, 30% OFF"
                value={badgeText}
                onChange={(e) => setBadgeText(e.target.value)}
                className="input h-10 text-sm"
              />
            </div>
            <div>
              <label className="label text-xs font-semibold text-ink">
                Precio promocional ARS (opcional)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                placeholder="Ej: 12500"
                value={promoPrice}
                onChange={(e) => setPromoPrice(e.target.value)}
                className="input h-10 text-sm tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="label text-xs font-semibold text-ink">
              Descripción de la promoción *
            </label>
            <textarea
              required
              rows={3}
              maxLength={targetFeed === 'explorar' ? 500 : 1000}
              placeholder="Contá en qué consiste la promoción, días u horarios válidos..."
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              className="w-full rounded-xl border border-black/10 bg-white p-3 text-sm text-ink outline-none transition placeholder:text-subtle focus:border-ink/40 focus:ring-4 focus:ring-black/5"
            />
          </div>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800">
              {successMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || uploading}
            className="btn-primary h-11 w-full text-xs font-bold"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Enviando ticket...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" /> Enviar solicitud de publicación
              </>
            )}
          </button>
        </form>
      </div>

      {/* Historial de tickets enviados por el dueño del local */}
      <div className="card w-full min-w-0 p-4 sm:p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-ink">
            Mis Solicitudes Enviadas ({requests.length})
          </h3>
        </div>

        {loadingList ? (
          <div className="flex items-center justify-center py-8 text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : requests.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted">
            Aún no enviaste solicitudes de promoción.
          </p>
        ) : (
          <div className="space-y-3">
            {requests.map((req) => {
              const thumb = req.image_urls?.[0];
              return (
                <div
                  key={req.id}
                  className="flex flex-col gap-3 rounded-2xl border border-black/[0.07] bg-canvas/50 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {thumb && (
                      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-black/10 bg-neutral-900">
                        <Image
                          src={thumb}
                          alt="Promo"
                          fill
                          sizes="56px"
                          className="object-cover"
                        />
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {req.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                            <Clock className="h-3 w-3" /> Pendiente de revisión
                          </span>
                        )}
                        {req.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" /> Aprobada y publicada
                          </span>
                        )}
                        {req.status === 'rejected' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                            <XCircle className="h-3 w-3" /> Rechazada
                          </span>
                        )}

                        <span className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-semibold text-muted ring-1 ring-black/5">
                          {targetBadgeLabel(req.target_feed)}
                        </span>

                        {req.store?.name && (
                          <span className="truncate text-[11px] font-semibold text-ink">
                            · {req.store.name}
                          </span>
                        )}
                      </div>

                      {req.title && (
                        <p className="truncate text-xs font-bold text-ink">{req.title}</p>
                      )}
                      <p className="line-clamp-2 text-xs text-ink/80">{req.caption}</p>

                      {(req.badge_text || req.promo_price != null) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {req.badge_text && (
                            <span className="rounded bg-ink/90 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                              {req.badge_text}
                            </span>
                          )}
                          {req.promo_price != null && (
                            <span className="text-[11px] font-bold tabular-nums text-emerald-700">
                              {formatPrice(req.promo_price)}
                            </span>
                          )}
                        </div>
                      )}

                      {req.admin_notes && (
                        <p className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-muted ring-1 ring-black/5">
                          <strong className="text-ink">Nota del admin:</strong> {req.admin_notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {req.status === 'pending' && (
                    <button
                      type="button"
                      onClick={() => handleCancelPending(req.id)}
                      className="btn-ghost h-8 shrink-0 self-end text-xs text-red-600 sm:self-center"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Cancelar
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
