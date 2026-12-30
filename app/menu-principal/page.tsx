import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import { InstagramPromoFeed } from '@/components/menu/InstagramPromoFeed';
import { isStorePubliclyActive } from '@/lib/billing/entitlements';
import { CACHE_TAGS } from '@/lib/cache/tags';
import {
  DEMO_BRANCH_STORE,
  DEMO_PRODUCTS,
  DEMO_PROMO_POSTS,
  DEMO_STORE,
} from '@/lib/demo';
import {
  randomizeDirectoryStores,
  randomizePromosAntiSpam,
} from '@/lib/explore/randomizeExplore';
import { createPublicClient } from '@/lib/supabase/public';
import type { DirectoryStore, PriceVariant, Product, PromoPost, PublicStore } from '@/lib/types';
import { getEffectiveProductPrice } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Explorar Bares, Food Trucks y Promos',
  description:
    'Explorá bares, cervecerías, restaurantes y food trucks por ubicación. Mirá sus cartas digitales, promociones vigentes y pedí directo sin comisiones.',
};

type Props = {
  searchParams?: Record<string, string | string[] | undefined>;
};

type FeaturedProductRow = Pick<
  Product,
  'id' | 'store_id' | 'name' | 'price' | 'excluded_store_ids'
> & {
  price_variants?: PriceVariant[] | null;
};

/**
 * Snapshot cacheado en servidor (Data Cache, invalidado al instante vía CACHE_TAGS.EXPLORE).
 * Usa la RPC `get_featured_products_per_store` (`ROW_NUMBER() OVER PARTITION BY store_id`)
 * para escalar a +1.000 bares sin que un `.limit(400)` global deje locales sin platos destacados.
 */
const getCachedExploreSnapshot = unstable_cache(
  async (): Promise<{ posts: PromoPost[]; directoryStores: DirectoryStore[] }> => {
    let posts: PromoPost[] = [];
    let directoryStores: DirectoryStore[] = [];

    const supabase = createPublicClient();
    const nowIso = new Date().toISOString();

    const [
      { data: promoData, error: promoErr },
      { data: storesData, error: storesErr },
    ] = await Promise.all([
      supabase
        .from('promo_posts')
        .select(
          'id, store_id, store_name, store_slug, store_whatsapp, store_logo_url, image_url, caption, promo_price, badge_text, is_pinned, is_active, sort_order, created_at, expires_at'
        )
        .eq('is_active', true)
        .gt('expires_at', nowIso)
        .order('is_pinned', { ascending: false })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false })
        .limit(60),
      supabase
        .from('stores')
        .select(
          'id, name, slug, whatsapp, logo_url, cover_url, tagline, location, category_tag, business_type, accent_color, layout, theme, bg_color, button_style, theme_config, subscription_status, plan_type, current_period_end, parent_store_id'
        )
        .order('name', { ascending: true }),
    ]);

    if (!promoErr && promoData && promoData.length > 0) {
      posts = promoData.map((p) => ({
        ...(p as PromoPost),
        promo_price:
          p.promo_price !== null && p.promo_price !== undefined
            ? Number(p.promo_price)
            : null,
      }));
    }

    if (!storesErr && storesData && storesData.length > 0) {
      const allStores = storesData as PublicStore[];
      const byId = new Map(allStores.map((s) => [s.id, s]));
      const nowMs = Date.now();

      const activeStores = allStores.filter((s) => {
        const parent = s.parent_store_id ? byId.get(s.parent_store_id) : null;
        return isStorePubliclyActive(s, parent, nowMs);
      });

      if (activeStores.length > 0) {
        const queryStoreIds = Array.from(
          new Set(activeStores.map((s) => s.parent_store_id || s.id))
        );

        let prodsRows: FeaturedProductRow[] = [];
        const { data: rpcProds, error: rpcErr } = await supabase.rpc(
          'get_featured_products_per_store',
          { p_store_ids: queryStoreIds, p_limit_per_store: 6 }
        );

        if (!rpcErr && Array.isArray(rpcProds)) {
          prodsRows = rpcProds as FeaturedProductRow[];
        } else {
          const { data: fallbackProds } = await supabase
            .from('products')
            .select('id, store_id, name, price, price_variants, excluded_store_ids, order')
            .in('store_id', queryStoreIds)
            .eq('available', true)
            .order('order', { ascending: true })
            .limit(800);
          prodsRows = (fallbackProds ?? []) as FeaturedProductRow[];
        }

        const productsByStore = new Map<string, FeaturedProductRow[]>();
        for (const p of prodsRows) {
          const bucket = productsByStore.get(p.store_id) ?? [];
          bucket.push(p);
          productsByStore.set(p.store_id, bucket);
        }

        const promoStoreIds = new Set(posts.map((p) => p.store_id).filter(Boolean));
        const promoSlugs = new Set(posts.map((p) => p.store_slug).filter(Boolean));

        directoryStores = activeStores.map((s) => {
          const sourceId = s.parent_store_id || s.id;
          const storeProducts = productsByStore.get(sourceId) ?? [];
          const featured: Array<{ id: string; name: string; price: number }> = [];

          for (let i = 0; i < storeProducts.length && featured.length < 4; i++) {
            const p = storeProducts[i];
            if (!(p.excluded_store_ids || []).includes(s.id)) {
              featured.push({
                id: p.id,
                name: p.name,
                price: getEffectiveProductPrice(p),
              });
            }
          }

          return {
            ...s,
            is_branch: Boolean(s.parent_store_id),
            has_promos: promoStoreIds.has(s.id) || promoSlugs.has(s.slug),
            featured_products: featured,
          };
        });
      }
    }

    return { posts, directoryStores };
  },
  ['explore-snapshot-v2'],
  { revalidate: 45, tags: [CACHE_TAGS.EXPLORE] }
);

export default async function MenuPrincipalPage({ searchParams }: Props) {
  const fromSlug =
    typeof searchParams?.from === 'string' ? searchParams.from.trim().toLowerCase() : null;

  const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  let posts: PromoPost[] = [];
  let directoryStores: DirectoryStore[] = [];

  if (hasSupabase) {
    try {
      const snapshot = await getCachedExploreSnapshot();
      posts = snapshot.posts;
      directoryStores = snapshot.directoryStores;
    } catch (err) {
      console.error('Error cargando datos en /menu-principal:', err);
    }
  }

  if (!hasSupabase && posts.length === 0) {
    posts = DEMO_PROMO_POSTS;
  }

  if (!hasSupabase && directoryStores.length === 0) {
    directoryStores = [
      {
        ...DEMO_STORE,
        is_branch: false,
        has_promos: true,
        featured_products: DEMO_PRODUCTS.slice(0, 4).map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
        })),
      },
      {
        ...DEMO_BRANCH_STORE,
        is_branch: true,
        has_promos: true,
        featured_products: DEMO_PRODUCTS.filter(
          (p) => p.category_id.includes('burgers') || p.category_id.includes('bebidas')
        )
          .slice(0, 4)
          .map((p) => ({
            id: p.id,
            name: p.name,
            price: p.price,
          })),
      },
    ];
  }

  const randomizedPosts = randomizePromosAntiSpam(posts);
  const randomizedStores = randomizeDirectoryStores(directoryStores);

  return (
    <InstagramPromoFeed
      posts={randomizedPosts}
      stores={randomizedStores}
      fromSlug={fromSlug}
      renderedAtMs={Date.now()}
    />
  );
}
