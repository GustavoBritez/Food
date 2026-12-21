'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImagePlus,
  Loader2,
  Pin,
  Send,
  Store as StoreIcon,
  Trash2,
  X,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { PublicDrawer } from '@/components/navigation/PublicDrawer';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import { uploadImage } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type { AdminFeedPost } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';

type ComposerStoreOption = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string;
  logo_url: string | null;
};

type ComposerProps = {
  userId: string;
  isDemo?: boolean;
  stores?: ComposerStoreOption[];
  onPublished: (post: AdminFeedPost) => void;
};

/**
 * Publicador de "¿Qué hacemos?" exclusivo para Super-Administradores (hasta 3 fotos y local asociado opcional).
 */
export function AdminFeedComposer({
  userId,
  isDemo = false,
  stores = [],
  onPublished,
}: ComposerProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [selectedStoreId, setSelectedStoreId] = useState<string>('__NONE__');
  const [badgeText, setBadgeText] = useState('');
  const [promoPrice, setPromoPrice] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [publishedOk, setPublishedOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function handleFilesSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    const remainingSlots = 3 - imageUrls.length;
    if (remainingSlots <= 0) {
      setError('Máximo 3 fotos por publicación.');
      return;
    }

    const toUpload = files.slice(0, remainingSlots);

    if (isDemo) {
      const demoSamples = [
        'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1080&q=80',
        'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1080&q=80',
        'https://images.unsplash.com/photo-1565123409695-7b5ef63a2efb?auto=format&fit=crop&w=1080&q=80',
      ];
      setImageUrls((prev) => [
        ...prev,
        ...toUpload.map((_, idx) => demoSamples[(prev.length + idx) % demoSamples.length]),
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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanContent = content.trim();
    if (!cleanContent) {
      setError('Escribí el contenido de la publicación.');
      return;
    }

    const linkedStore =
      selectedStoreId !== '__NONE__'
        ? stores.find((s) => s.id === selectedStoreId) ?? null
        : null;

    if (isDemo) {
      const demoPost: AdminFeedPost = {
        id: `demo-feed-${Date.now()}`,
        title: title.trim() || null,
        content: cleanContent,
        image_urls: imageUrls,
        author_label: linkedStore ? linkedStore.name : 'Carta App',
        store_id: linkedStore?.id ?? null,
        store_name: linkedStore?.name ?? null,
        store_slug: linkedStore?.slug ?? null,
        store_whatsapp: linkedStore?.whatsapp ?? null,
        store_logo_url: linkedStore?.logo_url ?? null,
        cta_label: linkedStore ? 'Ver carta digital' : null,
        badge_text: badgeText.trim() || null,
        promo_price: promoPrice ? Number(promoPrice) : null,
        is_pinned: isPinned,
        is_active: true,
        sort_order: 0,
        created_at: new Date().toISOString(),
      };
      onPublished(demoPost);
      setTitle('');
      setContent('');
      setBadgeText('');
      setPromoPrice('');
      setIsPinned(false);
      setImageUrls([]);
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await fetch('/api/feed-posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || null,
          content: cleanContent,
          image_urls: imageUrls,
          store_id: linkedStore?.id ?? null,
          badge_text: badgeText.trim() || null,
          promo_price: promoPrice ? Number(promoPrice) : null,
          is_pinned: isPinned,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Error al publicar.');
      }

      onPublished(data.post as AdminFeedPost);
      setTitle('');
      setContent('');
      setBadgeText('');
      setPromoPrice('');
      setIsPinned(false);
      setImageUrls([]);
      setPublishedOk(true);
      setTimeout(() => setPublishedOk(false), 4000);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al publicar.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card w-full min-w-0 p-4 sm:p-5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">Nueva publicación · ¿Qué hacemos?</h3>
        <span className="text-xs text-muted">{imageUrls.length}/3 fotos</span>
      </div>

      {stores.length > 0 && (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Origen / Local destacado
            </label>
            <select
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              className="input h-10 text-xs font-medium"
            >
              <option value="__NONE__">✨ Publicación oficial de Carta App</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  🏪 {s.name} (/p/{s.slug})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Chapita (opcional)
              </label>
              <input
                type="text"
                maxLength={30}
                placeholder="Ej: 2x1 CAFÉ"
                value={badgeText}
                onChange={(e) => setBadgeText(e.target.value)}
                className="input h-10 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Precio ARS (opc.)
              </label>
              <input
                type="number"
                min={0}
                step="any"
                placeholder="Ej: 9500"
                value={promoPrice}
                onChange={(e) => setPromoPrice(e.target.value)}
                className="input h-10 text-xs tabular-nums"
              />
            </div>
          </div>
        </div>
      )}

      <input
        type="text"
        maxLength={120}
        placeholder="Título (opcional)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        className="input h-10 text-sm"
      />

      <textarea
        required
        maxLength={1500}
        rows={3}
        placeholder="Contá la novedad, lanzamiento o promoción destacada del local..."
        value={content}
        onChange={(e) => setContent(e.target.value)}
        className="w-full rounded-xl border border-black/10 bg-white p-3.5 text-sm text-ink outline-none transition placeholder:text-subtle focus:border-ink/40 focus:ring-4 focus:ring-black/5"
      />

      {imageUrls.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {imageUrls.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="relative aspect-square overflow-hidden rounded-2xl border border-black/10 bg-canvas"
            >
              <Image src={url} alt={`Foto ${idx + 1}`} fill sizes="160px" className="object-cover" />
              <button
                type="button"
                onClick={() => setImageUrls((prev) => prev.filter((_, i) => i !== idx))}
                className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-white transition hover:bg-black"
                aria-label="Quitar foto"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}
      {publishedOk && (
        <p className="text-xs font-semibold text-emerald-700">
          ¡Publicado en ¿Qué hacemos?!
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            onChange={handleFilesSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading || imageUrls.length >= 3}
            onClick={() => fileRef.current?.click()}
            className="btn-secondary h-9 px-3.5 text-xs font-semibold"
          >
            {uploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" />
            )}
            <span>{imageUrls.length >= 3 ? '3 fotos listas' : 'Subir fotos (máx. 3)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsPinned((v) => !v)}
            className={cn(
              'btn h-9 px-3 text-xs font-semibold',
              isPinned
                ? 'bg-amber-500/15 text-amber-800 ring-1 ring-amber-500/30'
                : 'bg-canvas text-muted hover:text-ink'
            )}
          >
            <Pin className="h-3.5 w-3.5" />
            <span>{isPinned ? 'Fijado arriba' : 'Fijar'}</span>
          </button>
        </div>

        <button
          type="submit"
          disabled={submitting || uploading}
          className="btn-primary h-9 px-4 text-xs"
        >
          {submitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <>
              <Send className="h-3.5 w-3.5" /> Publicar
            </>
          )}
        </button>
      </div>
    </form>
  );
}

export function FeedPostCard({
  post,
  isAdmin,
  onDelete,
}: {
  post: AdminFeedPost;
  isAdmin: boolean;
  onDelete?: (id: string) => void;
}) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const images = (post.image_urls ?? []).slice(0, 3);

  const formattedDate = new Intl.DateTimeFormat('es-AR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(post.created_at));

  const displayAuthor = post.store_name || post.author_label || 'Carta App';

  return (
    <article className="card overflow-hidden p-5 sm:p-6 transition-all duration-300">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {post.store_logo_url ? (
            <div className="relative h-6 w-6 shrink-0 overflow-hidden rounded-full border border-black/10 bg-canvas">
              <Image
                src={post.store_logo_url}
                alt={displayAuthor}
                fill
                sizes="24px"
                className="object-cover"
              />
            </div>
          ) : (
            <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
          )}
          <span className="truncate text-xs font-semibold text-ink">{displayAuthor}</span>
          <span className="shrink-0 text-xs text-subtle">· {formattedDate}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {post.is_pinned && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800">
              <Pin className="h-2.5 w-2.5" /> Destacado
            </span>
          )}
          {post.badge_text && (
            <span className="rounded-full bg-ink px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white">
              {post.badge_text}
            </span>
          )}
          {isAdmin && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(post.id)}
              className="icon-btn h-7 w-7 hover:text-red-600"
              title="Eliminar publicación"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {post.title && (
        <h2 className="mt-3 text-lg font-bold tracking-tight text-ink">{post.title}</h2>
      )}

      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink/85">
        {post.content}
      </p>

      {post.promo_price !== null && post.promo_price !== undefined && (
        <div className="mt-3">
          <span className="inline-flex items-center rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-extrabold tabular-nums text-emerald-800">
            Promo {formatPrice(post.promo_price)}
          </span>
        </div>
      )}

      {/* Galería adaptativa para 1, 2 o 3 fotos */}
      {images.length > 0 && (
        <div
          className={cn(
            'mt-4 grid gap-2 overflow-hidden rounded-2xl',
            images.length === 1 && 'grid-cols-1',
            images.length === 2 && 'grid-cols-2',
            images.length === 3 && 'grid-cols-2'
          )}
        >
          {images.map((url, idx) => (
            <button
              key={`${post.id}-img-${idx}`}
              type="button"
              onClick={() => setLightboxIdx(idx)}
              className={cn(
                'group relative overflow-hidden bg-canvas focus:outline-none',
                images.length === 1 && 'aspect-[16/10]',
                images.length === 2 && 'aspect-square',
                images.length === 3 &&
                  (idx === 0 ? 'row-span-2 aspect-[4/5] h-full' : 'aspect-[4/3]')
              )}
            >
              <Image
                src={url}
                alt={post.title || `Imagen ${idx + 1}`}
                fill
                sizes="(max-width: 768px) 100vw, 600px"
                className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
            </button>
          ))}
        </div>
      )}

      {/* Botonera directa al local cuando la publicación pertenece a un negocio en rotación */}
      {(post.store_slug || post.store_whatsapp) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-3.5">
          {post.store_slug && (
            <Link
              href={`/p/${post.store_slug}?view=catalogo`}
              className="btn-primary h-9 px-3.5 text-xs"
            >
              <StoreIcon className="h-3.5 w-3.5" />
              <span>{post.cta_label || `Ver carta de ${displayAuthor}`}</span>
              <ExternalLink className="h-3 w-3 opacity-80" />
            </Link>
          )}

          {post.store_whatsapp && (
            <a
              href={`https://wa.me/${post.store_whatsapp}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary h-9 px-3.5 text-xs font-semibold text-whatsapp-dark"
            >
              <WhatsAppIcon className="h-3.5 w-3.5 text-whatsapp" />
              <span>WhatsApp</span>
            </a>
          )}
        </div>
      )}

      {/* Visor a pantalla completa */}
      {lightboxIdx !== null && images[lightboxIdx] && (
        <div
          onClick={() => setLightboxIdx(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-md animate-fade-in"
        >
          <button
            type="button"
            onClick={() => setLightboxIdx(null)}
            className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
            aria-label="Cerrar imagen"
          >
            <X className="h-5 w-5" />
          </button>

          {images.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx((lightboxIdx - 1 + images.length) % images.length);
              }}
              className="absolute left-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label="Anterior"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          <div
            onClick={(e) => e.stopPropagation()}
            className="relative aspect-[4/3] w-full max-w-3xl overflow-hidden rounded-2xl"
          >
            <Image
              src={images[lightboxIdx]}
              alt="Vista ampliada"
              fill
              sizes="90vw"
              className="object-contain"
            />
          </div>

          {images.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIdx((lightboxIdx + 1) % images.length);
              }}
              className="absolute right-4 grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"
              aria-label="Siguiente"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
      )}
    </article>
  );
}

export function WhatWeDoFeed({
  initialPosts,
  isAdmin,
  userId,
  stores = [],
}: {
  initialPosts: AdminFeedPost[];
  isAdmin: boolean;
  userId?: string | null;
  stores?: ComposerStoreOption[];
}) {
  const [posts, setPosts] = useState<AdminFeedPost[]>(initialPosts);

  async function handleDelete(id: string) {
    if (!isAdmin) return;
    if (id.startsWith('demo-')) {
      setPosts((prev) => prev.filter((p) => p.id !== id));
      return;
    }
    const res = await fetch(`/api/feed-posts?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setPosts((prev) => prev.filter((p) => p.id !== id));
    }
  }

  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 border-b border-black/[0.05] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-15 max-w-3xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <PublicDrawer variant="light" />
            <Logo />
          </div>
          <Link href="/login" className="btn-ghost text-xs font-semibold">
            {isAdmin ? 'Panel Admin' : 'Ingresar'}
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-5 px-4 py-8 sm:px-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            ¿Qué hacemos?
          </h1>
          <p className="mt-1 text-sm text-muted">Novedades y locales destacados.</p>
        </div>

        {isAdmin && userId && (
          <AdminFeedComposer
            userId={userId}
            stores={stores}
            onPublished={(created) => setPosts((prev) => [created, ...prev])}
          />
        )}

        {posts.length === 0 ? (
          <div className="card p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-ink">
              Aún no hay publicaciones en ¿Qué hacemos?.
            </p>
            {isAdmin && (
              <p className="text-xs text-muted">
                Creá una publicación arriba o copiá tus promociones de Explorar desde{' '}
                <Link href="/admin" className="font-semibold text-ink underline">
                  Panel Admin → Gestionar → Explorar
                </Link>
                .
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((post) => (
              <FeedPostCard
                key={post.id}
                post={post}
                isAdmin={isAdmin}
                onDelete={handleDelete}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
