'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  Loader2,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { ClocheIcon } from '@/components/ClocheIcon';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import {
  cleanupUnusedMediaClient,
  extractStoragePathFromUrl,
  uploadImage,
} from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type { AdminFeedPost, PromoPost, Store } from '@/lib/types';
import { cn, formatPrice, normalizeWhatsapp } from '@/lib/utils';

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
  promos: PromoPost[];
  setPromos: React.Dispatch<React.SetStateAction<PromoPost[]>>;
  feedPosts: AdminFeedPost[];
  onPromoAction: (
    promo: PromoPost,
    action: 'toggle_active' | 'toggle_pin' | 'renew' | 'send_to_que_hacemos'
  ) => Promise<void>;
  onRefresh: () => Promise<void>;
  notify: NotifyFn;
};

function getDaysRemaining(expiresAt: string) {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / 86_400_000));
}

export function PromosRotationTab({
  userId,
  isDemo,
  loading,
  allStores,
  promos,
  setPromos,
  feedPosts,
  onPromoAction,
  onRefresh,
  notify,
}: Props) {
  const [promoFilter, setPromoFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showNewPromoForm, setShowNewPromoForm] = useState(false);
  const [newPromoStoreId, setNewPromoStoreId] = useState<string>(
    allStores[0]?.id ?? '__CUSTOM__'
  );
  const [customStoreName, setCustomStoreName] = useState('');
  const [customStoreSlug, setCustomStoreSlug] = useState('');
  const [customStoreWp, setCustomStoreWp] = useState('');
  const [newPromoImage, setNewPromoImage] = useState<string | null>(null);
  const [newPromoBadge, setNewPromoBadge] = useState('');
  const [newPromoPrice, setNewPromoPrice] = useState('');
  const [newPromoCaption, setNewPromoCaption] = useState('');
  const [newPromoPinned, setNewPromoPinned] = useState(false);
  const [uploadingPromoPhoto, setUploadingPromoPhoto] = useState(false);
  const [publishingPromo, setPublishingPromo] = useState(false);
  const newPromoFileRef = useRef<HTMLInputElement>(null);

  const [editingPromoId, setEditingPromoId] = useState<string | null>(null);
  const [editPromoStoreId, setEditPromoStoreId] = useState<string>('__CUSTOM__');
  const [editPromoCaption, setEditPromoCaption] = useState('');
  const [editPromoBadge, setEditPromoBadge] = useState('');
  const [editPromoPrice, setEditPromoPrice] = useState('');
  const [editPromoImage, setEditPromoImage] = useState<string>('');
  const [unsavedEditImage, setUnsavedEditImage] = useState<string | null>(null);
  const [uploadingEditPromo, setUploadingEditPromo] = useState(false);
  const editPromoFileRef = useRef<HTMLInputElement>(null);

  const activePromosCount = promos.filter((p) => p.is_active !== false).length;
  const pausedPromosCount = promos.length - activePromosCount;
  const filteredPromos = promos.filter((p) => {
    if (promoFilter === 'active') return p.is_active !== false;
    if (promoFilter === 'paused') return p.is_active === false;
    return true;
  });

  const feedImageSet = new Set(
    feedPosts.flatMap((fp) => (Array.isArray(fp.image_urls) ? fp.image_urls : []))
  );
  const isPromoInQueHacemos = (promo: PromoPost) =>
    feedImageSet.has(promo.image_url) ||
    feedPosts.some(
      (fp) =>
        fp.store_id === promo.store_id &&
        fp.content.trim().toLowerCase() === promo.caption.trim().toLowerCase()
    );

  async function toggleNewPromoForm() {
    if (showNewPromoForm && newPromoImage && !isDemo) {
      await cleanupUnusedMediaClient([newPromoImage]);
      setNewPromoImage(null);
    }
    setShowNewPromoForm((v) => !v);
  }

  async function handleNewPromoPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const prevUnsaved = newPromoImage;
    try {
      setUploadingPromoPhoto(true);
      if (isDemo) {
        setNewPromoImage(URL.createObjectURL(file));
        return;
      }
      const supabase = createClient();
      const url = await uploadImage(supabase, userId, file);
      setNewPromoImage(url);
      if (prevUnsaved) {
        await cleanupUnusedMediaClient([prevUnsaved]);
      }
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error subiendo imagen.');
    } finally {
      setUploadingPromoPhoto(false);
      if (newPromoFileRef.current) newPromoFileRef.current.value = '';
    }
  }

  async function handleCreateDirectPromo(e: React.FormEvent) {
    e.preventDefault();
    const chosenStore =
      newPromoStoreId !== '__CUSTOM__'
        ? allStores.find((s) => s.id === newPromoStoreId) ?? null
        : null;

    const finalName = chosenStore ? chosenStore.name : customStoreName.trim();
    const finalSlug = chosenStore
      ? chosenStore.slug
      : customStoreSlug.trim().toLowerCase() || null;
    const finalWp = normalizeWhatsapp(chosenStore ? chosenStore.whatsapp : customStoreWp);

    if (!finalName || finalName.length < 2) {
      notify('err', 'Elegí un local o escribí su nombre.');
      return;
    }
    if (!/^[0-9]{8,15}$/.test(finalWp)) {
      notify('err', 'Ingresá un WhatsApp válido (8 a 15 dígitos).');
      return;
    }
    if (!newPromoImage) {
      notify('err', 'Subí una imagen para la promoción.');
      return;
    }
    if (!newPromoCaption.trim()) {
      notify('err', 'Escribí la descripción de la promoción.');
      return;
    }

    if (isDemo) {
      const created: PromoPost = {
        id: `demo-promo-${Date.now()}`,
        store_id: chosenStore?.id ?? null,
        store_name: finalName,
        store_slug: finalSlug,
        store_whatsapp: finalWp,
        store_logo_url: chosenStore?.logo_url ?? null,
        image_url: newPromoImage,
        caption: newPromoCaption.trim(),
        badge_text: newPromoBadge.trim() || null,
        promo_price: newPromoPrice ? Number(newPromoPrice) : null,
        is_pinned: newPromoPinned,
        is_active: true,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 15 * 86_400_000).toISOString(),
      };
      setPromos((prev) => [created, ...prev]);
      setShowNewPromoForm(false);
      setNewPromoImage(null);
      setNewPromoCaption('');
      setNewPromoBadge('');
      setNewPromoPrice('');
      notify('ok', '¡Promoción publicada en Explorar!');
      return;
    }

    try {
      setPublishingPromo(true);
      const res = await fetch('/api/admin/promos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_id: chosenStore?.id ?? null,
          store_name: finalName,
          store_slug: finalSlug,
          store_whatsapp: finalWp,
          store_logo_url: chosenStore?.logo_url ?? null,
          image_url: newPromoImage,
          storage_path: extractStoragePathFromUrl(newPromoImage),
          caption: newPromoCaption.trim(),
          badge_text: newPromoBadge.trim() || null,
          promo_price: newPromoPrice ? Number(newPromoPrice) : null,
          is_pinned: newPromoPinned,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo publicar.');
      setPromos((prev) => [data.promo as PromoPost, ...prev]);
      setShowNewPromoForm(false);
      setNewPromoImage(null);
      setNewPromoCaption('');
      setNewPromoBadge('');
      setNewPromoPrice('');
      setNewPromoPinned(false);
      notify('ok', '¡Promoción publicada en Explorar por 15 días!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al publicar promo.');
    } finally {
      setPublishingPromo(false);
    }
  }

  /**
   * Reordena intercambiando con la promoción vecina dentro del filtro activo (`filteredPromos`).
   */
  async function handleMoveFilteredPromoOrder(filteredIndex: number, direction: -1 | 1) {
    const targetFilteredIdx = filteredIndex + direction;
    if (targetFilteredIdx < 0 || targetFilteredIdx >= filteredPromos.length) return;

    const currentItem = filteredPromos[filteredIndex];
    const neighborItem = filteredPromos[targetFilteredIdx];
    const idxA = promos.findIndex((p) => p.id === currentItem.id);
    const idxB = promos.findIndex((p) => p.id === neighborItem.id);
    if (idxA < 0 || idxB < 0) return;

    const reordered = [...promos];
    reordered[idxA] = neighborItem;
    reordered[idxB] = currentItem;
    setPromos(reordered);

    if (isDemo) return;

    try {
      const res = await fetch('/api/admin/promos', {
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

  async function cancelPromoEdit() {
    if (unsavedEditImage && !isDemo) {
      await cleanupUnusedMediaClient([unsavedEditImage]);
    }
    setUnsavedEditImage(null);
    setEditingPromoId(null);
  }

  function startEditingPromo(promo: PromoPost) {
    if (unsavedEditImage && !isDemo) {
      void cleanupUnusedMediaClient([unsavedEditImage]);
    }
    setUnsavedEditImage(null);
    setEditingPromoId(promo.id);
    setEditPromoStoreId(promo.store_id || '__CUSTOM__');
    setEditPromoCaption(promo.caption || '');
    setEditPromoBadge(promo.badge_text || '');
    setEditPromoPrice(promo.promo_price != null ? String(promo.promo_price) : '');
    setEditPromoImage(promo.image_url);
  }

  async function handleEditPromoPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const prevUnsaved = unsavedEditImage;
    try {
      setUploadingEditPromo(true);
      if (isDemo) {
        setEditPromoImage(URL.createObjectURL(file));
        return;
      }
      const supabase = createClient();
      const url = await uploadImage(supabase, userId, file);
      setEditPromoImage(url);
      setUnsavedEditImage(url);
      if (prevUnsaved) {
        await cleanupUnusedMediaClient([prevUnsaved]);
      }
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'No se pudo subir la foto.');
    } finally {
      setUploadingEditPromo(false);
      if (editPromoFileRef.current) editPromoFileRef.current.value = '';
    }
  }

  async function handleSavePromoEdit(promoId: string) {
    if (!editPromoCaption.trim()) {
      notify('err', 'La descripción es obligatoria.');
      return;
    }

    if (isDemo) {
      setUnsavedEditImage(null);
      setEditingPromoId(null);
      return;
    }

    try {
      setBusyId(promoId);
      const res = await fetch('/api/admin/promos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: promoId,
          action: 'edit',
          store_id: editPromoStoreId,
          image_url: editPromoImage,
          caption: editPromoCaption.trim(),
          badge_text: editPromoBadge.trim() || null,
          promo_price: editPromoPrice.trim() === '' ? null : Number(editPromoPrice),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.');

      setPromos((prev) =>
        prev.map((p) => (p.id === promoId ? (data.promo as PromoPost) : p))
      );
      setUnsavedEditImage(null);
      setEditingPromoId(null);
      notify('ok', '¡Promoción actualizada en Explorar!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al editar promoción.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeletePromo(promoId: string) {
    if (!confirm('¿Eliminar esta promoción de Explorar?')) return;
    if (isDemo || promoId.startsWith('demo-')) {
      setPromos((prev) => prev.filter((p) => p.id !== promoId));
      return;
    }
    try {
      setBusyId(promoId);
      const res = await fetch(`/api/admin/promos?id=${encodeURIComponent(promoId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('No se pudo eliminar.');
      setPromos((prev) => prev.filter((p) => p.id !== promoId));
      notify('ok', 'Promoción eliminada.');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCleanupExpiredPromos() {
    if (isDemo) {
      notify('ok', '0 promociones vencidas.');
      return;
    }
    try {
      setBusyId('cleanup');
      const res = await fetch('/api/admin/promos?action=cleanup', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      notify(
        'ok',
        `Limpieza completada: ${data.cleaned ?? 0} promoción(es) vencida(s) eliminada(s).`
      );
      await onRefresh();
    } catch {
      notify('err', 'Error al purgar vencidas.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-rose-600" />
            <h3 className="text-base font-bold text-ink">
              Gestión y Rotación · Explorar (/menu-principal)
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            {activePromosCount} activa(s) · {pausedPromosCount} pausada(s) · Ciclo automático de 15 días con opción de fijar, pausar o renovar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['all', `Todas (${promos.length})`],
              ['active', `Activas (${activePromosCount})`],
              ['paused', `Pausadas (${pausedPromosCount})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPromoFilter(key)}
              className={cn(
                'btn h-8 px-2.5 text-xs font-semibold',
                promoFilter === key
                  ? 'bg-ink text-white'
                  : 'bg-canvas text-muted hover:text-ink'
              )}
            >
              {label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => void toggleNewPromoForm()}
            className="btn-primary h-8 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showNewPromoForm ? 'Cerrar' : 'Nueva Promo'}</span>
          </button>

          <button
            type="button"
            disabled={busyId === 'cleanup'}
            onClick={handleCleanupExpiredPromos}
            className="btn-secondary h-8 px-2.5 text-xs"
            title="Purgar promociones vencidas (>15 días)"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', busyId === 'cleanup' && 'animate-spin')} />
          </button>

          <Link
            href="/menu-principal"
            target="_blank"
            className="btn-secondary h-8 px-3 text-xs font-semibold"
          >
            <span>Abrir Explorar</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {showNewPromoForm && (
        <form
          onSubmit={handleCreateDirectPromo}
          className="card w-full min-w-0 p-4 sm:p-6 space-y-4 animate-fade-in"
        >
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-bold text-ink">
              Publicar Nueva Promoción en Explorar (15 días)
            </h4>
            <button
              type="button"
              onClick={() => setNewPromoPinned((v) => !v)}
              className={cn(
                'btn h-8 px-3 text-xs font-semibold',
                newPromoPinned ? 'bg-amber-500/15 text-amber-800' : 'bg-canvas text-muted'
              )}
            >
              <Pin className="h-3.5 w-3.5" />
              <span>{newPromoPinned ? 'Fijada primera' : 'Fijar'}</span>
            </button>
          </div>

          <div>
            <label className="label text-xs font-semibold text-ink">Local / Cliente</label>
            <select
              value={newPromoStoreId}
              onChange={(e) => setNewPromoStoreId(e.target.value)}
              className="input h-10 text-xs font-semibold"
            >
              {allStores.map((s) => (
                <option key={s.id} value={s.id}>
                  🏪 {s.name} (/p/{s.slug} · {s.whatsapp})
                </option>
              ))}
              <option value="__CUSTOM__">✍️ Otro local (carga manual)</option>
            </select>
          </div>

          {newPromoStoreId === '__CUSTOM__' && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <input
                type="text"
                required
                placeholder="Nombre del local *"
                value={customStoreName}
                onChange={(e) => setCustomStoreName(e.target.value)}
                className="input h-9 text-xs"
              />
              <input
                type="tel"
                required
                placeholder="WhatsApp (ej. 54911...) *"
                value={customStoreWp}
                onChange={(e) => setCustomStoreWp(e.target.value)}
                className="input h-9 text-xs"
              />
              <input
                type="text"
                placeholder="Slug en Carta App (opc.)"
                value={customStoreSlug}
                onChange={(e) => setCustomStoreSlug(e.target.value)}
                className="input h-9 text-xs font-mono"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-black/10 bg-canvas/50 p-3">
            <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-neutral-900">
              {newPromoImage ? (
                <Image
                  src={newPromoImage}
                  alt="Preview"
                  fill
                  sizes="80px"
                  className="object-cover"
                />
              ) : (
                <div className="grid h-full w-full place-items-center text-white/40">
                  <Camera className="h-5 w-5" />
                </div>
              )}
            </div>
            <div>
              <input
                ref={newPromoFileRef}
                type="file"
                accept="image/*"
                onChange={handleNewPromoPhoto}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploadingPromoPhoto}
                onClick={() => newPromoFileRef.current?.click()}
                className="btn-secondary h-9 px-3.5 text-xs font-semibold"
              >
                {uploadingPromoPhoto ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
                <span>{newPromoImage ? 'Cambiar foto' : 'Subir flyer / imagen'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              maxLength={30}
              placeholder="Chapita (ej: 2x1 BURGERS)"
              value={newPromoBadge}
              onChange={(e) => setNewPromoBadge(e.target.value)}
              className="input h-10 text-xs"
            />
            <input
              type="number"
              min={0}
              step="any"
              placeholder="Precio promocional ARS (opcional)"
              value={newPromoPrice}
              onChange={(e) => setNewPromoPrice(e.target.value)}
              className="input h-10 text-xs tabular-nums"
            />
          </div>

          <textarea
            required
            rows={3}
            maxLength={500}
            placeholder="Detalle de la promoción..."
            value={newPromoCaption}
            onChange={(e) => setNewPromoCaption(e.target.value)}
            className="w-full rounded-xl border border-black/10 bg-white p-3 text-xs text-ink outline-none"
          />

          <button
            type="submit"
            disabled={publishingPromo || uploadingPromoPhoto}
            className="btn-primary h-10 w-full text-xs font-bold"
          >
            {publishingPromo ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            <span>Publicar en Explorar</span>
          </button>
        </form>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : filteredPromos.length === 0 ? (
        <div className="card p-10 text-center text-xs text-muted">
          No hay promociones en este filtro de <strong>Explorar</strong>.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {filteredPromos.map((post, filteredIdx) => {
            const daysLeft = getDaysRemaining(post.expires_at);
            const isActive = post.is_active !== false;
            const isEditing = editingPromoId === post.id;
            const isBusy = busyId === post.id;

            return (
              <article
                key={post.id}
                className={cn(
                  'card flex flex-col justify-between overflow-hidden transition-opacity',
                  !isActive && 'border-dashed bg-canvas/70 opacity-80'
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 border-b border-black/[0.06] px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-neutral-900 text-white">
                        {post.store_logo_url ? (
                          <Image
                            src={post.store_logo_url}
                            alt={post.store_name}
                            fill
                            sizes="32px"
                            className="object-cover"
                          />
                        ) : (
                          <ClocheIcon className="h-4 w-4 text-white" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-ink">{post.store_name}</p>
                        {post.store_slug && (
                          <p className="truncate font-mono text-[10.5px] text-muted">
                            /p/{post.store_slug}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {post.is_pinned && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          Fijada
                        </span>
                      )}
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-bold',
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-800'
                            : 'bg-neutral-200 text-neutral-700'
                        )}
                      >
                        {isActive ? `${daysLeft}d` : 'Pausada'}
                      </span>
                    </div>
                  </div>

                  {!isEditing ? (
                    <>
                      <div className="relative aspect-[16/10] w-full bg-neutral-900">
                        <Image
                          src={post.image_url}
                          alt={post.store_name}
                          fill
                          sizes="(max-width: 768px) 100vw, 360px"
                          className="object-cover"
                        />
                        {post.badge_text && (
                          <span className="absolute left-2.5 top-2.5 rounded-lg bg-black/75 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white backdrop-blur-md">
                            {post.badge_text}
                          </span>
                        )}
                        {post.promo_price != null && (
                          <span className="absolute bottom-2.5 right-2.5 rounded-full bg-emerald-500 px-3 py-1 text-xs font-black text-neutral-950 shadow-md">
                            {formatPrice(post.promo_price)}
                          </span>
                        )}
                      </div>

                      <p className="p-3.5 text-xs leading-relaxed text-neutral-700 line-clamp-3">
                        <strong className="font-bold text-ink">{post.store_name}</strong>{' '}
                        {post.caption}
                      </p>
                    </>
                  ) : (
                    <div className="space-y-2.5 p-3.5 bg-canvas/70">
                      <select
                        value={editPromoStoreId}
                        onChange={(e) => setEditPromoStoreId(e.target.value)}
                        className="input h-9 text-xs font-semibold"
                      >
                        {allStores.map((s) => (
                          <option key={s.id} value={s.id}>
                            🏪 {s.name} (/p/{s.slug})
                          </option>
                        ))}
                        <option value="__CUSTOM__">Mantener datos actuales</option>
                      </select>

                      <div className="flex items-center gap-2.5">
                        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-neutral-900">
                          <Image
                            src={editPromoImage}
                            alt="Foto"
                            fill
                            sizes="56px"
                            className="object-cover"
                          />
                        </div>
                        <input
                          ref={editPromoFileRef}
                          type="file"
                          accept="image/*"
                          onChange={handleEditPromoPhoto}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploadingEditPromo}
                          onClick={() => editPromoFileRef.current?.click()}
                          className="btn-secondary h-8 px-3 text-xs"
                        >
                          {uploadingEditPromo ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Camera className="h-3.5 w-3.5" />
                          )}
                          <span>Cambiar foto</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          maxLength={30}
                          value={editPromoBadge}
                          onChange={(e) => setEditPromoBadge(e.target.value)}
                          placeholder="Chapita"
                          className="input h-8 text-xs"
                        />
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={editPromoPrice}
                          onChange={(e) => setEditPromoPrice(e.target.value)}
                          placeholder="Precio ARS"
                          className="input h-8 text-xs tabular-nums"
                        />
                      </div>

                      <textarea
                        rows={3}
                        maxLength={500}
                        value={editPromoCaption}
                        onChange={(e) => setEditPromoCaption(e.target.value)}
                        className="w-full rounded-xl border border-black/10 bg-white p-2 text-xs text-ink outline-none"
                      />

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSavePromoEdit(post.id)}
                          className="btn-primary h-8 px-3 text-xs"
                        >
                          Guardar
                        </button>
                        <button
                          type="button"
                          onClick={() => void cancelPromoEdit()}
                          className="btn-ghost h-8 px-2.5 text-xs"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-black/[0.06] bg-canvas/50 px-3 py-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(post.id);
                        try {
                          await onPromoAction(post, 'toggle_pin');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className={cn(
                        'icon-btn h-7 w-7',
                        post.is_pinned && 'bg-amber-500/15 text-amber-800'
                      )}
                      title="Fijar primero en el carrusel"
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={filteredIdx <= 0}
                      onClick={() => handleMoveFilteredPromoOrder(filteredIdx, -1)}
                      className="icon-btn h-7 w-7 disabled:opacity-30"
                      title="Mover antes"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={filteredIdx >= filteredPromos.length - 1}
                      onClick={() => handleMoveFilteredPromoOrder(filteredIdx, 1)}
                      className="icon-btn h-7 w-7 disabled:opacity-30"
                      title="Mover después"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(post.id);
                        try {
                          await onPromoAction(post, 'toggle_active');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="icon-btn h-7 w-7"
                      title={isActive ? 'Pausar promo' : 'Activar promo'}
                    >
                      {isActive ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5 text-emerald-700" />
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        setBusyId(post.id);
                        try {
                          await onPromoAction(post, 'renew');
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="icon-btn h-7 w-7"
                      title="Renovar vigencia +15 días"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        isEditing ? void cancelPromoEdit() : startEditingPromo(post)
                      }
                      className="icon-btn h-7 w-7"
                      title="Editar local, imagen o texto"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    {isPromoInQueHacemos(post) ? (
                      <Link
                        href="/que-hacemos"
                        target="_blank"
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 text-[10.5px] font-bold text-emerald-800"
                        title="Esta publicación ya está visible en ¿Qué hacemos?"
                      >
                        <Check className="h-3 w-3" /> En ¿Qué hacemos?
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={async () => {
                          setBusyId(post.id);
                          try {
                            await onPromoAction(post, 'send_to_que_hacemos');
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="btn-secondary h-7 px-2.5 text-[10.5px] font-semibold"
                        title="Publicar una copia también en el muro ¿Qué hacemos?"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        <span>+ Enviar a ¿Qué hacemos?</span>
                      </button>
                    )}

                    <a
                      href={`https://wa.me/${post.store_whatsapp}`}
                      target="_blank"
                      rel="noreferrer"
                      className="icon-btn h-7 w-7 text-whatsapp-dark"
                      title={post.store_whatsapp}
                    >
                      <WhatsAppIcon className="h-3.5 w-3.5 text-whatsapp" />
                    </a>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDeletePromo(post.id)}
                      className="icon-btn h-7 w-7 hover:text-red-600"
                      title="Eliminar promoción"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
