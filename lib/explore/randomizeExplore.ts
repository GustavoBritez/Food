/**
 * Utilidades de orden aleatorio anti-spam para Explorar (/menu-principal).
 * Evita que el último local en publicar o un local con múltiples promos
 * acapare siempre las primeras posiciones.
 */

export function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Intercala elementos para evitar dos promociones consecutivas del mismo negocio
 * cuando existen promociones de otros locales disponibles (protección anti-spam).
 */
function interleaveByStore<T>(
  shuffledItems: T[],
  getStoreKey: (item: T) => string
): T[] {
  const pool = [...shuffledItems];
  const result: T[] = [];

  while (pool.length > 0) {
    const lastKey = result.length > 0 ? getStoreKey(result[result.length - 1]) : null;
    let pickIdx = 0;

    if (lastKey) {
      const differentIdx = pool.findIndex((item) => getStoreKey(item) !== lastKey);
      if (differentIdx !== -1) {
        pickIdx = differentIdx;
      }
    }

    const [picked] = pool.splice(pickIdx, 1);
    result.push(picked);
  }

  return result;
}

/**
 * Ordena las promociones del carrusel de Explorar:
 * - Las fijadas manualmente por un administrador (`is_pinned`) van primero (mezcladas entre sí).
 * - El resto se mezcla aleatoriamente con intercalado anti-spam entre negocios.
 */
export function randomizePromosAntiSpam<
  T extends {
    is_pinned?: boolean;
    store_id?: string | null;
    store_slug?: string | null;
    store_name?: string;
  }
>(promos: readonly T[]): T[] {
  const getKey = (p: T) =>
    (p.store_id || p.store_slug || p.store_name || 'unknown').toLowerCase();

  const pinned = promos.filter((p) => Boolean(p.is_pinned));
  const regular = promos.filter((p) => !p.is_pinned);

  const shuffledPinned = interleaveByStore(shuffleArray(pinned), getKey);
  const shuffledRegular = interleaveByStore(shuffleArray(regular), getKey);

  return [...shuffledPinned, ...shuffledRegular];
}

/**
 * Mezcla aleatoriamente los locales del directorio de Explorar en cada carga.
 */
export function randomizeDirectoryStores<T>(stores: readonly T[]): T[] {
  return shuffleArray(stores);
}
