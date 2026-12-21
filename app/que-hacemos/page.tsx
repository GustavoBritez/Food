import type { Metadata } from 'next';
import { WhatWeDoFeed } from '@/components/feed/WhatWeDoFeed';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { DEMO_ADMIN_FEED_POSTS } from '@/lib/demo';
import { createAdminClient } from '@/lib/supabase/admin';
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

export default async function QueHacemosPage() {
  const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  let posts: AdminFeedPost[] = hasSupabase ? [] : DEMO_ADMIN_FEED_POSTS;
  let isAdmin = false;
  let userId: string | null = null;
  let stores: StoreSummary[] = [];

  if (hasSupabase) {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      isAdmin = isSuperAdminUser(user);
      userId = user?.id ?? null;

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

      if (!error && data) {
        posts = (data as AdminFeedPost[]).map((p) => ({
          ...p,
          promo_price:
            p.promo_price !== null && p.promo_price !== undefined
              ? Number(p.promo_price)
              : null,
        }));
      }

      if (isAdmin) {
        const admin = createAdminClient();
        const { data: storesData } = await admin
          .from('stores')
          .select('id, name, slug, whatsapp, logo_url')
          .order('name', { ascending: true })
          .limit(300);
        stores = (storesData ?? []) as StoreSummary[];
      }
    } catch {
      posts = [];
    }
  }

  return (
    <WhatWeDoFeed
      initialPosts={posts}
      isAdmin={isAdmin}
      userId={userId}
      stores={stores}
    />
  );
}
