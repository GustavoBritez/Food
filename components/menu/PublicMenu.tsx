'use client';

import dynamic from 'next/dynamic';
import { useCallback, useMemo, useRef, useState, type CSSProperties } from 'react';
import { HandPlatter, Minus, Plus, Trash2 } from 'lucide-react';
import { Sheet } from '@/components/ui/Sheet';
import { MenuVisitTracker } from '@/components/analytics/MenuVisitTracker';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import { MainMenuFloatingButton } from './MainMenuFloatingButton';
import { useCart } from './useCart';

// Code-splitting por estrategia de carta: cada comensal descarga únicamente el motor visual del local visitado
const FeedView = dynamic(() => import('./FeedView').then((m) => m.FeedView));
const ListView = dynamic(() => import('./ListView').then((m) => m.ListView));
const EditorialView = dynamic(() => import('./EditorialView').then((m) => m.EditorialView));
const DishFiltersSheet = dynamic(
  () => import('./DishFiltersSheet').then((m) => m.DishFiltersSheet),
  { ssr: false }
);
import {
  applyDishFiltersToSections,
  countActiveDishFilters,
  INITIAL_DISH_FILTERS,
  type DishFilterState,
} from '@/lib/menu/filterDishes';
import type { Category, Product, PublicStore } from '@/lib/types';
import { buildOrderMessage, orderCount, orderTotal, whatsappUrl, type OrderLine } from '@/lib/order';
import { cn, DEFAULT_ACCENT, formatPrice, HEX_REGEX, readableTextColor } from '@/lib/utils';

export type MenuSection = { category: Category; products: Product[] };

export interface MenuLayoutStrategyProps {
  store: PublicStore;
  sections: MenuSection[];
  actions: MenuActions;
  preview: boolean;
}

const LAYOUT_STRATEGIES = {
  feed: FeedView,
  list: ListView,
  grid: ListView,
  editorial: EditorialView,
} as const;

/** Acciones de pedido compartidas por las vistas */
export type MenuActions = {
  qtyOf: (id: string, variantLabel?: string) => number;
  orderAtTable: (p: Product, variant?: { label: string; price: number }) => void;
  orderOneByWhatsApp: (p: Product, variant?: { label: string; price: number }) => void;
  openCart: () => void;
  count: number;
  total: number;
};

type Props = {
  store: PublicStore;
  categories: Category[];
  products: Product[];
  /** Vista previa del panel: carrito en memoria y contenido en marco de celular */
  preview?: boolean;
};

function openExternal(url: string) {
  if (typeof window === 'undefined') return;
  const isMobileOrPwa =
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    (typeof window.matchMedia === 'function' && window.matchMedia('(display-mode: standalone)').matches);

  if (isMobileOrPwa) {
    window.location.href = url;
  } else {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

export function PublicMenu({ store, categories, products, preview = false }: Props) {
  const { items, add, clear } = useCart(preview ? null : `cartaapp:cart:${store.slug}`);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const [waiterOpen, setWaiterOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [dishFilters, setDishFilters] = useState<DishFilterState>(INITIAL_DISH_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const activeFiltersCount = useMemo(
    () => countActiveDishFilters(dishFilters),
    [dishFilters]
  );

  const accent = HEX_REGEX.test(store.accent_color ?? '') ? store.accent_color : DEFAULT_ACCENT;

  const isDark =
    store.theme === 'light'
      ? false
      : store.theme === 'dark'
      ? true
      : store.layout === 'feed';

  const customBg = store.bg_color && HEX_REGEX.test(store.bg_color) ? store.bg_color : null;
  const defaultBg = isDark ? '#0a0a0a' : '#ffffff';
  const bgColor = customBg || defaultBg;
  const textColor = isDark ? '#ffffff' : '#111827';

  const sections = useMemo<MenuSection[]>(
    () => applyDishFiltersToSections(categories, products, dishFilters),
    [categories, products, dishFilters]
  );

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const lines = useMemo<OrderLine[]>(
    () =>
      Object.entries(items).flatMap(([id, qty]) => {
        if (id.includes('__var__')) {
          const [baseId, varLabel] = id.split('__var__');
          const p = byId.get(baseId);
          if (!p || !p.available) return [];
          const v = (p.price_variants ?? []).find((v) => v.label === varLabel);
          const price = v ? Number(v.price) : Number(p.price);
          return [{ id, name: `${p.name} (${varLabel})`, price, qty }];
        }
        const p = byId.get(id);
        return p && p.available ? [{ id, name: p.name, price: Number(p.price), qty }] : [];
      }),
    [items, byId]
  );
  const total = orderTotal(lines);
  const count = orderCount(lines);

  // FLUJO 1 · en el local: se acumula y se muestra al mozo (con soporte de variantes)
  const orderAtTable = useCallback(
    (p: Product, variant?: { label: string; price: number }) => {
      const key = variant ? `${p.id}__var__${variant.label}` : p.id;
      add(key);
      setWaiterOpen(true);
    },
    [add]
  );

  // FLUJO 2 · fuera del local: un producto directo a WhatsApp (con soporte de variantes)
  const orderOneByWhatsApp = useCallback(
    (p: Product, variant?: { label: string; price: number }) => {
      const name = variant ? `${p.name} (${variant.label})` : p.name;
      const price = variant ? Number(variant.price) : Number(p.price);
      const msg = buildOrderMessage(store.name, [{ id: p.id, name, price, qty: 1 }]);
      openExternal(whatsappUrl(store.whatsapp, msg));
    },
    [store.name, store.whatsapp]
  );

  function sendCartByWhatsApp() {
    if (!lines.length) return;
    openExternal(whatsappUrl(store.whatsapp, buildOrderMessage(store.name, lines)));
  }

  const qtyOf = useCallback(
    (id: string, variantLabel?: string) => {
      if (variantLabel) return items[`${id}__var__${variantLabel}`] ?? 0;
      return items[id] ?? 0;
    },
    [items]
  );

  const openCart = useCallback(() => setCartOpen(true), []);

  const actions = useMemo<MenuActions>(
    () => ({
      qtyOf,
      orderAtTable,
      orderOneByWhatsApp,
      openCart,
      count,
      total,
    }),
    [qtyOf, orderAtTable, orderOneByWhatsApp, openCart, count, total]
  );

  const cssVars = {
    '--accent': accent,
    '--accent-fg': readableTextColor(accent),
    '--menu-bg': bgColor,
    '--menu-text': textColor,
  } as CSSProperties;
  // En preview (marco admin) el sheet queda contenido dentro del marco; en la web real se abre como modal/sheet
  const sheetProps = preview
    ? { contained: true, forceMobile: true }
    : { contained: false, forceMobile: false };

  return (
    <div
      className={cn(
        'flex h-full min-h-dvh w-full justify-center overflow-hidden transition-colors duration-200',
        isDark ? 'text-white' : 'text-neutral-900'
      )}
      style={{
        ...cssVars,
        backgroundColor: bgColor,
      }}
    >
      <div
        className={cn(
          'relative h-full min-h-dvh w-full overflow-hidden',
          preview ? 'max-w-[480px]' : ''
        )}
      >
        <MenuVisitTracker storeId={store.id} preview={preview} />

        {sections.length === 0 && activeFiltersCount > 0 ? (
          <div className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm font-medium opacity-75">Sin platos con los filtros elegidos.</p>
            <button
              type="button"
              onClick={() => setDishFilters(INITIAL_DISH_FILTERS)}
              className="btn-primary h-9 px-4 text-xs"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          (() => {
            const ActiveView = LAYOUT_STRATEGIES[store.layout] ?? FeedView;
            return <ActiveView store={store} sections={sections} actions={actions} preview={preview} />;
          })()
        )}

        {/* Barra inferior flotante: Filtros de platos + Explorar (/menu-principal) */}
        <MainMenuFloatingButton
          storeSlug={store.slug}
          hasCartItems={count > 0}
          preview={preview}
          activeFiltersCount={activeFiltersCount}
          onOpenFilters={() => setFiltersOpen(true)}
        />

        {!preview && (filtersOpen || activeFiltersCount > 0) && (
          <DishFiltersSheet
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            products={products}
            filters={dishFilters}
            onChange={setDishFilters}
          />
        )}

        {/* Modal / Sheet del Carrito */}
        <Sheet open={cartOpen} onClose={() => setCartOpen(false)} title="Tu pedido" {...sheetProps}>
          {lines.length === 0 ? (
            <p className="py-10 text-center text-muted">Todavía no agregaste nada.</p>
          ) : (
            <>
              <ul className="divide-y divide-black/[0.06]">
                {lines.map((l) => (
                  <li key={l.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-medium">{l.name}</p>
                      <p className="text-[13px] tabular-nums text-muted">{formatPrice(l.price * l.qty)}</p>
                    </div>
                    <div className="flex items-center gap-1 rounded-full bg-canvas p-1">
                      <button
                        type="button"
                        onClick={() => add(l.id, -1)}
                        className="icon-btn h-7 w-7 bg-white text-ink shadow-sm"
                        aria-label={`Quitar ${l.name}`}
                      >
                        {l.qty === 1 ? <Trash2 className="h-3.5 w-3.5" /> : <Minus className="h-3.5 w-3.5" />}
                      </button>
                      <span className="w-6 text-center text-sm font-semibold tabular-nums">{l.qty}</span>
                      <button
                        type="button"
                        onClick={() => add(l.id, 1)}
                        className="icon-btn h-7 w-7 bg-white text-ink shadow-sm"
                        aria-label={`Agregar ${l.name}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex items-baseline justify-between border-t border-black/[0.06] pt-4">
                <span className="text-[15px] text-muted">Total</span>
                <span className="text-2xl font-semibold tabular-nums tracking-tight">{formatPrice(total)}</span>
              </div>
              <div className="mt-5 grid gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setCartOpen(false);
                    setWaiterOpen(true);
                  }}
                  className={cn(
                    'btn h-12 font-semibold shadow-md transition',
                    store.button_style === 'accent'
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] hover:brightness-105'
                      : store.button_style === 'whatsapp'
                      ? 'bg-whatsapp text-white hover:brightness-95'
                      : 'bg-ink text-white hover:bg-black'
                  )}
                >
                  <HandPlatter className="h-4 w-4" /> Mostrar al mozo
                </button>
                <button type="button" onClick={sendCartByWhatsApp} className="btn-whatsapp h-12 shadow-md">
                  <WhatsAppIcon /> Enviar pedido completo por WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clear();
                    setCartOpen(false);
                  }}
                  className="btn-ghost mx-auto"
                >
                  Vaciar pedido
                </button>
              </div>
            </>
          )}
        </Sheet>

        {/* Modal / Sheet Mostrar al mozo */}
        <Sheet open={waiterOpen} onClose={() => setWaiterOpen(false)} {...sheetProps}>
          <div className="pt-2 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-canvas">
              <HandPlatter className="h-6 w-6" />
            </span>
            <h2 className="mt-3 text-[22px] font-semibold tracking-tight">Mostrale esto al mozo</h2>
            <p className="mt-1 text-[14px] text-muted">{store.name}</p>
          </div>

          <ul className="mt-5 space-y-2 rounded-3xl bg-canvas p-5">
            {lines.map((l) => (
              <li key={l.id} className="flex items-baseline justify-between gap-4">
                <span className="text-[20px] sm:text-[22px] font-semibold leading-tight tracking-tight">
                  {l.qty}x {l.name}
                </span>
                <span className="shrink-0 text-[15px] tabular-nums text-muted">{formatPrice(l.price * l.qty)}</span>
              </li>
            ))}
            <li className="flex items-baseline justify-between border-t border-black/10 pt-3">
              <span className="text-[15px] text-muted">Total</span>
              <span className="text-[22px] font-semibold tabular-nums">{formatPrice(total)}</span>
            </li>
          </ul>

          <div className="mt-5 grid gap-2.5">
            <button
              type="button"
              onClick={() => setWaiterOpen(false)}
              className={cn(
                'btn h-12 font-semibold shadow-md transition',
                store.button_style === 'accent'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)] hover:brightness-105'
                  : store.button_style === 'whatsapp'
                  ? 'bg-whatsapp text-white hover:brightness-95'
                  : 'bg-ink text-white hover:bg-black'
              )}
            >
              Seguir mirando el menú
            </button>
            <button
              type="button"
              onClick={() => {
                setWaiterOpen(false);
                setCartOpen(true);
              }}
              className="btn-secondary h-12"
            >
              Editar pedido
            </button>
          </div>
          <p className="mt-4 text-center text-[12px] text-subtle">El pago lo hacés directamente en el local.</p>
        </Sheet>
      </div>
    </div>
  );
}
