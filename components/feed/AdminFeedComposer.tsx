'use client';

import Image from 'next/image';
import { useRef, useState } from 'react';
import { ImagePlus, Loader2, Pin, Send, X } from 'lucide-react';
import { cleanupUnusedMediaClient, uploadImage } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type { AdminFeedPost } from '@/lib/types';
import { cn } from '@/lib/utils';

export type ComposerStoreOption = {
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
 * Publicador de "¿Qué hacemos?" exclusivo para Super-Administradores.
 * Aislado en chunk dinámico para que los visitantes públicos de /que-hacemos
 * no descarguen el SDK cliente de Supabase (~70 kB).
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
                onClick={() => {
                  const removed = imageUrls[idx];
                  if (!isDemo && removed) {
                    cleanupUnusedMediaClient([removed]);
                  }
                  setImageUrls((prev) => prev.filter((_, i) => i !== idx));
                }}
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
