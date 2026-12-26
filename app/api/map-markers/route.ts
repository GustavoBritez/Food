import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isSuperAdminUser, requireSuperAdmin } from '@/lib/auth/admin';
import { isStorePubliclyActive } from '@/lib/billing/entitlements';
import { DEMO_MAP_MARKERS } from '@/lib/demo';
import { createAdminClient } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import { createClient } from '@/lib/supabase/server';
import type { BusinessType, GastroMapMarker, GhibliFoodType, Store } from '@/lib/types';

export const dynamic = 'force-dynamic';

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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MARKER_SELECT =
  'id, lat, lng, food_type, title, note, store_id, store_slug, owner_managed, created_at';

export async function GET(req: Request) {
  try {
    const hasSupabase = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL);
    if (!hasSupabase) {
      return NextResponse.json({ markers: DEMO_MAP_MARKERS, marker: null });
    }

    const { searchParams } = new URL(req.url);
    const storeIdParam = (searchParams.get('store_id') || '').trim();

    // Consulta específica del pin propio de un negocio (usado en /admin -> Mapa y Eventos)
    if (storeIdParam && UUID_REGEX.test(storeIdParam)) {
      const supabase = createClient();
      const { data, error } = await supabase
        .from('gastro_map_markers')
        .select(MARKER_SELECT)
        .eq('store_id', storeIdParam)
        .eq('owner_managed', true)
        .maybeSingle();

      if (error) {
        return NextResponse.json({ marker: null });
      }
      return NextResponse.json({ marker: (data as GastroMapMarker | null) ?? null });
    }

    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from('gastro_map_markers')
      .select(MARKER_SELECT)
      .order('created_at', { ascending: false })
      .limit(300);

    if (error) {
      return NextResponse.json({ markers: [] });
    }

    const markers = (data ?? []) as GastroMapMarker[];
    const linkedStoreIds = Array.from(
      new Set(markers.map((m) => m.store_id).filter((id): id is string => Boolean(id)))
    );

    const storeTypeMap = new Map<string, BusinessType>();
    if (linkedStoreIds.length > 0) {
      const { data: storesData } = await supabase
        .from('stores')
        .select('id, business_type')
        .in('id', linkedStoreIds);

      for (const s of (storesData ?? []) as Array<{ id: string; business_type?: BusinessType }>) {
        if (s.business_type) storeTypeMap.set(s.id, s.business_type);
      }
    }

    const enriched = markers.map((m) => ({
      ...m,
      business_type: m.store_id ? storeTypeMap.get(m.store_id) ?? 'local' : undefined,
    }));

    return NextResponse.json({ markers: enriched });
  } catch {
    return NextResponse.json({
      markers: process.env.NEXT_PUBLIC_SUPABASE_URL ? [] : DEMO_MAP_MARKERS,
    });
  }
}

/**
 * POST: Creación de pines editoriales libres en el mapa (exclusivo Super-Admin).
 */
export async function POST(req: Request) {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
    }

    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const foodType = String(body.food_type || '').trim() as GhibliFoodType;
    const title = String(body.title || '').trim();
    const note = body.note ? String(body.note).trim().slice(0, 220) : null;
    const rawStoreId = body.store_id ? String(body.store_id).trim() : '';
    const storeId = UUID_REGEX.test(rawStoreId) ? rawStoreId : null;
    const storeSlug = body.store_slug ? String(body.store_slug).trim().toLowerCase() : null;

    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      return NextResponse.json({ error: 'Coordenadas geográficas fuera de rango.' }, { status: 400 });
    }

    if (!VALID_FOOD_TYPES.has(foodType)) {
      return NextResponse.json({ error: 'Ícono gastronómico inválido.' }, { status: 400 });
    }

    if (title.length < 1 || title.length > 80) {
      return NextResponse.json(
        { error: 'El nombre del punto debe tener entre 1 y 80 caracteres.' },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: created, error } = await admin
      .from('gastro_map_markers')
      .insert({
        lat,
        lng,
        food_type: foodType,
        title,
        note,
        store_id: storeId,
        store_slug: storeSlug,
        owner_managed: false,
        created_by: auth.user.id,
      })
      .select(MARKER_SELECT)
      .single();

    if (error) throw error;

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json({ marker: created }, { status: 201 });
  } catch (err: unknown) {
    console.error('[Map Markers POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo guardar el marcador.' },
      { status: 500 }
    );
  }
}

/**
 * PUT: Actualización directa del pin de un negocio (exclusivo Super-Admin).
 * Los dueños de locales NO pueden escribir directo en el mapa; deben enviar
 * una solicitud en /api/map-requests que requiere aprobación de un Administrador.
 */
export async function PUT(req: Request) {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json(
        {
          error:
            'Colocar o mover un punto en el mapa requiere aprobación de un administrador. Enviá una solicitud desde Local → Mapa.',
        },
        { status: auth.status }
      );
    }

    const user = auth.user;

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
    }

    const storeId = String(body.store_id || '').trim();
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const foodType = String(body.food_type || 'burger').trim() as GhibliFoodType;
    const note = body.note ? String(body.note).trim().slice(0, 220) : null;

    if (!UUID_REGEX.test(storeId)) {
      return NextResponse.json({ error: 'Negocio inválido.' }, { status: 400 });
    }
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      return NextResponse.json({ error: 'Seleccioná un punto válido en el mapa.' }, { status: 400 });
    }
    if (!VALID_FOOD_TYPES.has(foodType)) {
      return NextResponse.json({ error: 'Ícono gastronómico inválido.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: storeData, error: storeErr } = await admin
      .from('stores')
      .select(
        'id, name, slug, created_by, parent_store_id, business_type, subscription_status, plan_type, current_period_end'
      )
      .eq('id', storeId)
      .maybeSingle();

    if (storeErr || !storeData) {
      return NextResponse.json({ error: 'El negocio indicado no existe.' }, { status: 404 });
    }

    const store = storeData as Store;
    let parentStore: Store | null = null;
    if (store.parent_store_id) {
      const { data: pData } = await admin
        .from('stores')
        .select('id, subscription_status, plan_type, current_period_end, parent_store_id')
        .eq('id', store.parent_store_id)
        .maybeSingle();
      parentStore = (pData as Store | null) ?? null;
    }

    if (!isStorePubliclyActive(store, parentStore)) {
      return NextResponse.json(
        {
          error:
            'Esta sucursal/Food Truck requiere un plan Mensual o Anual activo para mostrarse en el Paseo Gastronómico.',
        },
        { status: 403 }
      );
    }

    const title = body.title
      ? String(body.title).trim().slice(0, 80) || store.name
      : store.name;

    // Verificar si ya tiene su pin propio -> actualizarlo (moverlo); si no -> crearlo
    const { data: existingPin } = await admin
      .from('gastro_map_markers')
      .select('id')
      .eq('store_id', store.id)
      .eq('owner_managed', true)
      .maybeSingle();

    let savedMarker: GastroMapMarker;

    if (existingPin) {
      const { data: updated, error: updErr } = await admin
        .from('gastro_map_markers')
        .update({
          lat,
          lng,
          food_type: foodType,
          title,
          note,
          store_slug: store.slug,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingPin.id)
        .select(MARKER_SELECT)
        .single();
      if (updErr) throw updErr;
      savedMarker = updated as GastroMapMarker;
    } else {
      const { data: inserted, error: insErr } = await admin
        .from('gastro_map_markers')
        .insert({
          lat,
          lng,
          food_type: foodType,
          title,
          note,
          store_id: store.id,
          store_slug: store.slug,
          owner_managed: true,
          created_by: user.id,
        })
        .select(MARKER_SELECT)
        .single();
      if (insErr) throw insErr;
      savedMarker = inserted as GastroMapMarker;
    }

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json({
      marker: { ...savedMarker, business_type: store.business_type ?? 'local' },
    });
  } catch (err: unknown) {
    console.error('[Map Markers PUT] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo guardar tu ubicación en el mapa.' },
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

    const isAdmin = isSuperAdminUser(user);
    const { searchParams } = new URL(req.url);
    const id = (searchParams.get('id') || '').trim();
    const storeId = (searchParams.get('store_id') || '').trim();

    const admin = createAdminClient();

    // Dueño quitando el pin propio de su negocio seleccionado
    if (storeId && UUID_REGEX.test(storeId)) {
      if (!isAdmin) {
        const { data: owned } = await admin
          .from('stores')
          .select('id, created_by')
          .eq('id', storeId)
          .maybeSingle();
        if (!owned || owned.created_by !== user.id) {
          return NextResponse.json({ error: 'Acceso denegado.' }, { status: 403 });
        }
      }

      const { error } = await admin
        .from('gastro_map_markers')
        .delete()
        .eq('store_id', storeId)
        .eq('owner_managed', true);
      if (error) throw error;

      try {
        revalidatePath('/mapa');
      } catch {
        /* noop */
      }
      return NextResponse.json({ deleted: true });
    }

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID de marcador inválido.' }, { status: 400 });
    }

    if (!isAdmin) {
      const { data: existing } = await admin
        .from('gastro_map_markers')
        .select('id, store_id, owner_managed')
        .eq('id', id)
        .maybeSingle();

      if (!existing || !existing.owner_managed || !existing.store_id) {
        return NextResponse.json({ error: 'Acceso denegado.' }, { status: 403 });
      }

      const { data: owned } = await admin
        .from('stores')
        .select('id, created_by')
        .eq('id', existing.store_id)
        .maybeSingle();
      if (!owned || owned.created_by !== user.id) {
        return NextResponse.json({ error: 'Acceso denegado.' }, { status: 403 });
      }
    }

    const { error } = await admin.from('gastro_map_markers').delete().eq('id', id);
    if (error) throw error;

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json({ deleted: true });
  } catch (err: unknown) {
    console.error('[Map Markers DELETE] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo eliminar el marcador.' },
      { status: 500 }
    );
  }
}
