import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_TZ = 'America/Argentina/Buenos_Aires';

function sanitizeTimezone(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_TZ;
  const trimmed = raw.trim().slice(0, 64);
  if (!trimmed || !/^[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)*$/.test(trimmed)) {
    return DEFAULT_TZ;
  }
  try {
    Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return trimmed;
  } catch {
    return DEFAULT_TZ;
  }
}

function getLocalDateAndHour(now: Date, timeZone: string): { localDate: string; localHour: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    }).formatToParts(now);

    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const year = get('year');
    const month = get('month');
    const day = get('day');
    const rawHour = Number(get('hour'));
    const localHour = Number.isFinite(rawHour) ? rawHour % 24 : now.getUTCHours();

    if (year && month && day) {
      return { localDate: `${year}-${month}-${day}`, localHour };
    }
  } catch {
    /* fallback UTC-3 */
  }
  const iso = now.toISOString();
  return { localDate: iso.slice(0, 10), localHour: now.getUTCHours() };
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const storeId = typeof body?.storeId === 'string' ? body.storeId.trim() : '';

    // Ignorar tiendas demo en memoria sin generar error
    if (!storeId || !UUID_REGEX.test(storeId)) {
      return NextResponse.json({ tracked: false, ignored: true }, { status: 200 });
    }

    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json({ tracked: false }, { status: 200 });
    }

    const timezone = sanitizeTimezone(body?.timezone);
    const now = new Date();
    const { localDate, localHour } = getLocalDateAndHour(now, timezone);

    // Hash anónimo diario por visitante + negocio (sin guardar IP cruda por privacidad)
    const forwardedFor = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '0.0.0.0';
    const userAgent = (req.headers.get('user-agent') || 'unknown').slice(0, 160);
    const salt = process.env.ANALYTICS_HASH_SALT || 'cartaapp-metrics-v4';
    const visitorHash = crypto
      .createHash('sha256')
      .update(`${salt}|${storeId}|${localDate}|${forwardedFor}|${userAgent}`)
      .digest('hex')
      .slice(0, 32);

    const admin = createAdminClient();

    // Registro atómico en 1 solo round-trip SQL (deduplicación 20 min indexada)
    const { data: tracked, error: rpcError } = await admin.rpc('record_store_visit', {
      p_store_id: storeId,
      p_timezone: timezone,
      p_local_date: localDate,
      p_local_hour: localHour,
      p_visitor_hash: visitorHash,
    });

    if (rpcError) {
      // Fallback compatible si la RPC aún no estuviera instalada en algún entorno local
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
