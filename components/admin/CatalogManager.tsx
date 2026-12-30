'use client';

import Image from 'next/image';
import {
  ExternalLink,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  QrCode,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import type { Category, Product, Store } from '@/lib/types';
import { formatPrice, getEffectiveProductPrice } from '@/lib/utils';

type Props = {
  mainStore: Store;
  activeStore: Store;
  isBranch: boolean;
  categories: Category[];
  products: Product[];
  onOpenQr: () => void;
  onNewCategory: () => void;
  onEditCategory: (cat: Category) => void;
  onDeleteCategory: (catId: string) => void;
  onNewProduct: (defaultCategoryId: string | null) => void;
  onEditProduct: (prod: Product) => void;
  onDeleteProduct: (prodId: string) => void;
  onToggleAvailable: (prod: Product) => void;
  onToggleBranchVisibility: (prod: Product, branchId: string) => void;
};

/**
 * Componente desacoplado de gestión de Categorías y Productos.
 * Bajo el modelo Freemium, la edición del catálogo está siempre desbloqueada.
 */
export function CatalogManager({
  mainStore,
  activeStore,
  isBranch,
  categories,
  products,
  onOpenQr,
  onNewCategory,
  onEditCategory,
  onDeleteCategory,
  onNewProduct,
  onEditProduct,
  onDeleteProduct,
  onToggleAvailable,
  onToggleBranchVisibility,
}: Props) {
  return (
    <div className="space-y-5">
      {isBranch && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3 text-ink">
          <div>
            <p className="text-sm font-semibold">{activeStore.name}</p>
            <p className="text-xs text-muted">
              Comparte platos con {mainStore.name}. Activá u ocultá por punto.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`/p/${activeStore.slug}`}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary h-8 px-3 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Carta
            </a>
            <button
              type="button"
              onClick={onOpenQr}
              className="btn-secondary h-8 px-3 text-xs"
            >
              <QrCode className="h-3.5 w-3.5" /> QR
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-ink">
            {isBranch ? activeStore.name : 'Menú'}
          </h2>
          <p className="text-xs text-muted">
            {categories.length} categorías · {products.length} platos
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onNewCategory}
            className="btn-secondary h-9 px-3.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> Categoría
          </button>
          <button
            type="button"
            disabled={categories.length === 0}
            onClick={() => onNewProduct(null)}
            className="btn-primary h-9 px-3.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" /> Plato
          </button>
        </div>
      </div>

      {categories.length === 0 ? (
        <div className="card p-10 text-center">
          <UtensilsCrossed className="mx-auto h-8 w-8 text-subtle" />
          <h3 className="mt-2.5 text-sm font-semibold">Menú vacío</h3>
          <button type="button" onClick={onNewCategory} className="btn-primary mt-4 h-9 text-xs">
            <Plus className="h-3.5 w-3.5" /> Crear categoría
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {categories.map((category) => {
            const categoryProducts = products.filter((p) => p.category_id === category.id);

            return (
              <div key={category.id} className="card overflow-hidden">
                <div className="flex items-center justify-between border-b border-black/[0.05] bg-canvas/50 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-ink">{category.name}</h3>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-subtle">
                      {categoryProducts.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onNewProduct(category.id)}
                      className="icon-btn h-8 w-8"
                      title="Agregar plato"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditCategory(category)}
                      className="icon-btn h-8 w-8"
                      title="Editar categoría"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCategory(category.id)}
                      className="icon-btn h-8 w-8 hover:text-red-600"
                      title="Eliminar categoría"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {categoryProducts.length === 0 ? (
                  <div className="p-5 text-center text-xs text-subtle">Sin platos.</div>
                ) : (
                  <div className="divide-y divide-black/[0.05]">
                    {categoryProducts.map((prod) => {
                      const isExcludedInBranch =
                        isBranch && (prod.excluded_store_ids || []).includes(activeStore.id);

                      return (
                        <div
                          key={prod.id}
                          className={`flex items-center gap-3 p-3.5 transition-opacity duration-200 ${
                            !prod.available || isExcludedInBranch ? 'opacity-55' : ''
                          }`}
                        >
                          <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl border border-black/5 bg-canvas">
                            {prod.photo_url ? (
                              <Image
                                src={prod.photo_url}
                                alt={prod.name}
                                fill
                                sizes="48px"
                                className="object-cover"
                              />
                            ) : (
                              <div className="grid h-full w-full place-items-center text-[10px] text-subtle">
                                —
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-baseline gap-1.5">
                              <h4 className="truncate text-sm font-medium text-ink">
                                {prod.name}
                              </h4>
                              {!prod.available && (
                                <span className="rounded bg-black/10 px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                                  Agotado
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-semibold tabular-nums text-muted">
                              {prod.price_variants &&
                              prod.price_variants.length > 0 &&
                              Number(prod.price) === 0
                                ? `Desde ${formatPrice(getEffectiveProductPrice(prod))}`
                                : formatPrice(getEffectiveProductPrice(prod))}
                            </p>
                          </div>

                          <div className="flex items-center gap-1">
                            {isBranch ? (
                              <button
                                type="button"
                                onClick={() => onToggleBranchVisibility(prod, activeStore.id)}
                                className={`btn h-7 px-2.5 text-[11px] font-semibold ${
                                  !isExcludedInBranch
                                    ? 'bg-emerald-500/10 text-emerald-700'
                                    : 'bg-canvas text-subtle'
                                }`}
                              >
                                {!isExcludedInBranch ? 'Visible' : 'Oculto'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onToggleAvailable(prod)}
                                className={`icon-btn h-8 w-8 ${
                                  prod.available ? 'text-whatsapp-dark' : 'text-subtle'
                                }`}
                                title={prod.available ? 'Pausar plato' : 'Activar plato'}
                              >
                                {prod.available ? (
                                  <Eye className="h-4 w-4" />
                                ) : (
                                  <EyeOff className="h-4 w-4" />
                                )}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onEditProduct(prod)}
                              className="icon-btn h-8 w-8"
                              title="Editar"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteProduct(prod.id)}
                              className="icon-btn h-8 w-8 hover:text-red-600"
                              title="Eliminar"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
