'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  ImagePlus,
  Loader2,
  Pencil,
  Pin,
  Plus,
  Store as StoreIcon,
  Trash2,
  X,
} from 'lucide-react';
import { AdminFeedComposer } from '@/components/feed/AdminFeedComposer';
import { cleanupUnusedMediaClient, uploadImage } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type { AdminFeedPost, PromoPost, Store } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';

type StoreOption = Pick<
  Store,
  'id' | 'name' | 'slug' | 'whatsapp' | 'logo_url' | 'subscription_status'
>;
type NotifyFn = (type: 'ok' | 'err', text: string, href?: string, hrefLabel?: string) => void;

type Props = {
  userId: string;
  isDemo: boolean;
  loading: boolean;
  allStores: StoreOption[];
  feedPosts: AdminFeedPost[];
  setFeedPosts: React.Dispatch<React.SetStateAction<AdminFeedPost[]>>;
  promos: PromoPost[];
  setPromos: React.Dispatch<React.SetStateAction<PromoPost[]>>;
  onSendPromoToQueHacemos: (promo: PromoPost) => Promise<void>;
  notify: NotifyFn;
};

export function FeedRotationTab({
  userId,
  isDemo,
  loading,
  allStores,
  feedPosts,
  setFeedPosts,
  promos,
  setPromos,
  onSendPromoToQueHacemos,
  notify,
}: Props) {
  const [feedFilter, setFeedFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [editingFeedId, setEditingFeedId] = useState<string | null>(null);
  const [editFeedStoreId, setEditFeedStoreId] = useState<string>('__NONE__');
  const [editFeedTitle, setEditFeedTitle] = useState('');
  const [editFeedContent, setEditFeedContent] = useState('');
  const [editFeedBadge, setEditFeedBadge] = useState('');
  const [editFeedPrice, setEditFeedPrice] = useState('');
  const [editFeedCta, setEditFeedCta] = useState('');
  const [editFeedImages, setEditFeedImages] = useState<string[]>([]);
  const [unsavedUploadedUrls, setUnsavedUploadedUrls] = useState<string[]>([]);
  const [uploadingEditFeed, setUploadingEditFeed] = useState(false);
  const editFeedFileRef = useRef<HTMLInputElement>(null);

  const activeFeedCount = feedPosts.filter((p) => p.is_active !== false).length;
  const pausedFeedCount = feedPosts.length - activeFeedCount;
  const filteredFeedPosts = feedPosts.filter((p) => {
    if (feedFilter === 'active') return p.is_active !== false;
    if (feedFilter === 'paused') return p.is_active === false;
    return true;
  });

  async function cancelCurrentEdit() {
    if (unsavedUploadedUrls.length > 0 && !isDemo) {
      await cleanupUnusedMediaClient(unsavedUploadedUrls);
    }
    setUnsavedUploadedUrls([]);
    setEditingFeedId(null);
  }

  function startEditingFeedPost(post: AdminFeedPost) {
    if (editingFeedId && unsavedUploadedUrls.length > 0 && !isDemo) {
      void cleanupUnusedMediaClient(unsavedUploadedUrls);
    }
    setUnsavedUploadedUrls([]);
    setEditingFeedId(post.id);
    setEditFeedStoreId(post.store_id || '__NONE__');
    setEditFeedTitle(post.title || '');
    setEditFeedContent(post.content || '');
    setEditFeedBadge(post.badge_text || '');
    setEditFeedPrice(post.promo_price != null ? String(post.promo_price) : '');
    setEditFeedCta(post.cta_label || '');
    setEditFeedImages(Array.isArray(post.image_urls) ? post.image_urls : []);
  }

  async function handleRemoveEditImage(idx: number) {
    const targetUrl = editFeedImages[idx];
    setEditFeedImages((prev) => prev.filter((_, i) => i !== idx));
    if (targetUrl && unsavedUploadedUrls.includes(targetUrl)) {
      setUnsavedUploadedUrls((prev) => prev.filter((u) => u !== targetUrl));
      if (!isDemo) {
        await cleanupUnusedMediaClient([targetUrl]);
      }
    }
  }

  async function handleEditFeedUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const remaining = 3 - editFeedImages.length;
    if (remaining <= 0) return;

    if (isDemo) {
      setEditFeedImages((prev) => [
        ...prev,
        'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1080&q=80',
      ]);
      return;
    }

    try {
      setUploadingEditFeed(true);
      const supabase = createClient();
      const uploaded: string[] = [];
      for (const f of files.slice(0, remaining)) {
        const url = await uploadImage(supabase, userId, f);
        uploaded.push(url);
      }
      setUnsavedUploadedUrls((prev) => [...prev, ...uploaded]);
      setEditFeedImages((prev) => [...prev, ...uploaded].slice(0, 3));
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'No se pudo subir la imagen.');
    } finally {
      setUploadingEditFeed(false);
      if (editFeedFileRef.current) editFeedFileRef.current.value = '';
    }
  }

  async function handleSaveFeedEdit(postId: string) {
    if (!editFeedContent.trim()) {
      notify('err', 'El contenido no puede estar vacío.');
      return;
    }

    if (isDemo || postId.startsWith('demo-')) {
      const s =
        editFeedStoreId !== '__NONE__'
          ? allStores.find((x) => x.id === editFeedStoreId) ?? null
          : null;
      setFeedPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                title: editFeedTitle.trim() || null,
                content: editFeedContent.trim(),
                image_urls: editFeedImages,
                store_id: s?.id ?? null,
                store_name: s?.name ?? null,
                store_slug: s?.slug ?? null,
                store_whatsapp: s?.whatsapp ?? null,
                author_label: s ? s.name : 'Carta App',
                badge_text: editFeedBadge.trim() || null,
                promo_price: editFeedPrice ? Number(editFeedPrice) : null,
                cta_label: editFeedCta.trim() || null,
              }
            : p
        )
      );
      setUnsavedUploadedUrls([]);
      setEditingFeedId(null);
      notify('ok', 'Publicación actualizada.');
      return;
    }

    try {
      setBusyId(postId);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: postId,
          action: 'edit',
          store_id: editFeedStoreId,
          title: editFeedTitle.trim() || null,
          content: editFeedContent.trim(),
          image_urls: editFeedImages,
          badge_text: editFeedBadge.trim() || null,
          promo_price: editFeedPrice.trim() === '' ? null : Number(editFeedPrice),
          cta_label: editFeedCta.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.');

      setFeedPosts((prev) =>
        prev.map((p) => (p.id === postId ? (data.post as AdminFeedPost) : p))
      );
      setUnsavedUploadedUrls([]);
      setEditingFeedId(null);
      notify('ok', '¡Publicación rotada/actualizada en ¿Qué hacemos?!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al guardar cambios.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleFeedActive(post: AdminFeedPost) {
    const nextActive = post.is_active === false ? true : false;
    if (isDemo || post.id.startsWith('demo-')) {
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, is_active: nextActive } : p))
      );
      return;
    }

    try {
      setBusyId(post.id);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: post.id,
          action: 'toggle_active',
          is_active: nextActive,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al cambiar visibilidad.');
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === post.id ? (data.post as AdminFeedPost) : p))
      );
      notify(
        'ok',
        nextActive
          ? 'Publicación activada en ¿Qué hacemos?.'
          : 'Publicación pausada de la rotación pública.'
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al actualizar.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleFeedPin(post: AdminFeedPost) {
    const nextPinned = !post.is_pinned;
    if (isDemo || post.id.startsWith('demo-')) {
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, is_pinned: nextPinned } : p))
      );
      return;
    }

    try {
      setBusyId(post.id);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: post.id,
          action: 'toggle_pin',
          is_pinned: nextPinned,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al fijar publicación.');
      setFeedPosts((prev) =>
        prev
          .map((p) => (p.id === post.id ? (data.post as AdminFeedPost) : p))
          .sort((a, b) => Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned)))
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al fijar.');
    } finally {
      setBusyId(null);
    }
  }

  /**
   * Reordena intercambiando con el elemento vecino dentro de la lista visible (`filteredFeedPosts`),
   * de modo que subir/bajar funcione de forma predecible incluso filtrando por "Activas" o "Pausadas".
   */
  async function handleMoveFilteredOrder(filteredIndex: number, direction: -1 | 1) {
    const targetFilteredIdx = filteredIndex + direction;
    if (targetFilteredIdx < 0 || targetFilteredIdx >= filteredFeedPosts.length) return;

    const currentItem = filteredFeedPosts[filteredIndex];
    const neighborItem = filteredFeedPosts[targetFilteredIdx];
    const idxA = feedPosts.findIndex((p) => p.id === currentItem.id);
    const idxB = feedPosts.findIndex((p) => p.id === neighborItem.id);
    if (idxA < 0 || idxB < 0) return;

    const reordered = [...feedPosts];
    reordered[idxA] = neighborItem;
    reordered[idxB] = currentItem;
    setFeedPosts(reordered);

    if (isDemo) return;

    try {
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reorder',
          ordered_ids: reordered.map((p) => p.id),
        }),
      });
      if (!res.ok) throw new Error();
    } catch {
      notify('err', 'No se pudo guardar el nuevo orden.');
    }
  }

  async function handleCrossPostToExplorar(post: AdminFeedPost) {
    if (isDemo) {
      notify('ok', 'Copiada a Explorar (Modo Demo).');
      return;
    }
    try {
      setBusyId(post.id);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: post.id, action: 'send_to_explorar' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar a Explorar.');
      if (data.promo) {
        setPromos((prev) => [data.promo as PromoPost, ...prev]);
      }
      notify('ok', '¡Publicación enviada también a Explorar por 15 días!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al copiar a Explorar.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteFeedPost(postId: string) {
    if (!confirm('¿Eliminar definitivamente esta publicación de ¿Qué hacemos??')) return;
    if (isDemo || postId.startsWith('demo-')) {
      setFeedPosts((prev) => prev.filter((p) => p.id !== postId));
      return;
    }
    try {
      setBusyId(postId);
      const res = await fetch(`/api/feed-posts?id=${encodeURIComponent(postId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('No se pudo eliminar.');
      setFeedPosts((prev) => prev.filter((p) => p.id !== postId));
      notify('ok', 'Publicación eliminada.');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h3 className="text-base font-bold text-ink">
            Gestión y Rotación · ¿Qué hacemos?
          </h3>
          <p className="text-xs text-muted">
            {activeFeedCount} activa(s) en vivo · {pausedFeedCount} en pausa · Asociá locales, fijá o rotá el orden con un clic.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `Todas (${feedPosts.length})`],
              ['active', `Activas (${activeFeedCount})`],
              ['paused', `Pausadas (${pausedFeedCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFeedFilter(key)}
              className={cn(
                'btn h-8 px-2.5 text-xs font-semibold',
                feedFilter === key
                  ? 'bg-ink text-white'
                  : 'bg-canvas text-muted hover:text-ink'
              )}
            >
              {label}
            </button>
          ))}
          <Link
            href="/que-hacemos"
            target="_blank"
            className="btn-secondary h-8 px-3 text-xs font-semibold"
          >
            <span>Ver muro</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>

      <AdminFeedComposer
        userId={userId}
        isDemo={isDemo}
        stores={allStores}
        onPublished={(post) => setFeedPosts((prev) => [post, ...prev])}
      />

      {loading ? (
        <div className="flex items-center justify-center py-8 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : filteredFeedPosts.length === 0 ? (
        <div className="card p-6 sm:p-8 text-center space-y-4">
          <div>
            <p className="text-sm font-bold text-ink">
              Todavía no hay publicaciones en este filtro de ¿Qué hacemos?
            </p>
            <p className="mt-1 text-xs text-muted">
              Las promociones de <strong>Explorar</strong> y las notas de{' '}
              <strong>¿Qué hacemos?</strong> se gestionan por separado. Creá una arriba o traé en 1 clic cualquiera de tus promociones activas de Explorar:
            </p>
          </div>

          {promos.length > 0 && (
            <div className="grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
              {promos.slice(0, 4).map((pr) => {
                const isBusy = busyId === pr.id;
                return (
                  <div
                    key={pr.id}
                    className="flex items-center justify-between gap-2.5 rounded-2xl border border-black/[0.07] bg-canvas/60 p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-neutral-900">
                        <Image
                          src={pr.image_url}
                          alt={pr.store_name}
                          fill
                          sizes="44px"
                          className="object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-ink">{pr.store_name}</p>
                        <p className="truncate text-[11px] text-muted">{pr.caption}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(pr.id);
                        try {
                          await onSendPromoToQueHacemos(pr);
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="btn-primary h-8 shrink-0 px-2.5 text-[11px] font-bold"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>Publicar acá</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredFeedPosts.map((post, filteredIdx) => {
            const isActive = post.is_active !== false;
            const isEditing = editingFeedId === post.id;
            const isBusy = busyId === post.id;
            const images = (post.image_urls ?? []).slice(0, 3);

            return (
              <article
                key={post.id}
                className={cn(
                  'card w-full min-w-0 overflow-hidden p-4 sm:p-5 space-y-3 transition-opacity',
                  !isActive && 'border-dashed bg-canvas/70 opacity-80'
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-3">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                        isActive
                          ? 'bg-emerald-500/15 text-emerald-800'
                          : 'bg-neutral-200 text-neutral-700'
                      )}
                    >
                      {isActive ? 'En vivo' : 'En pausa'}
                    </span>

                    {post.is_pinned && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                        <Pin className="h-3 w-3" /> Fijada
                      </span>
                    )}

                    {post.store_name ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-ink/5 px-2.5 py-0.5 text-[11px] font-semibold text-ink">
                        <StoreIcon className="h-3 w-3" /> {post.store_name}
                      </span>
                    ) : (
                      <span className="text-xs font-semibold text-muted">
                        {post.author_label || 'Carta App'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleFeedPin(post)}
                      className={cn(
                        'icon-btn h-8 w-8',
                        post.is_pinned && 'bg-amber-500/15 text-amber-800'
                      )}
                      title={post.is_pinned ? 'Quitar fijado' : 'Fijar arriba'}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={filteredIdx <= 0}
                      onClick={() => handleMoveFilteredOrder(filteredIdx, -1)}
                      className="icon-btn h-8 w-8 disabled:opacity-30"
                      title="Subir en rotación"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={filteredIdx >= filteredFeedPosts.length - 1}
                      onClick={() => handleMoveFilteredOrder(filteredIdx, 1)}
                      className="icon-btn h-8 w-8 disabled:opacity-30"
                      title="Bajar en rotación"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleToggleFeedActive(post)}
                      className="btn-secondary h-8 px-2.5 text-[11px] font-semibold"
                      title={
                        isActive
                          ? 'Pausar sin borrar (ocultar del público)'
                          : 'Volver a mostrar en ¿Qué hacemos?'
                      }
                    >
                      {isActive ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" /> Pausar
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Activar
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isEditing ? void cancelCurrentEdit() : startEditingFeedPost(post)
                      }
                      className="btn-secondary h-8 px-2.5 text-[11px] font-semibold"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{isEditing ? 'Cerrar' : 'Editar / Local'}</span>
                    </button>

                    {post.store_id && images.length > 0 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleCrossPostToExplorar(post)}
                        className="btn-secondary h-8 px-2.5 text-[11px] font-semibold text-rose-700"
                        title="Copiar también al carrusel de Explorar por 15 días"
                      >
                        <Flame className="h-3.5 w-3.5" /> A Explorar
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDeleteFeedPost(post.id)}
                      className="icon-btn h-8 w-8 hover:text-red-600"
                      title="Eliminar publicación"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {!isEditing ? (
                  <div className="space-y-2.5">
                    {post.title && <h4 className="text-base font-bold text-ink">{post.title}</h4>}
                    <p className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-ink/85">
                      {post.content}
                    </p>

                    {(post.badge_text || post.promo_price != null) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {post.badge_text && (
                          <span className="rounded bg-ink px-2 py-0.5 text-[10.5px] font-bold uppercase text-white">
                            {post.badge_text}
                          </span>
                        )}
                        {post.promo_price != null && (
                          <span className="text-xs font-extrabold tabular-nums text-emerald-700">
                            {formatPrice(post.promo_price)}
                          </span>
                        )}
                      </div>
                    )}

                    {images.length > 0 && (
                      <div className="grid grid-cols-3 gap-2 sm:max-w-md">
                        {images.map((url, idx) => (
                          <div
                            key={`${post.id}-thumb-${idx}`}
                            className="relative aspect-square overflow-hidden rounded-xl border border-black/10 bg-canvas"
                          >
                            <Image
                              src={url}
                              alt={`Foto ${idx + 1}`}
                              fill
                              sizes="140px"
                              className="object-cover"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 rounded-2xl border border-black/10 bg-canvas/80 p-3.5">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-muted">
                          Local asociado (rotación)
                        </label>
                        <select
                          value={editFeedStoreId}
                          onChange={(e) => setEditFeedStoreId(e.target.value)}
                          className="input h-9 text-xs font-semibold"
                        >
                          <option value="__NONE__">✨ Oficial Carta App (sin local)</option>
                          {allStores.map((s) => (
                            <option key={s.id} value={s.id}>
                              🏪 {s.name} (/p/{s.slug})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-semibold text-muted">
                          Texto del botón al local (opcional)
                        </label>
                        <input
                          type="text"
                          maxLength={40}
                          value={editFeedCta}
                          onChange={(e) => setEditFeedCta(e.target.value)}
                          placeholder="Ej: Ver carta digital"
                          className="input h-9 text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        maxLength={30}
                        value={editFeedBadge}
                        onChange={(e) => setEditFeedBadge(e.target.value)}
                        placeholder="Chapita (ej. 2x1)"
                        className="input h-9 text-xs"
                      />
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={editFeedPrice}
                        onChange={(e) => setEditFeedPrice(e.target.value)}
                        placeholder="Precio ARS (opc.)"
                        className="input h-9 text-xs tabular-nums"
                      />
                    </div>

                    <input
                      type="text"
                      maxLength={120}
                      value={editFeedTitle}
                      onChange={(e) => setEditFeedTitle(e.target.value)}
                      placeholder="Título (opcional)"
                      className="input h-9 text-xs"
                    />

                    <textarea
                      rows={3}
                      maxLength={1500}
                      value={editFeedContent}
                      onChange={(e) => setEditFeedContent(e.target.value)}
                      className="w-full rounded-xl border border-black/10 bg-white p-2.5 text-xs text-ink outline-none"
                    />

                    <div className="space-y-2">
                      <div className="grid grid-cols-3 gap-2 sm:max-w-sm">
                        {editFeedImages.map((url, idx) => (
                          <div
                            key={`${url}-${idx}`}
                            className="relative aspect-square overflow-hidden rounded-xl border border-black/10 bg-white"
                          >
                            <Image
                              src={url}
                              alt="Foto"
                              fill
                              sizes="120px"
                              className="object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => void handleRemoveEditImage(idx)}
                              className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/75 text-white"
                              aria-label="Quitar imagen"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>

                      {editFeedImages.length < 3 && (
                        <>
                          <input
                            ref={editFeedFileRef}
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={handleEditFeedUpload}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploadingEditFeed}
                            onClick={() => editFeedFileRef.current?.click()}
                            className="btn-secondary h-8 px-3 text-xs"
                          >
                            {uploadingEditFeed ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ImagePlus className="h-3.5 w-3.5" />
                            )}
                            <span>Agregar foto ({editFeedImages.length}/3)</span>
                          </button>
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSaveFeedEdit(post.id)}
                        className="btn-primary h-9 px-4 text-xs"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5" />
                        )}
                        <span>Guardar cambios</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void cancelCurrentEdit()}
                        className="btn-ghost h-9 px-3 text-xs"
                      >
                        Cancelar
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
