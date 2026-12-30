import {
  BASE_PAID_INCLUDED_BRANCHES,
  BASE_PAID_INCLUDED_STORES,
} from '@/lib/billing/entitlements';

/**
 * Configuración pura de planes y precios en USD (100% apta para Client y Server Components).
 * IMPORTANTE: No importar módulos de Node.js (`crypto`) ni `next/cache` en este archivo.
 */
export type PlanId = 'monthly' | 'yearly' | 'extra_branch';

export const BASE_INCLUDED_STORES = BASE_PAID_INCLUDED_STORES;
export const BASE_INCLUDED_BRANCHES = BASE_PAID_INCLUDED_BRANCHES;

export const PLAN_USD_PRICES: Record<PlanId, number> = {
  monthly: 50,
  yearly: 500,
  extra_branch: 25,
};

export const DEFAULT_MEP_RATE = 1200;
export const ARS_ROUNDING_STEP = 500;

export type PlanMeta = {
  id: PlanId;
  name: string;
  tagline: string;
  usdPrice: number;
  interval: string;
  savingsText?: string;
  features: string[];
};

export type PlanPriceQuote = {
  usd: number;
  ars: number;
  formattedArs: string;
};

export type BillingPricingSnapshot = {
  mepRate: number;
  formattedMepRate: string;
  mepSource: 'live' | 'env' | 'fallback';
  updatedAtIso: string;
  plans: Record<PlanId, PlanPriceQuote>;
};

const arsNumberFormatter = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatArsNumber(amount: number): string {
  return arsNumberFormatter.format(Math.round(amount));
}

export function roundArsToStep(rawArs: number, step = ARS_ROUNDING_STEP): number {
  if (!Number.isFinite(rawArs) || rawArs <= 0) return step;
  return Math.max(step, Math.round(rawArs / step) * step);
}

export function buildPricingSnapshotFromMep(
  rawMepRate: number,
  source: 'live' | 'env' | 'fallback' = 'fallback',
  updatedAtIso = new Date().toISOString()
): BillingPricingSnapshot {
  const safeMep =
    Number.isFinite(rawMepRate) && rawMepRate >= 400 && rawMepRate <= 100_000
      ? Math.round(rawMepRate)
      : DEFAULT_MEP_RATE;

  const makeQuote = (usd: number): PlanPriceQuote => {
    const ars = roundArsToStep(usd * safeMep);
    return {
      usd,
      ars,
      formattedArs: formatArsNumber(ars),
    };
  };

  return {
    mepRate: safeMep,
    formattedMepRate: formatArsNumber(safeMep),
    mepSource: source,
    updatedAtIso,
    plans: {
      monthly: makeQuote(PLAN_USD_PRICES.monthly),
      yearly: makeQuote(PLAN_USD_PRICES.yearly),
      extra_branch: makeQuote(PLAN_USD_PRICES.extra_branch),
    },
  };
}

export const FREE_PLAN_CONFIG = {
  name: 'Free',
  tagline: '1 negocio gratis para siempre',
  formattedPrice: '0',
  interval: 'siempre',
  features: [
    '1 negocio activo sin límite de tiempo',
    'Carta digital, QR, PDF y pedidos a WhatsApp sin comisión',
    'Presencia en Explorar y Paseo Gastronómico',
  ],
};

export const BILLING_PLANS_META: Record<PlanId, PlanMeta> = {
  monthly: {
    id: 'monthly',
    name: 'Mensual',
    tagline: 'Hasta 3 negocios activos',
    usdPrice: PLAN_USD_PRICES.monthly,
    interval: '/ mes',
    features: [
      'Hasta 3 negocios (principal + 2 sucursales o food trucks)',
      'Todas las plantillas y personalización editorial incluidas',
      'Catálogo heredado, QR propio y soporte prioritario',
    ],
  },
  yearly: {
    id: 'yearly',
    name: 'Anual',
    tagline: '2 meses gratis + Integraciones',
    usdPrice: PLAN_USD_PRICES.yearly,
    interval: '/ año',
    savingsText: 'Ahorrás USD 100 (2 meses gratis)',
    features: [
      'Hasta 3 negocios activos todo el año (equivale a ~USD 41,6/mes)',
      'Todas las plantillas editoriales y rotación destacada',
      'Contacto directo con Desarrollo para integraciones a medida',
    ],
  },
  extra_branch: {
    id: 'extra_branch',
    name: 'Negocio Adicional',
    tagline: '+1 cupo de sucursal o food truck',
    usdPrice: PLAN_USD_PRICES.extra_branch,
    interval: 'pago único',
    features: [
      '+1 negocio o food truck adicional',
      'QR y WhatsApp independiente',
      'Sincronización automática de menú',
    ],
  },
};

export function isValidPlanId(value: unknown): value is PlanId {
  return value === 'monthly' || value === 'yearly' || value === 'extra_branch';
}
