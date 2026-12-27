import type { Metadata } from 'next';
import { unstable_cache } from 'next/cache';
import { cookies } from 'next/headers';
import { GastroMapClient } from '@/components/map/GastroMapClient';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { CACHE_TAGS } from '@/lib/cache/tags';
import { DEMO_GASTRO_EVENTS, DEMO_MAP_MARKERS } from '@/lib/demo';
import { fetchEnrichedGastroEvents } from '@/lib/map/fetchEvents';
import { createAdminClient } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import { createClient } from '@/lib/supabase/server';
import type { BusinessType, GastroEvent, GastroMapMarker } from '@/lib/types';

export const metadata: Metadata = {
  title: 'Paseo Gastronómico · Carta App',
  description:
    'Explorá el Paseo Gastronómico interactivo de Carta App: locales, food trucks y eventos gastronómicos en vivo.',
};

export const dynamic = 'force-dynamic';

const getCachedPublicGastroMap = unstable_cache(
  async (): Promise<{ markers: GastroMapMarker[]; events: GastroEvent[] }> => {
    const supabase = createPublicClient();

    const [{ data: markerRows, error }, activeEvents] = await Promise.all([
      supabase
        .from('gastro_map_markers')
        .select(
          'id, lat, lng, food_type, title, note, store_id, store_slug, owner_managed, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(300),
      fetchEnrichedGastroEvents({ includeInactive: false }),
    ]);

    let markers: GastroMapMarker[] = [];
    if (!error && markerRows) {
      const rawMarkers = markerRows as GastroMapMarker[];
      const linkedStoreIds = Array.from(
        new Set(rawMarkers.map((m) => m.store_id).filter((id): id is string => Boolean(id)))
      );
      const typeMap = new Map<string, BusinessType>();
      if (linkedStoreIds.length > 0) {
        const { data: stRows } = await supabase
          .from('stores')
          .select('id, business_type')
          .in('id', linkedStoreIds);
        for (const s of (stRows ?? []) as Array<{ id: string; business_type?: BusinessType }>) {
          if (s.business_type) typeMap.set(s.id, s.business_type);
        }
      }
      markers = rawMarkers.map((m) => ({
        ...m,
        business_type: m.store_id ? typeMap.get(m.store_id) ?? 'local' : undefined,
      }));
    }

    return { markers, events: activeEvents };
  },
  ['gastro-map-v1'],
  { revalidate: 45, tags: [CACHE_TAGS.GASTRO_MAP] }
);

export default async function MapaGastronomicoPage() {
  const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (!hasSupabase) {
    return (
      <GastroMapClient
        initialMarkers={DEMO_MAP_MARKERS}
        initialEvents={DEMO_GASTRO_EVENTS}
        isAdmin={false}
        stores={[]}
        ownedStores={[]}
      />
    );
  }

  const hasAuthCookie = cookies()
    .getAll()
    .some((c) => c.name.startsWith('sb-'));

  const [publicMap, userCtx] = await Promise.all([
    getCachedPublicGastroMap().catch(() => ({
      markers: [] as GastroMapMarker[],
      events: [] as GastroEvent[],
    })),
    hasAuthCookie
      ? (async () => {
          try {
            const supabase = createClient();
            const {
              data: { user },
            } = await supabase.auth.getUser();

            if (!user) {
              return {
                isAdmin: false,
                stores: [] as Array<{ id: string; name: string; slug: string }>,
                ownedStores: [] as Array<{
                  id: string;
                  name: string;
                  slug: string;
                  business_type?: BusinessType;
                }>,
              };
            }

            const isAdmin = isSuperAdminUser(user);
            const [myStoresRes, allStoresRes] = await Promise.all([
              supabase
                .from('stores')
                .select('id, name, slug, business_type')
                .eq('created_by', user.id)
                .order('created_at', { ascending: true }),
              isAdmin
                ? createAdminClient()
                    .from('stores')
                    .select('id, name, slug')
                    .order('name', { ascending: true })
                    .limit(300)
                : Promise.resolve({ data: [] }),
            ]);

            return {
              isAdmin,
              ownedStores: (myStoresRes.data ?? []) as Array<{
                id: string;
                name: string;
                slug: string;
                business_type?: BusinessType;
              }>,
              stores: (allStoresRes.data ?? []) as Array<{
                id: string;
                name: string;
                slug: string;
              }>,
            };
          } catch {
            return {
              isAdmin: false,
              stores: [] as Array<{ id: string; name: string; slug: string }>,
              ownedStores: [] as Array<{
                id: string;
                name: string;
                slug: string;
                business_type?: BusinessType;
              }>,
            };
          }
        })()
      : Promise.resolve({
          isAdmin: false,
          stores: [] as Array<{ id: string; name: string; slug: string }>,
          ownedStores: [] as Array<{
            id: string;
            name: string;
            slug: string;
            business_type?: BusinessType;
          }>,
        }),
  ]);

  return (
    <GastroMapClient
      initialMarkers={publicMap.markers}
      initialEvents={publicMap.events}
      isAdmin={userCtx.isAdmin}
      stores={userCtx.stores}
      ownedStores={userCtx.ownedStores}
    />
  );
}
