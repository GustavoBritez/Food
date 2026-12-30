import { PLAN_USD_PRICES } from '@/lib/billing/plans';

/**
 * Motor puro de atribución, semáforos de confianza estadística y simulación predictiva
 * (100% apto para Client y Server Components).
 */
export type MarketingChannel =
  | 'instagram'
  | 'tiktok'
  | 'meta_ads'
  | 'google_ads'
  | 'folleto_qr'
  | 'influencer'
  | 'whatsapp'
  | 'email'
  | 'organico'
  | 'otro';

export type CampaignAudience = 'b2c' | 'b2b' | 'ambos';
export type CampaignStatus = 'draft' | 'active' | 'paused' | 'completed';

export type MarketingCampaign = {
  id: string;
  name: string;
  slug: string;
  channel: MarketingChannel;
  target_audience: CampaignAudience;
  destination_path: string;
  neighborhood: string | null;
  budget_ars: number;
  budget_usd: number;
  starts_at: string | null;
  ends_at: string | null;
  status: CampaignStatus;
  notes: string | null;
  created_at: string;
  unique_visitors?: number;
  menu_views?: number;
  b2c_intent_actions?: number;
  pwa_installs?: number;
  demo_clicks?: number;
  signup_starts?: number;
  stores_free?: number;
  checkouts_started?: number;
  stores_paid?: number;
  revenue_usd?: number;
};

export type ChannelBreakdownRow = {
  channel: MarketingChannel;
  sample_size: number;
  unique_visitors: number;
  menu_views?: number;
  b2c_intent_actions: number;
  stores_free: number;
  stores_paid: number;
  revenue_usd: number;
  budget_ars: number;
  budget_usd: number;
};

export type NeighborhoodBreakdownRow = {
  neighborhood: string;
  unique_visitors: number;
  menu_views: number;
  b2c_intent_actions: number;
  stores_free: number;
  stores_paid: number;
};

export type DailyMarketingPoint = {
  date: string;
  unique_visitors: number;
  b2c_intent_actions: number;
  stores_free: number;
  stores_paid: number;
};

export type MarketingPredictabilityReport = {
  totals: {
    budget_ars: number;
    budget_usd: number;
    sample_size: number;
    unique_visitors: number;
  };
  b2c_funnel: {
    discovery_visitors: number;
    landing_or_map_visitors: number;
    map_pin_or_promo_visitors: number;
    menu_view_visitors: number;
    intent_visitors: number;
    whatsapp_clicks: number;
    table_orders: number;
    pwa_installs: number;
  };
  b2b_funnel: {
    landing_visitors: number;
    demo_clicks: number;
    signup_starts: number;
    stores_created_free: number;
    checkouts_started: number;
    subscriptions_paid: number;
    revenue_usd: number;
  };
  campaigns: MarketingCampaign[];
  by_channel: ChannelBreakdownRow[];
  by_neighborhood: NeighborhoodBreakdownRow[];
  by_hour: Record<string, number>;
  by_weekday: Record<string, number>;
  daily_series: DailyMarketingPoint[];
  baseline_30d: ChannelBreakdownRow[];
};

export const MARKETING_CHANNEL_META: Record<
  MarketingChannel,
  { label: string; defaultSource: string; defaultMedium: string }
> = {
  instagram: { label: 'Instagram', defaultSource: 'instagram', defaultMedium: 'social' },
  tiktok: { label: 'TikTok', defaultSource: 'tiktok', defaultMedium: 'social' },
  meta_ads: { label: 'Meta Ads (IG/FB)', defaultSource: 'meta_ads', defaultMedium: 'cpc' },
  google_ads: { label: 'Google Ads', defaultSource: 'google_ads', defaultMedium: 'cpc' },
  folleto_qr: { label: 'Folleto / Sticker QR', defaultSource: 'folleto', defaultMedium: 'qr' },
  influencer: { label: 'Influencer / Creator', defaultSource: 'influencer', defaultMedium: 'referral' },
  whatsapp: { label: 'WhatsApp Directo', defaultSource: 'whatsapp', defaultMedium: 'outreach' },
  email: { label: 'Email / Newsletter', defaultSource: 'email', defaultMedium: 'email' },
  organico: { label: 'Orgánico / Directo', defaultSource: 'organico', defaultMedium: 'organic' },
  otro: { label: 'Otro canal', defaultSource: 'otro', defaultMedium: 'campaign' },
};

export const CABA_COMMON_NEIGHBORHOODS = [
  'Palermo, CABA',
  'Recoleta, CABA',
  'Belgrano, CABA',
  'Caballito, CABA',
  'Villa Crespo, CABA',
  'Chacarita, CABA',
  'Colegiales, CABA',
  'San Telmo, CABA',
  'Puerto Madero, CABA',
  'Microcentro, CABA',
  'Núñez, CABA',
  'Villa Urquiza, CABA',
  'Devoto, CABA',
  'Almagro, CABA',
  'Boedo, CABA',
];

export type ConfidenceLevel = 'red' | 'yellow' | 'green';

export type ConfidenceSemaphore = {
  level: ConfidenceLevel;
  label: string;
  description: string;
};

export function getConfidenceSemaphore(sampleSize: number): ConfidenceSemaphore {
  if (sampleSize < 50) {
    return {
      level: 'red',
      label: 'Muestra insuficiente para predecir',
      description: `Solo ${sampleSize} eventos registrados (< 50). Se usa una referencia base conservadora hasta reunir tráfico real del canal.`,
    };
  }
  if (sampleSize < 300) {
    return {
      level: 'yellow',
      label: 'Estimación preliminar',
      description: `${sampleSize} eventos registrados (50–299). Tendencia orientativa en estabilización.`,
    };
  }
  return {
    level: 'green',
    label: 'Alta confianza histórica',
    description: `${sampleSize} eventos registrados (>= 300) en los últimos 30 días.`,
  };
}

/**
 * Benchmarks base prudentes por cada USD 100 cuando aún no existe muestra histórica suficiente (<50 eventos).
 */
const COLD_START_PRIORS_PER_100_USD: Record<
  MarketingChannel,
  { visitors: number; b2cIntentRate: number; freeStoreRate: number; paidFromFreeRate: number }
> = {
  meta_ads: { visitors: 420, b2cIntentRate: 0.11, freeStoreRate: 0.032, paidFromFreeRate: 0.14 },
  google_ads: { visitors: 310, b2cIntentRate: 0.14, freeStoreRate: 0.045, paidFromFreeRate: 0.18 },
  instagram: { visitors: 380, b2cIntentRate: 0.1, freeStoreRate: 0.025, paidFromFreeRate: 0.12 },
  tiktok: { visitors: 560, b2cIntentRate: 0.08, freeStoreRate: 0.018, paidFromFreeRate: 0.1 },
  folleto_qr: { visitors: 260, b2cIntentRate: 0.22, freeStoreRate: 0.038, paidFromFreeRate: 0.16 },
  influencer: { visitors: 480, b2cIntentRate: 0.13, freeStoreRate: 0.022, paidFromFreeRate: 0.12 },
  whatsapp: { visitors: 150, b2cIntentRate: 0.24, freeStoreRate: 0.085, paidFromFreeRate: 0.22 },
  email: { visitors: 220, b2cIntentRate: 0.12, freeStoreRate: 0.04, paidFromFreeRate: 0.16 },
  organico: { visitors: 300, b2cIntentRate: 0.15, freeStoreRate: 0.035, paidFromFreeRate: 0.15 },
  otro: { visitors: 280, b2cIntentRate: 0.1, freeStoreRate: 0.025, paidFromFreeRate: 0.12 },
};

export type ScenarioEstimate = {
  visitors: number;
  b2cActions: number;
  freeStores: number;
  paidStores: number;
  newMrrUsd: number;
  cacUsd: number | null;
  paybackMonths: number | null;
};

export type SimulationResult = {
  budgetUsd: number;
  budgetArs: number;
  horizonDays: number;
  channel: MarketingChannel;
  audience: 'b2c' | 'b2b';
  sampleSize: number;
  usedHistoricalRates: boolean;
  confidence: ConfidenceSemaphore;
  conservative: ScenarioEstimate;
  expected: ScenarioEstimate;
  optimistic: ScenarioEstimate;
};

export function simulateMarketingOutcome(params: {
  budgetUsd: number;
  mepRate: number;
  channel: MarketingChannel;
  audience: 'b2c' | 'b2b';
  horizonDays: number;
  baselineRows: ChannelBreakdownRow[];
}): SimulationResult {
  const safeUsd = Math.max(0, Number.isFinite(params.budgetUsd) ? params.budgetUsd : 0);
  const safeMep = Math.max(1, params.mepRate || 1200);
  const budgetArs = Math.round(safeUsd * safeMep);

  const hist = params.baselineRows.find((r) => r.channel === params.channel);
  const sampleSize = hist?.sample_size ?? 0;
  const confidence = getConfidenceSemaphore(sampleSize);
  const prior = COLD_START_PRIORS_PER_100_USD[params.channel] ?? COLD_START_PRIORS_PER_100_USD.otro;

  const hasHistoricalSpendAndTraffic =
    Boolean(hist) &&
    sampleSize >= 50 &&
    (hist?.unique_visitors ?? 0) >= 20 &&
    ((hist?.budget_usd ?? 0) > 0 || (hist?.budget_ars ?? 0) > 0);

  let visitorsPerUsd = prior.visitors / 100;
  let b2cIntentRate = prior.b2cIntentRate;
  let freeStoreRate = prior.freeStoreRate;
  let paidStoreRateFromVisitors = prior.freeStoreRate * prior.paidFromFreeRate;

  if (hist && sampleSize >= 50 && hist.unique_visitors >= 20) {
    const histSpendUsd =
      hist.budget_usd > 0
        ? hist.budget_usd
        : hist.budget_ars > 0
        ? hist.budget_ars / safeMep
        : 0;

    if (histSpendUsd >= 10) {
      visitorsPerUsd = hist.unique_visitors / histSpendUsd;
    }

    b2cIntentRate = Math.min(
      0.85,
      Math.max(0.01, hist.b2c_intent_actions / Math.max(1, hist.unique_visitors))
    );

    if (hist.stores_free > 0) {
      freeStoreRate = Math.min(
        0.5,
        hist.stores_free / Math.max(1, hist.unique_visitors)
      );
    }
    if (hist.stores_paid > 0) {
      paidStoreRateFromVisitors = Math.min(
        0.25,
        hist.stores_paid / Math.max(1, hist.unique_visitors)
      );
    } else if (hist.stores_free > 0) {
      paidStoreRateFromVisitors = freeStoreRate * prior.paidFromFreeRate;
    }
  }

  // Ajuste de maduración según horizonte (14d captura ~80% del ciclo B2B de 30d; 60d captura ~112% por cola larga)
  const horizonMaturity =
    params.horizonDays <= 14 ? 0.82 : params.horizonDays >= 60 ? 1.12 : 1.0;

  const buildScenario = (multiplier: number): ScenarioEstimate => {
    const visitors = Math.round(safeUsd * visitorsPerUsd * multiplier);
    const b2cActions = Math.round(visitors * b2cIntentRate);
    const rawFree = visitors * freeStoreRate * horizonMaturity;
    const rawPaid = visitors * paidStoreRateFromVisitors * horizonMaturity;

    const freeStores = Number(rawFree.toFixed(1));
    const paidStores = Number(rawPaid.toFixed(1));
    const newMrrUsd = Number((paidStores * PLAN_USD_PRICES.monthly).toFixed(0));

    const cacUsd =
      paidStores >= 0.1 && safeUsd > 0 ? Number((safeUsd / paidStores).toFixed(0)) : null;
    const paybackMonths =
      cacUsd !== null ? Number((cacUsd / PLAN_USD_PRICES.monthly).toFixed(1)) : null;

    return {
      visitors,
      b2cActions,
      freeStores,
      paidStores,
      newMrrUsd,
      cacUsd,
      paybackMonths,
    };
  };

  return {
    budgetUsd: safeUsd,
    budgetArs,
    horizonDays: params.horizonDays,
    channel: params.channel,
    audience: params.audience,
    sampleSize,
    usedHistoricalRates: hasHistoricalSpendAndTraffic,
    confidence,
    conservative: buildScenario(0.8),
    expected: buildScenario(1.0),
    optimistic: buildScenario(1.2),
  };
}

export function buildCampaignTrackedUrl(
  siteOrigin: string,
  campaign: Pick<MarketingCampaign, 'slug' | 'channel' | 'destination_path' | 'neighborhood'>
): string {
  const cleanOrigin = siteOrigin.replace(/\/$/, '') || 'https://www.cartaapp.com.ar';
  const cleanPath = campaign.destination_path.startsWith('/')
    ? campaign.destination_path
    : `/${campaign.destination_path}`;

  const meta = MARKETING_CHANNEL_META[campaign.channel] ?? MARKETING_CHANNEL_META.otro;
  const url = new URL(`${cleanOrigin}${cleanPath}`);
  url.searchParams.set('utm_source', meta.defaultSource);
  url.searchParams.set('utm_medium', meta.defaultMedium);
  url.searchParams.set('utm_campaign', campaign.slug);
  if (campaign.neighborhood?.trim()) {
    url.searchParams.set(
      'utm_content',
      campaign.neighborhood
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    );
  }
  return url.toString();
}
