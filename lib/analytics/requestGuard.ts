import crypto from 'crypto';

const DEFAULT_TZ = 'America/Argentina/Buenos_Aires';

const BOT_UA_REGEX =
  /bot|crawler|spider|slurp|curl|wget|python-requests|go-http-client|headless|lighthouse|pagespeed|facebookexternalhit|whatsapp|telegrambot|discordbot|twitterbot|linkedinbot|uptimerobot/i;

export function isKnownBotRequest(req: Request): boolean {
  const ua = (req.headers.get('user-agent') || '').trim();
  if (!ua || ua.length < 8) return true;
  return BOT_UA_REGEX.test(ua);
}

/**
 * Valida que la petición de analítica provenga del propio dominio en producción
 * para evitar inserciones falsas masivas vía scripts externos.
 */
export function isTrustedAnalyticsOrigin(req: Request): boolean {
  if (process.env.NODE_ENV !== 'production') return true;

  const rawOrigin = req.headers.get('origin') || req.headers.get('referer') || '';
  if (!rawOrigin) return false;

  try {
    const parsed = new URL(rawOrigin);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'cartaapp.com.ar' ||
      host.endsWith('.cartaapp.com.ar') ||
      host === 'cartaapp.store' ||
      host.endsWith('.cartaapp.store') ||
      host.endsWith('.vercel.app')
    ) {
      return true;
    }

    const configuredSite = process.env.NEXT_PUBLIC_SITE_URL?.trim();
    if (configuredSite) {
      const confHost = new URL(
        configuredSite.startsWith('http') ? configuredSite : `https://${configuredSite}`
      ).hostname.toLowerCase();
      if (host === confHost) return true;
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Prioriza cabeceras inyectadas por la plataforma Edge de Vercel (`x-vercel-forwarded-for`, `x-real-ip`)
 * antes que `x-forwarded-for` para impedir spoofing de IP desde el cliente.
 */
export function extractTrustedClientIp(req: Request): string {
  const vercelIp = req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelIp) return vercelIp;

  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const parts = xff
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) return parts[parts.length - 1];
  }

  return '0.0.0.0';
}

export function sanitizeTimezone(raw: unknown): string {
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

export function getLocalDateAndHour(
  now = new Date(),
  timeZone = DEFAULT_TZ
): { localDate: string; localHour: number } {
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
    /* fallback */
  }
  const iso = now.toISOString();
  return { localDate: iso.slice(0, 10), localHour: now.getUTCHours() };
}

/**
 * Genera un hash anónimo diario Zero-PII (no almacena IP cruda ni identificadores personales).
 */
export function buildDailyVisitorHash(params: {
  req: Request;
  scopeKey: string;
  localDate: string;
}): string {
  const ip = extractTrustedClientIp(params.req);
  const ua = (params.req.headers.get('user-agent') || 'unknown').slice(0, 160);
  const salt =
    process.env.ANALYTICS_HASH_SALT?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.slice(0, 24) ||
    'cartaapp-metrics-v5';

  return crypto
    .createHash('sha256')
    .update(`${salt}|${params.scopeKey}|${params.localDate}|${ip}|${ua}`)
    .digest('hex')
    .slice(0, 32);
}
