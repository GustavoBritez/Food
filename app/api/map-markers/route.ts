import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireSuperAdmin } from '@/lib/auth/admin';
import { DEMO_MAP_MARKERS } from '@/lib/demo';
import { createAdminClient } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import type { GastroMapMarker, GhibliFoodType } from '@/lib/types';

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

export async function GET() {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
      return NextResponse.json({ markers: DEMO_MAP_MARKERS });
    }

    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from('gastro_map_markers')
      .select('id, lat, lng, food_type, title, note, store_id, store_slug, created_at')
      .order('created_at', { ascending: false })
      .limit(300);

    if (error) {
      return NextResponse.json({ markers: DEMO_MAP_MARKERS });
    }

    const markers = (data ?? []) as GastroMapMarker[];
    return NextResponse.json({
      markers: markers.length > 0 ? markers : DEMO_MAP_MARKERS,
    });
  } catch {
    return NextResponse.json({ markers: DEMO_MAP_MARKERS });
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

    const lat = Number(body.lat);
    const lng = Number(body.lng);
    const foodType = String(body.food_type || '').trim() as GhibliFoodType;
    const title = String(body.title || '').trim();
    const note = body.note ? String(body.note).trim().slice(0, 220) : null;
    const rawStoreId = body.store_id ? String(body.store_id).trim() : '';
    const storeId = UUID_REGEX.test(rawStoreId) ? rawStoreId : null;
    const storeSlug = body.store_slug ? String(body.store_slug).trim().toLowerCase() : null;

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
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
        created_by: auth.user.id,
      })
      .select('id, lat, lng, food_type, title, note, store_id, store_slug, created_at')
      .single();

    if (error) {
      throw error;
    }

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

export async function DELETE(req: Request) {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const id = (searchParams.get('id') || '').trim();
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID de marcador inválido.' }, { status: 400 });
    }

    const admin = createAdminClient();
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
