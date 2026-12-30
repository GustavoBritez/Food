'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { FeedRotationTab } from '@/components/admin/publications/FeedRotationTab';
import { PromosRotationTab } from '@/components/admin/publications/PromosRotationTab';
import { TicketsInboxTab } from '@/components/admin/publications/TicketsInboxTab';
import {
  DEMO_ADMIN_FEED_POSTS,
  DEMO_PROMO_POSTS,
  DEMO_PUBLICATION_REQUESTS,
} from '@/lib/demo';
import type {
  AdminFeedPost,
  MapPinRequest,
  PromoPost,
  PublicationRequest,
  Store,
} from '@/lib/types';
import { cn } from '@/lib/utils';

export type PublicationsSection = 'tickets' | 'feed' | 'promos';

export type StoreOption = Pick<
  Store,
  'id' | 'name' | 'slug' | 'whatsapp' | 'logo_url' | 'subscription_status'
>;

export type PublicationsBundle = {
  tickets: PublicationRequest[];
  mapTickets: MapPinRequest[];
  feedPosts: AdminFeedPost[];
  promos: PromoPost[];
  allStores: StoreOption[];
};

type Props = {
  section: PublicationsSection;
  stores: Store[];
  userId: string;
  isDemo?: boolean;
  initialBundle?: PublicationsBundle | null;
  onBundleChange?: (bundle: PublicationsBundle) => void;
  onPendingCountChange?: (count: number) => void;
  onCountsChange?: (counts: {
    pendingTickets: number;
    activeFeed: number;
    activePromos: number;
  }) => void;
};

export function PublicationsControlCenter({
  section,
  stores,
  userId,
  isDemo = false,
  initialBundle,
  onBundleChange,
  onPendingCountChange,
  onCountsChange,
}: Props) {
  const [allStores, setAllStores] = useState<StoreOption[]>(
    () => (initialBundle?.allStores?.length ? initialBundle.allStores : stores)
  );
  const [tickets, setTickets] = useState<PublicationRequest[]>(() =>
    initialBundle ? initialBundle.tickets : isDemo ? DEMO_PUBLICATION_REQUESTS : []
  );
  const [mapTickets, setMapTickets] = useState<MapPinRequest[]>(() =>
    initialBundle ? initialBundle.mapTickets : []
  );
  const [feedPosts, setFeedPosts] = useState<AdminFeedPost[]>(() =>
    initialBundle ? initialBundle.feedPosts : isDemo ? DEMO_ADMIN_FEED_POSTS : []
  );
  const [promos, setPromos] = useState<PromoPost[]>(() =>
    initialBundle ? initialBundle.promos : isDemo ? DEMO_PROMO_POSTS : []
  );

  const [loading, setLoading] = useState(!isDemo && !initialBundle);
  const [bannerMsg, setBannerMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
    href?: string;
    hrefLabel?: string;
  } | null>(null);

  const notify = useCallback(
    (type: 'ok' | 'err', text: string, href?: string, hrefLabel?: string) => {
      setBannerMsg({ type, text, href, hrefLabel });
    },
    []
  );

  useEffect(() => {
    if (!bannerMsg) return;
    const t = setTimeout(() => setBannerMsg(null), 5500);
    return () => clearTimeout(t);
  }, [bannerMsg]);

  useEffect(() => {
    const pendingPromo = tickets.filter((t) => t.status === 'pending').length;
    const pendingMap = mapTickets.filter((t) => t.status === 'pending').length;
    const totalPending = pendingPromo + pendingMap;
    const activeFeed = feedPosts.filter((p) => p.is_active !== false).length;
    const activePromos = promos.filter((p) => p.is_active !== false).length;
    onPendingCountChange?.(totalPending);
    onCountsChange?.({ pendingTickets: totalPending, activeFeed, activePromos });
    onBundleChange?.({ tickets, mapTickets, feedPosts, promos, allStores });
  }, [
    tickets,
    mapTickets,
    feedPosts,
    promos,
    allStores,
    onPendingCountChange,
    onCountsChange,
    onBundleChange,
  ]);

  const loadAllData = useCallback(async () => {
    if (isDemo) return;
    try {
      setLoading(true);
      const [reqRes, mapReqRes, feedRes, promoRes] = await Promise.all([
        fetch('/api/publication-requests?scope=admin'),
        fetch('/api/map-requests?scope=admin'),
        fetch('/api/feed-posts?scope=admin'),
        fetch('/api/admin/promos'),
      ]);

      const [reqData, mapReqData, feedData, promoData] = await Promise.all([
        reqRes.json().catch(() => ({})),
        mapReqRes.json().catch(() => ({})),
        feedRes.json().catch(() => ({})),
        promoRes.json().catch(() => ({})),
      ]);

      if (reqRes.ok && Array.isArray(reqData.requests)) setTickets(reqData.requests);
      if (mapReqRes.ok && Array.isArray(mapReqData.requests)) setMapTickets(mapReqData.requests);
      if (feedRes.ok && Array.isArray(feedData.posts)) setFeedPosts(feedData.posts);
      if (promoRes.ok && Array.isArray(promoData.promos)) setPromos(promoData.promos);

      const mergedStores: StoreOption[] =
        (Array.isArray(promoData.stores) && promoData.stores.length > 0
          ? promoData.stores
          : Array.isArray(feedData.stores)
          ? feedData.stores
          : []) as StoreOption[];

      if (mergedStores.length > 0) {
        setAllStores(mergedStores);
      }
    } catch {
      notify('err', 'No se pudieron sincronizar las publicaciones.');
    } finally {
      setLoading(false);
    }
  }, [isDemo, notify]);

  useEffect(() => {
    if (!initialBundle && !isDemo) {
      void loadAllData();
    }
  }, [initialBundle, isDemo, loadAllData]);

  const handlePromoAction = useCallback(
    async (
      promo: PromoPost,
      action: 'toggle_active' | 'toggle_pin' | 'renew' | 'send_to_que_hacemos'
    ) => {
      if (isDemo || promo.id.startsWith('demo-')) {
        if (action === 'toggle_active') {
          setPromos((prev) =>
            prev.map((p) =>
              p.id === promo.id
                ? { ...p, is_active: p.is_active === false ? true : false }
                : p
            )
          );
        } else if (action === 'toggle_pin') {
          setPromos((prev) =>
            prev.map((p) => (p.id === promo.id ? { ...p, is_pinned: !p.is_pinned } : p))
          );
        }
        return;
      }

      try {
        const res = await fetch('/api/admin/promos', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: promo.id, action }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Operación fallida.');

        if (action === 'send_to_que_hacemos') {
          if (data.feedPost) {
            setFeedPosts((prev) => [data.feedPost as AdminFeedPost, ...prev]);
          }
          notify(
            'ok',
            '¡Publicado también en ¿Qué hacemos?!',
            '/que-hacemos',
            'Ver en ¿Qué hacemos?'
          );
        } else if (data.promo) {
          setPromos((prev) =>
            prev
              .map((p) => (p.id === promo.id ? (data.promo as PromoPost) : p))
              .sort((a, b) => Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned)))
          );
          if (action === 'renew') notify('ok', '¡Promoción renovada por 15 días más!');
          if (action === 'toggle_active') {
            notify(
              'ok',
              data.promo.is_active
                ? 'Promoción visible en Explorar.'
                : 'Promoción pausada en Explorar.'
            );
          }
        }
      } catch (err: unknown) {
        notify('err', err instanceof Error ? err.message : 'Error al actualizar promo.');
      }
    },
    [isDemo, notify]
  );

  return (
    <div className="w-full min-w-0 space-y-5">
      {bannerMsg && (
        <div
          className={cn(
            'fixed bottom-5 left-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-semibold shadow-2xl backdrop-blur-xl animate-fade-in',
            bannerMsg.type === 'ok'
              ? 'border-emerald-500/30 bg-neutral-950/95 text-white'
              : 'border-red-500/40 bg-red-600 text-white'
          )}
        >
          <span>{bannerMsg.text}</span>
          <div className="flex shrink-0 items-center gap-2">
            {bannerMsg.href && (
              <Link
                href={bannerMsg.href}
                target="_blank"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-neutral-950"
              >
                {bannerMsg.hrefLabel || 'Abrir'} <ExternalLink className="h-3 w-3" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setBannerMsg(null)}
              className="text-white/70 hover:text-white"
              aria-label="Cerrar aviso"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {section === 'tickets' && (
        <TicketsInboxTab
          tickets={tickets}
          setTickets={setTickets}
          mapTickets={mapTickets}
          setMapTickets={setMapTickets}
          setPromos={setPromos}
          setFeedPosts={setFeedPosts}
          loading={loading}
          isDemo={isDemo}
          onRefresh={() => void loadAllData()}
          notify={notify}
        />
      )}

      {section === 'feed' && (
        <FeedRotationTab
          userId={userId}
          isDemo={isDemo}
          loading={loading}
          allStores={allStores}
          feedPosts={feedPosts}
          setFeedPosts={setFeedPosts}
          promos={promos}
          setPromos={setPromos}
          onSendPromoToQueHacemos={(pr) => handlePromoAction(pr, 'send_to_que_hacemos')}
          notify={notify}
        />
      )}

      {section === 'promos' && (
        <PromosRotationTab
          userId={userId}
          isDemo={isDemo}
          loading={loading}
          allStores={allStores}
          promos={promos}
          setPromos={setPromos}
          feedPosts={feedPosts}
          onPromoAction={handlePromoAction}
          onRefresh={loadAllData}
          notify={notify}
        />
      )}
    </div>
  );
}
