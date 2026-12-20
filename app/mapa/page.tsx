import type { Metadata } from 'next';
import { GastroMapClient } from '@/components/map/GastroMapClient';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { DEMO_MAP_MARKERS } from '@/lib/demo';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { GastroMapMarker } from '@/lib/types';

export const metadata: Metadata = {
  title: 'Mapa Gastronómico · Carta App',
  description: 'Explorá el Mapa Gastronómico interactivo de Carta App.',
};

export const dynamic = 'force-dynamic';

export default async function MapaGastronomicoPage() {
  let markers: GastroMapMarker[] = DEMO_MAP_MARKERS;
  let isAdmin = false;
  let stores: Array<{ id: string; name: string; slug: string }> = [];

  if (process.env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      isAdmin = isSuperAdminUser(user);

      const { data: markerRows, error } = await supabase
        .from('gastro_map_markers')
        .select('id, lat, lng, food_type, title, note, store_id, store_slug, created_at')
        .order('created_at', { ascending: false })
        .limit(300);

      if (!error && markerRows && markerRows.length > 0) {
        markers = markerRows as GastroMapMarker[];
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
      /* fallback demo */
    }
  }

  return <GastroMapClient initialMarkers={markers} isAdmin={isAdmin} stores={stores} />;
}
