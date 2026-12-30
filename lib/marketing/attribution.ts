export type StoredAttribution = {
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  captured_at: number;
};

export const ATTRIBUTION_COOKIE_NAME = 'cartaapp_attr';
const ATTRIBUTION_STORAGE_KEY = 'cartaapp:attribution:v1';
const ATTRIBUTION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 días

function cleanParam(raw: string | null | undefined, maxLen = 64): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, maxLen);
  return cleaned || null;
}

/**
 * Captura parámetros UTM (o `?ref=`) de la URL actual y los persiste en:
 *  - Cookie first-party `cartaapp_attr` (7 días, SameSite=Lax)
 *  - `sessionStorage` para navegación instantánea entre `/`, `/mapa`, `/menu-principal` y `/login`
 */
export function captureAttributionFromLocation(): StoredAttribution | null {
  if (typeof window === 'undefined') return null;

  try {
    const params = new URLSearchParams(window.location.search);
    const utmSource = cleanParam(params.get('utm_source') || params.get('ref'), 64);
    const utmMedium = cleanParam(params.get('utm_medium'), 64);
    const utmCampaign = cleanParam(params.get('utm_campaign'), 64);
    const utmContent = cleanParam(params.get('utm_content'), 80);

    if (!utmSource && !utmMedium && !utmCampaign && !utmContent) {
      return readStoredAttribution();
    }

    const payload: StoredAttribution = {
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      utm_content: utmContent,
      captured_at: Date.now(),
    };

    const serialized = encodeURIComponent(JSON.stringify(payload));
    const secureFlag = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${ATTRIBUTION_COOKIE_NAME}=${serialized}; Path=/; Max-Age=${ATTRIBUTION_TTL_SECONDS}; SameSite=Lax${secureFlag}`;

    try {
      sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* sessionStorage restringido */
    }

    return payload;
  } catch {
    return null;
  }
}

export function readStoredAttribution(): StoredAttribution | null {
  if (typeof window === 'undefined') return null;

  try {
    const fromSession = sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY);
    if (fromSession) {
      const parsed = JSON.parse(fromSession) as StoredAttribution;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    /* fallback a cookie */
  }

  try {
    const cookies = document.cookie ? document.cookie.split('; ') : [];
    for (const entry of cookies) {
      if (entry.startsWith(`${ATTRIBUTION_COOKIE_NAME}=`)) {
        const rawVal = entry.slice(ATTRIBUTION_COOKIE_NAME.length + 1);
        const parsed = JSON.parse(decodeURIComponent(rawVal)) as StoredAttribution;
        if (parsed && typeof parsed === 'object') {
          try {
            sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(parsed));
          } catch {
            /* noop */
          }
          return parsed;
        }
      }
    }
  } catch {
    /* noop */
  }

  return null;
}
