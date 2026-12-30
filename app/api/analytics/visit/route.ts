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

export async function POST(req: Request) {
  try {
    if (isKnownBotRequest(req) || !isTrustedAnalyticsOrigin(req)) {
      return NextResponse.json({ tracked: false, ignored: 'untrusted_or_bot' }, { status: 200 });
    }

    const body = await req.json().catch(() => null);
    const storeId = typeof body?.storeId === 'string' ? body.storeId.trim() : '';

    if (!storeId || !UUID_REGEX.test(storeId)) {
      return NextResponse.json({ tracked: false, ignored: true }, { status: 200 });
    }

    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json({ tracked: false }, { status: 200 });
    }

    const timezone = sanitizeTimezone(body?.timezone);
    const now = new Date();
    const { localDate, localHour } = getLocalDateAndHour(now, timezone);

    const visitorHash = buildDailyVisitorHash({
      req,
      scopeKey: storeId,
      localDate,
    });

    const admin = createAdminClient();

    const { data: tracked, error: rpcError } = await admin.rpc('record_store_visit', {
      p_store_id: storeId,
      p_timezone: timezone,
      p_local_date: localDate,
      p_local_hour: localHour,
      p_visitor_hash: visitorHash,
    });

    // Mantenimiento FinOps probabilístico (~1% de visitas reales): poda automática > 90 días
    if (tracked === true && Math.random() < 0.01) {
      admin.rpc('prune_old_store_visits', { p_keep_days: 90 }).then(() => undefined, () => undefined);
    }

    if (rpcError) {
      const twentyMinAgo = new Date(now.getTime() - 20 * 60 * 1000).toISOString();
      const { data: recent } = await admin
        .from('store_visits')
        .select('id')
        .eq('store_id', storeId)
        .eq('visitor_hash', visitorHash)
        .gte('visited_at', twentyMinAgo)
        .limit(1)
        .maybeSingle();

      if (recent) {
        return NextResponse.json({ tracked: false, deduplicated: true }, { status: 200 });
      }

      const { error } = await admin.from('store_visits').insert({
        store_id: storeId,
        visited_at: now.toISOString(),
        timezone,
        local_date: localDate,
        local_hour: localHour,
        visitor_hash: visitorHash,
      });

      return NextResponse.json({ tracked: !error }, { status: 200 });
    }

    return NextResponse.json(
      { tracked: Boolean(tracked), deduplicated: tracked === false },
      { status: 200 }
    );
  } catch {
    return NextResponse.json({ tracked: false }, { status: 200 });
  }
}
