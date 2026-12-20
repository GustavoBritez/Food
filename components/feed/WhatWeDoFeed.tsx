'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { PublicDrawer } from '@/components/navigation/PublicDrawer';
import { uploadImage } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type { AdminFeedPost } from '@/lib/types';
import { cn } from '@/lib/utils';

type ComposerProps = {
  userId: string;
  isDemo?: boolean;
  onPublished: (post: AdminFeedPost) => void;
};

/**
 * Publicador de "¿Qué hacemos?" exclusivo para Super-Administradores (admite hasta 3 fotos).
 */
export function AdminFeedComposer({ userId, isDemo = false, onPublished }: ComposerProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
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

    if (isDemo) {
      const demoPost: AdminFeedPost = {
        id: `demo-feed-${Date.now()}`,
        title: title.trim() || null,
        content: cleanContent,
        image_urls: imageUrls,
        author_label: 'Carta App',
        created_at: new Date().toISOString(),
      };
      onPublished(demoPost);
      setTitle('');
      setContent('');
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
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Error al publicar.');
      }

      onPublished(data.post as AdminFeedPost);
      setTitle('');
      setContent('');
      setImageUrls([]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al publicar.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="card p-5 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-ink">Nueva publicación · ¿Qué hacemos?</h3>
        <span className="text-xs text-muted">{imageUrls.length}/3 fotos</span>
      </div>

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
        placeholder="Contá qué estamos haciendo..."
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

      <div className="flex items-center justify-between gap-2 pt-1">
        <div>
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

  return (
    <article className="card overflow-hidden p-5 sm:p-6 transition-all duration-300">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
          <span className="text-xs font-semibold text-ink">{post.author_label || 'Carta App'}</span>
          <span className="text-xs text-subtle">· {formattedDate}</span>
        </div>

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

      {post.title && (
        <h2 className="mt-3 text-lg font-bold tracking-tight text-ink">{post.title}</h2>
      )}

      <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink/85">
        {post.content}
      </p>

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
                images.length === 3 && (idx === 0 ? 'row-span-2 aspect-[4/5] h-full' : 'aspect-[4/3]')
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
}: {
  initialPosts: AdminFeedPost[];
  isAdmin: boolean;
  userId?: string | null;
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
          <p className="mt-1 text-sm text-muted">Novedades y lanzamientos del equipo.</p>
        </div>

        {isAdmin && userId && (
          <AdminFeedComposer
            userId={userId}
            onPublished={(created) => setPosts((prev) => [created, ...prev])}
          />
        )}

        {posts.length === 0 ? (
          <div className="card p-10 text-center text-sm text-muted">
            Aún no hay publicaciones.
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
