import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireSuperAdmin } from '@/lib/auth/admin';
import { DEMO_ADMIN_FEED_POSTS } from '@/lib/demo';
import { safelyRemoveUnusedStoragePaths } from '@/lib/publications/safeStorageCleanup';
import { extractStoragePathFromUrl } from '@/lib/storage';
import { createAdminClient } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import type { AdminFeedPost, PromoPost } from '@/lib/types';
import { normalizeWhatsapp } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FEED_SELECT =
  'id, title, content, image_urls, storage_paths, author_label, store_id, store_name, store_slug, store_whatsapp, store_logo_url, cta_label, badge_text, promo_price, is_pinned, is_active, sort_order, created_at, updated_at';

function validateImages(raw: unknown): { ok: true; urls: string[] } | { ok: false; error: string } {
  const arr = Array.isArray(raw) ? raw : [];
  if (arr.length > 3) {
    return { ok: false, error: 'Cada publicación admite un máximo de 3 fotos.' };
  }
  const urls = arr
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);

  for (const url of urls) {
    if (!url.startsWith('https://') || url.length > 500 || /\s/.test(url)) {
      return { ok: false, error: 'Todas las imágenes deben ser URLs HTTPS válidas.' };
    }
  }
  return { ok: true, urls };
}

export async function GET(req: Request) {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
      return NextResponse.json({ posts: DEMO_ADMIN_FEED_POSTS });
    }

    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope');

    // Modo Super-Admin: devuelve activas + pausadas en rotación + catálogo de locales para rotar/asociar
    if (scope === 'admin') {
      const auth = await requireSuperAdmin();
      if (!auth.authorized) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
      }

      const admin = createAdminClient();
      const [{ data: postsData, error }, { data: storesData }] = await Promise.all([
        admin
          .from('admin_feed_posts')
          .select(FEED_SELECT)
          .order('is_pinned', { ascending: false })
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: false })
          .limit(100),
        admin
          .from('stores')
          .select('id, name, slug, whatsapp, logo_url, subscription_status')
          .order('name', { ascending: true }),
      ]);

      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }

      const posts = ((postsData ?? []) as AdminFeedPost[]).map((p) => ({
        ...p,
        promo_price:
          p.promo_price !== null && p.promo_price !== undefined ? Number(p.promo_price) : null,
      }));

      return NextResponse.json({
        posts,
        stores: storesData ?? [],
      });
    }

    // Modo Público: solo publicaciones activas, respetando fijados y orden de rotación
    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from('admin_feed_posts')
      .select(
        'id, title, content, image_urls, author_label, store_id, store_name, store_slug, store_whatsapp, store_logo_url, cta_label, badge_text, promo_price, is_pinned, is_active, sort_order, created_at'
      )
      .eq('is_active', true)
      .order('is_pinned', { ascending: false })
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const posts = ((data ?? []) as AdminFeedPost[]).map((p) => ({
      ...p,
      promo_price:
        p.promo_price !== null && p.promo_price !== undefined ? Number(p.promo_price) : null,
    }));

    return NextResponse.json({ posts });
  } catch {
    return NextResponse.json({
      posts: process.env.NEXT_PUBLIC_SUPABASE_URL ? [] : DEMO_ADMIN_FEED_POSTS,
    });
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

    const title = body.title ? String(body.title).trim().slice(0, 120) : null;
    const content = String(body.content || '').trim();

    if (content.length < 1 || content.length > 1500) {
      return NextResponse.json(
        { error: 'El texto de la publicación es obligatorio (máx. 1500 caracteres).' },
        { status: 400 }
      );
    }

    const imgCheck = validateImages(body.image_urls);
    if (!imgCheck.ok) {
      return NextResponse.json({ error: imgCheck.error }, { status: 400 });
    }

    const badgeText = body.badge_text ? String(body.badge_text).trim().slice(0, 30) : null;
    const ctaLabel = body.cta_label ? String(body.cta_label).trim().slice(0, 40) : null;
    const promoPrice =
      body.promo_price !== undefined && body.promo_price !== null && body.promo_price !== ''
        ? Number(body.promo_price)
        : null;

    if (promoPrice !== null && (!Number.isFinite(promoPrice) || promoPrice < 0)) {
      return NextResponse.json({ error: 'Precio promocional inválido.' }, { status: 400 });
    }

    const isPinned = Boolean(body.is_pinned);
    const isActive = body.is_active !== undefined ? Boolean(body.is_active) : true;
    const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;

    const admin = createAdminClient();

    // Resolver datos del local si se vinculó un negocio (ej. "Dulcea Cafe") para rotación
    const rawStoreId = body.store_id ? String(body.store_id).trim() : '';
    let storeId: string | null = UUID_REGEX.test(rawStoreId) ? rawStoreId : null;
    let storeName: string | null = body.store_name
      ? String(body.store_name).trim().slice(0, 80) || null
      : null;
    let storeSlug: string | null = body.store_slug
      ? String(body.store_slug).trim().toLowerCase().slice(0, 60) || null
      : null;
    let storeWhatsapp: string | null = body.store_whatsapp
      ? normalizeWhatsapp(String(body.store_whatsapp))
      : null;
    let storeLogoUrl: string | null = body.store_logo_url
      ? String(body.store_logo_url).trim()
      : null;

    if (storeId) {
      const { data: dbStore } = await admin
        .from('stores')
        .select('id, name, slug, whatsapp, logo_url')
        .eq('id', storeId)
        .maybeSingle();

      if (dbStore) {
        storeName = dbStore.name;
        storeSlug = dbStore.slug;
        storeWhatsapp = normalizeWhatsapp(dbStore.whatsapp || '');
        storeLogoUrl = dbStore.logo_url;
      } else {
        storeId = null;
      }
    }

    if (storeWhatsapp && !/^[0-9]{8,15}$/.test(storeWhatsapp)) {
      storeWhatsapp = null;
    }
    if (storeLogoUrl && (!storeLogoUrl.startsWith('https://') || storeLogoUrl.length > 500)) {
      storeLogoUrl = null;
    }

    const authorLabel = body.author_label
      ? String(body.author_label).trim().slice(0, 60)
      : storeName || 'Carta App';

    const storagePaths = imgCheck.urls
      .map((u) => extractStoragePathFromUrl(u))
      .filter((p): p is string => Boolean(p));

    const { data: created, error } = await admin
      .from('admin_feed_posts')
      .insert({
        title,
        content,
        image_urls: imgCheck.urls,
        storage_paths: storagePaths,
        author_label: authorLabel || 'Carta App',
        store_id: storeId,
        store_name: storeName,
        store_slug: storeSlug,
        store_whatsapp: storeWhatsapp,
        store_logo_url: storeLogoUrl,
        cta_label: ctaLabel || (storeSlug ? 'Ver carta digital' : null),
        badge_text: badgeText,
        promo_price: promoPrice,
        is_pinned: isPinned,
        is_active: isActive,
        sort_order: sortOrder,
        created_by: auth.user.id,
      })
      .select(FEED_SELECT)
      .single();

    if (error) throw error;

    try {
      revalidatePath('/que-hacemos');
    } catch {
      /* noop */
    }

    return NextResponse.json({ post: created }, { status: 201 });
  } catch (err: unknown) {
    console.error('[Feed Posts POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo crear la publicación.' },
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

    // Reordenamiento por lote para rotar publicaciones instantáneamente
    if (action === 'reorder') {
      const orderedIds: string[] = Array.isArray(body.ordered_ids)
        ? body.ordered_ids.filter((x: unknown): x is string => typeof x === 'string' && UUID_REGEX.test(x))
        : [];

      if (orderedIds.length === 0) {
        return NextResponse.json({ error: 'Lista de orden inválida.' }, { status: 400 });
      }

      await Promise.all(
        orderedIds.map((postId, index) =>
          admin
            .from('admin_feed_posts')
            .update({ sort_order: index, updated_at: new Date().toISOString() })
            .eq('id', postId)
        )
      );

      try {
        revalidatePath('/que-hacemos');
      } catch {
        /* noop */
      }

      return NextResponse.json({ reordered: true });
    }

    const id = String(body.id || '').trim();
    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
    }

    const { data: existing, error: fetchErr } = await admin
      .from('admin_feed_posts')
      .select(FEED_SELECT)
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Publicación no encontrada.' }, { status: 404 });
    }

    if (action === 'toggle_active') {
      const nextActive =
        typeof body.is_active === 'boolean' ? body.is_active : !existing.is_active;
      const { data: updated, error } = await admin
        .from('admin_feed_posts')
        .update({ is_active: nextActive, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select(FEED_SELECT)
        .single();
      if (error) throw error;

      try {
        revalidatePath('/que-hacemos');
      } catch {
        /* noop */
      }
      return NextResponse.json({ post: updated });
    }

    if (action === 'toggle_pin') {
      const nextPinned =
        typeof body.is_pinned === 'boolean' ? body.is_pinned : !existing.is_pinned;
      const { data: updated, error } = await admin
        .from('admin_feed_posts')
        .update({ is_pinned: nextPinned, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select(FEED_SELECT)
        .single();
      if (error) throw error;

      try {
        revalidatePath('/que-hacemos');
      } catch {
        /* noop */
      }
      return NextResponse.json({ post: updated });
    }

    // Enviar / copiar una publicación de ¿Qué hacemos? hacia Explorar (15 días)
    if (action === 'send_to_explorar') {
      const primaryImg = Array.isArray(existing.image_urls) ? existing.image_urls[0] : null;
      if (!primaryImg) {
        return NextResponse.json(
          { error: 'La publicación necesita al menos 1 imagen para enviarse a Explorar.' },
          { status: 400 }
        );
      }

      let targetStoreName = existing.store_name || null;
      let targetStoreSlug = existing.store_slug || null;
      let targetStoreWp = existing.store_whatsapp || null;
      let targetStoreLogo = existing.store_logo_url || null;
      const targetStoreId = existing.store_id || null;

      if (targetStoreId) {
        const { data: s } = await admin
          .from('stores')
          .select('name, slug, whatsapp, logo_url')
          .eq('id', targetStoreId)
          .maybeSingle();
        if (s) {
          targetStoreName = s.name;
          targetStoreSlug = s.slug;
          targetStoreWp = normalizeWhatsapp(s.whatsapp || '');
          targetStoreLogo = s.logo_url;
        }
      }

      if (!targetStoreName || !targetStoreWp || !/^[0-9]{8,15}$/.test(targetStoreWp)) {
        return NextResponse.json(
          {
            error:
              'Asociá primero un local con WhatsApp válido a esta publicación para poder enviarla a Explorar.',
          },
          { status: 400 }
        );
      }

      const expiresAt = new Date(Date.now() + 15 * 86_400_000).toISOString();
      const { data: createdPromo, error: promoErr } = await admin
        .from('promo_posts')
        .insert({
          store_id: targetStoreId,
          store_name: targetStoreName,
          store_slug: targetStoreSlug,
          store_whatsapp: targetStoreWp,
          store_logo_url: targetStoreLogo,
          image_url: primaryImg,
          storage_path: extractStoragePathFromUrl(primaryImg),
          caption: String(existing.content || existing.title || '').slice(0, 500),
          promo_price: existing.promo_price ?? null,
          badge_text: existing.badge_text ?? null,
          is_pinned: false,
          is_active: true,
          sort_order: 0,
          expires_at: expiresAt,
        })
        .select('*')
        .single();

      if (promoErr) throw promoErr;

      try {
        revalidatePath('/menu-principal');
      } catch {
        /* noop */
      }

      return NextResponse.json({ promo: createdPromo as PromoPost });
    }

    // Edición completa: cambiar de local, rotar contenido, fotos, chapita o precio
    const nextTitle =
      body.title !== undefined
        ? String(body.title || '').trim().slice(0, 120) || null
        : existing.title;
    const nextContent =
      body.content !== undefined ? String(body.content || '').trim() : existing.content;

    if (!nextContent || nextContent.length > 1500) {
      return NextResponse.json(
        { error: 'El texto es obligatorio (máx. 1500 caracteres).' },
        { status: 400 }
      );
    }

    let nextImageUrls: string[] = Array.isArray(existing.image_urls) ? existing.image_urls : [];
    if (body.image_urls !== undefined) {
      const imgCheck = validateImages(body.image_urls);
      if (!imgCheck.ok) {
        return NextResponse.json({ error: imgCheck.error }, { status: 400 });
      }
      nextImageUrls = imgCheck.urls;
    }

    let storeId: string | null = existing.store_id ?? null;
    let storeName: string | null = existing.store_name ?? null;
    let storeSlug: string | null = existing.store_slug ?? null;
    let storeWhatsapp: string | null = existing.store_whatsapp ?? null;
    let storeLogoUrl: string | null = existing.store_logo_url ?? null;

    if (body.store_id !== undefined) {
      const rawSid = String(body.store_id || '').trim();
      if (!rawSid || rawSid === '__NONE__') {
        storeId = null;
        storeName = null;
        storeSlug = null;
        storeWhatsapp = null;
        storeLogoUrl = null;
      } else if (UUID_REGEX.test(rawSid)) {
        const { data: s } = await admin
          .from('stores')
          .select('id, name, slug, whatsapp, logo_url')
          .eq('id', rawSid)
          .maybeSingle();
        if (s) {
          storeId = s.id;
          storeName = s.name;
          storeSlug = s.slug;
          const wp = normalizeWhatsapp(s.whatsapp || '');
          storeWhatsapp = /^[0-9]{8,15}$/.test(wp) ? wp : null;
          storeLogoUrl = s.logo_url;
        }
      }
    }

    const nextAuthorLabel =
      body.author_label !== undefined
        ? String(body.author_label || '').trim().slice(0, 60) || storeName || 'Carta App'
        : storeId && storeName && existing.store_id !== storeId
        ? storeName
        : existing.author_label;

    const nextCtaLabel =
      body.cta_label !== undefined
        ? String(body.cta_label || '').trim().slice(0, 40) || null
        : storeSlug
        ? existing.cta_label || 'Ver carta digital'
        : null;

    const nextBadge =
      body.badge_text !== undefined
        ? String(body.badge_text || '').trim().slice(0, 30) || null
        : existing.badge_text ?? null;

    const nextPrice =
      body.promo_price !== undefined
        ? body.promo_price === null || body.promo_price === ''
          ? null
          : Number(body.promo_price)
        : existing.promo_price ?? null;

    if (nextPrice !== null && (!Number.isFinite(nextPrice) || nextPrice < 0)) {
      return NextResponse.json({ error: 'Precio inválido.' }, { status: 400 });
    }

    const nextStoragePaths = nextImageUrls
      .map((u) => extractStoragePathFromUrl(u))
      .filter((p): p is string => Boolean(p));

    const previousUrls: string[] = Array.isArray(existing.image_urls) ? existing.image_urls : [];
    const removedUrls = previousUrls.filter((u) => !nextImageUrls.includes(u));

    const { data: updated, error: updErr } = await admin
      .from('admin_feed_posts')
      .update({
        title: nextTitle,
        content: nextContent,
        image_urls: nextImageUrls,
        storage_paths: nextStoragePaths,
        author_label: nextAuthorLabel,
        store_id: storeId,
        store_name: storeName,
        store_slug: storeSlug,
        store_whatsapp: storeWhatsapp,
        store_logo_url: storeLogoUrl,
        cta_label: nextCtaLabel,
        badge_text: nextBadge,
        promo_price: nextPrice,
        is_pinned: typeof body.is_pinned === 'boolean' ? body.is_pinned : existing.is_pinned,
        is_active: typeof body.is_active === 'boolean' ? body.is_active : existing.is_active,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select(FEED_SELECT)
      .single();

    if (updErr) throw updErr;

    if (removedUrls.length > 0) {
      await safelyRemoveUnusedStoragePaths(admin, removedUrls);
    }

    try {
      revalidatePath('/que-hacemos');
    } catch {
      /* noop */
    }

    return NextResponse.json({ post: updated });
  } catch (err: unknown) {
    console.error('[Feed Posts PATCH] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo actualizar la publicación.' },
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
    const { data: existing } = await admin
      .from('admin_feed_posts')
      .select('id, image_urls, storage_paths')
      .eq('id', id)
      .maybeSingle();

    if (existing) {
      const candidates: string[] = [
        ...(Array.isArray(existing.storage_paths) ? existing.storage_paths : []),
        ...(Array.isArray(existing.image_urls) ? existing.image_urls : []),
      ];
      await admin.from('admin_feed_posts').delete().eq('id', id);
      await safelyRemoveUnusedStoragePaths(admin, candidates);
    }

    try {
      revalidatePath('/que-hacemos');
    } catch {
      /* noop */
    }

    return NextResponse.json({ deleted: true });
  } catch (err: unknown) {
    console.error('[Feed Posts DELETE] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo eliminar la publicación.' },
      { status: 500 }
    );
  }
}
