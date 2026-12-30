import { NextResponse } from 'next/server';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { safelyRemoveUnusedStoragePaths } from '@/lib/publications/safeStorageCleanup';
import { extractStoragePathFromUrl } from '@/lib/storage';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

/**
 * Endpoint autenticado para limpiar archivos temporales o reemplazados del bucket `menus`
 * verificando previamente en PostgreSQL que no estén referenciados en cartas, tiendas ni promos.
 */
export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const rawList: unknown[] = Array.isArray(body?.urls) ? body.urls : [];
    if (rawList.length === 0) {
      return NextResponse.json({ removed: [] });
    }

    const isAdmin = isSuperAdminUser(user);
    const userPrefix = `${user.id}/`;

    const allowedPaths = rawList
      .slice(0, 30)
      .map((item) => {
        if (typeof item !== 'string') return null;
        const trimmed = item.trim();
        if (!trimmed) return null;
        const path =
          trimmed.startsWith('http://') || trimmed.startsWith('https://')
            ? extractStoragePathFromUrl(trimmed)
            : trimmed;
        if (!path) return null;
        // Cada dueño solo puede solicitar limpieza sobre su propia carpeta /{uid}/
        if (!isAdmin && !path.startsWith(userPrefix)) return null;
        return path;
      })
      .filter((p): p is string => Boolean(p));

    if (allowedPaths.length === 0) {
      return NextResponse.json({ removed: [] });
    }

    const admin = createAdminClient();
    const removed = await safelyRemoveUnusedStoragePaths(admin, allowedPaths);
    return NextResponse.json({ removed });
  } catch {
    return NextResponse.json({ removed: [] });
  }
}
