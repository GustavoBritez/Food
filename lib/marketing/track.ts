import { readStoredAttribution } from '@/lib/marketing/attribution';

export type ClientMarketingEventName =
  | 'landing_view'
  | 'map_open'
  | 'map_pin_click'
  | 'event_view'
  | 'promo_click'
  | 'menu_view'
  | 'whatsapp_click'
  | 'table_order'
  | 'pwa_install'
  | 'demo_click'
  | 'b2b_signup_start'
  | 'store_created_free';

export type MarketingAudience = 'b2c' | 'b2b';

export type TrackEventParams = {
  eventName: ClientMarketingEventName;
  audience?: MarketingAudience;
  storeId?: string | null;
  neighborhood?: string | null;
  path?: string | null;
  /** Clave opcional para disparar como máximo 1 vez por sesión del navegador (ej. table_order por local) */
  oncePerSessionKey?: string;
};

/**
 * Envía un evento de atribución / embudo sin bloquear jamás el render ni el LCP
 * usando `navigator.sendBeacon` (o `fetch` con `keepalive: true`).
 */
export function trackEvent({
  eventName,
  audience = 'b2c',
  storeId = null,
  neighborhood = null,
  path = null,
  oncePerSessionKey,
}: TrackEventParams): void {
  if (typeof window === 'undefined') return;
  if (storeId && storeId.startsWith('demo-')) return;

  if (oncePerSessionKey) {
    try {
      const storageKey = `cartaapp:evt:${oncePerSessionKey}`;
      if (sessionStorage.getItem(storageKey)) return;
      sessionStorage.setItem(storageKey, '1');
    } catch {
      /* continúa si sessionStorage está bloqueado */
    }
  }

  const attr = readStoredAttribution();
  let timezone = 'America/Argentina/Buenos_Aires';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
  } catch {
    /* default */
  }

  const payload = JSON.stringify({
    eventName,
    audience,
    storeId: storeId || null,
    neighborhood: neighborhood || null,
    path: path || window.location.pathname,
    timezone,
    campaignSlug: attr?.utm_campaign ?? null,
    utmSource: attr?.utm_source ?? null,
    utmMedium: attr?.utm_medium ?? null,
    utmContent: attr?.utm_content ?? null,
  });

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/analytics/event', blob);
      return;
    }

    fetch('/api/analytics/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* best-effort non-blocking */
  }
}
