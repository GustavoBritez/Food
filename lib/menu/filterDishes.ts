import type { Category, Product, ProductBadge } from '@/lib/types';
import { getEffectiveProductPrice } from '@/lib/utils';

export type PriceSortOption = 'default' | 'price_asc' | 'price_desc';

export type DishFilterState = {
  badges: ProductBadge[];
  priceSort: PriceSortOption;
  maxPrice: number | null;
};

export const INITIAL_DISH_FILTERS: DishFilterState = {
  badges: [],
  priceSort: 'default',
  maxPrice: null,
};

export const DISH_BADGE_META: Array<{
  id: ProductBadge;
  label: string;
  emoji: string;
}> = [
  { id: 'destacado', label: 'Destacados', emoji: '⭐' },
  { id: 'vegano', label: 'Vegano', emoji: '🌱' },
  { id: 'vegetariano', label: 'Vegetariano', emoji: '🥗' },
  { id: 'sin_tacc', label: 'Sin TACC', emoji: '🌾' },
  { id: 'picante', label: 'Picante', emoji: '🌶️' },
];

export function countActiveDishFilters(filters: DishFilterState): number {
  return (
    filters.badges.length +
    (filters.priceSort !== 'default' ? 1 : 0) +
    (filters.maxPrice !== null ? 1 : 0)
  );
}

export function applyDishFiltersToSections(
  categories: Category[],
  products: Product[],
  filters: DishFilterState
): Array<{ category: Category; products: Product[] }> {
  const available = products.filter((p) => p.available);

  const matching = available.filter((p) => {
    const effPrice = getEffectiveProductPrice(p);
    if (filters.maxPrice !== null && effPrice > filters.maxPrice) {
      return false;
    }
    if (filters.badges.length > 0) {
      const prodBadges = p.badges ?? [];
      const hasAll = filters.badges.every((b) => prodBadges.includes(b));
      if (!hasAll) return false;
    }
    return true;
  });

  const sortProducts = (list: Product[]) => {
    const copy = [...list];
    if (filters.priceSort === 'price_asc') {
      return copy.sort((a, b) => getEffectiveProductPrice(a) - getEffectiveProductPrice(b));
    }
    if (filters.priceSort === 'price_desc') {
      return copy.sort((a, b) => getEffectiveProductPrice(b) - getEffectiveProductPrice(a));
    }
    return copy.sort((a, b) => a.order - b.order);
  };

  return [...categories]
    .sort((a, b) => a.order - b.order)
    .map((category) => ({
      category,
      products: sortProducts(matching.filter((p) => p.category_id === category.id)),
    }))
    .filter((s) => s.products.length > 0);
}
