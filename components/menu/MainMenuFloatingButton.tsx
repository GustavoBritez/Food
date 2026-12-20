'use client';

import Link from 'next/link';
import { Flame, SlidersHorizontal } from 'lucide-react';
import { cn } from '@/lib/utils';

type Props = {
  storeSlug: string;
  hasCartItems: boolean;
  preview?: boolean;
  activeFiltersCount?: number;
  onOpenFilters?: () => void;
};

/**
 * Barra inferior flotante minimalista en cada carta pública (/p/[slug]):
 * - Botón de Filtros de platos del local (Web y PWA)
 * - Acceso rápido a Explorar (/menu-principal)
 */
export function MainMenuFloatingButton({
  storeSlug,
  hasCartItems,
  preview = false,
  activeFiltersCount = 0,
  onOpenFilters,
}: Props) {
  if (preview) return null;

  return (
    <div
      className={cn(
        'pointer-events-none fixed inset-x-0 z-30 flex justify-center px-4 transition-all duration-300',
        hasCartItems
          ? 'bottom-[74px]'
          : 'bottom-4 pb-[env(safe-area-inset-bottom,0px)]'
      )}
    >
      <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-neutral-950/90 p-1 text-white shadow-2xl shadow-black/50 backdrop-blur-xl ring-1 ring-white/10">
        {onOpenFilters && (
          <button
            type="button"
            onClick={onOpenFilters}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-[opacity,background-color,transform] duration-300 active:scale-95 active:opacity-75',
              activeFiltersCount > 0
                ? 'bg-emerald-500 text-neutral-950'
                : 'text-white/90 hover:bg-white/10'
            )}
            title="Filtrar platos de esta carta"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Filtros{activeFiltersCount > 0 ? ` (${activeFiltersCount})` : ''}</span>
          </button>
        )}

        <Link
          href={`/menu-principal?from=${encodeURIComponent(storeSlug)}`}
          className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white transition-[opacity,background-color,transform] duration-300 hover:bg-white/10 active:scale-95 active:opacity-75"
          title="Explorar locales y promos"
        >
          <span className="grid h-4.5 w-4.5 place-items-center rounded-full bg-gradient-to-tr from-amber-500 via-rose-500 to-fuchsia-600 text-white">
            <Flame className="h-2.5 w-2.5 fill-current" />
          </span>
          <span>Explorar</span>
        </Link>
      </div>
    </div>
  );
}
