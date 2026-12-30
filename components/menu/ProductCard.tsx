'use client';

import Image from 'next/image';
import { memo, useState } from 'react';
import { HandPlatter } from 'lucide-react';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import type { ButtonStyle, Product } from '@/lib/types';
import { cn, formatPrice, getEffectiveProductPrice } from '@/lib/utils';

type Props = {
  product: Product;
  qty: number;
  onOrderAtTable: (p: Product, variant?: { label: string; price: number }) => void;
  onOrderWhatsApp: (p: Product, variant?: { label: string; price: number }) => void;
  buttonStyle?: ButtonStyle;
  isDark?: boolean;
};

const BADGE_LABELS: Record<string, string> = {
  vegano: '🌱 Vegano',
  vegetariano: '🥬 Vegetariano',
  sin_tacc: '🌾 Sin TACC',
  picante: '🌶️ Picante',
  destacado: '⭐ Destacado',
};

export const ProductCard = memo(function ProductCard({
  product,
  qty,
  onOrderAtTable,
  onOrderWhatsApp,
  buttonStyle = 'accent',
  isDark = false,
}: Props) {
  const variants = product.price_variants ?? [];
  const hasVariants = variants.length > 0;
  const [selectedVariantIdx, setSelectedVariantIdx] = useState(0);

  const activeVariant = hasVariants
    ? variants[Math.min(selectedVariantIdx, variants.length - 1)]
    : undefined;

  return (
    <article className="flex h-full flex-col justify-between">
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="min-w-0 flex-1">
          {product.badge_label && (
            <span className="mb-1 inline-block rounded-md bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[var(--accent)]">
              {product.badge_label}
            </span>
          )}
          <h3
            className={cn(
              'text-[16px] font-semibold leading-snug tracking-tight break-words',
              isDark ? 'text-white' : 'text-ink'
            )}
          >
            {product.name}
          </h3>
          {product.badges && product.badges.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {product.badges.map((b) => (
                <span
                  key={b}
                  className={cn(
                    'inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium',
                    isDark ? 'bg-white/10 text-white/80' : 'bg-black/5 text-neutral-700'
                  )}
                >
                  {BADGE_LABELS[b] || b}
                </span>
              ))}
            </div>
          )}
          {product.description && (
            <p
              className={cn(
                'mt-1 line-clamp-2 text-[13px] leading-relaxed break-words',
                isDark ? 'text-white/70' : 'text-muted'
              )}
            >
              {product.description}
            </p>
          )}
          {hasVariants ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {variants.map((v, idx) => {
                const isSelected = idx === Math.min(selectedVariantIdx, variants.length - 1);
                return (
                  <button
                    key={v.label}
                    type="button"
                    onClick={() => setSelectedVariantIdx(idx)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11.5px] font-bold tabular-nums transition active:scale-95',
                      isSelected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] shadow-2xs'
                        : isDark
                        ? 'border-white/15 bg-white/5 text-white hover:border-[var(--accent)]'
                        : 'border-black/10 bg-canvas text-ink hover:border-[var(--accent)]'
                    )}
                  >
                    <span className={cn('font-medium', !isSelected && 'opacity-75')}>
                      {v.label}:
                    </span>
                    <span>{formatPrice(v.price)}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p
              className={cn(
                'mt-2 text-[15px] font-bold tabular-nums',
                isDark ? 'text-white' : 'text-ink'
              )}
            >
              {formatPrice(getEffectiveProductPrice(product))}
            </p>
          )}
        </div>

        {product.photo_url && (
          <div
            className={cn(
              'relative h-20 w-20 sm:h-24 sm:w-24 shrink-0 overflow-hidden rounded-2xl shadow-xs',
              isDark ? 'bg-neutral-800 border border-white/10' : 'bg-canvas border border-black/5'
            )}
          >
            <Image
              src={product.photo_url}
              alt={product.name}
              fill
              sizes="(max-width: 768px) 80px, 96px"
              className="object-cover"
            />
          </div>
        )}
      </div>

      <div
        className={cn(
          'mt-3.5 flex items-center gap-1.5 pt-2 border-t',
          isDark ? 'border-white/10' : 'border-black/[0.04]'
        )}
      >
        <button
          type="button"
          onClick={() => onOrderAtTable(product, activeVariant)}
          className={cn(
            'flex h-8.5 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-[12px] font-semibold transition shadow-sm',
            buttonStyle === 'accent'
              ? 'bg-[var(--accent)] text-[var(--accent-fg)] hover:brightness-105'
              : buttonStyle === 'whatsapp'
              ? 'bg-whatsapp text-white hover:brightness-95'
              : isDark
              ? 'bg-white text-black hover:bg-white/90'
              : 'bg-ink text-white hover:bg-black'
          )}
          title="Pedir en mesa"
        >
          <HandPlatter className="h-3.5 w-3.5 shrink-0" />
          <span>{activeVariant ? `+ ${activeVariant.label}` : '+ En mesa'}</span>
          {qty > 0 && (
            <span
              key={qty}
              className="ml-1 grid h-4 min-w-4 place-items-center rounded-full bg-white/30 px-1 text-[10px] font-bold ring-1 ring-black/10 animate-pop"
            >
              {qty}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => onOrderWhatsApp(product, activeVariant)}
          className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-white shadow-sm transition hover:scale-105 active:scale-95"
          title="Pedir por WhatsApp"
          aria-label="Pedir por WhatsApp"
        >
          <WhatsAppIcon className="h-4 w-4 shrink-0" />
        </button>
      </div>
    </article>
  );
});
