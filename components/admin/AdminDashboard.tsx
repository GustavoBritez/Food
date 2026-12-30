'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  LayoutDashboard,
  Loader2,
  LogOut,
  Megaphone,
  QrCode,
  Settings,
  Smartphone,
  TrendingUp,
  UtensilsCrossed,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import { CatalogManager } from './CatalogManager';
import { SubscriptionBanner } from './SubscriptionBanner';

// Carga diferida de paneles secundarios y modales pesados (reduce >50% el JS inicial de /admin en móvil/PWA)
const PanelSkeleton = () => (
  <div className="card flex items-center justify-center py-14 text-muted">
    <Loader2 className="h-5 w-5 animate-spin" />
  </div>
);

const PublicMenu = dynamic(
  () => import('@/components/menu/PublicMenu').then((m) => m.PublicMenu),
  { ssr: false, loading: () => <PanelSkeleton /> }
);
const StoreSettings = dynamic(
  () => import('./StoreSettings').then((m) => m.StoreSettings),
  { loading: () => <PanelSkeleton /> }
);
const StorePromoRequestPanel = dynamic(
  () => import('./StorePromoRequestPanel').then((m) => m.StorePromoRequestPanel),
  { loading: () => <PanelSkeleton /> }
);
const SuperAdminPanel = dynamic(
  () => import('./SuperAdminPanel').then((m) => m.SuperAdminPanel),
  { loading: () => <PanelSkeleton /> }
);
const QrModal = dynamic(() => import('./QrModal').then((m) => m.QrModal), { ssr: false });
const BranchModal = dynamic(() => import('./BranchModal').then((m) => m.BranchModal), {
  ssr: false,
});
const CategoryModal = dynamic(() => import('./CategoryModal').then((m) => m.CategoryModal), {
  ssr: false,
});
const ProductModal = dynamic(() => import('./ProductModal').then((m) => m.ProductModal), {
  ssr: false,
});
import { getStoreAllowance } from '@/lib/billing/entitlements';
import type { BillingPricingSnapshot } from '@/lib/billing/plans';
import type { ExpiredSubscriptionNotice } from '@/lib/billing/syncExpiration';
import { cleanupUnusedMediaClient } from '@/lib/storage';
import { createClient } from '@/lib/supabase/client';
import type { Category, CategoryDisplayMode, Product, Store } from '@/lib/types';
import { cn, menuUrl } from '@/lib/utils';

type Props = {
  initialStore: Store;
  initialStores?: Store[];
  initialCategories: Category[];
  initialProducts: Product[];
  userId: string;
  userEmail?: string;
  isSuperAdmin?: boolean;
  canAccessMarketing?: boolean;
  expiredNotice?: ExpiredSubscriptionNotice | null;
  pricing: BillingPricingSnapshot;
};

export function AdminDashboard({
  initialStore,
  initialStores,
  initialCategories,
  initialProducts,
  userId,
  isSuperAdmin = false,
  canAccessMarketing = false,
  expiredNotice = null,
  pricing,
}: Props) {
  const [stores, setStores] = useState<Store[]>(
    initialStores && initialStores.length > 0 ? initialStores : [initialStore]
  );
  const [selectedStoreId, setSelectedStoreId] = useState<string>(initialStore.id);

  const mainStore = stores.find((s) => !s.parent_store_id) || stores[0] || initialStore;
  const activeStore = stores.find((s) => s.id === selectedStoreId) || mainStore;
  const isBranch = activeStore.id !== mainStore.id;
  const branches = stores.filter((s) => s.id !== mainStore.id);
  const isDemo = mainStore.id === 'demo-store' || userId === 'demo-user';
  const allowance = getStoreAllowance(mainStore, branches.length);

  const [categories, setCategories] = useState<Category[]>(initialCategories);
  const [products, setProducts] = useState<Product[]>(initialProducts);

  const [qrOpen, setQrOpen] = useState(false);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [prodModalOpen, setProdModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [defaultCategoryId, setDefaultCategoryId] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<'menu' | 'settings' | 'requests' | 'manage'>('menu');
  const [showPreviewMobile, setShowPreviewMobile] = useState(false);
  const [isDesktopViewport, setIsDesktopViewport] = useState(false);
  const [previewDraft, setPreviewDraft] = useState<Partial<Store>>({});
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktopViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const previewStore = { ...activeStore, ...previewDraft };

  const [copiedWp, setCopiedWp] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('extra_confirmed') === '1') {
      setToastMsg('¡Cupo de negocio adicional acreditado!');
      window.history.replaceState({}, '', '/admin');
    } else if (params.get('confirmed') === '1') {
      setToastMsg('¡Suscripción activada con éxito!');
      window.history.replaceState({}, '', '/admin');
    }
  }, []);

  useEffect(() => {
    if (expiredNotice?.needsRevalidate && !isDemo) {
      fetch('/api/revalidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }).catch(() => undefined);
    }
  }, [expiredNotice?.needsRevalidate, isDemo]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 4000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const supabase = createClient();

  async function triggerRevalidate(previousSlug?: string) {
    try {
      await fetch('/api/revalidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ previousSlug }),
      });
    } catch {
      /* best-effort */
    }
  }

  function handleStoreUpdated(updated: Store, previousSlug?: string) {
    setStores((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    setPreviewDraft({});
    triggerRevalidate(previousSlug);
  }

  function handleBranchCreated(newBranch: Store) {
    setStores((prev) => [...prev, newBranch]);
    setSelectedStoreId(newBranch.id);
    triggerRevalidate();
  }

  async function handleDeleteBranch(branchId: string) {
    if (!isDemo) {
      const { error } = await supabase.from('stores').delete().eq('id', branchId);
      if (error) {
        alert('No se pudo eliminar el negocio.');
        return;
      }
    }
    setStores((prev) => prev.filter((s) => s.id !== branchId));
    setSelectedStoreId(mainStore.id);
    triggerRevalidate();
  }

  async function handleToggleBranchVisibility(prod: Product, branchId: string) {
    const currentExcluded = prod.excluded_store_ids || [];
    const isExcluded = currentExcluded.includes(branchId);
    const nextExcluded = isExcluded
      ? currentExcluded.filter((id) => id !== branchId)
      : [...currentExcluded, branchId];

    setProducts((prev) =>
      prev.map((p) => (p.id === prod.id ? { ...p, excluded_store_ids: nextExcluded } : p))
    );

    if (!isDemo) {
      const { error } = await supabase
        .from('products')
        .update({ excluded_store_ids: nextExcluded })
        .eq('id', prod.id);

      if (error) {
        setProducts((prev) =>
          prev.map((p) => (p.id === prod.id ? { ...p, excluded_store_ids: currentExcluded } : p))
        );
        return;
      }
    }

    triggerRevalidate();
  }

  async function handleSaveCategory(data: {
    id?: string;
    name: string;
    subtitle?: string | null;
    order: number;
    display_mode?: CategoryDisplayMode;
    price_columns?: string[];
  }) {
    if (isDemo) {
      if (data.id) {
        setCategories((prev) =>
          prev
            .map((c) =>
              c.id === data.id
                ? {
                    ...c,
                    name: data.name,
                    subtitle: data.subtitle ?? null,
                    order: data.order,
                    display_mode: data.display_mode ?? 'standard',
                    price_columns: data.price_columns ?? [],
                  }
                : c
            )
            .sort((a, b) => a.order - b.order)
        );
      } else {
        const created: Category = {
          id: `cat-${Date.now()}`,
          store_id: mainStore.id,
          name: data.name,
          subtitle: data.subtitle ?? null,
          order: data.order,
          display_mode: data.display_mode ?? 'standard',
          price_columns: data.price_columns ?? [],
        };
        setCategories((prev) => [...prev, created].sort((a, b) => a.order - b.order));
      }
      return;
    }

    if (data.id) {
      const { data: updated, error } = await supabase
        .from('categories')
        .update({
          name: data.name,
          subtitle: data.subtitle ?? null,
          order: data.order,
          display_mode: data.display_mode ?? 'standard',
          price_columns: data.price_columns ?? [],
        })
        .eq('id', data.id)
        .select()
        .single();
      if (error) throw error;
      setCategories((prev) =>
        prev
          .map((c) => (c.id === data.id ? (updated as Category) : c))
          .sort((a, b) => a.order - b.order)
      );
    } else {
      const { data: created, error } = await supabase
        .from('categories')
        .insert({
          store_id: mainStore.id,
          name: data.name,
          subtitle: data.subtitle ?? null,
          order: data.order,
          display_mode: data.display_mode ?? 'standard',
          price_columns: data.price_columns ?? [],
        })
        .select()
        .single();
      if (error) throw error;
      setCategories((prev) => [...prev, created as Category].sort((a, b) => a.order - b.order));
    }
    triggerRevalidate();
  }

  async function handleDeleteCategory(catId: string) {
    const prodsInCat = products.filter((p) => p.category_id === catId);
    const msg =
      prodsInCat.length > 0
        ? `¿Eliminar categoría y sus ${prodsInCat.length} plato(s)?`
        : '¿Eliminar categoría?';
    if (!confirm(msg)) return;

    if (isDemo) {
      setCategories((prev) => prev.filter((c) => c.id !== catId));
      setProducts((prev) => prev.filter((p) => p.category_id !== catId));
      return;
    }

    const { error } = await supabase.from('categories').delete().eq('id', catId);
    if (error) return;

    const mediaToClean = prodsInCat.flatMap((p) => [p.photo_url, p.video_url]);
    setCategories((prev) => prev.filter((c) => c.id !== catId));
    setProducts((prev) => prev.filter((p) => p.category_id !== catId));
    cleanupUnusedMediaClient(mediaToClean);
    triggerRevalidate();
  }

  async function handleSaveProduct(data: Partial<Product> & { id?: string }) {
    if (isDemo) {
      if (data.id) {
        setProducts((prev) =>
          prev
            .map((p) =>
              p.id === data.id ? ({ ...p, ...data, price: Number(data.price) } as Product) : p
            )
            .sort((a, b) => a.order - b.order)
        );
      } else {
        const created: Product = {
          id: `prod-${Date.now()}`,
          store_id: mainStore.id,
          category_id: data.category_id!,
          name: data.name!,
          description: data.description ?? null,
          price: Number(data.price),
          photo_url: data.photo_url ?? null,
          video_url: data.video_url ?? null,
          available: data.available ?? true,
          badges: data.badges ?? [],
          badge_label: data.badge_label ?? null,
          price_variants: data.price_variants ?? [],
          excluded_store_ids: [],
          order: data.order ?? products.length,
        };
        setProducts((prev) => [...prev, created].sort((a, b) => a.order - b.order));
      }
      return;
    }

    if (data.id) {
      const oldProd = products.find((p) => p.id === data.id);
      const { id, ...rest } = data;
      const { data: updated, error } = await supabase
        .from('products')
        .update(rest)
        .eq('id', id)
        .select()
        .single();
      if (error) throw error;
      const replacedMedia: Array<string | null | undefined> = [];
      if (oldProd?.photo_url && oldProd.photo_url !== data.photo_url) {
        replacedMedia.push(oldProd.photo_url);
      }
      if (oldProd?.video_url && oldProd.video_url !== data.video_url) {
        replacedMedia.push(oldProd.video_url);
      }
      if (replacedMedia.length > 0) {
        cleanupUnusedMediaClient(replacedMedia);
      }
      setProducts((prev) =>
        prev
          .map((p) => (p.id === id ? { ...(updated as Product), price: Number(updated.price) } : p))
          .sort((a, b) => a.order - b.order)
      );
    } else {
      const { data: created, error } = await supabase
        .from('products')
        .insert({
          store_id: mainStore.id,
          category_id: data.category_id!,
          name: data.name!,
          description: data.description ?? null,
          price: data.price!,
          photo_url: data.photo_url ?? null,
          video_url: data.video_url ?? null,
          available: data.available ?? true,
          badges: data.badges ?? [],
          badge_label: data.badge_label ?? null,
          price_variants: data.price_variants ?? [],
          order: data.order ?? 0,
        })
        .select()
        .single();
      if (error) throw error;
      setProducts((prev) =>
        [...prev, { ...(created as Product), price: Number(created.price) }].sort(
          (a, b) => a.order - b.order
        )
      );
    }
    triggerRevalidate();
  }

  async function handleToggleAvailable(product: Product) {
    const nextVal = !product.available;
    setProducts((prev) =>
      prev.map((p) => (p.id === product.id ? { ...p, available: nextVal } : p))
    );
    if (isDemo) return;
    const { error } = await supabase
      .from('products')
      .update({ available: nextVal })
      .eq('id', product.id);
    if (error) {
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, available: product.available } : p))
      );
    } else {
      triggerRevalidate();
    }
  }

  async function handleDeleteProduct(prodId: string) {
    if (!confirm('¿Eliminar plato?')) return;
    if (isDemo) {
      setProducts((prev) => prev.filter((p) => p.id !== prodId));
      return;
    }
    const prod = products.find((p) => p.id === prodId);
    const { error } = await supabase.from('products').delete().eq('id', prodId);
    if (error) return;
    setProducts((prev) => prev.filter((p) => p.id !== prodId));
    cleanupUnusedMediaClient([prod?.photo_url, prod?.video_url]);
    triggerRevalidate();
  }

  async function copyWhatsappLink() {
    try {
      await navigator.clipboard.writeText(`https://wa.me/${activeStore.whatsapp}`);
      setCopiedWp(true);
      setTimeout(() => setCopiedWp(false), 2000);
    } catch {
      /* noop */
    }
  }

  async function copyMenuLink() {
    try {
      await navigator.clipboard.writeText(menuUrl(activeStore.slug));
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      /* noop */
    }
  }

  return (
    <div className="min-h-dvh w-full max-w-[100vw] overflow-x-hidden bg-canvas pb-[max(1.75rem,env(safe-area-inset-bottom,0px))]">
      {/* App Bar Superior Compacta para Móvil, PWA y Desktop */}
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/90 pt-[env(safe-area-inset-top,0px)] backdrop-blur-xl">
        <div className="mx-auto flex h-14 w-full max-w-2xl lg:max-w-6xl items-center justify-between gap-2 px-3.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Logo />
            <a
              href={`/p/${activeStore.slug}?view=catalogo`}
              target="_blank"
              rel="noreferrer"
              className="hidden md:inline-flex items-center gap-1 rounded-full bg-canvas px-2.5 py-0.5 text-xs font-medium text-muted transition hover:bg-black/5 hover:text-ink"
            >
              /p/{activeStore.slug} <ExternalLink className="h-3 w-3" />
            </a>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            {(isSuperAdmin || canAccessMarketing) && (
              <Link
                href="/marketing"
                className="btn h-8 rounded-full bg-violet-600/10 px-3 text-xs font-bold text-violet-800 ring-1 ring-violet-600/20 hover:bg-violet-600/15"
                title="Panel de Marketing, Atribución y CRM"
              >
                <TrendingUp className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Marketing</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="btn-primary h-8 px-3 text-xs"
            >
              <QrCode className="h-3.5 w-3.5" />
              <span>QR</span>
            </button>

            <a
              href={`/p/${activeStore.slug}/pdf`}
              target="_blank"
              rel="noopener noreferrer"
              className="icon-btn h-8 w-8 sm:w-auto sm:px-2.5 sm:bg-canvas sm:text-ink"
              title="PDF imprimible"
            >
              <FileText className="h-4 w-4" />
              <span className="hidden sm:inline sm:ml-1 sm:text-xs sm:font-medium">PDF</span>
            </a>

            <button
              type="button"
              onClick={copyWhatsappLink}
              className="icon-btn h-8 w-8 text-whatsapp-dark"
              title="Copiar WhatsApp"
            >
              {copiedWp ? (
                <Check className="h-4 w-4 text-whatsapp-dark" />
              ) : (
                <WhatsAppIcon className="h-4 w-4 text-whatsapp" />
              )}
            </button>

            {activeTab !== 'manage' && (
              <button
                type="button"
                onClick={() => setShowPreviewMobile(!showPreviewMobile)}
                className={cn(
                  'icon-btn h-8 w-8 lg:hidden',
                  showPreviewMobile && 'bg-ink text-white hover:bg-ink hover:text-white'
                )}
                title="Vista previa"
              >
                <Smartphone className="h-4 w-4" />
              </button>
            )}

            <form action="/auth/signout" method="POST">
              <button
                type="submit"
                className="icon-btn h-8 w-8 text-subtle hover:text-red-600"
                title="Cerrar sesión"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </header>

      {/* Subnavegación Centrada Mobile-First + Selector de Negocio */}
      <div className="border-b border-black/[0.06] bg-white">
        <div className="mx-auto flex w-full max-w-2xl lg:max-w-6xl flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          {/* Segmented Control Centrado */}
          <nav
            className={cn(
              'grid w-full gap-1 rounded-2xl bg-canvas p-1 sm:flex sm:w-auto',
              isSuperAdmin ? 'grid-cols-2' : 'grid-cols-3'
            )}
          >
            <button
              type="button"
              onClick={() => setActiveTab('menu')}
              className={cn(
                'btn h-8.5 rounded-xl px-3 text-xs font-semibold',
                activeTab === 'menu'
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-muted hover:text-ink'
              )}
            >
              <UtensilsCrossed className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Menú</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={cn(
                'btn h-8.5 rounded-xl px-3 text-xs font-semibold',
                activeTab === 'settings'
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-muted hover:text-ink'
              )}
            >
              <Settings className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Local</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('requests')}
              className={cn(
                'btn h-8.5 rounded-xl px-3 text-xs font-semibold',
                activeTab === 'requests'
                  ? 'bg-white text-ink shadow-sm'
                  : 'text-muted hover:text-ink'
              )}
            >
              <Megaphone className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Promocionar</span>
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('manage')}
                className={cn(
                  'btn h-8.5 rounded-xl px-3 text-xs font-semibold',
                  activeTab === 'manage'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-emerald-800 hover:bg-emerald-500/10'
                )}
              >
                <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">Gestionar</span>
              </button>
            )}
          </nav>

          {/* Selector de Negocio Centrado */}
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="flex h-9 flex-1 items-center rounded-xl border border-black/10 bg-canvas/80 px-3 sm:flex-initial">
              <select
                value={selectedStoreId}
                onChange={(e) => {
                  if (e.target.value === '__NEW__') {
                    setBranchModalOpen(true);
                    return;
                  }
                  setSelectedStoreId(e.target.value);
                }}
                className="w-full sm:max-w-[230px] truncate bg-transparent text-xs font-semibold text-ink outline-none cursor-pointer"
              >
                <option value={mainStore.id}>
                  {mainStore.business_type === 'food_truck' ? '🚚 ' : '🏪 '}
                  {mainStore.name} (Principal)
                </option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.business_type === 'food_truck' ? '🚚 ' : '🏪 '}
                    {b.name} ({b.business_type === 'food_truck' ? 'Food Truck' : 'Sucursal'})
                  </option>
                ))}
                <option value="__NEW__">
                  {allowance.requiresBasePlanUpgrade
                    ? '+ Sumar otro negocio'
                    : !allowance.hasAvailableBranchSlot
                    ? `+ Cupo extra (USD ${pricing.plans.extra_branch.usd} · ~$${pricing.plans.extra_branch.formattedArs})`
                    : `+ Nuevo negocio (${branches.length + 1}/${allowance.maxTotalStores})`}
                </option>
              </select>
            </div>

            <button
              type="button"
              onClick={copyMenuLink}
              className="btn-secondary h-9 shrink-0 px-3 text-xs"
              title="Copiar link de la carta"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-whatsapp-dark" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedLink ? 'Copiado' : 'Link'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Contenedor Principal Centrado y sin Overflow */}
      <main className="mx-auto w-full max-w-2xl lg:max-w-6xl space-y-4 px-3.5 py-4 sm:px-6 sm:py-6">
        {toastMsg && (
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-900 animate-fade-in">
            {toastMsg}
          </div>
        )}

        <SubscriptionBanner
          store={mainStore}
          branchesCount={branches.length}
          expiredNotice={expiredNotice}
          pricing={pricing}
        />

        {activeTab === 'manage' && isSuperAdmin ? (
          <SuperAdminPanel stores={stores} userId={userId} isDemo={isDemo} />
        ) : (
          <div className="grid w-full min-w-0 gap-6 lg:grid-cols-12">
            {/* Columna Editor con min-w-0 obligatorio para impedir overflow en PWA */}
            <div
              className={cn(
                'min-w-0 w-full space-y-5 lg:col-span-7',
                showPreviewMobile ? 'hidden lg:block' : 'block'
              )}
            >
              {activeTab === 'settings' ? (
                <StoreSettings
                  store={activeStore}
                  userId={userId}
                  onUpdate={handleStoreUpdated}
                  onPreviewDraft={setPreviewDraft}
                  onDeleteBranch={handleDeleteBranch}
                />
              ) : activeTab === 'requests' ? (
                <StorePromoRequestPanel
                  activeStore={activeStore}
                  stores={stores}
                  userId={userId}
                  isDemo={isDemo}
                />
              ) : (
                <CatalogManager
                  mainStore={mainStore}
                  activeStore={activeStore}
                  isBranch={isBranch}
                  categories={categories}
                  products={products}
                  onOpenQr={() => setQrOpen(true)}
                  onNewCategory={() => {
                    setEditingCategory(null);
                    setCatModalOpen(true);
                  }}
                  onEditCategory={(cat) => {
                    setEditingCategory(cat);
                    setCatModalOpen(true);
                  }}
                  onDeleteCategory={handleDeleteCategory}
                  onNewProduct={(catId) => {
                    setEditingProduct(null);
                    setDefaultCategoryId(catId);
                    setProdModalOpen(true);
                  }}
                  onEditProduct={(prod) => {
                    setEditingProduct(prod);
                    setProdModalOpen(true);
                  }}
                  onDeleteProduct={handleDeleteProduct}
                  onToggleAvailable={handleToggleAvailable}
                  onToggleBranchVisibility={handleToggleBranchVisibility}
                />
              )}
            </div>

            {/* Columna Vista Previa */}
            <div
              className={cn(
                'min-w-0 w-full lg:col-span-5',
                showPreviewMobile ? 'block' : 'hidden lg:block'
              )}
            >
              <div className="sticky top-20">
                <div className="mb-2 flex items-center justify-between px-2">
                  <span className="text-xs font-semibold text-subtle">Vista previa</span>
                  <a
                    href={`/p/${activeStore.slug}?view=catalogo`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted hover:text-ink"
                  >
                    Abrir carta <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div className="relative mx-auto aspect-[9/19] w-full max-w-[340px] overflow-hidden rounded-[42px] border-[7px] border-black/85 bg-white shadow-2xl ring-1 ring-black/10">
                  <div className="pointer-events-none absolute left-1/2 top-2 z-40 h-3.5 w-20 -translate-x-1/2 rounded-full bg-black shadow-sm" />
                  <div className="relative h-full w-full overflow-hidden">
                    {(isDesktopViewport || showPreviewMobile) && (
                      <PublicMenu
                        store={previewStore}
                        categories={categories}
                        products={
                          isBranch
                            ? products.filter(
                                (p) => !(p.excluded_store_ids || []).includes(activeStore.id)
                              )
                            : products
                        }
                        preview={true}
                      />
                    )}
                  </div>
                </div>

                {showPreviewMobile && (
                  <button
                    type="button"
                    onClick={() => setShowPreviewMobile(false)}
                    className="btn-primary mt-4 w-full lg:hidden"
                  >
                    Volver al editor
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {qrOpen && <QrModal open={qrOpen} onClose={() => setQrOpen(false)} store={activeStore} />}

      {branchModalOpen && (
        <BranchModal
          open={branchModalOpen}
          onClose={() => setBranchModalOpen(false)}
          mainStore={mainStore}
          branchesCount={branches.length}
          userId={userId}
          onCreated={handleBranchCreated}
          onExtraSlotPurchased={(updatedStore) => handleStoreUpdated(updatedStore)}
          pricing={pricing}
        />
      )}

      {catModalOpen && (
        <CategoryModal
          open={catModalOpen}
          onClose={() => setCatModalOpen(false)}
          category={editingCategory}
          onSave={handleSaveCategory}
          nextOrder={categories.length}
        />
      )}

      {prodModalOpen && (
        <ProductModal
          open={prodModalOpen}
          onClose={() => setProdModalOpen(false)}
          product={editingProduct}
          categories={categories}
          defaultCategoryId={defaultCategoryId}
          storeId={mainStore.id}
          userId={userId}
          onSave={handleSaveProduct}
          nextOrder={products.length}
        />
      )}
    </div>
  );
}
