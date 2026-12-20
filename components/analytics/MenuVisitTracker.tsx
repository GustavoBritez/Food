'use client';

import { useEffect } from 'react';

type Props = {
  storeId: string;
  preview?: boolean;
};

/**
 * Registra de forma silenciosa y no bloqueante la visita real de un comensal a un negocio específico (storeId),
 * capturando su zona horaria IANA para métricas por día, hora local y huso horario en el panel "Gestionar".
 */
export function MenuVisitTracker({ storeId, preview = false }: Props) {
  useEffect(() => {
    if (preview || !storeId || typeof window === 'undefined') return;
    if (storeId.startsWith('demo-')) return;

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
  }, [storeId, preview]);

  return null;
}
