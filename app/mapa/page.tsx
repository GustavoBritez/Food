import type { Metadata } from 'next';
import { GastroMapClient } from '@/components/map/GastroMapClient';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { DEMO_GASTRO_EVENTS, DEMO_MAP_MARKERS } from '@/lib/demo';
import { fetchEnrichedGastroEvents } from '@/lib/map/fetchEvents';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { BusinessType, GastroEvent, GastroMapMarker } from '@/lib/types';

export const metadata: Metadata = {
  title: 'Paseo Gastronómico · Carta App',
  description:
    'Explorá el Paseo Gastronómico interactivo de Carta App: locales, food trucks y eventos gastronómicos en vivo.',
};

export const dynamic = 'force-dynamic';

export default async function MapaGastronomicoPage() {
  const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  let markers: GastroMapMarker[] = hasSupabase ? [] : DEMO_MAP_MARKERS;
  let events: GastroEvent[] = hasSupabase ? [] : DEMO_GASTRO_EVENTS;
  let isAdmin = false;
  let stores: Array<{ id: string; name: string; slug: string }> = [];
  let ownedStores: Array<{ id: string; name: string; slug: string; business_type?: BusinessType }> =
    [];

  if (hasSupabase) {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      isAdmin = isSuperAdminUser(user);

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

      events = activeEvents;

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

      if (user) {
        const { data: myStoreRows } = await supabase
          .from('stores')
          .select('id, name, slug, business_type')
          .eq('created_by', user.id)
          .order('created_at', { ascending: true });
        ownedStores = (myStoreRows ?? []) as Array<{
          id: string;
          name: string;
          slug: string;
          business_type?: BusinessType;
        }>;
      }

      if (isAdmin) {
        const admin = createAdminClient();
        const { data: storeRows } = await admin
          .from('stores')
          .select('id, name, slug')
          .order('name', { ascending: true })
          .limit(300);
        stores = (storeRows ?? []) as Array<{ id: string; name: string; slug: string }>;
      }
    } catch {
      markers = [];
      events = [];
    }
  }

  return (
    <GastroMapClient
      initialMarkers={markers}
      initialEvents={events}
      isAdmin={isAdmin}
      stores={stores}
      ownedStores={ownedStores}
    />
  );
}
