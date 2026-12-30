import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { invalidateExploreCache, invalidateGastroMapCache } from '@/lib/cache/tags';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { SLUG_REGEX } from '@/lib/utils';

/**
 * Invalida la caché ISR del menú público después de que el dueño edita.
 * Body opcional: { previousSlug } para limpiar la URL vieja si cambió el slug,
 * verificando estrictamente que no pertenezca a otro dueño (anti-Cache-Busting).
 */
export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  const { data: stores } = await supabase
    .from('stores')
    .select('slug')
    .eq('created_by', user.id);

  if (!stores || stores.length === 0) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as { previousSlug?: unknown };
  const ownedSlugs = new Set<string>(stores.map((s) => String(s.slug)));
  const slugsToRevalidate = new Set<string>(ownedSlugs);

  if (
    typeof body.previousSlug === 'string' &&
    SLUG_REGEX.test(body.previousSlug) &&
    !ownedSlugs.has(body.previousSlug)
  ) {
    try {
      const admin = createAdminClient();
      const { data: existingOther } = await admin
        .from('stores')
        .select('created_by')
        .eq('slug', body.previousSlug)
        .maybeSingle();

      // Solo invalidamos previousSlug si quedó libre (fue renombrado) o pertenece al mismo dueño
      if (!existingOther || existingOther.created_by === user.id) {
        slugsToRevalidate.add(body.previousSlug);
      }
    } catch {
      /* si no está disponible admin client en local, omitimos previousSlug externo por seguridad */
    }
  }

  slugsToRevalidate.forEach((slug) => {
    revalidatePath(`/p/${slug}`);
    revalidatePath(`/p/${slug}/pdf`);
    revalidatePath(`/p/${slug}/manifest.webmanifest`);
  });

  invalidateExploreCache();
  invalidateGastroMapCache();

  return NextResponse.json({ revalidated: Array.from(slugsToRevalidate) });
}
