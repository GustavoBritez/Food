import { revalidatePath, revalidateTag } from 'next/cache';

/**
 * Etiquetas centrales de caché en servidor (Next.js Data Cache)
 * para respuestas instantáneas en rutas públicas con invalidación inmediata al editar.
 */
export const CACHE_TAGS = {
  EXPLORE: 'explore-data',
  FEED_POSTS: 'feed-posts',
  GASTRO_MAP: 'gastro-map',
} as const;

export function invalidateExploreCache() {
  try {
    revalidateTag(CACHE_TAGS.EXPLORE);
    revalidatePath('/menu-principal');
  } catch {
    /* noop */
  }
}

export function invalidateFeedPostsCache() {
  try {
    revalidateTag(CACHE_TAGS.FEED_POSTS);
    revalidatePath('/que-hacemos');
  } catch {
    /* noop */
  }
}

export function invalidateGastroMapCache() {
  try {
    revalidateTag(CACHE_TAGS.GASTRO_MAP);
    revalidatePath('/mapa');
  } catch {
    /* noop */
  }
}
