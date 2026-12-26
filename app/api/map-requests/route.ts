import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isSuperAdminUser, requireSuperAdmin } from '@/lib/auth/admin';
import { isStorePubliclyActive } from '@/lib/billing/entitlements';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type {
  BusinessType,
  GhibliFoodType,
  MapPinRequest,
  MapPinRequestType,
  Store,
} from '@/lib/types';
import { normalizeWhatsapp } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_FOOD_TYPES: Set<GhibliFoodType> = new Set([
  'ramen',
  'burger',
  'pizza',
  'sushi',
  'beer',
  'coffee',
  'cake',
  'onigiri',
  'taco',
  'salad',
]);
const MAX_PENDING_PER_STORE = 3;

type StoreSummary = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string;
  logo_url: string | null;
  business_type?: BusinessType;
};

type EventSummary = {
  id: string;
  title: string;
  address_label: string | null;
  lat: number;
  lng: number;
};

async function enrichRequests(
  admin: ReturnType<typeof createAdminClient>,
  rows: MapPinRequest[]
): Promise<MapPinRequest[]> {
  if (rows.length === 0) return [];

  const storeIds = Array.from(new Set(rows.map((r) => r.store_id)));
  const eventIds = Array.from(
    new Set(rows.map((r) => r.event_id).filter((id): id is string => Boolean(id)))
  );

  const [storesRes, eventsRes] = await Promise.all([
    admin
      .from('stores')
      .select('id, name, slug, whatsapp, logo_url, business_type')
      .in('id', storeIds),
    eventIds.length > 0
      ? admin
          .from('gastro_events')
          .select('id, title, address_label, lat, lng')
          .in('id', eventIds)
      : Promise.resolve({ data: [] }),
  ]);

  const storeMap = new Map<string, StoreSummary>();
  for (const s of (storesRes.data ?? []) as StoreSummary[]) {
    storeMap.set(s.id, s);
  }

  const eventMap = new Map<string, EventSummary>();
  for (const ev of (eventsRes.data ?? []) as EventSummary[]) {
    eventMap.set(ev.id, ev);
  }

  return rows.map((r) => ({
    ...r,
    store: storeMap.get(r.store_id) ?? null,
    event: r.event_id ? eventMap.get(r.event_id) ?? null : null,
  }));
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope');
    const admin = createAdminClient();

    // Vista global Super-Admin: todas las solicitudes de puntos y eventos
    if (scope === 'admin') {
      const auth = await requireSuperAdmin();
      if (!auth.authorized) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
      }

      const { data, error } = await admin
        .from('map_pin_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

      if (error) throw error;

      const enriched = await enrichRequests(admin, (data ?? []) as MapPinRequest[]);
      const counts = {
        pending: enriched.filter((r) => r.status === 'pending').length,
        approved: enriched.filter((r) => r.status === 'approved').length,
        rejected: enriched.filter((r) => r.status === 'rejected').length,
      };

      return NextResponse.json({ requests: enriched, counts });
    }

    // Vista dueño de negocio: solo sus propias solicitudes
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const storeIdParam = (searchParams.get('store_id') || '').trim();
    let query = supabase
      .from('map_pin_requests')
      .select('*')
      .eq('created_by', user.id)
      .order('created_at', { ascending: false })
      .limit(40);

    if (storeIdParam && UUID_REGEX.test(storeIdParam)) {
      query = query.eq('store_id', storeIdParam);
    }

    const { data, error } = await query;
    if (error) throw error;

    const enriched = await enrichRequests(admin, (data ?? []) as MapPinRequest[]);
    return NextResponse.json({ requests: enriched });
  } catch (err: unknown) {
    console.error('[Map Requests GET] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error cargando solicitudes del mapa.' },
      { status: 500 }
    );
  }
}

/**
 * POST: Un dueño solicita ubicar/mover su negocio en el Paseo Gastronómico
 * o adherirse a un Punto de Evento. Queda en estado `pending` hasta que un
 * Super-Administrador la revise, contacte por WhatsApp si hace falta, y apruebe o rechace.
 */
export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json(
        { error: 'Iniciá sesión para enviar una solicitud de ubicación.' },
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
    }

    const storeId = String(body.store_id || '').trim();
    const requestType = String(body.request_type || 'pin').trim() as MapPinRequestType;

    if (!UUID_REGEX.test(storeId)) {
      return NextResponse.json({ error: 'Seleccioná un negocio válido.' }, { status: 400 });
    }
    if (requestType !== 'pin' && requestType !== 'event_join') {
      return NextResponse.json({ error: 'Tipo de solicitud inválido.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: storeRow, error: storeErr } = await admin
      .from('stores')
      .select(
        'id, name, slug, whatsapp, logo_url, business_type, created_by, parent_store_id, subscription_status, plan_type, current_period_end'
      )
      .eq('id', storeId)
      .maybeSingle();

    if (storeErr || !storeRow || storeRow.created_by !== user.id) {
      return NextResponse.json(
        { error: 'No tenés permisos para solicitar cambios en este negocio.' },
        { status: 403 }
      );
    }

    const store = storeRow as Store;
    let parentStore: Store | null = null;
    if (store.parent_store_id) {
      const { data: pRow } = await admin
        .from('stores')
        .select('id, subscription_status, plan_type, current_period_end, parent_store_id')
        .eq('id', store.parent_store_id)
        .maybeSingle();
      parentStore = (pRow as Store | null) ?? null;
    }

    if (!isStorePubliclyActive(store, parentStore)) {
      return NextResponse.json(
        {
          error:
            'Esta sucursal o Food Truck requiere un plan Mensual o Anual activo para figurar en el Paseo Gastronómico.',
        },
        { status: 403 }
      );
    }

    // Límite anti-spam / anti-trolleo por negocio
    const { count: pendingCount } = await admin
      .from('map_pin_requests')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .eq('status', 'pending');

    if ((pendingCount ?? 0) >= MAX_PENDING_PER_STORE) {
      return NextResponse.json(
        {
          error: `Ya tenés ${MAX_PENDING_PER_STORE} solicitudes de mapa pendientes para ${store.name}. Esperá a que un administrador las revise o cancelá una anterior.`,
        },
        { status: 429 }
      );
    }

    const rawContact = body.contact_whatsapp
      ? normalizeWhatsapp(String(body.contact_whatsapp))
      : normalizeWhatsapp(store.whatsapp || '');

    if (!/^[0-9]{8,15}$/.test(rawContact)) {
      return NextResponse.json(
        {
          error:
            'Ingresá un número de WhatsApp de contacto válido (8 a 15 dígitos) para que el administrador pueda comunicarse con vos.',
        },
        { status: 400 }
      );
    }

    const note = body.note ? String(body.note).trim().slice(0, 220) : null;

    let insertPayload: Record<string, unknown>;

    if (requestType === 'pin') {
      const lat = Number(body.lat);
      const lng = Number(body.lng);
      const foodType = String(body.food_type || 'burger').trim() as GhibliFoodType;
      const title = body.title
        ? String(body.title).trim().slice(0, 80) || store.name
        : store.name;

      if (
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        !Number.isFinite(lng) ||
        lng < -180 ||
        lng > 180
      ) {
        return NextResponse.json(
          { error: 'Tocá en el mapa (o usá tu GPS) para elegir el punto exacto.' },
          { status: 400 }
        );
      }
      if (!VALID_FOOD_TYPES.has(foodType)) {
        return NextResponse.json({ error: 'Ícono gastronómico inválido.' }, { status: 400 });
      }

      insertPayload = {
        store_id: store.id,
        created_by: user.id,
        request_type: 'pin',
        lat,
        lng,
        food_type: foodType,
        title,
        note,
        event_id: null,
        remove_loose_pin: false,
        contact_whatsapp: rawContact,
        status: 'pending',
      };
    } else {
      const eventId = String(body.event_id || '').trim();
      if (!UUID_REGEX.test(eventId)) {
        return NextResponse.json({ error: 'Seleccioná un evento válido.' }, { status: 400 });
      }

      const { data: evRow } = await admin
        .from('gastro_events')
        .select('id, is_active')
        .eq('id', eventId)
        .maybeSingle();

      if (!evRow || !evRow.is_active) {
        return NextResponse.json({ error: 'Este evento ya no está activo.' }, { status: 404 });
      }

      insertPayload = {
        store_id: store.id,
        created_by: user.id,
        request_type: 'event_join',
        lat: null,
        lng: null,
        food_type: null,
        title: store.name,
        note: note ? note.slice(0, 160) : null,
        event_id: eventId,
        remove_loose_pin: Boolean(body.remove_loose_pin),
        contact_whatsapp: rawContact,
        status: 'pending',
      };
    }

    const { data: created, error: insertErr } = await admin
      .from('map_pin_requests')
      .insert(insertPayload)
      .select('*')
      .single();

    if (insertErr) throw insertErr;

    const [enriched] = await enrichRequests(admin, [created as MapPinRequest]);
    return NextResponse.json({ request: enriched }, { status: 201 });
  } catch (err: unknown) {
    console.error('[Map Requests POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo enviar la solicitud.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH: Aprobar o Rechazar una solicitud de mapa/evento (EXCLUSIVO Super-Admin).
 */
export async function PATCH(req: Request) {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
    }

    const id = String(body.id || '').trim();
    const action = String(body.action || '').trim();
    const adminNotes =
      body.admin_notes !== undefined && body.admin_notes !== null
        ? String(body.admin_notes).trim().slice(0, 500) || null
        : null;

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }
    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ error: 'Acción inválida.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: existing, error: fetchErr } = await admin
      .from('map_pin_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'La solicitud no existe.' }, { status: 404 });
    }

    if (action === 'reject') {
      const { data: rejected, error: rejErr } = await admin
        .from('map_pin_requests')
        .update({
          status: 'rejected',
          admin_notes: adminNotes,
          reviewed_at: new Date().toISOString(),
          reviewed_by: auth.user.id,
        })
        .eq('id', id)
        .select('*')
        .single();

      if (rejErr) throw rejErr;

      const [enriched] = await enrichRequests(admin, [rejected as MapPinRequest]);
      return NextResponse.json({ request: enriched });
    }

    // APPROVE
    if (existing.status === 'approved') {
      return NextResponse.json({ error: 'Esta solicitud ya fue aprobada.' }, { status: 409 });
    }

    const { data: storeRow } = await admin
      .from('stores')
      .select('id, name, slug, business_type')
      .eq('id', existing.store_id)
      .maybeSingle();

    if (!storeRow) {
      return NextResponse.json({ error: 'El negocio asociado ya no existe.' }, { status: 400 });
    }

    if (existing.request_type === 'pin') {
      const { data: existingPin } = await admin
        .from('gastro_map_markers')
        .select('id')
        .eq('store_id', storeRow.id)
        .eq('owner_managed', true)
        .maybeSingle();

      if (existingPin) {
        const { error: updPinErr } = await admin
          .from('gastro_map_markers')
          .update({
            lat: existing.lat,
            lng: existing.lng,
            food_type: existing.food_type,
            title: existing.title || storeRow.name,
            note: existing.note,
            store_slug: storeRow.slug,
            updated_at: new Date().toISOString(),
          })
          .eq('id', existingPin.id);
        if (updPinErr) throw updPinErr;
      } else {
        const { error: insPinErr } = await admin.from('gastro_map_markers').insert({
          lat: existing.lat,
          lng: existing.lng,
          food_type: existing.food_type,
          title: existing.title || storeRow.name,
          note: existing.note,
          store_id: storeRow.id,
          store_slug: storeRow.slug,
          owner_managed: true,
          created_by: existing.created_by,
        });
        if (insPinErr) throw insPinErr;
      }
    } else if (existing.request_type === 'event_join' && existing.event_id) {
      const { error: joinErr } = await admin.from('gastro_event_participants').upsert(
        {
          event_id: existing.event_id,
          store_id: storeRow.id,
          note: existing.note ? String(existing.note).slice(0, 160) : null,
          joined_by: existing.created_by,
        },
        { onConflict: 'event_id,store_id' }
      );
      if (joinErr) throw joinErr;

      if (existing.remove_loose_pin) {
        await admin
          .from('gastro_map_markers')
          .delete()
          .eq('store_id', storeRow.id)
          .eq('owner_managed', true);
      }
    }

    const { data: approved, error: appErr } = await admin
      .from('map_pin_requests')
      .update({
        status: 'approved',
        admin_notes: adminNotes,
        reviewed_at: new Date().toISOString(),
        reviewed_by: auth.user.id,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (appErr) throw appErr;

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    const [enriched] = await enrichRequests(admin, [approved as MapPinRequest]);
    return NextResponse.json({ request: enriched });
  } catch (err: unknown) {
    console.error('[Map Requests PATCH] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo procesar la solicitud.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = (searchParams.get('id') || '').trim();
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }

    const isAdmin = isSuperAdminUser(user);
    const admin = createAdminClient();

    const { data: existing } = await admin
      .from('map_pin_requests')
      .select('id, created_by, status')
      .eq('id', id)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ deleted: true });
    }

    if (!isAdmin) {
      if (existing.created_by !== user.id) {
        return NextResponse.json({ error: 'Acceso denegado.' }, { status: 403 });
      }
      if (existing.status !== 'pending') {
        return NextResponse.json(
          { error: 'Solo podés cancelar solicitudes pendientes.' },
          { status: 400 }
        );
      }
    }

    await admin.from('map_pin_requests').delete().eq('id', id);
    return NextResponse.json({ deleted: true });
  } catch (err: unknown) {
    console.error('[Map Requests DELETE] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo eliminar la solicitud.' },
      { status: 500 }
    );
  }
}
