import { NextResponse } from 'next/server';
import {
  buildDailyVisitorHash,
  getLocalDateAndHour,
  isKnownBotRequest,
  isTrustedAnalyticsOrigin,
  sanitizeTimezone,
} from '@/lib/analytics/requestGuard';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Allowlist estricta de eventos permitidos desde el navegador.
 * `checkout_started` y `subscription_paid` se registran exclusivamente server-side
 * para garantizar atribución financiera 100% confiable.
 */
const CLIENT_ALLOWED_EVENTS = new Set([
  'landing_view',
  'map_open',
  'map_pin_click',
  'event_view',
  'promo_click',
  'menu_view',
  'whatsapp_click',
  'table_order',
  'pwa_install',
  'demo_click',
  'b2b_signup_start',
  'store_created_free',
]);

function cleanSlugField(val: unknown, maxLen = 64): string | null {
  if (typeof val !== 'string') return null;
  const cleaned = val
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .slice(0, maxLen);
  return cleaned || null;
}

function cleanTextField(val: unknown, maxLen = 120): string | null {
  if (typeof val !== 'string') return null;
  const cleaned = val.trim().slice(0, maxLen);
  return cleaned || null;
}

export async function POST(req: Request) {
  try {
    if (isKnownBotRequest(req) || !isTrustedAnalyticsOrigin(req)) {
      return NextResponse.json({ tracked: false, ignored: 'untrusted_or_bot' }, { status: 200 });
    }

    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json({ tracked: false }, { status: 200 });
    }

    const body = await req.json().catch(() => null);
    const eventName = typeof body?.eventName === 'string' ? body.eventName.trim() : '';

    if (!CLIENT_ALLOWED_EVENTS.has(eventName)) {
      return NextResponse.json({ tracked: false, ignored: 'disallowed_event' }, { status: 200 });
    }

    const audience =
      body?.audience === 'b2b' ||
      eventName === 'demo_click' ||
      eventName === 'b2b_signup_start' ||
      eventName === 'store_created_free'
        ? 'b2b'
        : 'b2c';

    const rawStoreId = typeof body?.storeId === 'string' ? body.storeId.trim() : '';
    const storeId = UUID_REGEX.test(rawStoreId) ? rawStoreId : null;

    const timezone = sanitizeTimezone(body?.timezone);
    const { localDate, localHour } = getLocalDateAndHour(new Date(), timezone);

    const visitorHash = buildDailyVisitorHash({
      req,
      scopeKey: 'mkt',
      localDate,
    });

    const campaignSlug = cleanSlugField(body?.campaignSlug, 64);
    const utmSource = cleanSlugField(body?.utmSource, 64);
    const utmMedium = cleanSlugField(body?.utmMedium, 64);
    const utmContent = cleanTextField(body?.utmContent, 80);
    const path = cleanTextField(body?.path, 160);
    const neighborhood = cleanTextField(body?.neighborhood, 80);

    const admin = createAdminClient();
    const { data: tracked } = await admin.rpc('record_marketing_event', {
      p_event_name: eventName,
      p_audience: audience,
      p_store_id: storeId,
      p_campaign_slug: campaignSlug,
      p_utm_source: utmSource,
      p_utm_medium: utmMedium,
      p_utm_content: utmContent,
      p_path: path,
      p_neighborhood: neighborhood,
      p_value_usd: null,
      p_visitor_hash: visitorHash,
      p_local_date: localDate,
      p_local_hour: localHour,
    });

    // Mantenimiento FinOps probabilístico (~1% de eventos): consolida rollups y poda crudos > 90 días
    if (tracked === true && Math.random() < 0.01) {
      admin
        .rpc('rollup_and_prune_marketing_events', { p_keep_days: 90 })
        .then(() => undefined, () => undefined);
    }

    return NextResponse.json({ tracked: Boolean(tracked) }, { status: 200 });
  } catch {
    return NextResponse.json({ tracked: false }, { status: 200 });
  }
}
