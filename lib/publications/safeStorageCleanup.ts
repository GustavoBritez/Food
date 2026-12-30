import { extractStoragePathFromUrl } from '@/lib/storage';
import type { createAdminClient } from '@/lib/supabase/admin';

const BUCKET = 'menus';

/**
 * Elimina archivos del bucket `menus` ÚNICAMENTE si ya no están referenciados
 * en ninguna tabla activa (`promo_posts`, `admin_feed_posts`, `publication_requests` pendientes,
 * `stores.logo_url/cover_url` ni `products.photo_url/video_url`).
 *
 * Usa la RPC SQL `filter_orphaned_storage_paths` para evaluar directamente en PostgreSQL
 * sin sufrir el límite de 1.000 filas de PostgREST.
 *
 * IMPORTANTE: Invocar DESPUÉS de eliminar o actualizar el registro en la BD.
 */
export async function safelyRemoveUnusedStoragePaths(
  admin: ReturnType<typeof createAdminClient>,
  candidates: Array<string | null | undefined>
): Promise<string[]> {
  try {
    const normalizedCandidates = Array.from(
      new Set(
        candidates
          .map((item) => {
            if (!item) return null;
            const trimmed = item.trim();
            if (!trimmed) return null;
            if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
              return extractStoragePathFromUrl(trimmed);
            }
            return trimmed;
          })
          .filter((p): p is string => Boolean(p))
      )
    );

    if (normalizedCandidates.length === 0) return [];

    const { data: orphanedData, error: rpcError } = await admin.rpc(
      'filter_orphaned_storage_paths',
      { p_paths: normalizedCandidates }
    );

    if (rpcError) {
      console.warn('[SafeStorageCleanup] RPC no disponible, abortando borrado por seguridad:', rpcError.message);
      return [];
    }

    const orphaned = Array.isArray(orphanedData)
      ? (orphanedData as string[]).filter(Boolean)
      : [];

    if (orphaned.length > 0) {
      await admin.storage.from(BUCKET).remove(orphaned).catch(() => undefined);
    }

    return orphaned;
  } catch (err) {
    console.warn('[SafeStorageCleanup] Advertencia no bloqueante:', err);
    return [];
  }
}
