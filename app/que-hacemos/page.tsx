import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import { cookies } from 'next/headers';
import { WhatWeDoFeed } from '@/components/feed/WhatWeDoFeed';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { CACHE_TAGS } from '@/lib/cache/tags';
import { DEMO_ADMIN_FEED_POSTS } from '@/lib/demo';
import { createAdminClient } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import { createClient } from '@/lib/supabase/server';
import type { AdminFeedPost } from '@/lib/types';

export const metadata: Metadata = {
  title: '¿Qué hacemos? · Carta App',
  description: 'Novedades, historias y locales destacados de Carta App.',
};

export const dynamic = 'force-dynamic';

type StoreSummary = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string;
  logo_url: string | null;
};

const getCachedActiveFeedPosts = unstable_cache(
  async (): Promise<AdminFeedPost[]> => {
    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from('admin_feed_posts')
      .select(
        'id, title, content, image_urls, author_label, store_id, store_name, store_slug, store_whatsapp, store_logo_url, cta_label, badge_text, promo_price, is_pinned, is_active, sort_order, created_at'
      )
      .eq('is_active', true)
      .order('is_pinned', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })
      .limit(50);

    if (error || !data) return [];

    return (data as AdminFeedPost[]).map((p) => ({
      ...p,
      promo_price:
        p.promo_price !== null && p.promo_price !== undefined ? Number(p.promo_price) : null,
    }));
  },
  ['feed-posts-v1'],
  { revalidate: 60, tags: [CACHE_TAGS.FEED_POSTS] }
);

export default async function QueHacemosPage() {
  const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (!hasSupabase) {
    return (
      <WhatWeDoFeed
        initialPosts={DEMO_ADMIN_FEED_POSTS}
        isAdmin={false}
        userId={null}
        stores={[]}
      />
    );
  }

  // Fast-path: si no hay cookie `sb-*`, evitamos por completo la llamada a Supabase Auth
  const hasAuthCookie = cookies()
    .getAll()
    .some((c) => c.name.startsWith('sb-'));

  const [posts, authCtx] = await Promise.all([
    getCachedActiveFeedPosts().catch(() => [] as AdminFeedPost[]),
    hasAuthCookie
      ? (async () => {
          try {
            const supabase = createClient();
            const {
              data: { user },
            } = await supabase.auth.getUser();
            const isAdmin = isSuperAdminUser(user);
            let stores: StoreSummary[] = [];
            if (isAdmin) {
              const admin = createAdminClient();
              const { data: storesData } = await admin
                .from('stores')
                .select('id, name, slug, whatsapp, logo_url')
                .order('name', { ascending: true })
                .limit(300);
              stores = (storesData ?? []) as StoreSummary[];
            }
            return { isAdmin, userId: user?.id ?? null, stores };
          } catch {
            return { isAdmin: false, userId: null, stores: [] as StoreSummary[] };
          }
        })()
      : Promise.resolve({ isAdmin: false, userId: null, stores: [] as StoreSummary[] }),
  ]);

  return (
    <WhatWeDoFeed
      initialPosts={posts}
      isAdmin={authCtx.isAdmin}
      userId={authCtx.userId}
      stores={authCtx.stores}
    />
  );
}
