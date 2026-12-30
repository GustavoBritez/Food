'use client';

import { useEffect } from 'react';
import { trackEvent } from '@/lib/marketing/track';

type Props = {
  storeId: string;
  neighborhood?: string | null;
  preview?: boolean;
};

/**
 * Registra la visita real del comensal y el paso `menu_view` del embudo B2C en tiempo ocioso
 * (`requestIdleCallback`) para no competir jamás con el First Contentful Paint ni el LCP.
 */
export function MenuVisitTracker({ storeId, neighborhood = null, preview = false }: Props) {
  useEffect(() => {
    if (preview || !storeId || typeof window === 'undefined') return;
    if (storeId.startsWith('demo-')) return;

    const sendVisit = () => {
      trackEvent({
        eventName: 'menu_view',
        audience: 'b2c',
        storeId,
        neighborhood,
        oncePerSessionKey: `menu_view:${storeId}`,
      });

      const sessionKey = `cartaapp:visited:${storeId}`;
      try {
        if (sessionStorage.getItem(sessionKey)) return;
        sessionStorage.setItem(sessionKey, '1');
      } catch {
        /* continúa si sessionStorage está restringido */
      }

      let timezone = 'America/Argentina/Buenos_Aires';
      try {
        timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || timezone;
      } catch {
        /* default */
      }

      const payload = JSON.stringify({ storeId, timezone });

      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/api/analytics/visit', blob);
        return;
      }

      fetch('/api/analytics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => undefined);
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(sendVisit, { timeout: 2500 });
      return () => win.cancelIdleCallback?.(idleId);
    }

    const timer = window.setTimeout(sendVisit, 1200);
    return () => window.clearTimeout(timer);
  }, [storeId, neighborhood, preview]);

  return null;
}
