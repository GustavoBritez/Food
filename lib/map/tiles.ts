const SUBDOMAINS = ['a', 'b', 'c'];

/**
 * Construye la URL de mosaicos XYZ usando `NEXT_PUBLIC_MAP_TILE_URL` si está configurada,
 * o por defecto el mapa base topográfico callejero de Esri ArcGIS Online CDN (apto para tráfico web
 * sin marca de agua ni bloqueo de tile.openstreetmap.org).
 */
export function buildMapTileUrl(z: number, x: number, y: number): string {
  const customTemplate = process.env.NEXT_PUBLIC_MAP_TILE_URL?.trim();
  const sub = SUBDOMAINS[Math.abs(x + y) % SUBDOMAINS.length];

  if (customTemplate) {
    return customTemplate
      .replace('{s}', sub)
      .replace('{z}', String(z))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
  }

  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
}

export const MAP_ATTRIBUTION_TEXT = '© Esri · © OpenStreetMap contributors';
