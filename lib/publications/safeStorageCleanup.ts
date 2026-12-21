import { extractStoragePathFromUrl } from '@/lib/storage';
import type { createAdminClient } from '@/lib/supabase/admin';

const BUCKET = 'menus';

/**
 * Elimina archivos del bucket `menus` ÚNICAMENTE si ya no están referenciados
 * por ninguna publicación vigente en `promo_posts`, `admin_feed_posts`
 * ni por tickets pendientes en `publication_requests`.
 *
 * IMPORTANTE: Debe invocarse DESPUÉS de eliminar o actualizar la fila en la BD.
 */
export async function safelyRemoveUnusedStoragePaths(
  admin: ReturnType<typeof createAdminClient>,
  candidates: Array<string | null | undefined>
): Promise<void> {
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

    if (normalizedCandidates.length === 0) return;

    const [promosRes, feedRes, requestsRes] = await Promise.all([
      admin.from('promo_posts').select('image_url, storage_path'),
      admin.from('admin_feed_posts').select('image_urls, storage_paths'),
      admin
        .from('publication_requests')
        .select('image_urls, storage_paths')
        .eq('status', 'pending'),
    ]);

    const inUse = new Set<string>();

    for (const row of promosRes.data ?? []) {
      if (row.storage_path) inUse.add(row.storage_path);
      const fromUrl = extractStoragePathFromUrl(row.image_url);
      if (fromUrl) inUse.add(fromUrl);
    }

    for (const row of feedRes.data ?? []) {
      if (Array.isArray(row.storage_paths)) {
        row.storage_paths.forEach((p: string) => p && inUse.add(p));
      }
      if (Array.isArray(row.image_urls)) {
        row.image_urls.forEach((u: string) => {
          const p = extractStoragePathFromUrl(u);
          if (p) inUse.add(p);
        });
      }
    }

    for (const row of requestsRes.data ?? []) {
      if (Array.isArray(row.storage_paths)) {
        row.storage_paths.forEach((p: string) => p && inUse.add(p));
      }
      if (Array.isArray(row.image_urls)) {
        row.image_urls.forEach((u: string) => {
          const p = extractStoragePathFromUrl(u);
          if (p) inUse.add(p);
        });
      }
    }

    const orphaned = normalizedCandidates.filter((p) => !inUse.has(p));
    if (orphaned.length > 0) {
      await admin.storage.from(BUCKET).remove(orphaned).catch(() => undefined);
    }
  } catch (err) {
    console.warn('[SafeStorageCleanup] Advertencia no bloqueante:', err);
  }
}
