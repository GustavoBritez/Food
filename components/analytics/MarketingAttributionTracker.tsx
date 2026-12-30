'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { captureAttributionFromLocation } from '@/lib/marketing/attribution';
import { trackEvent } from '@/lib/marketing/track';

function AttributionObserver() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() || '';

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const run = () => {
      captureAttributionFromLocation();

      if (pathname === '/') {
        trackEvent({
          eventName: 'landing_view',
          audience: 'b2c',
          path: '/',
          oncePerSessionKey: 'landing_view',
        });
      } else if (pathname === '/mapa') {
        trackEvent({
          eventName: 'map_open',
          audience: 'b2c',
          path: '/mapa',
          oncePerSessionKey: 'map_open',
        });
      } else if (pathname === '/login') {
        trackEvent({
          eventName: 'b2b_signup_start',
          audience: 'b2b',
          path: '/login',
          oncePerSessionKey: 'b2b_signup_start',
        });
      } else if (pathname === '/p/demo' || pathname === '/p/demo-truck') {
        trackEvent({
          eventName: 'demo_click',
          audience: 'b2b',
          path: pathname,
          oncePerSessionKey: `demo_click:${pathname}`,
        });
      }
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(run, { timeout: 2200 });
      return () => win.cancelIdleCallback?.(id);
    }

    const timer = window.setTimeout(run, 900);
    return () => window.clearTimeout(timer);
  }, [pathname, searchKey]);

  return null;
}

export function MarketingAttributionTracker() {
  return (
    <Suspense fallback={null}>
      <AttributionObserver />
    </Suspense>
  );
}
