'use client';

import { RotateCcw } from 'lucide-react';
import { Sheet } from '@/components/ui/Sheet';
import {
  DISH_BADGE_META,
  INITIAL_DISH_FILTERS,
  type DishFilterState,
  type PriceSortOption,
} from '@/lib/menu/filterDishes';
import type { Product, ProductBadge } from '@/lib/types';
import { cn, formatPrice } from '@/lib/utils';

type Props = {
  open: boolean;
  onClose: () => void;
  products: Product[];
  filters: DishFilterState;
  onChange: (next: DishFilterState) => void;
};

const PRICE_SORTS: Array<{ id: PriceSortOption; label: string }> = [
  { id: 'default', label: 'Orden original' },
  { id: 'price_asc', label: 'Menor precio' },
  { id: 'price_desc', label: 'Mayor precio' },
];

export function DishFiltersSheet({
  open,
  onClose,
  products,
  filters,
  onChange,
}: Props) {
  const availableProducts = products.filter((p) => p.available);
  const prices = availableProducts.map((p) => Number(p.price)).filter((n) => n > 0);
  const maxCatalogPrice = prices.length > 0 ? Math.max(...prices) : 0;

  function toggleBadge(badge: ProductBadge) {
    const exists = filters.badges.includes(badge);
    const nextBadges = exists
      ? filters.badges.filter((b) => b !== badge)
      : [...filters.badges, badge];
    onChange({ ...filters, badges: nextBadges });
  }

  // Sugerencias rápidas de tope de precio basadas en el menú real
  const priceCaps =
    maxCatalogPrice > 4000
      ? Array.from(
          new Set([
            Math.round(maxCatalogPrice * 0.4 / 500) * 500,
            Math.round(maxCatalogPrice * 0.7 / 500) * 500,
          ])
        ).filter((v) => v > 0 && v < maxCatalogPrice)
      : [];

  return (
    <Sheet open={open} onClose={onClose} title="Filtrar platos">
      <div className="space-y-5 pt-1">
        {/* Preferencias y etiquetas dietarias */}
        <div>
          <p className="mb-2 text-xs font-semibold text-muted">Preferencias</p>
          <div className="flex flex-wrap gap-2">
            {DISH_BADGE_META.map((b) => {
              const active = filters.badges.includes(b.id);
              const count = availableProducts.filter((p) =>
                (p.badges ?? []).includes(b.id)
              ).length;
              return (
                <button
                  key={b.id}
                  type="button"
                  disabled={count === 0 && !active}
                  onClick={() => toggleBadge(b.id)}
                  className={cn(
                    'btn h-9 px-3.5 text-xs font-semibold',
                    active
                      ? 'bg-ink text-white shadow-sm'
                      : 'bg-canvas text-ink hover:bg-black/[0.07]'
                  )}
                >
                  <span>{b.emoji}</span>
                  <span>{b.label}</span>
                  <span className="text-[11px] opacity-65">({count})</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Orden por precio */}
        <div>
          <p className="mb-2 text-xs font-semibold text-muted">Orden</p>
          <div className="flex flex-wrap gap-2">
            {PRICE_SORTS.map((opt) => {
              const active = filters.priceSort === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...filters, priceSort: opt.id })}
                  className={cn(
                    'btn h-9 px-3.5 text-xs font-semibold',
                    active
                      ? 'bg-ink text-white shadow-sm'
                      : 'bg-canvas text-ink hover:bg-black/[0.07]'
                  )}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tope de precio opcional */}
        {priceCaps.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold text-muted">Precio máximo</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onChange({ ...filters, maxPrice: null })}
                className={cn(
                  'btn h-9 px-3.5 text-xs font-semibold',
                  filters.maxPrice === null
                    ? 'bg-ink text-white'
                    : 'bg-canvas text-ink hover:bg-black/[0.07]'
                )}
              >
                Todos
              </button>
              {priceCaps.map((cap) => {
                const active = filters.maxPrice === cap;
                return (
                  <button
                    key={cap}
                    type="button"
                    onClick={() =>
                      onChange({ ...filters, maxPrice: active ? null : cap })
                    }
                    className={cn(
                      'btn h-9 px-3.5 text-xs font-semibold',
                      active
                        ? 'bg-ink text-white'
                        : 'bg-canvas text-ink hover:bg-black/[0.07]'
                    )}
                  >
                    Hasta {formatPrice(cap)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-2 border-t border-black/[0.06]">
          <button
            type="button"
            onClick={() => onChange(INITIAL_DISH_FILTERS)}
            className="btn-secondary h-10 px-4 text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Limpiar
          </button>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary h-10 flex-1 text-xs"
          >
            Aplicar
          </button>
        </div>
      </div>
    </Sheet>
  );
}
