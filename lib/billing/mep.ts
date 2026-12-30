import {
  buildPricingSnapshotFromMep,
  DEFAULT_MEP_RATE,
  type BillingPricingSnapshot,
} from '@/lib/billing/plans';

const DOLAR_MEP_API_URL = 'https://dolarapi.com/v1/dolares/bolsa';

function parseEnvMepRate(): number | null {
  const raw = (process.env.MP_MEP_RATE || '').trim().replace(',', '.');
  if (!raw) return null;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 400 && num <= 100_000 ? num : null;
}

/**
 * Obtiene la cotización del Dólar MEP (Bolsa) en el servidor con caché de 1 hora
 * y fallback seguro a `MP_MEP_RATE` (o 1200 ARS) si la API externa no responde.
 * Si `MP_MEP_FORCE_FIXED=true`, utiliza exclusivamente `MP_MEP_RATE`.
 */
export async function getMepRate(): Promise<{
  rate: number;
  source: 'live' | 'env' | 'fallback';
  updatedAtIso: string;
}> {
  const envRate = parseEnvMepRate();

  if (process.env.MP_MEP_FORCE_FIXED === 'true' && envRate !== null) {
    return {
      rate: envRate,
      source: 'env',
      updatedAtIso: new Date().toISOString(),
    };
  }

  try {
    const res = await fetch(DOLAR_MEP_API_URL, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(2500),
    });

    if (res.ok) {
      const data = (await res.json()) as {
        venta?: number;
        compra?: number;
        fechaActualizacion?: string;
      };
      const liveVenta = Number(data?.venta || data?.compra);
      if (Number.isFinite(liveVenta) && liveVenta >= 400 && liveVenta <= 100_000) {
        return {
          rate: Math.round(liveVenta),
          source: 'live',
          updatedAtIso:
            typeof data.fechaActualizacion === 'string' && data.fechaActualizacion
              ? data.fechaActualizacion
              : new Date().toISOString(),
        };
      }
    }
  } catch {
    /* Fallback seguro a variable de entorno si la API externa falla o expira */
  }

  if (envRate !== null) {
    return {
      rate: envRate,
      source: 'env',
      updatedAtIso: new Date().toISOString(),
    };
  }

  return {
    rate: DEFAULT_MEP_RATE,
    source: 'fallback',
    updatedAtIso: new Date().toISOString(),
  };
}

/**
 * Snapshot de precios USD + equivalente en ARS al Dólar MEP calculado en servidor,
 * listo para pasar por props a Client Components y usar en `createPreference`.
 */
export async function getServerPricingSnapshot(): Promise<BillingPricingSnapshot> {
  const mep = await getMepRate();
  return buildPricingSnapshotFromMep(mep.rate, mep.source, mep.updatedAtIso);
}
