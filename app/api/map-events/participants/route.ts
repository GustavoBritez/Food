import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isSuperAdminUser, requireSuperAdmin } from '@/lib/auth/admin';
import { isStorePubliclyActive } from '@/lib/billing/entitlements';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type { Store } from '@/lib/types';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST: Adhesión directa a un Punto de Evento (exclusivo Super-Admin).
 * Los dueños deben enviar una solicitud en /api/map-requests sujeta a aprobación admin.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json(
        {
          error:
            'Adherir un negocio a un evento requiere aprobación de un administrador. Enviá una solicitud desde Local → Mapa.',
        },
        { status: auth.status }
      );
    }

    const user = auth.user;

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
    }

    const eventId = String(body.event_id || '').trim();
    const storeId = String(body.store_id || '').trim();
    const note = body.note ? String(body.note).trim().slice(0, 160) : null;
    const removeLoosePin = Boolean(body.remove_loose_pin);

    if (!UUID_REGEX.test(eventId) || !UUID_REGEX.test(storeId)) {
      return NextResponse.json({ error: 'Evento o negocio inválido.' }, { status: 400 });
    }

    const admin = createAdminClient();

    const [{ data: eventRow }, { data: storeRow }] = await Promise.all([
      admin
        .from('gastro_events')
        .select('id, title, is_active')
        .eq('id', eventId)
        .maybeSingle(),
      admin
        .from('stores')
        .select(
          'id, name, slug, whatsapp, logo_url, tagline, category_tag, business_type, created_by, parent_store_id, subscription_status, plan_type, current_period_end'
        )
        .eq('id', storeId)
        .maybeSingle(),
    ]);

    if (!eventRow || !eventRow.is_active) {
      return NextResponse.json({ error: 'Este evento ya no está activo.' }, { status: 404 });
    }

    if (!storeRow) {
      return NextResponse.json({ error: 'El negocio indicado no existe.' }, { status: 404 });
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
            'Esta sucursal o Food Truck requiere un plan Mensual o Anual activo para participar en eventos.',
        },
        { status: 403 }
      );
    }

    const { data: participant, error: upsertErr } = await admin
      .from('gastro_event_participants')
      .upsert(
        {
          event_id: eventId,
          store_id: storeId,
          note,
          joined_by: user.id,
        },
        { onConflict: 'event_id,store_id' }
      )
      .select('id, event_id, store_id, note, created_at')
      .single();

    if (upsertErr) throw upsertErr;

    // Si el dueño movió su Food Truck al evento, quitamos su pin suelto anterior si lo pidió
    if (removeLoosePin) {
      await admin
        .from('gastro_map_markers')
        .delete()
        .eq('store_id', storeId)
        .eq('owner_managed', true);
    }

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json(
      {
        participant: {
          ...participant,
          store: {
            id: store.id,
            name: store.name,
            slug: store.slug,
            whatsapp: store.whatsapp,
            logo_url: store.logo_url,
            tagline: store.tagline,
            category_tag: store.category_tag,
            business_type: store.business_type ?? 'local',
          },
        },
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    console.error('[Map Event Participants POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo adherir al evento.' },
      { status: 500 }
    );
  }
}

/**
 * DELETE: Retira un negocio o Food Truck de un Punto de Evento.
 */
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
    const eventId = (searchParams.get('event_id') || '').trim();
    const storeId = (searchParams.get('store_id') || '').trim();

    if (!UUID_REGEX.test(eventId) || !UUID_REGEX.test(storeId)) {
      return NextResponse.json({ error: 'Parámetros inválidos.' }, { status: 400 });
    }

    const isAdmin = isSuperAdminUser(user);
    const admin = createAdminClient();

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
      .from('gastro_event_participants')
      .delete()
      .eq('event_id', eventId)
      .eq('store_id', storeId);

    if (error) throw error;

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json({ removed: true });
  } catch (err: unknown) {
    console.error('[Map Event Participants DELETE] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo retirar del evento.' },
      { status: 500 }
    );
  }
}
