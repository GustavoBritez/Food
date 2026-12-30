import { NextResponse } from 'next/server';
import { isSuperAdminUser, requireSuperAdmin } from '@/lib/auth/admin';
import { invalidateExploreCache, invalidateFeedPostsCache } from '@/lib/cache/tags';
import { safelyRemoveUnusedStoragePaths } from '@/lib/publications/safeStorageCleanup';
import { extractStoragePathFromUrl } from '@/lib/storage';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import type {
  AdminFeedPost,
  PromoPost,
  PublicationRequest,
  PublicationTargetFeed,
} from '@/lib/types';
import { normalizeWhatsapp } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_TARGETS = new Set<PublicationTargetFeed>(['explorar', 'que_hacemos', 'ambos']);
const MAX_PENDING_PER_STORE = 5;
const DEFAULT_PROMO_DAYS = 15;

type StoreSummary = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string;
  logo_url: string | null;
  created_by?: string | null;
};

function sanitizeImageUrls(
  raw: unknown,
  maxImages = 3
): { ok: true; urls: string[] } | { ok: false; error: string } {
  const list = Array.isArray(raw) ? raw : [];
  const urls = list
    .map((u) => (typeof u === 'string' ? u.trim() : ''))
    .filter(Boolean);

  if (urls.length < 1 || urls.length > maxImages) {
    return {
      ok: false,
      error:
        maxImages === 1
          ? 'Para Explorar debés subir 1 única imagen principal.'
          : `Subí entre 1 y ${maxImages} imágenes para la solicitud.`,
    };
  }

  for (const url of urls) {
    if (!url.startsWith('https://') || url.length > 500 || /\s/.test(url)) {
      return { ok: false, error: 'Todas las imágenes deben ser URLs HTTPS válidas.' };
    }
  }

  return { ok: true, urls };
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    const scope = searchParams.get('scope');

    // Vista global Super-Admin: bandeja completa de tickets con filtros y contadores
    if (scope === 'admin') {
      const auth = await requireSuperAdmin();
      if (!auth.authorized) {
        return NextResponse.json({ error: auth.error }, { status: auth.status });
      }

      const admin = createAdminClient();
      const [{ data: requestsData, error: reqErr }, { data: storesData }] = await Promise.all([
        admin
          .from('publication_requests')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200),
        admin
          .from('stores')
          .select('id, name, slug, whatsapp, logo_url')
          .order('name', { ascending: true }),
      ]);

      if (reqErr) throw reqErr;

      const storeMap = new Map<string, StoreSummary>();
      for (const s of (storesData ?? []) as StoreSummary[]) {
        storeMap.set(s.id, s);
      }

      const requests: PublicationRequest[] = ((requestsData ?? []) as PublicationRequest[]).map(
        (r) => ({
          ...r,
          promo_price:
            r.promo_price !== null && r.promo_price !== undefined ? Number(r.promo_price) : null,
          store: storeMap.get(r.store_id) ?? null,
        })
      );

      const counts = {
        pending: requests.filter((r) => r.status === 'pending').length,
        approved: requests.filter((r) => r.status === 'approved').length,
        rejected: requests.filter((r) => r.status === 'rejected').length,
      };

      return NextResponse.json({
        requests,
        counts,
        stores: storesData ?? [],
      });
    }

    // Vista dueño de negocio: listar únicamente los tickets propios
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const storeIdFilter = (searchParams.get('storeId') || '').trim();

    let query = supabase
      .from('publication_requests')
      .select('*')
      .eq('created_by', user.id)
      .order('created_at', { ascending: false })
      .limit(50);

    if (storeIdFilter && UUID_REGEX.test(storeIdFilter)) {
      query = query.eq('store_id', storeIdFilter);
    }

    const [{ data: requestsData, error: reqErr }, { data: myStores }] = await Promise.all([
      query,
      supabase
        .from('stores')
        .select('id, name, slug, whatsapp, logo_url')
        .eq('created_by', user.id),
    ]);

    if (reqErr) throw reqErr;

    const storeMap = new Map<string, StoreSummary>();
    for (const s of (myStores ?? []) as StoreSummary[]) {
      storeMap.set(s.id, s);
    }

    const requests: PublicationRequest[] = ((requestsData ?? []) as PublicationRequest[]).map(
      (r) => ({
        ...r,
        promo_price:
          r.promo_price !== null && r.promo_price !== undefined ? Number(r.promo_price) : null,
        store: storeMap.get(r.store_id) ?? null,
      })
    );

    return NextResponse.json({ requests });
  } catch (err: unknown) {
    console.error('[Publication Requests GET] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al obtener solicitudes.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'Iniciá sesión para enviar una solicitud.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body) {
      return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
    }

    const storeId = String(body.store_id || '').trim();
    if (!UUID_REGEX.test(storeId)) {
      return NextResponse.json({ error: 'Seleccioná un negocio válido.' }, { status: 400 });
    }

    const rawTarget = String(body.target_feed || 'explorar').trim() as PublicationTargetFeed;
    const targetFeed: PublicationTargetFeed = VALID_TARGETS.has(rawTarget)
      ? rawTarget
      : 'explorar';

    const title = body.title ? String(body.title).trim().slice(0, 120) : null;
    const caption = String(body.caption || '').trim();
    const badgeText = body.badge_text ? String(body.badge_text).trim().slice(0, 30) : null;
    const promoPrice =
      body.promo_price !== undefined && body.promo_price !== null && body.promo_price !== ''
        ? Number(body.promo_price)
        : null;

    if (caption.length < 3 || caption.length > 1000) {
      return NextResponse.json(
        { error: 'Describí la promoción o novedad (entre 3 y 1000 caracteres).' },
        { status: 400 }
      );
    }

    if (promoPrice !== null && (!Number.isFinite(promoPrice) || promoPrice < 0)) {
      return NextResponse.json({ error: 'El precio promocional es inválido.' }, { status: 400 });
    }

    const maxImages = targetFeed === 'explorar' ? 1 : 3;
    const imgCheck = sanitizeImageUrls(body.image_urls, maxImages);
    if (!imgCheck.ok) {
      return NextResponse.json({ error: imgCheck.error }, { status: 400 });
    }

    const admin = createAdminClient();

    // Verificar propiedad estricta del negocio (anti-IDOR)
    const { data: ownedStore, error: storeErr } = await admin
      .from('stores')
      .select('id, name, slug, whatsapp, logo_url, created_by')
      .eq('id', storeId)
      .maybeSingle();

    if (storeErr || !ownedStore || ownedStore.created_by !== user.id) {
      return NextResponse.json(
        { error: 'No tenés permisos para enviar solicitudes en nombre de este negocio.' },
        { status: 403 }
      );
    }

    // Límite anti-spam de tickets pendientes por negocio
    const { count: pendingCount } = await admin
      .from('publication_requests')
      .select('id', { count: 'exact', head: true })
      .eq('store_id', storeId)
      .eq('status', 'pending');

    if ((pendingCount ?? 0) >= MAX_PENDING_PER_STORE) {
      return NextResponse.json(
        {
          error: `Ya tenés ${MAX_PENDING_PER_STORE} solicitudes pendientes de revisión para ${ownedStore.name}. Esperá a que un administrador las atienda o cancelá una anterior.`,
        },
        { status: 429 }
      );
    }

    const storagePaths = imgCheck.urls
      .map((u) => extractStoragePathFromUrl(u))
      .filter((p): p is string => Boolean(p));

    const { data: created, error: insertErr } = await admin
      .from('publication_requests')
      .insert({
        store_id: storeId,
        created_by: user.id,
        target_feed: targetFeed,
        title: title || null,
        caption,
        image_urls: imgCheck.urls,
        storage_paths: storagePaths,
        promo_price: promoPrice,
        badge_text: badgeText || null,
        status: 'pending',
      })
      .select('*')
      .single();

    if (insertErr) throw insertErr;

    const enriched: PublicationRequest = {
      ...(created as PublicationRequest),
      promo_price:
        created.promo_price !== null && created.promo_price !== undefined
          ? Number(created.promo_price)
          : null,
      store: {
        id: ownedStore.id,
        name: ownedStore.name,
        slug: ownedStore.slug,
        whatsapp: ownedStore.whatsapp,
        logo_url: ownedStore.logo_url,
      },
    };

    return NextResponse.json({ request: enriched }, { status: 201 });
  } catch (err: unknown) {
    console.error('[Publication Requests POST] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo enviar la solicitud.' },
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
    const action = String(body.action || '').trim();

    if (!UUID_REGEX.test(id)) {
      return NextResponse.json({ error: 'ID de ticket inválido.' }, { status: 400 });
    }
    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ error: 'Acción inválida.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: existing, error: fetchErr } = await admin
      .from('publication_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'La solicitud no existe.' }, { status: 404 });
    }

    const { data: store } = await admin
      .from('stores')
      .select('id, name, slug, whatsapp, logo_url')
      .eq('id', existing.store_id)
      .maybeSingle();

    const adminNotes =
      body.admin_notes !== undefined && body.admin_notes !== null
        ? String(body.admin_notes).trim().slice(0, 500) || null
        : existing.admin_notes ?? null;

    if (action === 'reject') {
      const { data: rejected, error: rejErr } = await admin
        .from('publication_requests')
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

      // Al ya no estar en status = 'pending', liberamos de Storage las fotos no usadas en ningún otro lado
      await safelyRemoveUnusedStoragePaths(admin, [
        ...(Array.isArray(existing.storage_paths) ? existing.storage_paths : []),
        ...(Array.isArray(existing.image_urls) ? existing.image_urls : []),
      ]);

      return NextResponse.json({
        request: {
          ...(rejected as PublicationRequest),
          store: store ?? null,
        },
      });
    }

    // Acción: APPROVE (publicación inmediata en Explorar, ¿Qué hacemos? o Ambos)
    if (existing.status === 'approved' && !body.republish) {
      return NextResponse.json(
        { error: 'Este ticket ya fue aprobado y publicado.' },
        { status: 409 }
      );
    }

    if (!store) {
      return NextResponse.json(
        { error: 'El negocio asociado a este ticket ya no existe.' },
        { status: 400 }
      );
    }

    const rawTarget = String(body.target_feed || existing.target_feed || 'explorar').trim() as PublicationTargetFeed;
    const targetFeed: PublicationTargetFeed = VALID_TARGETS.has(rawTarget)
      ? rawTarget
      : 'explorar';

    const finalTitle =
      body.title !== undefined
        ? String(body.title || '').trim().slice(0, 120) || null
        : existing.title ?? null;

    const finalCaption = (
      body.caption !== undefined ? String(body.caption || '').trim() : String(existing.caption || '').trim()
    ).slice(0, 1000);

    if (!finalCaption) {
      return NextResponse.json({ error: 'El texto de la publicación no puede estar vacío.' }, { status: 400 });
    }

    const finalBadge =
      body.badge_text !== undefined
        ? String(body.badge_text || '').trim().slice(0, 30) || null
        : existing.badge_text ?? null;

    const finalPrice =
      body.promo_price !== undefined
        ? body.promo_price === null || body.promo_price === ''
          ? null
          : Number(body.promo_price)
        : existing.promo_price !== null && existing.promo_price !== undefined
        ? Number(existing.promo_price)
        : null;

    if (finalPrice !== null && (!Number.isFinite(finalPrice) || finalPrice < 0)) {
      return NextResponse.json({ error: 'Precio promocional inválido.' }, { status: 400 });
    }

    const imgCheck = sanitizeImageUrls(
      body.image_urls !== undefined ? body.image_urls : existing.image_urls,
      3
    );
    if (!imgCheck.ok) {
      return NextResponse.json({ error: imgCheck.error }, { status: 400 });
    }

    const isPinned = Boolean(body.is_pinned);
    const rawDays = Number(body.duration_days) || DEFAULT_PROMO_DAYS;
    const durationDays = Math.min(60, Math.max(1, rawDays));
    const ctaLabel = body.cta_label
      ? String(body.cta_label).trim().slice(0, 40)
      : 'Ver carta digital';

    const cleanWhatsapp = normalizeWhatsapp(store.whatsapp || '');
    const validWhatsapp = /^[0-9]{8,15}$/.test(cleanWhatsapp) ? cleanWhatsapp : null;

    if ((targetFeed === 'explorar' || targetFeed === 'ambos') && !validWhatsapp) {
      return NextResponse.json(
        {
          error: `El local ${store.name} no tiene un WhatsApp válido configurado (8 a 15 dígitos) para recibir pedidos en Explorar.`,
        },
        { status: 400 }
      );
    }

    // 0. Reserva atómica del ticket antes de insertar publicaciones para evitar duplicados ante doble clic
    const reviewedAtIso = new Date().toISOString();
    let claimQuery = admin
      .from('publication_requests')
      .update({
        status: 'approved',
        reviewed_at: reviewedAtIso,
        reviewed_by: auth.user.id,
      })
      .eq('id', id);

    if (!body.republish) {
      claimQuery = claimQuery.neq('status', 'approved');
    }

    const { data: claimed } = await claimQuery.select('id').maybeSingle();
    if (!claimed) {
      return NextResponse.json(
        { error: 'Este ticket ya fue aprobado y publicado.' },
        { status: 409 }
      );
    }

    let createdPromo: PromoPost | null = null;
    let createdFeedPost: AdminFeedPost | null = null;

    try {
      // 1. Publicar en Explorar (/menu-principal)
      if (targetFeed === 'explorar' || targetFeed === 'ambos') {
        const primaryImage = imgCheck.urls[0];
        const expiresAt = new Date(Date.now() + durationDays * 86_400_000).toISOString();

        const { data: promoRow, error: promoErr } = await admin
          .from('promo_posts')
          .insert({
            store_id: store.id,
            store_name: store.name,
            store_slug: store.slug,
            store_whatsapp: validWhatsapp!,
            store_logo_url: store.logo_url,
            image_url: primaryImage,
            storage_path: extractStoragePathFromUrl(primaryImage),
            caption: finalCaption.slice(0, 500),
            promo_price: finalPrice,
            badge_text: finalBadge,
            is_pinned: isPinned,
            is_active: true,
            sort_order: 0,
            expires_at: expiresAt,
          })
          .select('*')
          .single();

        if (promoErr) throw promoErr;
        createdPromo = promoRow as PromoPost;
      }

      // 2. Publicar en ¿Qué hacemos? (/que-hacemos) con hasta 3 fotos y local asociado
      if (targetFeed === 'que_hacemos' || targetFeed === 'ambos') {
        const storagePaths = imgCheck.urls
          .map((u) => extractStoragePathFromUrl(u))
          .filter((p): p is string => Boolean(p));

        const { data: feedRow, error: feedErr } = await admin
          .from('admin_feed_posts')
          .insert({
            title: finalTitle,
            content: finalCaption,
            image_urls: imgCheck.urls,
            storage_paths: storagePaths,
            author_label: String(store.name || 'Carta App').slice(0, 60),
            store_id: store.id,
            store_name: String(store.name || '').slice(0, 80) || null,
            store_slug: store.slug ? String(store.slug).slice(0, 60) : null,
            store_whatsapp: validWhatsapp,
            store_logo_url: store.logo_url,
            cta_label: ctaLabel,
            badge_text: finalBadge,
            promo_price: finalPrice,
            is_pinned: isPinned,
            is_active: true,
            sort_order: 0,
            created_by: auth.user.id,
          })
          .select('*')
          .single();

        if (feedErr) throw feedErr;
        createdFeedPost = feedRow as AdminFeedPost;
      }
    } catch (publishErr) {
      // Revertir reserva si alguno de los inserts falla para mantener consistencia transaccional
      if (createdPromo?.id) {
        await admin.from('promo_posts').delete().eq('id', createdPromo.id);
      }
      await admin
        .from('publication_requests')
        .update({
          status: existing.status,
          reviewed_at: existing.reviewed_at,
          reviewed_by: existing.reviewed_by,
        })
        .eq('id', id);
      throw publishErr;
    }

    // 3. Vincular publicaciones creadas y metadatos finales del ticket aprobado
    const { data: updatedReq, error: updErr } = await admin
      .from('publication_requests')
      .update({
        status: 'approved',
        target_feed: targetFeed,
        title: finalTitle,
        caption: finalCaption,
        image_urls: imgCheck.urls,
        badge_text: finalBadge,
        promo_price: finalPrice,
        admin_notes: adminNotes,
        reviewed_at: reviewedAtIso,
        reviewed_by: auth.user.id,
        published_promo_id: createdPromo?.id ?? existing.published_promo_id ?? null,
        published_feed_id: createdFeedPost?.id ?? existing.published_feed_id ?? null,
      })
      .eq('id', id)
      .select('*')
      .single();

    if (updErr) throw updErr;

    if (createdPromo) invalidateExploreCache();
    if (createdFeedPost) invalidateFeedPostsCache();

    return NextResponse.json({
      request: {
        ...(updatedReq as PublicationRequest),
        store,
      },
      promo: createdPromo,
      feedPost: createdFeedPost,
    });
  } catch (err: unknown) {
    console.error('[Publication Requests PATCH] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo procesar el ticket.' },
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
      .from('publication_requests')
      .select('id, created_by, status, image_urls, storage_paths')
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
          { error: 'Solo podés cancelar solicitudes que aún estén pendientes.' },
          { status: 400 }
        );
      }
    }

    const candidatePaths: string[] = [
      ...(Array.isArray(existing.storage_paths) ? existing.storage_paths : []),
      ...(Array.isArray(existing.image_urls) ? existing.image_urls : []),
    ];

    await admin.from('publication_requests').delete().eq('id', id);
    await safelyRemoveUnusedStoragePaths(admin, candidatePaths);

    return NextResponse.json({ deleted: true });
  } catch (err: unknown) {
    console.error('[Publication Requests DELETE] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo eliminar la solicitud.' },
      { status: 500 }
    );
  }
}
