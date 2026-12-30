import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/admin';
import { invalidateExploreCache, invalidateFeedPostsCache } from '@/lib/cache/tags';
import { safelyRemoveUnusedStoragePaths } from '@/lib/publications/safeStorageCleanup';
import { extractStoragePathFromUrl } from '@/lib/storage';
import { createAdminClient } from '@/lib/supabase/admin';
import type { AdminFeedPost } from '@/lib/types';
import { normalizeWhatsapp, SLUG_REGEX } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const PROMO_DURATION_DAYS = 15;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Recolector de Basura Seguro (Garbage Collector):
 * 1. Busca todas las publicaciones con más de 15 días (expires_at <= now()).
 * 2. Elimina las filas vencidas de public.promo_posts.
 * 3. Elimina sus imágenes de Storage SOLO si no están en uso en ¿Qué hacemos? ni en tickets pendientes.
 */
async function purgeExpiredPromos(admin: ReturnType<typeof createAdminClient>) {
  try {
    const nowIso = new Date().toISOString();
    const { data: expiredRows, error: fetchErr } = await admin
      .from('promo_posts')
      .select('id, image_url, storage_path')
      .lte('expires_at', nowIso);

    if (fetchErr || !expiredRows || expiredRows.length === 0) {
      return 0;
    }

    const expiredIds = expiredRows.map((r) => r.id);
    const candidatePaths = expiredRows.flatMap((row) => [row.storage_path, row.image_url]);

    await admin.from('promo_posts').delete().in('id', expiredIds);
    await safelyRemoveUnusedStoragePaths(admin, candidatePaths);

    return expiredIds.length;
  } catch (err) {
    console.warn('Error no bloqueante purgando promos vencidas:', err);
    return 0;
  }
}

export async function GET() {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const admin = createAdminClient();
    const expiredCleanedCount = await purgeExpiredPromos(admin);
    if (expiredCleanedCount > 0) {
      invalidateExploreCache();
    }

    const nowIso = new Date().toISOString();
    const [{ data: promos, error: promosErr }, { data: stores }] = await Promise.all([
      admin
        .from('promo_posts')
        .select('*')
        .gt('expires_at', nowIso)
        .order('is_pinned', { ascending: false })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false }),
      admin
        .from('stores')
        .select('id, name, slug, whatsapp, logo_url, subscription_status')
        .order('name', { ascending: true }),
    ]);

    if (promosErr) throw promosErr;

    const normalizedPromos = (promos ?? []).map((p) => ({
      ...p,
      promo_price:
        p.promo_price !== null && p.promo_price !== undefined ? Number(p.promo_price) : null,
    }));

    return NextResponse.json({
      promos: normalizedPromos,
      stores: stores ?? [],
      expiredCleanedCount,
    });
  } catch (err: unknown) {
    console.error('Error en GET /api/admin/promos:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al cargar promociones' },
      { status: 500 }
    );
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

    const rawStoreId = body.store_id ? String(body.store_id).trim() : '';
    const storeId = UUID_REGEX.test(rawStoreId) ? rawStoreId : null;
    const storeName = String(body.store_name || '').trim();
    const storeSlug = body.store_slug ? String(body.store_slug).trim().toLowerCase() : null;
    const storeWhatsapp = normalizeWhatsapp(String(body.store_whatsapp || ''));
    const storeLogoUrl = body.store_logo_url ? String(body.store_logo_url).trim() : null;
    const imageUrl = String(body.image_url || '').trim();
    const storagePath =
      body.storage_path ? String(body.storage_path).trim() : extractStoragePathFromUrl(imageUrl);
    const caption = String(body.caption || '').trim();
    const badgeText = body.badge_text ? String(body.badge_text).trim().slice(0, 30) : null;
    const promoPrice =
      body.promo_price !== undefined && body.promo_price !== null && body.promo_price !== ''
        ? Number(body.promo_price)
        : null;
    const isPinned = Boolean(body.is_pinned);
    const isActive = body.is_active !== undefined ? Boolean(body.is_active) : true;
    const durationDays = Math.min(
      60,
      Math.max(1, Number(body.duration_days) || PROMO_DURATION_DAYS)
    );

    if (storeName.length < 2 || storeName.length > 80) {
      return NextResponse.json(
        { error: 'El nombre del local debe tener entre 2 y 80 caracteres.' },
        { status: 400 }
      );
    }
    if (storeSlug && !SLUG_REGEX.test(storeSlug)) {
      return NextResponse.json(
        { error: 'El slug del local solo admite letras minúsculas, números y guiones.' },
        { status: 400 }
      );
    }
    if (!/^[0-9]{8,15}$/.test(storeWhatsapp)) {
      return NextResponse.json(
        { error: 'Ingresá un número de WhatsApp válido (8 a 15 dígitos).' },
        { status: 400 }
      );
    }
    if (!imageUrl.startsWith('https://') || imageUrl.length > 500) {
      return NextResponse.json(
        { error: 'Debés subir una imagen válida (HTTPS) para la publicación.' },
        { status: 400 }
      );
    }
    if (!caption || caption.length > 500) {
      return NextResponse.json(
        { error: 'La descripción de la promoción es obligatoria (máx. 500 caracteres).' },
        { status: 400 }
      );
    }
    if (promoPrice !== null && (!Number.isFinite(promoPrice) || promoPrice < 0)) {
      return NextResponse.json({ error: 'El precio promocional es inválido.' }, { status: 400 });
    }

    const admin = createAdminClient();
    await purgeExpiredPromos(admin);

    const expiresAt = new Date(Date.now() + durationDays * 86_400_000).toISOString();

    const { data: created, error: insertErr } = await admin
      .from('promo_posts')
      .insert({
        store_id: storeId,
        store_name: storeName,
        store_slug: storeSlug,
        store_whatsapp: storeWhatsapp,
        store_logo_url:
          storeLogoUrl && storeLogoUrl.startsWith('https://') ? storeLogoUrl : null,
        image_url: imageUrl,
        storage_path: storagePath,
        caption,
        promo_price: promoPrice,
        badge_text: badgeText,
        is_pinned: isPinned,
        is_active: isActive,
        sort_order: 0,
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (insertErr) throw insertErr;

    invalidateExploreCache();
    return NextResponse.json({ promo: created }, { status: 201 });
  } catch (err: unknown) {
    console.error('Error en POST /api/admin/promos:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al publicar la promoción' },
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

    const action = String(body.action || 'edit').trim();
    const admin = createAdminClient();

    if (action === 'reorder') {
      const orderedIds: string[] = Array.isArray(body.ordered_ids)
        ? body.ordered_ids.filter((x: unknown): x is string => typeof x === 'string' && UUID_REGEX.test(x))
        : [];

      if (orderedIds.length === 0) {
        return NextResponse.json({ error: 'Lista de orden inválida.' }, { status: 400 });
      }

      const { error: rpcErr } = await admin.rpc('batch_reorder_posts', {
        p_target: 'promo_posts',
        p_ids: orderedIds,
      });

      if (rpcErr) {
        await Promise.all(
          orderedIds.map((promoId, index) =>
            admin.from('promo_posts').update({ sort_order: index }).eq('id', promoId)
          )
        );
      }

      invalidateExploreCache();
      return NextResponse.json({ reordered: true });
    }

    const id = String(body.id || '').trim();
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }

    const { data: existing, error: fetchErr } = await admin
      .from('promo_posts')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Promoción no encontrada.' }, { status: 404 });
    }

    if (action === 'toggle_active') {
      const nextActive =
        typeof body.is_active === 'boolean' ? body.is_active : !existing.is_active;
      const { data: updated, error } = await admin
        .from('promo_posts')
        .update({ is_active: nextActive })
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;

      invalidateExploreCache();
      return NextResponse.json({ promo: updated });
    }

    if (action === 'toggle_pin') {
      const nextPinned =
        typeof body.is_pinned === 'boolean' ? body.is_pinned : !existing.is_pinned;
      const { data: updated, error } = await admin
        .from('promo_posts')
        .update({ is_pinned: nextPinned })
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;

      invalidateExploreCache();
      return NextResponse.json({ promo: updated });
    }

    if (action === 'renew') {
      const days = Math.min(60, Math.max(1, Number(body.duration_days) || PROMO_DURATION_DAYS));
      const nextExpires = new Date(Date.now() + days * 86_400_000).toISOString();
      const { data: updated, error } = await admin
        .from('promo_posts')
        .update({ expires_at: nextExpires, is_active: true })
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;

      invalidateExploreCache();
      return NextResponse.json({ promo: updated });
    }

    // Enviar / copiar una promo de Explorar hacia ¿Qué hacemos? en 1 clic
    if (action === 'send_to_que_hacemos') {
      const storagePath =
        existing.storage_path || extractStoragePathFromUrl(existing.image_url);
      const rawTitle = existing.badge_text
        ? `${existing.store_name} · ${existing.badge_text}`
        : existing.store_name;
      const cleanWp = normalizeWhatsapp(existing.store_whatsapp || '');
      const validWp = /^[0-9]{8,15}$/.test(cleanWp) ? cleanWp : null;

      const { data: createdFeed, error: feedErr } = await admin
        .from('admin_feed_posts')
        .insert({
          title: rawTitle.slice(0, 120),
          content: String(existing.caption || rawTitle).slice(0, 1500),
          image_urls: [existing.image_url],
          storage_paths: storagePath ? [storagePath] : [],
          author_label: String(existing.store_name || 'Carta App').slice(0, 60),
          store_id: existing.store_id,
          store_name: String(existing.store_name || '').slice(0, 80) || null,
          store_slug: existing.store_slug ? String(existing.store_slug).slice(0, 60) : null,
          store_whatsapp: validWp,
          store_logo_url:
            existing.store_logo_url && existing.store_logo_url.startsWith('https://')
              ? existing.store_logo_url
              : null,
          cta_label: existing.store_slug ? 'Ver carta digital' : null,
          badge_text: existing.badge_text ? String(existing.badge_text).slice(0, 30) : null,
          promo_price: existing.promo_price,
          is_pinned: false,
          is_active: true,
          sort_order: 0,
          created_by: auth.user.id,
        })
        .select('*')
        .single();

      if (feedErr) throw feedErr;

      invalidateFeedPostsCache();
      return NextResponse.json({ feedPost: createdFeed as AdminFeedPost });
    }

    // Edición completa: rotar local, cambiar imagen, texto, chapita o precio
    let storeId: string | null = existing.store_id;
    let storeName: string = existing.store_name;
    let storeSlug: string | null = existing.store_slug;
    let storeWhatsapp: string = existing.store_whatsapp;
    let storeLogoUrl: string | null = existing.store_logo_url;

    if (body.store_id !== undefined) {
      const rawSid = String(body.store_id || '').trim();
      if (UUID_REGEX.test(rawSid)) {
        const { data: s } = await admin
          .from('stores')
          .select('id, name, slug, whatsapp, logo_url')
          .eq('id', rawSid)
          .maybeSingle();
        if (s) {
          storeId = s.id;
          storeName = s.name;
          storeSlug = s.slug;
          storeWhatsapp = normalizeWhatsapp(s.whatsapp || '');
          storeLogoUrl = s.logo_url;
        }
      } else if (rawSid === '__UNLINK__' || !rawSid) {
        storeId = null;
      }
      // Nota: si rawSid === '__CUSTOM__' ("Mantener datos actuales"), se conserva existing.store_id
    }

    if (body.store_name !== undefined && (!storeId || body.store_id === '__UNLINK__')) {
      storeName = String(body.store_name || '').trim();
    }
    if (body.store_slug !== undefined && (!storeId || body.store_id === '__UNLINK__')) {
      storeSlug = String(body.store_slug || '').trim().toLowerCase() || null;
      if (storeSlug && !SLUG_REGEX.test(storeSlug)) {
        return NextResponse.json(
          { error: 'El slug del local solo admite letras minúsculas, números y guiones.' },
          { status: 400 }
        );
      }
    }
    if (body.store_whatsapp !== undefined && (!storeId || body.store_id === '__UNLINK__')) {
      storeWhatsapp = normalizeWhatsapp(String(body.store_whatsapp || ''));
    }

    if (storeName.length < 2 || storeName.length > 80) {
      return NextResponse.json({ error: 'Nombre del local inválido.' }, { status: 400 });
    }
    if (storeSlug && !SLUG_REGEX.test(storeSlug)) {
      return NextResponse.json(
        { error: 'El slug del local solo admite letras minúsculas, números y guiones.' },
        { status: 400 }
      );
    }
    if (!/^[0-9]{8,15}$/.test(storeWhatsapp)) {
      return NextResponse.json({ error: 'WhatsApp del local inválido.' }, { status: 400 });
    }

    const nextCaption =
      body.caption !== undefined ? String(body.caption || '').trim() : existing.caption;
    if (!nextCaption || nextCaption.length > 500) {
      return NextResponse.json(
        { error: 'La descripción es obligatoria (máx. 500 caracteres).' },
        { status: 400 }
      );
    }

    const nextBadge =
      body.badge_text !== undefined
        ? String(body.badge_text || '').trim().slice(0, 30) || null
        : existing.badge_text;

    const nextPrice =
      body.promo_price !== undefined
        ? body.promo_price === null || body.promo_price === ''
          ? null
          : Number(body.promo_price)
        : existing.promo_price !== null && existing.promo_price !== undefined
        ? Number(existing.promo_price)
        : null;

    if (nextPrice !== null && (!Number.isFinite(nextPrice) || nextPrice < 0)) {
      return NextResponse.json({ error: 'Precio promocional inválido.' }, { status: 400 });
    }

    const nextImageUrl =
      body.image_url !== undefined ? String(body.image_url || '').trim() : existing.image_url;
    if (!nextImageUrl.startsWith('https://') || nextImageUrl.length > 500) {
      return NextResponse.json({ error: 'Imagen HTTPS inválida.' }, { status: 400 });
    }

    const oldImageUrl = existing.image_url;
    const nextStoragePath = extractStoragePathFromUrl(nextImageUrl);

    const { data: updated, error: updErr } = await admin
      .from('promo_posts')
      .update({
        store_id: storeId,
        store_name: storeName,
        store_slug: storeSlug,
        store_whatsapp: storeWhatsapp,
        store_logo_url:
          storeLogoUrl && storeLogoUrl.startsWith('https://') ? storeLogoUrl : null,
        image_url: nextImageUrl,
        storage_path: nextStoragePath,
        caption: nextCaption,
        badge_text: nextBadge,
        promo_price: nextPrice,
        is_pinned: typeof body.is_pinned === 'boolean' ? body.is_pinned : existing.is_pinned,
        is_active: typeof body.is_active === 'boolean' ? body.is_active : existing.is_active,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (updErr) throw updErr;

    if (oldImageUrl && oldImageUrl !== nextImageUrl) {
      await safelyRemoveUnusedStoragePaths(admin, [oldImageUrl, existing.storage_path]);
    }

    invalidateExploreCache();
    return NextResponse.json({ promo: updated });
  } catch (err: unknown) {
    console.error('Error en PATCH /api/admin/promos:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al actualizar la promoción' },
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
    const action = searchParams.get('action');
    const id = (searchParams.get('id') || '').trim();

    const admin = createAdminClient();

    if (action === 'cleanup') {
      const cleaned = await purgeExpiredPromos(admin);
      invalidateExploreCache();
      return NextResponse.json({ cleaned });
    }

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID de publicación inválido.' }, { status: 400 });
    }

    const { data: existing } = await admin
      .from('promo_posts')
      .select('id, image_url, storage_path')
      .eq('id', id)
      .maybeSingle();

    if (existing) {
      await admin.from('promo_posts').delete().eq('id', id);
      await safelyRemoveUnusedStoragePaths(admin, [existing.storage_path, existing.image_url]);
    }

    invalidateExploreCache();
    return NextResponse.json({ deleted: true });
  } catch (err: unknown) {
    console.error('Error en DELETE /api/admin/promos:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al eliminar la promoción' },
      { status: 500 }
    );
  }
}
