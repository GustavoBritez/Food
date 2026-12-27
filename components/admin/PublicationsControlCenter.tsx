'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  Flame,
  ImagePlus,
  Inbox,
  Loader2,
  MapPin,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Store as StoreIcon,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { ClocheIcon } from '@/components/ClocheIcon';
import { AdminFeedComposer } from '@/components/feed/AdminFeedComposer';
import { GhibliFoodIcon } from '@/components/map/GhibliFoodIcons';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import {
  DEMO_ADMIN_FEED_POSTS,
  DEMO_PROMO_POSTS,
  DEMO_PUBLICATION_REQUESTS,
} from '@/lib/demo';
import { extractStoragePathFromUrl, uploadImage } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type {
  AdminFeedPost,
  MapPinRequest,
  PromoPost,
  PublicationRequest,
  PublicationRequestStatus,
  PublicationTargetFeed,
  Store,
} from '@/lib/types';
import { cn, formatPrice, normalizeWhatsapp } from '@/lib/utils';

export type PublicationsSection = 'tickets' | 'feed' | 'promos';

type StoreOption = Pick<
  Store,
  'id' | 'name' | 'slug' | 'whatsapp' | 'logo_url' | 'subscription_status'
>;

type Props = {
  section: PublicationsSection;
  stores: Store[];
  userId: string;
  isDemo?: boolean;
  onPendingCountChange?: (count: number) => void;
  onCountsChange?: (counts: { pendingTickets: number; activeFeed: number; activePromos: number }) => void;
};

function getDaysRemaining(expiresAt: string) {
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / 86_400_000));
}

function formatShortDate(iso: string) {
  return new Intl.DateTimeFormat('es-AR', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
}

export function PublicationsControlCenter({
  section,
  stores,
  userId,
  isDemo = false,
  onPendingCountChange,
  onCountsChange,
}: Props) {
  const [allStores, setAllStores] = useState<StoreOption[]>(stores);

  // Estado global sincronizado de Tickets (Promos + Mapa/Eventos), ¿Qué hacemos? y Explorar
  const [tickets, setTickets] = useState<PublicationRequest[]>(() =>
    isDemo ? DEMO_PUBLICATION_REQUESTS : []
  );
  const [mapTickets, setMapTickets] = useState<MapPinRequest[]>([]);
  const [ticketCategory, setTicketCategory] = useState<'promos' | 'map'>('promos');
  const [mapAdminNotes, setMapAdminNotes] = useState<Record<string, string>>({});
  const [feedPosts, setFeedPosts] = useState<AdminFeedPost[]>(() =>
    isDemo ? DEMO_ADMIN_FEED_POSTS : []
  );
  const [promos, setPromos] = useState<PromoPost[]>(() =>
    isDemo ? DEMO_PROMO_POSTS : []
  );

  const [loading, setLoading] = useState(!isDemo);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<{
    type: 'ok' | 'err';
    text: string;
    href?: string;
    hrefLabel?: string;
  } | null>(null);

  // Filtros de visualización
  const [ticketFilter, setTicketFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>(
    'pending'
  );
  const [feedFilter, setFeedFilter] = useState<'all' | 'active' | 'paused'>('all');
  const [promoFilter, setPromoFilter] = useState<'all' | 'active' | 'paused'>('all');

  // Ticket en revisión / edición antes de aprobar
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewTarget, setReviewTarget] = useState<PublicationTargetFeed>('explorar');
  const [reviewTitle, setReviewTitle] = useState('');
  const [reviewCaption, setReviewCaption] = useState('');
  const [reviewBadge, setReviewBadge] = useState('');
  const [reviewPrice, setReviewPrice] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewPinned, setReviewPinned] = useState(false);
  const [reviewDays, setReviewDays] = useState('15');

  // Edición inline de publicación en "¿Qué hacemos?" (rotar local, texto o fotos)
  const [editingFeedId, setEditingFeedId] = useState<string | null>(null);
  const [editFeedStoreId, setEditFeedStoreId] = useState<string>('__NONE__');
  const [editFeedTitle, setEditFeedTitle] = useState('');
  const [editFeedContent, setEditFeedContent] = useState('');
  const [editFeedBadge, setEditFeedBadge] = useState('');
  const [editFeedPrice, setEditFeedPrice] = useState('');
  const [editFeedCta, setEditFeedCta] = useState('');
  const [editFeedImages, setEditFeedImages] = useState<string[]>([]);
  const [uploadingEditFeed, setUploadingEditFeed] = useState(false);
  const editFeedFileRef = useRef<HTMLInputElement>(null);

  // Formulario nueva promo directa en Explorar + Edición inline de promo existente
  const [showNewPromoForm, setShowNewPromoForm] = useState(false);
  const [newPromoStoreId, setNewPromoStoreId] = useState<string>(stores[0]?.id ?? '__CUSTOM__');
  const [customStoreName, setCustomStoreName] = useState('');
  const [customStoreSlug, setCustomStoreSlug] = useState('');
  const [customStoreWp, setCustomStoreWp] = useState('');
  const [newPromoImage, setNewPromoImage] = useState<string | null>(null);
  const [newPromoBadge, setNewPromoBadge] = useState('');
  const [newPromoPrice, setNewPromoPrice] = useState('');
  const [newPromoCaption, setNewPromoCaption] = useState('');
  const [newPromoPinned, setNewPromoPinned] = useState(false);
  const [uploadingPromoPhoto, setUploadingPromoPhoto] = useState(false);
  const [publishingPromo, setPublishingPromo] = useState(false);
  const newPromoFileRef = useRef<HTMLInputElement>(null);

  const [editingPromoId, setEditingPromoId] = useState<string | null>(null);
  const [editPromoStoreId, setEditPromoStoreId] = useState<string>('__CUSTOM__');
  const [editPromoCaption, setEditPromoCaption] = useState('');
  const [editPromoBadge, setEditPromoBadge] = useState('');
  const [editPromoPrice, setEditPromoPrice] = useState('');
  const [editPromoImage, setEditPromoImage] = useState<string>('');
  const [uploadingEditPromo, setUploadingEditPromo] = useState(false);
  const editPromoFileRef = useRef<HTMLInputElement>(null);

  function notify(type: 'ok' | 'err', text: string, href?: string, hrefLabel?: string) {
    setBannerMsg({ type, text, href, hrefLabel });
  }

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
  }, [tickets, mapTickets, feedPosts, promos, onPendingCountChange, onCountsChange]);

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

      if (reqRes.ok && Array.isArray(reqData.requests)) {
        setTickets(reqData.requests);
      }
      if (mapReqRes.ok && Array.isArray(mapReqData.requests)) {
        setMapTickets(mapReqData.requests);
      }
      if (feedRes.ok && Array.isArray(feedData.posts)) {
        setFeedPosts(feedData.posts);
      }
      if (promoRes.ok && Array.isArray(promoData.promos)) {
        setPromos(promoData.promos);
      }

      const mergedStores: StoreOption[] =
        (Array.isArray(promoData.stores) && promoData.stores.length > 0
          ? promoData.stores
          : Array.isArray(feedData.stores)
          ? feedData.stores
          : []) as StoreOption[];

      if (mergedStores.length > 0) {
        setAllStores(mergedStores);
        setNewPromoStoreId((prev) =>
          prev && prev !== '__CUSTOM__' ? prev : mergedStores[0].id
        );
      }
    } catch {
      notify('err', 'No se pudieron sincronizar las publicaciones.');
    } finally {
      setLoading(false);
    }
  }, [isDemo]);

  useEffect(() => {
    loadAllData();
  }, [loadAllData]);

  // ===========================================================================
  // 1. ACCIONES SOBRE TICKETS / SOLICITUDES DE LOCALES
  // ===========================================================================

  function openTicketReview(ticket: PublicationRequest) {
    setReviewingId(ticket.id);
    setReviewTarget(ticket.target_feed);
    setReviewTitle(ticket.title || '');
    setReviewCaption(ticket.caption || '');
    setReviewBadge(ticket.badge_text || '');
    setReviewPrice(ticket.promo_price != null ? String(ticket.promo_price) : '');
    setReviewNotes(ticket.admin_notes || '');
    setReviewPinned(false);
    setReviewDays('15');
  }

  async function handleProcessTicket(ticket: PublicationRequest, action: 'approve' | 'reject') {
    const isOpenEditor = reviewingId === ticket.id;
    const payload = {
      id: ticket.id,
      action,
      target_feed: isOpenEditor ? reviewTarget : ticket.target_feed,
      title: isOpenEditor ? reviewTitle.trim() || null : ticket.title ?? null,
      caption: isOpenEditor ? reviewCaption.trim() : ticket.caption,
      badge_text: isOpenEditor ? reviewBadge.trim() || null : ticket.badge_text ?? null,
      promo_price: isOpenEditor
        ? reviewPrice.trim() === ''
          ? null
          : Number(reviewPrice)
        : ticket.promo_price ?? null,
      admin_notes: isOpenEditor ? reviewNotes.trim() || null : ticket.admin_notes ?? null,
      is_pinned: isOpenEditor ? reviewPinned : false,
      duration_days: isOpenEditor ? Number(reviewDays) || 15 : 15,
    };

    if (isDemo) {
      const nextStatus: PublicationRequestStatus =
        action === 'approve' ? 'approved' : 'rejected';
      setTickets((prev) =>
        prev.map((t) =>
          t.id === ticket.id
            ? {
                ...t,
                status: nextStatus,
                target_feed: payload.target_feed,
                title: payload.title,
                caption: payload.caption,
                badge_text: payload.badge_text,
                promo_price: payload.promo_price,
                admin_notes: payload.admin_notes,
                reviewed_at: new Date().toISOString(),
              }
            : t
        )
      );
      setReviewingId(null);
      notify(
        'ok',
        action === 'approve'
          ? '¡Solicitud aprobada y publicada!'
          : 'Solicitud rechazada.'
      );
      return;
    }

    try {
      setBusyId(ticket.id);
      const res = await fetch('/api/publication-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo procesar el ticket.');
      }

      setTickets((prev) =>
        prev.map((t) => (t.id === ticket.id ? (data.request as PublicationRequest) : t))
      );
      if (data.promo) {
        setPromos((prev) => [data.promo as PromoPost, ...prev]);
      }
      if (data.feedPost) {
        setFeedPosts((prev) => [data.feedPost as AdminFeedPost, ...prev]);
      }
      setReviewingId(null);
      notify(
        'ok',
        action === 'approve'
          ? `¡Ticket de ${ticket.store?.name || 'local'} aprobado y publicado en vivo!`
          : 'Solicitud marcada como rechazada.'
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al procesar ticket.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteTicket(ticketId: string) {
    if (!confirm('¿Eliminar este registro de solicitud?')) return;
    if (isDemo || ticketId.startsWith('demo-')) {
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
      return;
    }

    try {
      setBusyId(ticketId);
      const res = await fetch(
        `/api/publication-requests?id=${encodeURIComponent(ticketId)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) throw new Error('No se pudo eliminar el ticket.');
      setTickets((prev) => prev.filter((t) => t.id !== ticketId));
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar ticket.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleProcessMapTicket(
    req: MapPinRequest,
    action: 'approve' | 'reject'
  ) {
    try {
      setBusyId(req.id);
      const res = await fetch('/api/map-requests', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: req.id,
          action,
          admin_notes: mapAdminNotes[req.id]?.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo procesar la solicitud.');

      setMapTickets((prev) =>
        prev.map((item) => (item.id === req.id ? (data.request as MapPinRequest) : item))
      );
      notify(
        'ok',
        action === 'approve'
          ? req.request_type === 'event_join'
            ? `¡${req.store?.name || 'Local'} aprobado en el evento!`
            : `¡Punto de ${req.store?.name || 'Local'} publicado en el Paseo Gastronómico!`
          : 'Solicitud de mapa marcada como rechazada.',
        action === 'approve' ? '/mapa' : undefined,
        action === 'approve' ? 'Ver Paseo' : undefined
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al procesar solicitud.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteMapTicket(reqId: string) {
    if (!confirm('¿Eliminar esta solicitud del historial?')) return;
    try {
      setBusyId(reqId);
      const res = await fetch(`/api/map-requests?id=${encodeURIComponent(reqId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('No se pudo eliminar.');
      setMapTickets((prev) => prev.filter((r) => r.id !== reqId));
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setBusyId(null);
    }
  }

  // ===========================================================================
  // 2. ACCIONES DE ROTACIÓN Y EDICIÓN EN "¿QUÉ HACEMOS?"
  // ===========================================================================

  async function handleToggleFeedActive(post: AdminFeedPost) {
    const nextActive = post.is_active === false ? true : false;
    if (isDemo || post.id.startsWith('demo-')) {
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, is_active: nextActive } : p))
      );
      return;
    }

    try {
      setBusyId(post.id);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: post.id,
          action: 'toggle_active',
          is_active: nextActive,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al cambiar visibilidad.');
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === post.id ? (data.post as AdminFeedPost) : p))
      );
      notify(
        'ok',
        nextActive
          ? 'Publicación activada en ¿Qué hacemos?.'
          : 'Publicación pausada de la rotación pública.'
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al actualizar.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleFeedPin(post: AdminFeedPost) {
    const nextPinned = !post.is_pinned;
    if (isDemo || post.id.startsWith('demo-')) {
      setFeedPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, is_pinned: nextPinned } : p))
      );
      return;
    }

    try {
      setBusyId(post.id);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: post.id,
          action: 'toggle_pin',
          is_pinned: nextPinned,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Error al fijar publicación.');
      setFeedPosts((prev) =>
        prev
          .map((p) => (p.id === post.id ? (data.post as AdminFeedPost) : p))
          .sort((a, b) => Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned)))
      );
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al fijar.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleMoveFeedOrder(index: number, direction: -1 | 1) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= feedPosts.length) return;

    const reordered = [...feedPosts];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setFeedPosts(reordered);

    if (isDemo) return;

    try {
      await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reorder',
          ordered_ids: reordered.map((p) => p.id),
        }),
      });
    } catch {
      /* noop */
    }
  }

  function startEditingFeedPost(post: AdminFeedPost) {
    setEditingFeedId(post.id);
    setEditFeedStoreId(post.store_id || '__NONE__');
    setEditFeedTitle(post.title || '');
    setEditFeedContent(post.content || '');
    setEditFeedBadge(post.badge_text || '');
    setEditFeedPrice(post.promo_price != null ? String(post.promo_price) : '');
    setEditFeedCta(post.cta_label || '');
    setEditFeedImages(Array.isArray(post.image_urls) ? post.image_urls : []);
  }

  async function handleEditFeedUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    const remaining = 3 - editFeedImages.length;
    if (remaining <= 0) return;

    if (isDemo) {
      setEditFeedImages((prev) => [
        ...prev,
        'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?auto=format&fit=crop&w=1080&q=80',
      ]);
      return;
    }

    try {
      setUploadingEditFeed(true);
      const supabase = createClient();
      const uploaded: string[] = [];
      for (const f of files.slice(0, remaining)) {
        const url = await uploadImage(supabase, userId, f);
        uploaded.push(url);
      }
      setEditFeedImages((prev) => [...prev, ...uploaded].slice(0, 3));
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'No se pudo subir la imagen.');
    } finally {
      setUploadingEditFeed(false);
      if (editFeedFileRef.current) editFeedFileRef.current.value = '';
    }
  }

  async function handleSaveFeedEdit(postId: string) {
    if (!editFeedContent.trim()) {
      notify('err', 'El contenido no puede estar vacío.');
      return;
    }

    if (isDemo || postId.startsWith('demo-')) {
      const s =
        editFeedStoreId !== '__NONE__'
          ? allStores.find((x) => x.id === editFeedStoreId) ?? null
          : null;
      setFeedPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? {
                ...p,
                title: editFeedTitle.trim() || null,
                content: editFeedContent.trim(),
                image_urls: editFeedImages,
                store_id: s?.id ?? null,
                store_name: s?.name ?? null,
                store_slug: s?.slug ?? null,
                store_whatsapp: s?.whatsapp ?? null,
                author_label: s ? s.name : 'Carta App',
                badge_text: editFeedBadge.trim() || null,
                promo_price: editFeedPrice ? Number(editFeedPrice) : null,
                cta_label: editFeedCta.trim() || null,
              }
            : p
        )
      );
      setEditingFeedId(null);
      notify('ok', 'Publicación actualizada.');
      return;
    }

    try {
      setBusyId(postId);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: postId,
          action: 'edit',
          store_id: editFeedStoreId,
          title: editFeedTitle.trim() || null,
          content: editFeedContent.trim(),
          image_urls: editFeedImages,
          badge_text: editFeedBadge.trim() || null,
          promo_price: editFeedPrice.trim() === '' ? null : Number(editFeedPrice),
          cta_label: editFeedCta.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.');

      setFeedPosts((prev) =>
        prev.map((p) => (p.id === postId ? (data.post as AdminFeedPost) : p))
      );
      setEditingFeedId(null);
      notify('ok', '¡Publicación rotada/actualizada en ¿Qué hacemos?!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al guardar cambios.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCrossPostToExplorar(post: AdminFeedPost) {
    if (isDemo) {
      notify('ok', 'Copiada a Explorar (Modo Demo).');
      return;
    }
    try {
      setBusyId(post.id);
      const res = await fetch('/api/feed-posts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: post.id, action: 'send_to_explorar' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo enviar a Explorar.');
      if (data.promo) {
        setPromos((prev) => [data.promo as PromoPost, ...prev]);
      }
      notify('ok', '¡Publicación enviada también a Explorar por 15 días!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al copiar a Explorar.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteFeedPost(postId: string) {
    if (!confirm('¿Eliminar definitivamente esta publicación de ¿Qué hacemos??')) return;
    if (isDemo || postId.startsWith('demo-')) {
      setFeedPosts((prev) => prev.filter((p) => p.id !== postId));
      return;
    }
    try {
      setBusyId(postId);
      const res = await fetch(`/api/feed-posts?id=${encodeURIComponent(postId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('No se pudo eliminar.');
      setFeedPosts((prev) => prev.filter((p) => p.id !== postId));
      notify('ok', 'Publicación eliminada.');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setBusyId(null);
    }
  }

  // ===========================================================================
  // 3. ACCIONES DE ROTACIÓN Y EDICIÓN EN "EXPLORAR (PROMOS 15D)"
  // ===========================================================================

  async function handleNewPromoPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingPromoPhoto(true);
      if (isDemo) {
        setNewPromoImage(URL.createObjectURL(file));
        return;
      }
      const supabase = createClient();
      const url = await uploadImage(supabase, userId, file);
      setNewPromoImage(url);
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error subiendo imagen.');
    } finally {
      setUploadingPromoPhoto(false);
      if (newPromoFileRef.current) newPromoFileRef.current.value = '';
    }
  }

  async function handleCreateDirectPromo(e: React.FormEvent) {
    e.preventDefault();
    const chosenStore =
      newPromoStoreId !== '__CUSTOM__'
        ? allStores.find((s) => s.id === newPromoStoreId) ?? null
        : null;

    const finalName = chosenStore ? chosenStore.name : customStoreName.trim();
    const finalSlug = chosenStore
      ? chosenStore.slug
      : customStoreSlug.trim().toLowerCase() || null;
    const finalWp = normalizeWhatsapp(
      chosenStore ? chosenStore.whatsapp : customStoreWp
    );

    if (!finalName || finalName.length < 2) {
      notify('err', 'Elegí un local o escribí su nombre.');
      return;
    }
    if (!/^[0-9]{8,15}$/.test(finalWp)) {
      notify('err', 'Ingresá un WhatsApp válido (8 a 15 dígitos).');
      return;
    }
    if (!newPromoImage) {
      notify('err', 'Subí una imagen para la promoción.');
      return;
    }
    if (!newPromoCaption.trim()) {
      notify('err', 'Escribí la descripción de la promoción.');
      return;
    }

    if (isDemo) {
      const created: PromoPost = {
        id: `demo-promo-${Date.now()}`,
        store_id: chosenStore?.id ?? null,
        store_name: finalName,
        store_slug: finalSlug,
        store_whatsapp: finalWp,
        store_logo_url: chosenStore?.logo_url ?? null,
        image_url: newPromoImage,
        caption: newPromoCaption.trim(),
        badge_text: newPromoBadge.trim() || null,
        promo_price: newPromoPrice ? Number(newPromoPrice) : null,
        is_pinned: newPromoPinned,
        is_active: true,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 15 * 86_400_000).toISOString(),
      };
      setPromos((prev) => [created, ...prev]);
      setShowNewPromoForm(false);
      setNewPromoImage(null);
      setNewPromoCaption('');
      setNewPromoBadge('');
      setNewPromoPrice('');
      notify('ok', '¡Promoción publicada en Explorar!');
      return;
    }

    try {
      setPublishingPromo(true);
      const res = await fetch('/api/admin/promos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          store_id: chosenStore?.id ?? null,
          store_name: finalName,
          store_slug: finalSlug,
          store_whatsapp: finalWp,
          store_logo_url: chosenStore?.logo_url ?? null,
          image_url: newPromoImage,
          storage_path: extractStoragePathFromUrl(newPromoImage),
          caption: newPromoCaption.trim(),
          badge_text: newPromoBadge.trim() || null,
          promo_price: newPromoPrice ? Number(newPromoPrice) : null,
          is_pinned: newPromoPinned,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo publicar.');
      setPromos((prev) => [data.promo as PromoPost, ...prev]);
      setShowNewPromoForm(false);
      setNewPromoImage(null);
      setNewPromoCaption('');
      setNewPromoBadge('');
      setNewPromoPrice('');
      setNewPromoPinned(false);
      notify('ok', '¡Promoción publicada en Explorar por 15 días!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al publicar promo.');
    } finally {
      setPublishingPromo(false);
    }
  }

  async function handlePromoAction(
    promo: PromoPost,
    action: 'toggle_active' | 'toggle_pin' | 'renew' | 'send_to_que_hacemos'
  ) {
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
      setBusyId(promo.id);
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
    } finally {
      setBusyId(null);
    }
  }

  async function handleMovePromoOrder(index: number, direction: -1 | 1) {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= promos.length) return;

    const reordered = [...promos];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);
    setPromos(reordered);

    if (isDemo) return;

    try {
      await fetch('/api/admin/promos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reorder',
          ordered_ids: reordered.map((p) => p.id),
        }),
      });
    } catch {
      /* noop */
    }
  }

  function startEditingPromo(promo: PromoPost) {
    setEditingPromoId(promo.id);
    setEditPromoStoreId(promo.store_id || '__CUSTOM__');
    setEditPromoCaption(promo.caption || '');
    setEditPromoBadge(promo.badge_text || '');
    setEditPromoPrice(promo.promo_price != null ? String(promo.promo_price) : '');
    setEditPromoImage(promo.image_url);
  }

  async function handleEditPromoPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setUploadingEditPromo(true);
      if (isDemo) {
        setEditPromoImage(URL.createObjectURL(file));
        return;
      }
      const supabase = createClient();
      const url = await uploadImage(supabase, userId, file);
      setEditPromoImage(url);
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'No se pudo subir la foto.');
    } finally {
      setUploadingEditPromo(false);
      if (editPromoFileRef.current) editPromoFileRef.current.value = '';
    }
  }

  async function handleSavePromoEdit(promoId: string) {
    if (!editPromoCaption.trim()) {
      notify('err', 'La descripción es obligatoria.');
      return;
    }

    if (isDemo) {
      setEditingPromoId(null);
      return;
    }

    try {
      setBusyId(promoId);
      const res = await fetch('/api/admin/promos', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: promoId,
          action: 'edit',
          store_id: editPromoStoreId,
          image_url: editPromoImage,
          caption: editPromoCaption.trim(),
          badge_text: editPromoBadge.trim() || null,
          promo_price: editPromoPrice.trim() === '' ? null : Number(editPromoPrice),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo guardar.');

      setPromos((prev) =>
        prev.map((p) => (p.id === promoId ? (data.promo as PromoPost) : p))
      );
      setEditingPromoId(null);
      notify('ok', '¡Promoción actualizada en Explorar!');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al editar promoción.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeletePromo(promoId: string) {
    if (!confirm('¿Eliminar esta promoción de Explorar?')) return;
    if (isDemo || promoId.startsWith('demo-')) {
      setPromos((prev) => prev.filter((p) => p.id !== promoId));
      return;
    }
    try {
      setBusyId(promoId);
      const res = await fetch(`/api/admin/promos?id=${encodeURIComponent(promoId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('No se pudo eliminar.');
      setPromos((prev) => prev.filter((p) => p.id !== promoId));
      notify('ok', 'Promoción eliminada.');
    } catch (err: unknown) {
      notify('err', err instanceof Error ? err.message : 'Error al eliminar.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCleanupExpiredPromos() {
    if (isDemo) {
      notify('ok', '0 promociones vencidas.');
      return;
    }
    try {
      setBusyId('cleanup');
      const res = await fetch('/api/admin/promos?action=cleanup', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      notify(
        'ok',
        `Limpieza completada: ${data.cleaned ?? 0} promoción(es) vencida(s) eliminada(s).`
      );
      await loadAllData();
    } catch {
      notify('err', 'Error al purgar vencidas.');
    } finally {
      setBusyId(null);
    }
  }

  // Contadores derivados
  const pendingTicketsCount = tickets.filter((t) => t.status === 'pending').length;
  const approvedTicketsCount = tickets.filter((t) => t.status === 'approved').length;
  const rejectedTicketsCount = tickets.filter((t) => t.status === 'rejected').length;

  const pendingMapTicketsCount = mapTickets.filter((t) => t.status === 'pending').length;
  const approvedMapTicketsCount = mapTickets.filter((t) => t.status === 'approved').length;
  const rejectedMapTicketsCount = mapTickets.filter((t) => t.status === 'rejected').length;

  const filteredTickets = tickets.filter((t) =>
    ticketFilter === 'all' ? true : t.status === ticketFilter
  );
  const filteredMapTickets = mapTickets.filter((t) =>
    ticketFilter === 'all' ? true : t.status === ticketFilter
  );

  const activeFeedCount = feedPosts.filter((p) => p.is_active !== false).length;
  const pausedFeedCount = feedPosts.length - activeFeedCount;
  const filteredFeedPosts = feedPosts.filter((p) => {
    if (feedFilter === 'active') return p.is_active !== false;
    if (feedFilter === 'paused') return p.is_active === false;
    return true;
  });

  const activePromosCount = promos.filter((p) => p.is_active !== false).length;
  const pausedPromosCount = promos.length - activePromosCount;
  const filteredPromos = promos.filter((p) => {
    if (promoFilter === 'active') return p.is_active !== false;
    if (promoFilter === 'paused') return p.is_active === false;
    return true;
  });

  // Permite saber qué promociones de Explorar ya están publicadas también en ¿Qué hacemos?
  const feedImageSet = new Set(
    feedPosts.flatMap((fp) => (Array.isArray(fp.image_urls) ? fp.image_urls : []))
  );
  const isPromoInQueHacemos = (promo: PromoPost) =>
    feedImageSet.has(promo.image_url) ||
    feedPosts.some(
      (fp) =>
        fp.store_id === promo.store_id &&
        fp.content.trim().toLowerCase() === promo.caption.trim().toLowerCase()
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

      {/* =====================================================================
          SECCIÓN A: BANDEJA DE TICKETS / SOLICITUDES DE LOCALES
         ===================================================================== */}
      {section === 'tickets' && (
        <div className="space-y-4">
          {/* Selector de categoría de tickets: Promos/Muros vs Mapa/Eventos */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-black/[0.06] bg-white p-1.5 shadow-soft sm:inline-flex">
            <button
              type="button"
              onClick={() => setTicketCategory('promos')}
              className={cn(
                'btn h-9 rounded-xl px-4 text-xs font-bold',
                ticketCategory === 'promos'
                  ? 'bg-ink text-white shadow-sm'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              )}
            >
              <Flame className="h-3.5 w-3.5 shrink-0" />
              <span>Promos y Muros</span>
              {pendingTicketsCount > 0 && (
                <span className="ml-1 inline-flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1.5 text-[10px] font-extrabold text-white">
                  {pendingTicketsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setTicketCategory('map')}
              className={cn(
                'btn h-9 rounded-xl px-4 text-xs font-bold',
                ticketCategory === 'map'
                  ? 'bg-ink text-white shadow-sm'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              )}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span>Mapa y Eventos</span>
              {pendingMapTicketsCount > 0 && (
                <span className="ml-1 inline-flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-amber-500 px-1.5 text-[10px] font-extrabold text-neutral-950">
                  {pendingMapTicketsCount}
                </span>
              )}
            </button>
          </div>

          <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <div className="flex items-center gap-2">
                <Inbox className="h-4 w-4 text-ink" />
                <h3 className="text-base font-bold text-ink">
                  {ticketCategory === 'promos'
                    ? 'Solicitudes de Promociones y Publicaciones'
                    : 'Solicitudes de Puntos en Mapa y Eventos'}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {ticketCategory === 'promos'
                  ? 'Revisá, contactá por WhatsApp si hace falta, y aprobá los tickets de promociones.'
                  : 'Verificá ubicaciones antes de publicarlas en el Paseo Gastronómico y contactá al dueño por WhatsApp en 1 clic.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                ticketCategory === 'promos'
                  ? ([
                      ['pending', `Pendientes (${pendingTicketsCount})`],
                      ['approved', `Aprobadas (${approvedTicketsCount})`],
                      ['rejected', `Rechazadas (${rejectedTicketsCount})`],
                      ['all', `Todas (${tickets.length})`],
                    ] as const)
                  : ([
                      ['pending', `Pendientes (${pendingMapTicketsCount})`],
                      ['approved', `Aprobadas (${approvedMapTicketsCount})`],
                      ['rejected', `Rechazadas (${rejectedMapTicketsCount})`],
                      ['all', `Todas (${mapTickets.length})`],
                    ] as const)
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTicketFilter(key)}
                  className={cn(
                    'btn h-8 px-3 text-xs font-semibold',
                    ticketFilter === key
                      ? 'bg-ink text-white'
                      : 'bg-canvas text-muted hover:text-ink'
                  )}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                onClick={loadAllData}
                className="icon-btn h-8 w-8"
                title="Actualizar bandeja"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              </button>
            </div>
          </div>

          {/* BANDEJA 2: SOLICITUDES DE MAPA Y EVENTOS */}
          {ticketCategory === 'map' ? (
            loading ? (
              <div className="card flex items-center justify-center py-12 text-muted">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : filteredMapTickets.length === 0 ? (
              <div className="card p-10 text-center">
                <MapPin className="mx-auto h-8 w-8 text-subtle" />
                <p className="mt-2 text-sm font-semibold text-ink">
                  No hay solicitudes de mapa en esta bandeja
                </p>
                <p className="mt-1 text-xs text-muted">
                  Cuando un negocio pida ubicar su punto o sumarse a un evento, aparecerá aquí para que lo verifiques.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredMapTickets.map((req) => {
                  const isBusy = busyId === req.id;
                  const storeName = req.store?.name || 'Local';
                  const storeSlug = req.store?.slug;
                  const isTruck = req.store?.business_type === 'food_truck';
                  const wpMsg = encodeURIComponent(
                    `Hola! Te escribimos desde la administración de Carta App por tu solicitud en el Paseo Gastronómico para ${storeName}.`
                  );

                  return (
                    <article
                      key={req.id}
                      className="card w-full min-w-0 overflow-hidden p-4 sm:p-5 space-y-3.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {req.request_type === 'pin' && req.food_type ? (
                            <GhibliFoodIcon type={req.food_type} size={40} />
                          ) : (
                            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-fuchsia-600 text-lg text-white">
                              🎪
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-bold text-ink">
                                {isTruck ? '🚚 ' : '🏪 '}
                                {storeName}
                              </span>
                              {storeSlug && (
                                <a
                                  href={`/p/${storeSlug}?view=catalogo`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-0.5 rounded-full bg-canvas px-2 py-0.5 font-mono text-[11px] text-muted hover:text-ink"
                                >
                                  /p/{storeSlug} <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )}
                            </div>
                            <p className="text-[11px] text-subtle">
                              {formatShortDate(req.created_at)} ·{' '}
                              <strong className="text-ink">
                                {req.request_type === 'event_join'
                                  ? `Adhesión a evento: ${req.event?.title || 'Evento'}`
                                  : 'Colocar / mover punto en Paseo Gastronómico'}
                              </strong>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {req.status === 'pending' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                              <Clock className="h-3 w-3" /> Pendiente
                            </span>
                          )}
                          {req.status === 'approved' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                              <CheckCircle2 className="h-3 w-3" /> Aprobada
                            </span>
                          )}
                          {req.status === 'rejected' && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                              <XCircle className="h-3 w-3" /> Rechazada
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteMapTicket(req.id)}
                            className="icon-btn h-7 w-7 hover:text-red-600"
                            title="Eliminar registro"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Detalles del punto o evento + link a Google Maps y botón WhatsApp al dueño */}
                      <div className="rounded-2xl border border-black/[0.06] bg-canvas/60 p-3 space-y-2 text-xs">
                        {req.request_type === 'pin' && req.lat != null && req.lng != null && (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-muted">
                              📍 Coordenadas: {req.lat.toFixed(5)}, {req.lng.toFixed(5)}
                            </span>
                            <a
                              href={`https://www.google.com/maps?q=${req.lat},${req.lng}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-ink ring-1 ring-black/10 hover:bg-canvas"
                            >
                              <MapPin className="h-3 w-3 text-rose-600" />
                              Verificar en Google Maps
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          </div>
                        )}

                        {req.request_type === 'event_join' && req.event && (
                          <p className="font-semibold text-fuchsia-900">
                            🎪 {req.event.title}
                            {req.event.address_label ? ` · ${req.event.address_label}` : ''}
                            {req.remove_loose_pin
                              ? ' (retirará su pin suelto al aprobarse)'
                              : ''}
                          </p>
                        )}

                        {req.note && (
                          <p className="text-ink/85">
                            <strong>Nota del dueño:</strong> {req.note}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-2">
                          <span className="text-[11px] text-muted">
                            Contacto del negocio:{' '}
                            <strong className="font-mono text-ink">
                              +{req.contact_whatsapp}
                            </strong>
                          </span>
                          <a
                            href={`https://wa.me/${req.contact_whatsapp}?text=${wpMsg}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#25D366] px-3 text-[11px] font-bold text-neutral-950 shadow-xs transition hover:brightness-95"
                          >
                            <WhatsAppIcon className="h-3.5 w-3.5" />
                            <span>Contactar dueño por WhatsApp</span>
                          </a>
                        </div>
                      </div>

                      {req.admin_notes && req.status !== 'pending' && (
                        <p className="rounded-xl bg-canvas px-3 py-2 text-xs text-muted">
                          <strong className="text-ink">Respuesta enviada:</strong> {req.admin_notes}
                        </p>
                      )}

                      {req.status === 'pending' && (
                        <div className="space-y-2.5 border-t border-black/[0.06] pt-3">
                          <input
                            type="text"
                            maxLength={500}
                            value={mapAdminNotes[req.id] || ''}
                            onChange={(e) =>
                              setMapAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="Nota opcional para el dueño (ej: Ubicación verificada / Por favor confirmá la altura)"
                            className="input h-9 text-xs"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleProcessMapTicket(req, 'approve')}
                              className="btn-primary h-9 bg-emerald-600 px-4 text-xs hover:bg-emerald-700"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                              <span>Aprobar y Publicar en el Mapa</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleProcessMapTicket(req, 'reject')}
                              className="btn-secondary h-9 border-red-200 px-3.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                            >
                              <X className="h-3.5 w-3.5" /> Rechazar
                            </button>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )
          ) : loading ? (
            <div className="card flex items-center justify-center py-12 text-muted">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : filteredTickets.length === 0 ? (
            <div className="card p-10 text-center">
              <Inbox className="mx-auto h-8 w-8 text-subtle" />
              <p className="mt-2 text-sm font-semibold text-ink">
                No hay tickets en esta bandeja
              </p>
              <p className="mt-1 text-xs text-muted">
                Cuando un local envíe una solicitud desde su pestaña &ldquo;Promocionar&rdquo;, aparecerá aquí para que la apruebes.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTickets.map((ticket) => {
                const isReviewing = reviewingId === ticket.id;
                const isBusy = busyId === ticket.id;
                const storeName = ticket.store?.name || 'Local';
                const storeSlug = ticket.store?.slug;

                return (
                  <article
                    key={ticket.id}
                    className="card w-full min-w-0 overflow-hidden p-4 sm:p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full bg-ink text-white">
                          {ticket.store?.logo_url ? (
                            <Image
                              src={ticket.store.logo_url}
                              alt={storeName}
                              width={36}
                              height={36}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <StoreIcon className="h-4 w-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-bold text-ink">
                              {storeName}
                            </span>
                            {storeSlug && (
                              <a
                                href={`/p/${storeSlug}?view=catalogo`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-0.5 rounded-full bg-canvas px-2 py-0.5 text-[11px] font-mono text-muted hover:text-ink"
                              >
                                /p/{storeSlug} <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </div>
                          <p className="text-[11px] text-subtle">
                            Enviado el {formatShortDate(ticket.created_at)} · Destino sugerido:{' '}
                            <strong className="text-ink">
                              {ticket.target_feed === 'explorar'
                                ? 'Explorar'
                                : ticket.target_feed === 'que_hacemos'
                                ? '¿Qué hacemos?'
                                : 'Ambos muros'}
                            </strong>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {ticket.store?.whatsapp && (
                          <a
                            href={`https://wa.me/${ticket.store.whatsapp}?text=${encodeURIComponent(
                              `Hola! Te escribimos desde la administración de Carta App por tu solicitud de publicación para ${storeName}.`
                            )}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[#25D366] px-2.5 text-[10.5px] font-bold text-neutral-950 transition hover:brightness-95"
                            title={`Contactar a ${storeName} por WhatsApp`}
                          >
                            <WhatsAppIcon className="h-3 w-3" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                        {ticket.status === 'pending' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                            <Clock className="h-3 w-3" /> Pendiente
                          </span>
                        )}
                        {ticket.status === 'approved' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" /> Aprobado
                          </span>
                        )}
                        {ticket.status === 'rejected' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 text-[11px] font-bold text-red-700">
                            <XCircle className="h-3 w-3" /> Rechazado
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteTicket(ticket.id)}
                          className="icon-btn h-7 w-7 hover:text-red-600"
                          title="Eliminar ticket"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Galería de fotos enviadas en el ticket */}
                    {ticket.image_urls?.length > 0 && (
                      <div className="grid grid-cols-3 gap-2 sm:max-w-md">
                        {ticket.image_urls.map((url, idx) => (
                          <a
                            key={`${ticket.id}-img-${idx}`}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            className="relative aspect-square overflow-hidden rounded-2xl border border-black/10 bg-neutral-900"
                          >
                            <Image
                              src={url}
                              alt={`Foto ${idx + 1}`}
                              fill
                              sizes="140px"
                              className="object-cover"
                            />
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Vista resumen o Editor Inline de aprobación */}
                    {!isReviewing ? (
                      <div className="space-y-2">
                        {ticket.title && (
                          <p className="text-sm font-bold text-ink">{ticket.title}</p>
                        )}
                        <p className="whitespace-pre-line text-xs leading-relaxed text-ink/85">
                          {ticket.caption}
                        </p>
                        {(ticket.badge_text || ticket.promo_price != null) && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            {ticket.badge_text && (
                              <span className="rounded-md bg-ink px-2 py-0.5 text-[10.5px] font-bold uppercase text-white">
                                {ticket.badge_text}
                              </span>
                            )}
                            {ticket.promo_price != null && (
                              <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-emerald-800">
                                {formatPrice(ticket.promo_price)}
                              </span>
                            )}
                          </div>
                        )}
                        {ticket.admin_notes && (
                          <p className="rounded-xl bg-canvas px-3 py-2 text-xs text-muted">
                            <strong className="text-ink">Nota interna / respuesta:</strong>{' '}
                            {ticket.admin_notes}
                          </p>
                        )}

                        {ticket.status === 'pending' && (
                          <div className="flex flex-wrap items-center gap-2 border-t border-black/[0.06] pt-3">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleProcessTicket(ticket, 'approve')}
                              className="btn-primary h-9 bg-emerald-600 px-4 text-xs hover:bg-emerald-700"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Check className="h-3.5 w-3.5" />
                              )}
                              <span>Aprobar y Publicar directo</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openTicketReview(ticket)}
                              className="btn-secondary h-9 px-3.5 text-xs font-semibold"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Editar destino o texto antes de aprobar</span>
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleProcessTicket(ticket, 'reject')}
                              className="btn-ghost h-9 px-3 text-xs font-semibold text-red-600 hover:bg-red-50"
                            >
                              <X className="h-3.5 w-3.5" /> Rechazar
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-2xl border border-black/10 bg-canvas/70 p-3.5 sm:p-4">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-ink">
                            Revisión de Ticket antes de publicar
                          </span>
                          <button
                            type="button"
                            onClick={() => setReviewingId(null)}
                            className="text-xs font-semibold text-muted hover:text-ink"
                          >
                            Cerrar
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">
                              Publicar en
                            </label>
                            <select
                              value={reviewTarget}
                              onChange={(e) =>
                                setReviewTarget(e.target.value as PublicationTargetFeed)
                              }
                              className="input h-9 text-xs font-semibold"
                            >
                              <option value="explorar">🔥 Solo en Explorar (15d)</option>
                              <option value="que_hacemos">✨ Solo en ¿Qué hacemos?</option>
                              <option value="ambos">🚀 En Ambos muros a la vez</option>
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">
                              Chapita
                            </label>
                            <input
                              type="text"
                              maxLength={30}
                              value={reviewBadge}
                              onChange={(e) => setReviewBadge(e.target.value)}
                              className="input h-9 text-xs"
                              placeholder="Ej: 2x1 MERIENDA"
                            />
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">
                              Precio ARS
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={reviewPrice}
                              onChange={(e) => setReviewPrice(e.target.value)}
                              className="input h-9 text-xs tabular-nums"
                              placeholder="Opcional"
                            />
                          </div>
                        </div>

                        <input
                          type="text"
                          maxLength={120}
                          value={reviewTitle}
                          onChange={(e) => setReviewTitle(e.target.value)}
                          placeholder="Título para ¿Qué hacemos? (opcional)"
                          className="input h-9 text-xs"
                        />

                        <textarea
                          rows={3}
                          maxLength={1000}
                          value={reviewCaption}
                          onChange={(e) => setReviewCaption(e.target.value)}
                          className="w-full rounded-xl border border-black/10 bg-white p-2.5 text-xs text-ink outline-none"
                        />

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <input
                            type="text"
                            maxLength={500}
                            value={reviewNotes}
                            onChange={(e) => setReviewNotes(e.target.value)}
                            placeholder="Nota para el dueño del local (opcional)"
                            className="input h-9 text-xs"
                          />

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setReviewPinned((v) => !v)}
                              className={cn(
                                'btn h-9 px-3 text-xs font-semibold',
                                reviewPinned
                                  ? 'bg-amber-500/20 text-amber-900 ring-1 ring-amber-500/30'
                                  : 'bg-white text-muted ring-1 ring-black/10'
                              )}
                            >
                              <Pin className="h-3.5 w-3.5" />
                              <span>{reviewPinned ? 'Fijar destacado' : 'Sin fijar'}</span>
                            </button>

                            {(reviewTarget === 'explorar' || reviewTarget === 'ambos') && (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="number"
                                  min={1}
                                  max={60}
                                  value={reviewDays}
                                  onChange={(e) => setReviewDays(e.target.value)}
                                  className="input h-9 w-16 text-center text-xs tabular-nums"
                                />
                                <span className="text-[11px] text-muted">días</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleProcessTicket(ticket, 'approve')}
                            className="btn-primary h-9 bg-emerald-600 px-4 text-xs hover:bg-emerald-700"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            <span>Confirmar y Publicar</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleProcessTicket(ticket, 'reject')}
                            className="btn-secondary h-9 border-red-200 px-3.5 text-xs font-semibold text-red-600 hover:bg-red-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Rechazar con nota</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          SECCIÓN B: GESTIÓN Y ROTACIÓN DE "¿QUÉ HACEMOS?" (/que-hacemos)
         ===================================================================== */}
      {section === 'feed' && (
        <div className="mx-auto max-w-3xl space-y-5">
          <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <h3 className="text-base font-bold text-ink">
                Gestión y Rotación · ¿Qué hacemos?
              </h3>
              <p className="text-xs text-muted">
                {activeFeedCount} activa(s) en vivo · {pausedFeedCount} en pausa · Asociá locales, fijá o rotá el orden con un clic.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `Todas (${feedPosts.length})`],
                  ['active', `Activas (${activeFeedCount})`],
                  ['paused', `Pausadas (${pausedFeedCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFeedFilter(key)}
                  className={cn(
                    'btn h-8 px-2.5 text-xs font-semibold',
                    feedFilter === key
                      ? 'bg-ink text-white'
                      : 'bg-canvas text-muted hover:text-ink'
                  )}
                >
                  {label}
                </button>
              ))}
              <Link
                href="/que-hacemos"
                target="_blank"
                className="btn-secondary h-8 px-3 text-xs font-semibold"
              >
                <span>Ver muro</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          <AdminFeedComposer
            userId={userId}
            isDemo={isDemo}
            stores={allStores}
            onPublished={(post) => setFeedPosts((prev) => [post, ...prev])}
          />

          {loading ? (
            <div className="flex items-center justify-center py-8 text-muted">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : filteredFeedPosts.length === 0 ? (
            <div className="card p-6 sm:p-8 text-center space-y-4">
              <div>
                <p className="text-sm font-bold text-ink">
                  Todavía no hay publicaciones en ¿Qué hacemos?
                </p>
                <p className="mt-1 text-xs text-muted">
                  Las promociones de <strong>Explorar</strong> y las notas de{' '}
                  <strong>¿Qué hacemos?</strong> se gestionan por separado. Creá una arriba o traé en 1 clic cualquiera de tus promociones activas de Explorar:
                </p>
              </div>

              {promos.length > 0 && (
                <div className="grid grid-cols-1 gap-2.5 text-left sm:grid-cols-2">
                  {promos.slice(0, 4).map((pr) => {
                    const isBusy = busyId === pr.id;
                    return (
                      <div
                        key={pr.id}
                        className="flex items-center justify-between gap-2.5 rounded-2xl border border-black/[0.07] bg-canvas/60 p-2.5"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-neutral-900">
                            <Image
                              src={pr.image_url}
                              alt={pr.store_name}
                              fill
                              sizes="44px"
                              className="object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-ink">{pr.store_name}</p>
                            <p className="truncate text-[11px] text-muted">{pr.caption}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePromoAction(pr, 'send_to_que_hacemos')}
                          className="btn-primary h-8 shrink-0 px-2.5 text-[11px] font-bold"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Plus className="h-3.5 w-3.5" />
                          )}
                          <span>Publicar acá</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredFeedPosts.map((post) => {
                const realIdx = feedPosts.findIndex((x) => x.id === post.id);
                const isActive = post.is_active !== false;
                const isEditing = editingFeedId === post.id;
                const isBusy = busyId === post.id;
                const images = (post.image_urls ?? []).slice(0, 3);

                return (
                  <article
                    key={post.id}
                    className={cn(
                      'card w-full min-w-0 overflow-hidden p-4 sm:p-5 space-y-3 transition-opacity',
                      !isActive && 'border-dashed bg-canvas/70 opacity-80'
                    )}
                  >
                    {/* Barra de estado y controles de rotación */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.06] pb-3">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                            isActive
                              ? 'bg-emerald-500/15 text-emerald-800'
                              : 'bg-neutral-200 text-neutral-700'
                          )}
                        >
                          {isActive ? 'En vivo' : 'En pausa'}
                        </span>

                        {post.is_pinned && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                            <Pin className="h-3 w-3" /> Fijada
                          </span>
                        )}

                        {post.store_name ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-ink/5 px-2.5 py-0.5 text-[11px] font-semibold text-ink">
                            <StoreIcon className="h-3 w-3" /> {post.store_name}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-muted">
                            {post.author_label || 'Carta App'}
                          </span>
                        )}
                      </div>

                      {/* Botonera 1-clic de rotación */}
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleFeedPin(post)}
                          className={cn(
                            'icon-btn h-8 w-8',
                            post.is_pinned && 'bg-amber-500/15 text-amber-800'
                          )}
                          title={post.is_pinned ? 'Quitar fijado' : 'Fijar arriba'}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={realIdx <= 0}
                          onClick={() => handleMoveFeedOrder(realIdx, -1)}
                          className="icon-btn h-8 w-8 disabled:opacity-30"
                          title="Subir en rotación"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={realIdx < 0 || realIdx >= feedPosts.length - 1}
                          onClick={() => handleMoveFeedOrder(realIdx, 1)}
                          className="icon-btn h-8 w-8 disabled:opacity-30"
                          title="Bajar en rotación"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleFeedActive(post)}
                          className="btn-secondary h-8 px-2.5 text-[11px] font-semibold"
                          title={
                            isActive
                              ? 'Pausar sin borrar (ocultar del público)'
                              : 'Volver a mostrar en ¿Qué hacemos?'
                          }
                        >
                          {isActive ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" /> Pausar
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" /> Activar
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingFeedId(null) : startEditingFeedPost(post)
                          }
                          className="btn-secondary h-8 px-2.5 text-[11px] font-semibold"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>{isEditing ? 'Cerrar' : 'Editar / Local'}</span>
                        </button>

                        {post.store_id && images.length > 0 && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCrossPostToExplorar(post)}
                            className="btn-secondary h-8 px-2.5 text-[11px] font-semibold text-rose-700"
                            title="Copiar también al carrusel de Explorar por 15 días"
                          >
                            <Flame className="h-3.5 w-3.5" /> A Explorar
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeleteFeedPost(post.id)}
                          className="icon-btn h-8 w-8 hover:text-red-600"
                          title="Eliminar publicación"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {!isEditing ? (
                      <div className="space-y-2.5">
                        {post.title && (
                          <h4 className="text-base font-bold text-ink">{post.title}</h4>
                        )}
                        <p className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-ink/85">
                          {post.content}
                        </p>

                        {(post.badge_text || post.promo_price != null) && (
                          <div className="flex flex-wrap items-center gap-2">
                            {post.badge_text && (
                              <span className="rounded bg-ink px-2 py-0.5 text-[10.5px] font-bold uppercase text-white">
                                {post.badge_text}
                              </span>
                            )}
                            {post.promo_price != null && (
                              <span className="text-xs font-extrabold tabular-nums text-emerald-700">
                                {formatPrice(post.promo_price)}
                              </span>
                            )}
                          </div>
                        )}

                        {images.length > 0 && (
                          <div className="grid grid-cols-3 gap-2 sm:max-w-md">
                            {images.map((url, idx) => (
                              <div
                                key={`${post.id}-thumb-${idx}`}
                                className="relative aspect-square overflow-hidden rounded-xl border border-black/10 bg-canvas"
                              >
                                <Image
                                  src={url}
                                  alt={`Foto ${idx + 1}`}
                                  fill
                                  sizes="140px"
                                  className="object-cover"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Editor Inline para rotar de local, editar texto o cambiar fotos */
                      <div className="space-y-3 rounded-2xl border border-black/10 bg-canvas/80 p-3.5">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">
                              Local asociado (rotación)
                            </label>
                            <select
                              value={editFeedStoreId}
                              onChange={(e) => setEditFeedStoreId(e.target.value)}
                              className="input h-9 text-xs font-semibold"
                            >
                              <option value="__NONE__">✨ Oficial Carta App (sin local)</option>
                              {allStores.map((s) => (
                                <option key={s.id} value={s.id}>
                                  🏪 {s.name} (/p/{s.slug})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label className="mb-1 block text-[11px] font-semibold text-muted">
                              Texto del botón al local (opcional)
                            </label>
                            <input
                              type="text"
                              maxLength={40}
                              value={editFeedCta}
                              onChange={(e) => setEditFeedCta(e.target.value)}
                              placeholder="Ej: Ver carta digital"
                              className="input h-9 text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            maxLength={30}
                            value={editFeedBadge}
                            onChange={(e) => setEditFeedBadge(e.target.value)}
                            placeholder="Chapita (ej. 2x1)"
                            className="input h-9 text-xs"
                          />
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={editFeedPrice}
                            onChange={(e) => setEditFeedPrice(e.target.value)}
                            placeholder="Precio ARS (opc.)"
                            className="input h-9 text-xs tabular-nums"
                          />
                        </div>

                        <input
                          type="text"
                          maxLength={120}
                          value={editFeedTitle}
                          onChange={(e) => setEditFeedTitle(e.target.value)}
                          placeholder="Título (opcional)"
                          className="input h-9 text-xs"
                        />

                        <textarea
                          rows={3}
                          maxLength={1500}
                          value={editFeedContent}
                          onChange={(e) => setEditFeedContent(e.target.value)}
                          className="w-full rounded-xl border border-black/10 bg-white p-2.5 text-xs text-ink outline-none"
                        />

                        {/* Fotos en edición */}
                        <div className="space-y-2">
                          <div className="grid grid-cols-3 gap-2 sm:max-w-sm">
                            {editFeedImages.map((url, idx) => (
                              <div
                                key={`${url}-${idx}`}
                                className="relative aspect-square overflow-hidden rounded-xl border border-black/10 bg-white"
                              >
                                <Image
                                  src={url}
                                  alt="Foto"
                                  fill
                                  sizes="120px"
                                  className="object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditFeedImages((prev) =>
                                      prev.filter((_, i) => i !== idx)
                                    )
                                  }
                                  className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-black/75 text-white"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                          </div>

                          {editFeedImages.length < 3 && (
                            <>
                              <input
                                ref={editFeedFileRef}
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={handleEditFeedUpload}
                                className="hidden"
                              />
                              <button
                                type="button"
                                disabled={uploadingEditFeed}
                                onClick={() => editFeedFileRef.current?.click()}
                                className="btn-secondary h-8 px-3 text-xs"
                              >
                                {uploadingEditFeed ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ImagePlus className="h-3.5 w-3.5" />
                                )}
                                <span>Agregar foto ({editFeedImages.length}/3)</span>
                              </button>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSaveFeedEdit(post.id)}
                            className="btn-primary h-9 px-4 text-xs"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            <span>Guardar cambios</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingFeedId(null)}
                            className="btn-ghost h-9 px-3 text-xs"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          SECCIÓN C: GESTIÓN Y ROTACIÓN DE "EXPLORAR (PROMOS 15D)"
         ===================================================================== */}
      {section === 'promos' && (
        <div className="space-y-5">
          <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-rose-600" />
                <h3 className="text-base font-bold text-ink">
                  Gestión y Rotación · Explorar (/menu-principal)
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {activePromosCount} activa(s) · {pausedPromosCount} pausada(s) · Ciclo automático de 15 días con opción de fijar, pausar o renovar.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['all', `Todas (${promos.length})`],
                  ['active', `Activas (${activePromosCount})`],
                  ['paused', `Pausadas (${pausedPromosCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPromoFilter(key)}
                  className={cn(
                    'btn h-8 px-2.5 text-xs font-semibold',
                    promoFilter === key
                      ? 'bg-ink text-white'
                      : 'bg-canvas text-muted hover:text-ink'
                  )}
                >
                  {label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setShowNewPromoForm((v) => !v)}
                className="btn-primary h-8 px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{showNewPromoForm ? 'Cerrar' : 'Nueva Promo'}</span>
              </button>

              <button
                type="button"
                disabled={busyId === 'cleanup'}
                onClick={handleCleanupExpiredPromos}
                className="btn-secondary h-8 px-2.5 text-xs"
                title="Purgar promociones vencidas (>15 días)"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', busyId === 'cleanup' && 'animate-spin')}
                />
              </button>

              <Link
                href="/menu-principal"
                target="_blank"
                className="btn-secondary h-8 px-3 text-xs font-semibold"
              >
                <span>Abrir Explorar</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {/* Publicador directo de nueva promoción en Explorar */}
          {showNewPromoForm && (
            <form
              onSubmit={handleCreateDirectPromo}
              className="card w-full min-w-0 p-4 sm:p-6 space-y-4 animate-fade-in"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-bold text-ink">
                  Publicar Nueva Promoción en Explorar (15 días)
                </h4>
                <button
                  type="button"
                  onClick={() => setNewPromoPinned((v) => !v)}
                  className={cn(
                    'btn h-8 px-3 text-xs font-semibold',
                    newPromoPinned
                      ? 'bg-amber-500/15 text-amber-800'
                      : 'bg-canvas text-muted'
                  )}
                >
                  <Pin className="h-3.5 w-3.5" />
                  <span>{newPromoPinned ? 'Fijada primera' : 'Fijar'}</span>
                </button>
              </div>

              <div>
                <label className="label text-xs font-semibold text-ink">
                  Local / Cliente
                </label>
                <select
                  value={newPromoStoreId}
                  onChange={(e) => setNewPromoStoreId(e.target.value)}
                  className="input h-10 text-xs font-semibold"
                >
                  {allStores.map((s) => (
                    <option key={s.id} value={s.id}>
                      🏪 {s.name} (/p/{s.slug} · {s.whatsapp})
                    </option>
                  ))}
                  <option value="__CUSTOM__">✍️ Otro local (carga manual)</option>
                </select>
              </div>

              {newPromoStoreId === '__CUSTOM__' && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <input
                    type="text"
                    required
                    placeholder="Nombre del local *"
                    value={customStoreName}
                    onChange={(e) => setCustomStoreName(e.target.value)}
                    className="input h-9 text-xs"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="WhatsApp (ej. 54911...) *"
                    value={customStoreWp}
                    onChange={(e) => setCustomStoreWp(e.target.value)}
                    className="input h-9 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Slug en Carta App (opc.)"
                    value={customStoreSlug}
                    onChange={(e) => setCustomStoreSlug(e.target.value)}
                    className="input h-9 text-xs font-mono"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-black/10 bg-canvas/50 p-3">
                <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-neutral-900">
                  {newPromoImage ? (
                    <Image
                      src={newPromoImage}
                      alt="Preview"
                      fill
                      sizes="80px"
                      className="object-cover"
                    />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-white/40">
                      <Camera className="h-5 w-5" />
                    </div>
                  )}
                </div>
                <div>
                  <input
                    ref={newPromoFileRef}
                    type="file"
                    accept="image/*"
                    onChange={handleNewPromoPhoto}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingPromoPhoto}
                    onClick={() => newPromoFileRef.current?.click()}
                    className="btn-secondary h-9 px-3.5 text-xs font-semibold"
                  >
                    {uploadingPromoPhoto ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Camera className="h-3.5 w-3.5" />
                    )}
                    <span>{newPromoImage ? 'Cambiar foto' : 'Subir flyer / imagen'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="text"
                  maxLength={30}
                  placeholder="Chapita (ej: 2x1 BURGERS)"
                  value={newPromoBadge}
                  onChange={(e) => setNewPromoBadge(e.target.value)}
                  className="input h-10 text-xs"
                />
                <input
                  type="number"
                  min={0}
                  step="any"
                  placeholder="Precio promocional ARS (opcional)"
                  value={newPromoPrice}
                  onChange={(e) => setNewPromoPrice(e.target.value)}
                  className="input h-10 text-xs tabular-nums"
                />
              </div>

              <textarea
                required
                rows={3}
                maxLength={500}
                placeholder="Detalle de la promoción..."
                value={newPromoCaption}
                onChange={(e) => setNewPromoCaption(e.target.value)}
                className="w-full rounded-xl border border-black/10 bg-white p-3 text-xs text-ink outline-none"
              />

              <button
                type="submit"
                disabled={publishingPromo || uploadingPromoPhoto}
                className="btn-primary h-10 w-full text-xs font-bold"
              >
                {publishingPromo ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                <span>Publicar en Explorar</span>
              </button>
            </form>
          )}

          {/* Grilla de Promociones con controles de rotación, pausa, renovación y edición */}
          {loading ? (
            <div className="flex items-center justify-center py-12 text-muted">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : filteredPromos.length === 0 ? (
            <div className="card p-10 text-center text-xs text-muted">
              No hay promociones en este filtro de <strong>Explorar</strong>.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {filteredPromos.map((post) => {
                const realIdx = promos.findIndex((p) => p.id === post.id);
                const daysLeft = getDaysRemaining(post.expires_at);
                const isActive = post.is_active !== false;
                const isEditing = editingPromoId === post.id;
                const isBusy = busyId === post.id;

                return (
                  <article
                    key={post.id}
                    className={cn(
                      'card flex flex-col justify-between overflow-hidden transition-opacity',
                      !isActive && 'border-dashed bg-canvas/70 opacity-80'
                    )}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 border-b border-black/[0.06] px-3.5 py-2.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <div className="relative grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-neutral-900 text-white">
                            {post.store_logo_url ? (
                              <Image
                                src={post.store_logo_url}
                                alt={post.store_name}
                                fill
                                sizes="32px"
                                className="object-cover"
                              />
                            ) : (
                              <ClocheIcon className="h-4 w-4 text-white" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-bold text-ink">
                              {post.store_name}
                            </p>
                            {post.store_slug && (
                              <p className="truncate font-mono text-[10.5px] text-muted">
                                /p/{post.store_slug}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {post.is_pinned && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                              Fijada
                            </span>
                          )}
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[10px] font-bold',
                              isActive
                                ? 'bg-emerald-500/15 text-emerald-800'
                                : 'bg-neutral-200 text-neutral-700'
                            )}
                          >
                            {isActive ? `${daysLeft}d` : 'Pausada'}
                          </span>
                        </div>
                      </div>

                      {!isEditing ? (
                        <>
                          <div className="relative aspect-[16/10] w-full bg-neutral-900">
                            <Image
                              src={post.image_url}
                              alt={post.store_name}
                              fill
                              sizes="(max-width: 768px) 100vw, 360px"
                              className="object-cover"
                            />
                            {post.badge_text && (
                              <span className="absolute left-2.5 top-2.5 rounded-lg bg-black/75 px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-white backdrop-blur-md">
                                {post.badge_text}
                              </span>
                            )}
                            {post.promo_price != null && (
                              <span className="absolute bottom-2.5 right-2.5 rounded-full bg-emerald-500 px-3 py-1 text-xs font-black text-neutral-950 shadow-md">
                                {formatPrice(post.promo_price)}
                              </span>
                            )}
                          </div>

                          <p className="p-3.5 text-xs leading-relaxed text-neutral-700 line-clamp-3">
                            <strong className="font-bold text-ink">{post.store_name}</strong>{' '}
                            {post.caption}
                          </p>
                        </>
                      ) : (
                        <div className="space-y-2.5 p-3.5 bg-canvas/70">
                          <select
                            value={editPromoStoreId}
                            onChange={(e) => setEditPromoStoreId(e.target.value)}
                            className="input h-9 text-xs font-semibold"
                          >
                            {allStores.map((s) => (
                              <option key={s.id} value={s.id}>
                                🏪 {s.name} (/p/{s.slug})
                              </option>
                            ))}
                            <option value="__CUSTOM__">Mantener datos actuales</option>
                          </select>

                          <div className="flex items-center gap-2.5">
                            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-neutral-900">
                              <Image
                                src={editPromoImage}
                                alt="Foto"
                                fill
                                sizes="56px"
                                className="object-cover"
                              />
                            </div>
                            <input
                              ref={editPromoFileRef}
                              type="file"
                              accept="image/*"
                              onChange={handleEditPromoPhoto}
                              className="hidden"
                            />
                            <button
                              type="button"
                              disabled={uploadingEditPromo}
                              onClick={() => editPromoFileRef.current?.click()}
                              className="btn-secondary h-8 px-3 text-xs"
                            >
                              {uploadingEditPromo ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Camera className="h-3.5 w-3.5" />
                              )}
                              <span>Cambiar foto</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              maxLength={30}
                              value={editPromoBadge}
                              onChange={(e) => setEditPromoBadge(e.target.value)}
                              placeholder="Chapita"
                              className="input h-8 text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={editPromoPrice}
                              onChange={(e) => setEditPromoPrice(e.target.value)}
                              placeholder="Precio ARS"
                              className="input h-8 text-xs tabular-nums"
                            />
                          </div>

                          <textarea
                            rows={3}
                            maxLength={500}
                            value={editPromoCaption}
                            onChange={(e) => setEditPromoCaption(e.target.value)}
                            className="w-full rounded-xl border border-black/10 bg-white p-2 text-xs text-ink outline-none"
                          />

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleSavePromoEdit(post.id)}
                              className="btn-primary h-8 px-3 text-xs"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPromoId(null)}
                              className="btn-ghost h-8 px-2.5 text-xs"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Barra inferior de rotación, pausa, renovación y cross-post */}
                    <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-black/[0.06] bg-canvas/50 px-3 py-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePromoAction(post, 'toggle_pin')}
                          className={cn(
                            'icon-btn h-7 w-7',
                            post.is_pinned && 'bg-amber-500/15 text-amber-800'
                          )}
                          title="Fijar primero en el carrusel"
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={realIdx <= 0}
                          onClick={() => handleMovePromoOrder(realIdx, -1)}
                          className="icon-btn h-7 w-7 disabled:opacity-30"
                          title="Mover antes"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={realIdx < 0 || realIdx >= promos.length - 1}
                          onClick={() => handleMovePromoOrder(realIdx, 1)}
                          className="icon-btn h-7 w-7 disabled:opacity-30"
                          title="Mover después"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePromoAction(post, 'toggle_active')}
                          className="icon-btn h-7 w-7"
                          title={isActive ? 'Pausar promo' : 'Activar promo'}
                        >
                          {isActive ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5 text-emerald-700" />
                          )}
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePromoAction(post, 'renew')}
                          className="icon-btn h-7 w-7"
                          title="Renovar vigencia +15 días"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingPromoId(null) : startEditingPromo(post)
                          }
                          className="icon-btn h-7 w-7"
                          title="Editar local, imagen o texto"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        {isPromoInQueHacemos(post) ? (
                          <Link
                            href="/que-hacemos"
                            target="_blank"
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 text-[10.5px] font-bold text-emerald-800"
                            title="Esta publicación ya está visible en ¿Qué hacemos?"
                          >
                            <Check className="h-3 w-3" /> En ¿Qué hacemos?
                          </Link>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handlePromoAction(post, 'send_to_que_hacemos')}
                            className="btn-secondary h-7 px-2.5 text-[10.5px] font-semibold"
                            title="Publicar una copia también en el muro ¿Qué hacemos?"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            <span>+ Enviar a ¿Qué hacemos?</span>
                          </button>
                        )}

                        <a
                          href={`https://wa.me/${post.store_whatsapp}`}
                          target="_blank"
                          rel="noreferrer"
                          className="icon-btn h-7 w-7 text-whatsapp-dark"
                          title={post.store_whatsapp}
                        >
                          <WhatsAppIcon className="h-3.5 w-3.5 text-whatsapp" />
                        </a>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleDeletePromo(post.id)}
                          className="icon-btn h-7 w-7 hover:text-red-600"
                          title="Eliminar promoción"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
