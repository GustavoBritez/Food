'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import Link from 'next/link';
import { memo, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Pin,
  Store as StoreIcon,
  Trash2,
  X,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import type { ComposerStoreOption } from '@/components/feed/AdminFeedComposer';
import { PublicDrawer } from '@/components/navigation/PublicDrawer';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import type { AdminFeedPost } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';

const AdminFeedComposer = dynamic(
  () => import('@/components/feed/AdminFeedComposer').then((m) => m.AdminFeedComposer),
  { ssr: false }
);

export const FeedPostCard = memo(function FeedPostCard({
  post,
  isAdmin,
  onDelete,
  priority = false,
}: {
  post: AdminFeedPost;
  isAdmin: boolean;
  onDelete?: (id: string) => void;
  priority?: boolean;
}) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const images = (post.image_urls ?? []).slice(0, 3);

  const formattedDate = new Intl.DateTimeFormat('es-AR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'America/Argentina/Buenos_Aires',
  }).format(new Date(post.created_at));

  useEffect(() => {
    if (lightboxIdx === null || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxIdx(null);
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        setLightboxIdx((prev) =>
          prev === null ? null : (prev - 1 + images.length) % images.length
        );
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        setLightboxIdx((prev) =>
          prev === null ? null : (prev + 1) % images.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxIdx, images.length]);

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
                priority={priority && idx === 0}
                sizes="(max-width: 768px) 100vw, 600px"
                className="object-cover transition-transform duration-500 group-hover:scale-[1.03]"
              />
            </button>
          ))}
        </div>
      )}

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
});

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
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDelete(id: string) {
    if (!isAdmin) return;
    if (!confirm('¿Eliminar esta publicación de ¿Qué hacemos??')) return;
    setDeleteError(null);
    if (id.startsWith('demo-')) {
      setPosts((prev) => prev.filter((p) => p.id !== id));
      return;
    }
    try {
      const res = await fetch(`/api/feed-posts?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'No se pudo eliminar la publicación.');
      }
      setPosts((prev) => prev.filter((p) => p.id !== id));
    } catch (err: unknown) {
      setDeleteError(
        err instanceof Error ? err.message : 'Error al eliminar la publicación.'
      );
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
          <Link
            href={isAdmin ? '/admin' : '/menu-principal'}
            className="btn-ghost text-xs font-semibold"
          >
            {isAdmin ? 'Panel Admin' : 'Explorar'}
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

        {deleteError && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-800">
            {deleteError}
          </div>
        )}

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
            {posts.map((post, idx) => (
              <div key={post.id} className={idx > 1 ? 'content-auto' : undefined}>
                <FeedPostCard
                  post={post}
                  isAdmin={isAdmin}
                  priority={idx === 0}
                  onDelete={handleDelete}
                />
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
