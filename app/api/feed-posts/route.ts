import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { requireSuperAdmin } from '@/lib/auth/admin';
import { DEMO_ADMIN_FEED_POSTS } from '@/lib/demo';
import { extractStoragePathFromUrl } from '@/lib/storage';
import { createAdminClient } from '@/lib/supabase/admin';
import { createPublicClient } from '@/lib/supabase/public';
import type { AdminFeedPost } from '@/lib/types';

export const dynamic = 'force-dynamic';

const BUCKET = 'menus';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET() {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
      return NextResponse.json({ posts: DEMO_ADMIN_FEED_POSTS });
    }

    const supabase = createPublicClient();
    const { data, error } = await supabase
      .from('admin_feed_posts')
      .select('id, title, content, image_urls, author_label, created_at')
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      return NextResponse.json({ posts: DEMO_ADMIN_FEED_POSTS });
    }

    const posts = (data ?? []) as AdminFeedPost[];
    return NextResponse.json({
      posts: posts.length > 0 ? posts : DEMO_ADMIN_FEED_POSTS,
    });
  } catch {
    return NextResponse.json({ posts: DEMO_ADMIN_FEED_POSTS });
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
    const authorLabel = body.author_label
      ? String(body.author_label).trim().slice(0, 60)
      : 'Carta App';

    const rawImages: unknown[] = Array.isArray(body.image_urls) ? body.image_urls : [];
    if (rawImages.length > 3) {
      return NextResponse.json(
        { error: 'Cada publicación admite un máximo de 3 fotos.' },
        { status: 400 }
      );
    }

    const imageUrls = rawImages
      .map((u) => (typeof u === 'string' ? u.trim() : ''))
      .filter(Boolean);

    for (const url of imageUrls) {
      if (!url.startsWith('https://') || url.length > 500) {
        return NextResponse.json(
          { error: 'Todas las imágenes deben ser URLs HTTPS válidas.' },
          { status: 400 }
        );
      }
    }

    if (content.length < 1 || content.length > 1500) {
      return NextResponse.json(
        { error: 'El texto de la publicación es obligatorio (máx. 1500 caracteres).' },
        { status: 400 }
      );
    }

    const storagePaths = imageUrls
      .map((u) => extractStoragePathFromUrl(u))
      .filter((p): p is string => Boolean(p));

    const admin = createAdminClient();
    const { data: created, error } = await admin
      .from('admin_feed_posts')
      .insert({
        title,
        content,
        image_urls: imageUrls,
        storage_paths: storagePaths,
        author_label: authorLabel || 'Carta App',
        created_by: auth.user.id,
      })
      .select('id, title, content, image_urls, author_label, created_at')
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
      const pathsFromCol = Array.isArray(existing.storage_paths) ? existing.storage_paths : [];
      const pathsFromUrls = Array.isArray(existing.image_urls)
        ? existing.image_urls
            .map((u: string) => extractStoragePathFromUrl(u))
            .filter((p): p is string => Boolean(p))
        : [];
      const toRemove = Array.from(new Set([...pathsFromCol, ...pathsFromUrls]));
      if (toRemove.length > 0) {
        await admin.storage.from(BUCKET).remove(toRemove).catch(() => undefined);
      }
      await admin.from('admin_feed_posts').delete().eq('id', id);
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
