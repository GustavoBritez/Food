import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireSuperAdmin } from '@/lib/auth/admin';
import { fetchEnrichedGastroEvents } from '@/lib/map/fetchEvents';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope');

    if (scope === 'admin') {
      const auth = await requireSuperAdmin();
      if (!auth.authorized) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
      }
      const events = await fetchEnrichedGastroEvents({ includeInactive: true });
      return NextResponse.json({ events });
    }

    const events = await fetchEnrichedGastroEvents({ includeInactive: false });
    return NextResponse.json({ events });
  } catch (err: unknown) {
    console.error('[Map Events GET] Error:', err);
    return NextResponse.json({ events: [] });
  }
}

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

    const title = String(body.title || '').trim();
    const description = body.description ? String(body.description).trim().slice(0, 400) : null;
    const addressLabel = body.address_label
      ? String(body.address_label).trim().slice(0, 120)
      : null;
    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const startsAt = body.starts_at ? new Date(String(body.starts_at)).toISOString() : null;
    const endsAt = body.ends_at ? new Date(String(body.ends_at)).toISOString() : null;

    if (title.length < 2 || title.length > 100) {
      return NextResponse.json(
        { error: 'El nombre del evento debe tener entre 2 y 100 caracteres.' },
        { status: 400 }
      );
    }
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      return NextResponse.json({ error: 'Coordenadas inválidas.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: created, error } = await admin
      .from('gastro_events')
      .insert({
        title,
        description,
        address_label: addressLabel,
        lat,
        lng,
        starts_at: startsAt,
        ends_at: endsAt,
        is_active: true,
        created_by: auth.user.id,
      })
      .select(
        'id, title, description, address_label, lat, lng, starts_at, ends_at, is_active, created_at'
      )
      .single();

    if (error) throw error;

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json({ event: { ...created, participants: [] } }, { status: 201 });
  } catch (err: unknown) {
    console.error('[Map Events POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo crear el evento.' },
      { status: 500 }
    );
  }
}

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
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID de evento inválido.' }, { status: 400 });
    }

    const patch: Record<string, unknown> = {};
    if (typeof body.is_active === 'boolean') patch.is_active = body.is_active;
    if (body.title !== undefined) {
      const t = String(body.title || '').trim();
      if (t.length < 2 || t.length > 100) {
        return NextResponse.json({ error: 'Título inválido.' }, { status: 400 });
      }
      patch.title = t;
    }
    if (body.description !== undefined) {
      patch.description = String(body.description || '').trim().slice(0, 400) || null;
    }
    if (body.address_label !== undefined) {
      patch.address_label = String(body.address_label || '').trim().slice(0, 120) || null;
    }

    const admin = createAdminClient();
    const { data: updated, error } = await admin
      .from('gastro_events')
      .update(patch)
      .eq('id', id)
      .select(
        'id, title, description, address_label, lat, lng, starts_at, ends_at, is_active, created_at'
      )
      .single();

    if (error) throw error;

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json({ event: updated });
  } catch (err: unknown) {
    console.error('[Map Events PATCH] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo actualizar el evento.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const id = (searchParams.get('id') || '').trim();
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { error } = await admin.from('gastro_events').delete().eq('id', id);
    if (error) throw error;

    try {
      revalidatePath('/mapa');
    } catch {
      /* noop */
    }

    return NextResponse.json({ deleted: true });
  } catch (err: unknown) {
    console.error('[Map Events DELETE] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo eliminar el evento.' },
      { status: 500 }
    );
  }
}
