import crypto from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getLocalDateAndHour } from '@/lib/analytics/requestGuard';

export type ServerConversionEventName = 'checkout_started' | 'subscription_paid';

/**
 * Registra eventos transaccionales B2B (`checkout_started`, `subscription_paid`) desde el servidor
 * leyendo la atribución original (`acquisition_campaign`, `acquisition_source`, `acquisition_medium`)
 * almacenada en `public.stores`. Imposible de falsificar desde el navegador.
 */
export async function recordServerMarketingConversion(
  admin: SupabaseClient,
  params: {
    eventName: ServerConversionEventName;
    storeId: string;
    valueUsd?: number | null;
    distinctSeed: string;
  }
): Promise<void> {
  try {
    const { data: store } = await admin
      .from('stores')
      .select('id, slug, location, acquisition_campaign, acquisition_source, acquisition_medium')
      .eq('id', params.storeId)
      .maybeSingle();

    if (!store) return;

    const { localDate, localHour } = getLocalDateAndHour(
      new Date(),
      'America/Argentina/Buenos_Aires'
    );

    const salt =
      process.env.ANALYTICS_HASH_SALT?.trim() ||
      process.env.SUPABASE_SERVICE_ROLE_KEY?.slice(0, 24) ||
      'cartaapp-metrics-v5';

    const visitorHash = crypto
      .createHash('sha256')
      .update(`${salt}|b2b-server|${store.id}|${params.distinctSeed}`)
      .digest('hex')
      .slice(0, 32);

    await admin.rpc('record_marketing_event', {
      p_event_name: params.eventName,
      p_audience: 'b2b',
      p_store_id: store.id,
      p_campaign_slug: store.acquisition_campaign ?? null,
      p_utm_source: store.acquisition_source ?? null,
      p_utm_medium: store.acquisition_medium ?? null,
      p_utm_content: null,
      p_path: `/p/${store.slug}`,
      p_neighborhood: store.location ?? null,
      p_value_usd: params.valueUsd ?? null,
      p_visitor_hash: visitorHash,
      p_local_date: localDate,
      p_local_hour: localHour,
    });
  } catch (err) {
    console.warn('[Marketing ServerConversion] Advertencia no bloqueante:', err);
  }
}
