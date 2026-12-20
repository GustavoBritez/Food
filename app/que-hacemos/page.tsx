import type { Metadata } from 'next';
import { WhatWeDoFeed } from '@/components/feed/WhatWeDoFeed';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { DEMO_ADMIN_FEED_POSTS } from '@/lib/demo';
import { createClient } from '@/lib/supabase/server';
import type { AdminFeedPost } from '@/lib/types';

export const metadata: Metadata = {
  title: '¿Qué hacemos? · Carta App',
  description: 'Novedades, historias y publicaciones oficiales de Carta App.',
};

export const dynamic = 'force-dynamic';

export default async function QueHacemosPage() {
  let posts: AdminFeedPost[] = DEMO_ADMIN_FEED_POSTS;
  let isAdmin = false;
  let userId: string | null = null;

  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      isAdmin = isSuperAdminUser(user);
      userId = user?.id ?? null;

      const { data, error } = await supabase
        .from('admin_feed_posts')
        .select('id, title, content, image_urls, author_label, created_at')
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && data && data.length > 0) {
        posts = data as AdminFeedPost[];
      }
    } catch {
      /* fallback demo */
    }
  }

  return <WhatWeDoFeed initialPosts={posts} isAdmin={isAdmin} userId={userId} />;
}
