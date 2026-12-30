import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { getServerPricingSnapshot } from '@/lib/billing/mep';
import {
  BASE_INCLUDED_BRANCHES,
  BASE_INCLUDED_STORES,
  BILLING_PLANS_META,
  FREE_PLAN_CONFIG,
  isValidPlanId,
  PLAN_USD_PRICES,
  type BillingPricingSnapshot,
  type PlanId,
} from '@/lib/billing/plans';

export {
  BASE_INCLUDED_BRANCHES,
  BASE_INCLUDED_STORES,
  BILLING_PLANS_META,
  FREE_PLAN_CONFIG,
  isValidPlanId,
  PLAN_USD_PRICES,
  type PlanId,
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MP_API_BASE = 'https://api.mercadopago.com';
const MP_TIMEOUT_MS = 10_000;
const SIGNATURE_TOLERANCE_MS = 15 * 60 * 1000; // 15 minutos anti-replay

/** Pisos mínimos en ARS únicamente como fallback para preferencias legadas previas a metadata.expected_ars */
const LEGACY_ARS_FLOOR: Record<PlanId, number> = {
  monthly: 45_000,
  yearly: 450_000,
  extra_branch: 20_000,
};

/**
 * Obtiene y limpia el Access Token de Mercado Pago evitando errores comunes de comillas o espacios en .env
 */
export function getMercadoPagoAccessToken(): string {
  const raw =
    process.env.MP_ACCESS_TOKEN ||
    process.env.MERCADOPAGO_ACCESS_TOKEN ||
    '';
  return raw.trim().replace(/^["']|["']$/g, '');
}

/**
 * Resuelve la URL pública del sitio de forma segura (sin confiar en cabeceras arbitrarias no verificadas)
 * para garantizar que auto_return y notification_url funcionen siempre en producción HTTPS.
 */
export function resolveSafeSiteUrl(req?: Request): string {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : undefined,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
  ]
    .map((v) => v?.trim().replace(/^["']|["']$/g, '').replace(/\/+$/, ''))
    .map((v) => (v && v.includes('food-sand-alpha.vercel.app') ? 'https://www.cartaapp.com.ar' : v))
    .filter((v): v is string => Boolean(v));

  const httpsProd = candidates.find(
    (u) => u.startsWith('https://') && !u.includes('localhost') && !u.includes('127.0.0.1')
  );
  if (httpsProd) return httpsProd;

  if (req) {
    try {
      const reqUrl = new URL(req.url);
      if (
        reqUrl.protocol === 'https:' &&
        !reqUrl.hostname.includes('localhost') &&
        !reqUrl.hostname.includes('127.0.0.1')
      ) {
        return `${reqUrl.protocol}//${reqUrl.host}`;
      }
    } catch {
      /* ignore */
    }
  }

  return candidates[0] || 'http://localhost:3000';
}

/**
 * Construye una referencia externa URL-safe (evita "::" que rompe búsquedas en /v1/payments/search)
 */
export function buildExternalReference(storeId: string, plan: PlanId): string {
  return `cartaapp_${storeId}_${plan}`;
}

/**
 * Extrae y valida { storeId, plan } cruzando metadata y external_reference (compatible con formato nuevo "_" y legado "::").
 * Si ambos existen y difieren, rechaza por posible manipulación.
 */
export function parseAndValidatePaymentReference(payment: Record<string, unknown>): {
  storeId: string;
  plan: PlanId;
  externalReference: string;
} | null {
  const metadata = (payment.metadata as Record<string, unknown> | undefined) ?? {};
  const metaStoreId = typeof metadata.store_id === 'string' ? metadata.store_id.trim() : '';
  const metaPlan = typeof metadata.plan === 'string' ? metadata.plan.trim() : '';

  const extRef = typeof payment.external_reference === 'string' ? payment.external_reference.trim() : '';
  let refStoreId = '';
  let refPlan = '';

  if (extRef.startsWith('cartaapp_')) {
    const withoutPrefix = extRef.slice('cartaapp_'.length);
    const maybeUuid = withoutPrefix.slice(0, 36);
    const maybePlan = withoutPrefix.slice(37);
    if (UUID_REGEX.test(maybeUuid)) {
      refStoreId = maybeUuid;
      refPlan = maybePlan;
    }
  } else if (extRef.includes('::')) {
    const [sId, pl] = extRef.split('::');
    refStoreId = sId || '';
    refPlan = pl || '';
  }

  if (metaStoreId && refStoreId && metaStoreId.toLowerCase() !== refStoreId.toLowerCase()) {
    console.warn('[MP Security] Discrepancia entre metadata.store_id y external_reference');
    return null;
  }
  if (metaPlan && refPlan && metaPlan !== refPlan) {
    console.warn('[MP Security] Discrepancia entre metadata.plan y external_reference');
    return null;
  }

  const storeId = (refStoreId || metaStoreId).toLowerCase();
  const rawPlan = refPlan || metaPlan;

  if (!UUID_REGEX.test(storeId) || !isValidPlanId(rawPlan)) {
    return null;
  }

  return {
    storeId,
    plan: rawPlan,
    externalReference: extRef || buildExternalReference(storeId, rawPlan),
  };
}

export async function createPreference(params: {
  storeId: string;
  storeSlug: string;
  storeName: string;
  userEmail?: string;
  plan: PlanId;
  siteUrl: string;
  pricingSnapshot?: BillingPricingSnapshot;
}) {
  const token = getMercadoPagoAccessToken();
  if (!token) {
    throw new Error('Pasarela no configurada: falta MP_ACCESS_TOKEN en el servidor.');
  }

  if (!UUID_REGEX.test(params.storeId)) {
    throw new Error('Identificador de negocio inválido.');
  }

  const planMeta = BILLING_PLANS_META[params.plan];
  if (!planMeta) {
    throw new Error('Plan seleccionado inválido.');
  }

  const pricing = params.pricingSnapshot ?? (await getServerPricingSnapshot());
  const quote = pricing.plans[params.plan];
  const expectedArs = quote.ars;
  const usdPrice = quote.usd;
  const mepRate = pricing.mepRate;

  const isPublicHttps =
    params.siteUrl.startsWith('https://') &&
    !params.siteUrl.includes('localhost') &&
    !params.siteUrl.includes('127.0.0.1');

  const now = Date.now();
  const expiresFrom = new Date(now - 60_000).toISOString();
  // Expira en 24h para impedir que se abonen links semanas después con una cotización vieja del MEP
  const expiresTo = new Date(now + 24 * 60 * 60 * 1000).toISOString();

  const externalReference = buildExternalReference(params.storeId, params.plan);
  const returnFlag = params.plan === 'extra_branch' ? 'extra_branch_success' : 'success';

  const payload: Record<string, unknown> = {
    items: [
      {
        id: `cartaapp-${params.plan}`,
        title: `Carta App · ${planMeta.name} (USD ${usdPrice})`,
        description: `${planMeta.name} (${planMeta.interval} · MEP $${pricing.formattedMepRate}) — ${params.storeName.slice(0, 60)}`,
        category_id: 'services',
        quantity: 1,
        currency_id: 'ARS',
        unit_price: expectedArs,
      },
    ],
    payer: params.userEmail ? { email: params.userEmail } : undefined,
    back_urls: {
      success: `${params.siteUrl}/admin?billing=${returnFlag}&plan=${params.plan}`,
      failure: `${params.siteUrl}/admin?billing=failure`,
      pending: `${params.siteUrl}/admin?billing=pending`,
    },
    external_reference: externalReference,
    statement_descriptor: 'CARTAAPP',
    expires: true,
    expiration_date_from: expiresFrom,
    expiration_date_to: expiresTo,
    // CRÍTICO: Congelamos expected_ars, usd_price y mep_rate en metadata al momento del checkout
    // para que el webhook valide contra este monto exacto aunque el MEP fluctúe durante el día.
    metadata: {
      store_id: params.storeId,
      store_slug: params.storeSlug,
      plan: params.plan,
      usd_price: usdPrice,
      mep_rate: mepRate,
      expected_ars: expectedArs,
    },
  };

  if (isPublicHttps) {
    payload.auto_return = 'approved';
    payload.notification_url = `${params.siteUrl}/api/mercadopago/webhook?source_news=webhooks`;
  }

  const response = await fetch(`${MP_API_BASE}/checkout/preferences`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(MP_TIMEOUT_MS),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data?.init_point) {
    console.error('[MP Checkout] Error creando preferencia:', response.status, data);
    throw new Error(data?.message || data?.error || 'No se pudo iniciar el checkout con Mercado Pago.');
  }

  const isTestToken = token.startsWith('TEST-');
  const checkoutUrl = isTestToken && data.sandbox_init_point ? data.sandbox_init_point : data.init_point;

  return {
    id: String(data.id),
    init_point: String(checkoutUrl),
    expected_ars: expectedArs,
    usd_price: usdPrice,
    mep_rate: mepRate,
  };
}

/**
 * Consulta un pago directamente en los servidores de Mercado Pago.
 */
export async function getPaymentDetails(paymentId: string | number): Promise<Record<string, unknown> | null> {
  const cleanId = String(paymentId).trim();
  if (!/^\d{4,24}$/.test(cleanId)) {
    return null;
  }

  const token = getMercadoPagoAccessToken();
  if (!token) {
    throw new Error('Falta configurar MP_ACCESS_TOKEN en el servidor.');
  }

  const response = await fetch(`${MP_API_BASE}/v1/payments/${encodeURIComponent(cleanId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(MP_TIMEOUT_MS),
  });

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data?.message || `Error HTTP ${response.status} consultando pago en Mercado Pago`);
  }

  return (await response.json()) as Record<string, unknown>;
}

/**
 * Busca el pago aprobado más reciente de una tienda en Mercado Pago (soporta formato nuevo "_" y legado "::").
 */
export async function searchLatestApprovedPaymentForStore(
  storeId: string
): Promise<Record<string, unknown> | null> {
  const token = getMercadoPagoAccessToken();
  if (!token || !UUID_REGEX.test(storeId)) return null;

  const plans: PlanId[] = ['monthly', 'yearly', 'extra_branch'];
  const refs = [
    ...plans.map((p) => buildExternalReference(storeId, p)),
    ...plans.map((p) => `${storeId}::${p}`),
  ];

  const searches = await Promise.all(
    refs.map((ref) => {
      const qs = new URLSearchParams({
        sort: 'date_created',
        criteria: 'desc',
        limit: '3',
        external_reference: ref,
      });
      return fetch(`${MP_API_BASE}/v1/payments/search?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        signal: AbortSignal.timeout(MP_TIMEOUT_MS),
      })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] }));
    })
  );

  const approved = searches
    .flatMap((res) => (Array.isArray(res?.results) ? res.results : []))
    .filter((p: Record<string, unknown>) => p && p.status === 'approved');

  approved.sort((a: Record<string, unknown>, b: Record<string, unknown>) => {
    const dateA = new Date(String(a.date_approved || a.date_created || 0)).getTime();
    const dateB = new Date(String(b.date_approved || b.date_created || 0)).getTime();
    return dateB - dateA;
  });

  return (approved[0] as Record<string, unknown> | undefined) ?? null;
}

/**
 * Verificación criptográfica HMAC-SHA256 oficial de Mercado Pago (x-signature) + ventana anti-replay.
 */
export function verifyMercadoPagoWebhookSignature(req: Request, urlDataId: string): boolean {
  const secret = (process.env.MP_WEBHOOK_SECRET || '').trim().replace(/^["']|["']$/g, '');
  if (!secret) {
    return true;
  }

  const xSignature = req.headers.get('x-signature');
  const xRequestId = req.headers.get('x-request-id');

  if (!xSignature || !xRequestId) return false;

  const parts: Record<string, string> = {};
  for (const segment of xSignature.split(',')) {
    const eqIdx = segment.indexOf('=');
    if (eqIdx > 0) {
      const k = segment.slice(0, eqIdx).trim();
      const v = segment.slice(eqIdx + 1).trim();
      parts[k] = v;
    }
  }

  if (!parts.ts || !parts.v1) return false;

  const rawTs = Number(parts.ts);
  if (!Number.isFinite(rawTs) || rawTs <= 0) return false;
  const tsMs = rawTs < 1e12 ? rawTs * 1000 : rawTs;
  if (Math.abs(Date.now() - tsMs) > SIGNATURE_TOLERANCE_MS) {
    console.warn('[MP Webhook] Firma x-signature fuera de ventana temporal (posible replay).');
    return false;
  }

  const cleanId = urlDataId.trim().toLowerCase();
  const manifest = `id:${cleanId};request-id:${xRequestId};ts:${parts.ts};`;
  const expectedHmac = crypto.createHmac('sha256', secret).update(manifest).digest('hex');

  try {
    const a = Buffer.from(expectedHmac, 'utf8');
    const b = Buffer.from(parts.v1, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

/**
 * Valida reglas antifraude sobre el objeto de pago devuelto por Mercado Pago:
 * - Modo producción vs sandbox (rechaza pagos sandbox contra token productivo)
 * - Moneda ARS
 * - Compara transaction_amount contra `metadata.expected_ars` congelado al crear la preferencia
 *   (NUNCA recalcula el Dólar MEP en vivo para no rechazar pagos legítimos ante fluctuación intradía).
 */
export function validatePaymentFinancialIntegrity(
  payment: Record<string, unknown>,
  plan: PlanId
):
  | { valid: true; amount: number; currency: 'ARS'; usdValue: number }
  | { valid: false; reason: string } {
  const token = getMercadoPagoAccessToken();
  const isProdEnv = process.env.NODE_ENV === 'production' && process.env.MP_ALLOW_SANDBOX !== 'true';
  const isLiveToken = token.startsWith('APP_USR-');

  if (isProdEnv && isLiveToken && payment.live_mode === false) {
    return { valid: false, reason: 'Pago de prueba (sandbox) rechazado en entorno de producción.' };
  }

  const currency = String(payment.currency_id || '');
  const amount = Number(payment.transaction_amount);

  if (currency !== 'ARS') {
    return { valid: false, reason: `Moneda inválida (${currency}). Se esperaba ARS.` };
  }

  const metadata = (payment.metadata as Record<string, unknown> | undefined) ?? {};
  const frozenExpectedArs = Number(metadata.expected_ars);
  const expectedArs =
    Number.isFinite(frozenExpectedArs) && frozenExpectedArs > 0
      ? frozenExpectedArs
      : LEGACY_ARS_FLOOR[plan];

  // Tolerancia de 1 ARS por redondeo decimal eventual de pasarela
  if (!Number.isFinite(amount) || amount + 1 < expectedArs) {
    return {
      valid: false,
      reason: `Monto abonado insuficiente (${amount} < ${expectedArs} ARS).`,
    };
  }

  const metaUsd = Number(metadata.usd_price);
  const usdValue =
    Number.isFinite(metaUsd) && metaUsd > 0 ? metaUsd : PLAN_USD_PRICES[plan];

  return { valid: true, amount, currency: 'ARS', usdValue };
}

/**
 * Revalida la caché ISR del negocio principal, todas sus sucursales y el Menú Principal.
 * IMPORTANTE: Solo invocar desde Route Handlers (POST/PATCH/DELETE), jamás durante el render de un Server Component.
 */
export async function revalidateStoreAndBranches(admin: SupabaseClient, mainStoreId: string) {
  try {
    const { data: relatedStores } = await admin
      .from('stores')
      .select('slug')
      .or(`id.eq.${mainStoreId},parent_store_id.eq.${mainStoreId}`);

    for (const row of relatedStores ?? []) {
      if (row.slug) {
        revalidatePath(`/p/${row.slug}`);
        revalidatePath(`/p/${row.slug}/pdf`);
      }
    }
    revalidatePath('/menu-principal');
  } catch {
    /* best-effort ISR invalidation */
  }
}

/**
 * Aplica un pago aprobado usando la RPC atómica en PostgreSQL.
 */
export async function applyApprovedPaymentAtomically(
  admin: SupabaseClient,
  params: {
    paymentId: string;
    storeId: string;
    plan: PlanId;
    amount: number;
    currency: string;
    payerEmail?: string | null;
    externalReference?: string | null;
  }
) {
  const { data: rpcResult, error: rpcError } = await admin.rpc('apply_approved_mp_payment', {
    p_payment_id: params.paymentId,
    p_store_id: params.storeId,
    p_plan: params.plan,
    p_amount: params.amount,
    p_currency: params.currency,
    p_payer_email: params.payerEmail ?? null,
    p_external_ref: params.externalReference ?? null,
  });

  if (!rpcError && rpcResult) {
    await revalidateStoreAndBranches(admin, params.storeId);
    return rpcResult as {
      applied: boolean;
      already_processed?: boolean;
      reason?: string;
      slug?: string;
      subscription_status?: string;
      plan_type?: string;
      current_period_end?: string;
      extra_branches_purchased?: number;
    };
  }

  if (rpcError && rpcError.code !== 'PGRST202' && !String(rpcError.message || '').includes('apply_approved_mp_payment')) {
    throw rpcError;
  }

  const eventKey = `mp-payment-${params.paymentId}-approved`;
  const { error: lockErr } = await admin.from('mp_webhook_events').insert({
    id: eventKey,
    topic: `payment.approved.${params.plan}`,
  });

  const { data: store } = await admin
    .from('stores')
    .select('id, slug, subscription_status, plan_type, current_period_end, extra_branches_purchased')
    .eq('id', params.storeId)
    .maybeSingle();

  if (!store) {
    return { applied: false, reason: 'store_not_found' };
  }

  if (lockErr) {
    if (lockErr.code === '23505') {
      return {
        applied: false,
        already_processed: true,
        slug: store.slug,
        subscription_status: store.subscription_status,
        plan_type: store.plan_type,
        current_period_end: store.current_period_end,
        extra_branches_purchased: store.extra_branches_purchased,
      };
    }
    throw lockErr;
  }

  if (params.plan === 'extra_branch') {
    const nextExtra = (store.extra_branches_purchased || 0) + 1;
    const { error: updErr } = await admin
      .from('stores')
      .update({ extra_branches_purchased: nextExtra })
      .eq('id', params.storeId);
    if (updErr) {
      await admin.from('mp_webhook_events').delete().eq('id', eventKey);
      throw updErr;
    }
    await revalidateStoreAndBranches(admin, params.storeId);
    return { applied: true, plan_type: 'extra_branch', slug: store.slug, extra_branches_purchased: nextExtra };
  }

  const daysToAdd = params.plan === 'yearly' ? 365 : 30;
  const currentEndMs = store.current_period_end ? new Date(store.current_period_end).getTime() : 0;
  const baseMs = Math.max(Date.now(), Number.isFinite(currentEndMs) ? currentEndMs : 0);
  const periodEnd = new Date(baseMs + daysToAdd * 86_400_000).toISOString();

  const { error: updErr } = await admin
    .from('stores')
    .update({
      subscription_status: 'active',
      plan_type: params.plan,
      mp_payment_id: params.paymentId,
      current_period_end: periodEnd,
    })
    .eq('id', params.storeId);

  if (updErr) {
    await admin.from('mp_webhook_events').delete().eq('id', eventKey);
    throw updErr;
  }

  await revalidateStoreAndBranches(admin, params.storeId);
  return {
    applied: true,
    slug: store.slug,
    subscription_status: 'active',
    plan_type: params.plan,
    current_period_end: periodEnd,
    extra_branches_purchased: store.extra_branches_purchased,
  };
}

/**
 * Revoca un pago reembolsado o contracargado usando la RPC atómica en PostgreSQL.
 */
export async function revokePaymentAtomically(
  admin: SupabaseClient,
  params: {
    paymentId: string;
    storeId: string;
    plan: PlanId;
    reason: 'refunded' | 'charged_back';
  }
) {
  const { data: rpcResult, error: rpcError } = await admin.rpc('revoke_mp_payment', {
    p_payment_id: params.paymentId,
    p_store_id: params.storeId,
    p_plan: params.plan,
    p_reason: params.reason,
  });

  if (!rpcError && rpcResult) {
    await revalidateStoreAndBranches(admin, params.storeId);
    return rpcResult;
  }

  if (rpcError && rpcError.code !== 'PGRST202' && !String(rpcError.message || '').includes('revoke_mp_payment')) {
    throw rpcError;
  }

  const eventKey = `mp-payment-${params.paymentId}-${params.reason}`;
  const { error: lockErr } = await admin.from('mp_webhook_events').insert({
    id: eventKey,
    topic: `payment.${params.reason}`,
  });

  if (lockErr) {
    if (lockErr.code === '23505') return { revoked: false, already_processed: true };
    throw lockErr;
  }

  if (params.plan === 'extra_branch') {
    const { data: st } = await admin
      .from('stores')
      .select('extra_branches_purchased')
      .eq('id', params.storeId)
      .maybeSingle();
    if (st) {
      await admin
        .from('stores')
        .update({ extra_branches_purchased: Math.max(0, (st.extra_branches_purchased || 0) - 1) })
        .eq('id', params.storeId);
    }
  } else {
    const daysToSubtract = params.plan === 'yearly' ? 365 : 30;
    const { data: st } = await admin
      .from('stores')
      .select('current_period_end')
      .eq('id', params.storeId)
      .maybeSingle();

    const endMs = st?.current_period_end ? new Date(st.current_period_end).getTime() : 0;
    const reducedMs = endMs - daysToSubtract * 86_400_000;

    if (Number.isFinite(reducedMs) && reducedMs > Date.now()) {
      await admin
        .from('stores')
        .update({ current_period_end: new Date(reducedMs).toISOString() })
        .eq('id', params.storeId);
    } else {
      await admin
        .from('stores')
        .update({
          subscription_status: 'active',
          plan_type: 'free',
          current_period_end: null,
        })
        .eq('id', params.storeId);
    }
  }

  await revalidateStoreAndBranches(admin, params.storeId);
  return { revoked: true };
}
