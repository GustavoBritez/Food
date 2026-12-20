import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { DEMO_CATEGORIES, DEMO_PRODUCTS, DEMO_STORE } from '@/lib/demo';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { AdminClientWrapper } from './AdminClientWrapper';
import type { Category, Product, Store } from '@/lib/types';

export const metadata: Metadata = {
  title: 'Panel de Administración · Carta App',
  robots: { index: false },
};

export const dynamic = 'force-dynamic';

type Props = { searchParams?: Record<string, string | string[] | undefined> };

export default async function AdminPage({ searchParams }: Props) {
  // Modo demo para explorar el panel del dueño sin necesidad de login previo
  const isDemo = searchParams?.demo === 'true' || searchParams?.demo === '1';
  if (isDemo) {
    const demoStore: Store = {
      id: 'demo-store',
      name: 'Restaurante de Prueba',
      slug: 'demo',
      whatsapp: '5491128989237',
      logo_url: null,
      cover_url: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80',
      created_by: 'demo-user',
      tagline: 'Cocina casera, burgers y tragos · Demo de Carta App',
      accent_color: '#22c55e',
      layout: 'feed',
      theme: 'dark',
      bg_color: '#0a0a0a',
      button_style: 'accent',
      theme_config: {
        presetId: 'urban_reels',
        fontPair: 'modern',
        bgPattern: 'none',
        priceFormat: 'badge',
        showNetPrice: false,
        showWatermark: false,
      },
      plan_type: 'monthly',
      subscription_status: 'active',
    };

    const demoTruckStore: Store = {
      id: 'demo-truck',
      parent_store_id: 'demo-store',
      name: 'Food Truck Plaza',
      slug: 'demo-truck',
      whatsapp: '5491128989237',
      logo_url: null,
      cover_url: 'https://images.unsplash.com/photo-1565123409695-7b5ef63a2efb?auto=format&fit=crop&w=1200&q=80',
      created_by: 'demo-user',
      tagline: 'Punto móvil · Burgers y Cervezas al paso',
      accent_color: '#f97316',
      layout: 'feed',
      theme: 'dark',
      bg_color: '#0a0a0a',
      button_style: 'accent',
      theme_config: {
        presetId: 'urban_bar',
        fontPair: 'modern',
        bgPattern: 'none',
        priceFormat: 'badge',
        showNetPrice: false,
        showWatermark: false,
      },
      plan_type: 'monthly',
      subscription_status: 'active',
    };

    return (
      <AdminClientWrapper
        initialStore={demoStore}
        initialStores={[demoStore, demoTruckStore]}
        initialCategories={DEMO_CATEGORIES}
        initialProducts={DEMO_PRODUCTS}
        userId="demo-user"
        userEmail="demo@cartaapp.com"
        isSuperAdmin={true}
      />
    );
  }

  const supabase = createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=/admin');
  }

  const isSuperAdmin = isSuperAdminUser(user);

  // 1. Buscar todos los locales del dueño (local principal + sucursales/food trucks)
  const { data: storesData } = await supabase
    .from('stores')
    .select('*')
    .eq('created_by', user.id)
    .order('created_at', { ascending: true });

  const stores = (storesData ?? []) as Store[];
  let mainStore = stores.find((s) => !s.parent_store_id) || stores[0] || null;

  // Auto-migración silenciosa a Freemium: si una tienda principal legada quedó en 'inactive', se habilita gratis
  if (mainStore && !mainStore.parent_store_id && mainStore.subscription_status === 'inactive') {
    try {
      const admin = createAdminClient();
      const { data: healed } = await admin
        .from('stores')
        .update({ subscription_status: 'active', plan_type: 'free', current_period_end: null })
        .eq('id', mainStore.id)
        .select('*')
        .maybeSingle();
      if (healed) {
        mainStore = healed as Store;
        const idx = stores.findIndex((s) => s.id === healed.id);
        if (idx >= 0) stores[idx] = mainStore;
      }
    } catch {
      /* fallback si aún no hay SUPABASE_SERVICE_ROLE_KEY en local */
    }
  }

  let categories: Category[] = [];
  let products: Product[] = [];

  // 2. Si ya tiene local, cargar categorías y productos del local matriz
  if (mainStore) {
    const [{ data: cats }, { data: prods }] = await Promise.all([
      supabase
        .from('categories')
        .select('*')
        .eq('store_id', mainStore.id)
        .order('order', { ascending: true }),
      supabase
        .from('products')
        .select('*')
        .eq('store_id', mainStore.id)
        .order('order', { ascending: true }),
    ]);

    categories = (cats ?? []) as Category[];
    products = ((prods ?? []) as Product[]).map((p) => ({
      ...p,
      price: Number(p.price),
    }));
  }

  return (
    <AdminClientWrapper
      initialStore={mainStore}
      initialStores={stores}
      initialCategories={categories}
      initialProducts={products}
      userId={user.id}
      userEmail={user.email ?? undefined}
      isSuperAdmin={isSuperAdmin}
    />
  );
}
