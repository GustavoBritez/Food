import { isStorePubliclyActive } from '@/lib/billing/entitlements';
import { DEMO_GASTRO_EVENTS } from '@/lib/demo';
import { createAdminClient } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import type { GastroEvent, GastroEventParticipant, PublicStore } from '@/lib/types';

type RawEventRow = {
  id: string;
  title: string;
  description: string | null;
  address_label: string | null;
  lat: number;
  lng: number;
  starts_at: string | null;
  ends_at: string | null;
  is_active: boolean;
  created_at: string;
};

type RawParticipantRow = {
  id: string;
  event_id: string;
  store_id: string;
  note: string | null;
  created_at: string;
};

export async function fetchEnrichedGastroEvents(options?: {
  includeInactive?: boolean;
}): Promise<GastroEvent[]> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return DEMO_GASTRO_EVENTS;
  }

  const client = options?.includeInactive ? createAdminClient() : createPublicClient();

  let eventsQuery = client
    .from('gastro_events')
    .select(
      'id, title, description, address_label, lat, lng, starts_at, ends_at, is_active, created_at'
    )
    .order('starts_at', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: false })
    .limit(100);

  if (!options?.includeInactive) {
    const nowIso = new Date().toISOString();
    eventsQuery = eventsQuery
      .eq('is_active', true)
      .or(`ends_at.is.null,ends_at.gt.${nowIso}`);
  }

  const { data: eventsData, error: eventsErr } = await eventsQuery;
  if (eventsErr || !eventsData || eventsData.length === 0) {
    return [];
  }

  const events = eventsData as RawEventRow[];
  const eventIds = events.map((e) => e.id);

  const { data: participantsData } = await client
    .from('gastro_event_participants')
    .select('id, event_id, store_id, note, created_at')
    .in('event_id', eventIds)
    .order('created_at', { ascending: true });

  const participants = (participantsData ?? []) as RawParticipantRow[];
  const storeIds = Array.from(new Set(participants.map((p) => p.store_id)));

  const storeMap = new Map<string, PublicStore>();
  if (storeIds.length > 0) {
    const { data: storesData } = await client
      .from('stores')
      .select(
        'id, name, slug, whatsapp, logo_url, tagline, category_tag, business_type, parent_store_id, subscription_status, plan_type, current_period_end'
      )
      .in('id', storeIds);

    const fetchedStores = (storesData ?? []) as PublicStore[];
    const parentIds = Array.from(
      new Set(
        fetchedStores
          .map((s) => s.parent_store_id)
          .filter((pid): pid is string => typeof pid === 'string' && pid.length > 0 && !storeIds.includes(pid))
      )
    );

    const parentMap = new Map<string, PublicStore>();
    fetchedStores.forEach((s) => parentMap.set(s.id, s));

    if (parentIds.length > 0) {
      const { data: parentRows } = await client
        .from('stores')
        .select('id, subscription_status, plan_type, current_period_end, parent_store_id')
        .in('id', parentIds);
      for (const p of (parentRows ?? []) as PublicStore[]) {
        parentMap.set(p.id, p);
      }
    }

    const nowMs = Date.now();
    for (const s of fetchedStores) {
      const parent = s.parent_store_id ? parentMap.get(s.parent_store_id) ?? null : null;
      if (options?.includeInactive || isStorePubliclyActive(s, parent, nowMs)) {
        storeMap.set(s.id, s);
      }
    }
  }

  const participantsByEvent = new Map<string, GastroEventParticipant[]>();
  for (const p of participants) {
    const s = storeMap.get(p.store_id);
    if (!s) continue;
    const list = participantsByEvent.get(p.event_id) ?? [];
    list.push({
      id: p.id,
      event_id: p.event_id,
      store_id: p.store_id,
      note: p.note,
      created_at: p.created_at,
      store: {
        id: s.id,
        name: s.name,
        slug: s.slug,
        whatsapp: s.whatsapp,
        logo_url: s.logo_url,
        tagline: s.tagline,
        category_tag: s.category_tag,
        business_type: s.business_type ?? 'local',
      },
    });
    participantsByEvent.set(p.event_id, list);
  }

  return events.map((ev) => ({
    ...ev,
    participants: participantsByEvent.get(ev.id) ?? [],
  }));
}
