import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { isMarketingUser } from '@/lib/auth/marketing';
import { getServerPricingSnapshot } from '@/lib/billing/mep';
import { syncExpiredStoreSubscription } from '@/lib/billing/syncExpiration';
import {
  DEMO_BRANCH_STORE,
  DEMO_CATEGORIES,
  DEMO_PRODUCTS,
  DEMO_STORE,
} from '@/lib/demo';
import { createClient } from '@/lib/supabase/server';
import type { Category, Product, Store } from '@/lib/types';
import { AdminClientWrapper } from './AdminClientWrapper';

export const metadata: Metadata = {
  title: 'Panel de Administración',
  robots: { index: false },
};

export const dynamic = 'force-dynamic';

type Props = { searchParams?: Record<string, string | string[] | undefined> };

export default async function AdminPage({ searchParams }: Props) {
  const isDemo = searchParams?.demo === 'true' || searchParams?.demo === '1';

  if (isDemo) {
    const pricing = await getServerPricingSnapshot();
    const demoMainStore: Store = {
      ...DEMO_STORE,
      created_by: 'demo-user',
    };
    const demoTruckStore: Store = {
      ...DEMO_BRANCH_STORE,
      created_by: 'demo-user',
    };

    return (
      <AdminClientWrapper
        initialStore={demoMainStore}
        initialStores={[demoMainStore, demoTruckStore]}
        initialCategories={DEMO_CATEGORIES}
        initialProducts={DEMO_PRODUCTS}
        userId="demo-user"
        userEmail="demo@cartaapp.com.ar"
        isSuperAdmin={false}
        canAccessMarketing={false}
        pricing={pricing}
      />
    );
  }

  const supabase = createClient();

  const [
    {
      data: { user },
    },
    pricing,
  ] = await Promise.all([supabase.auth.getUser(), getServerPricingSnapshot()]);

  if (!user) {
    redirect('/login?next=/admin');
  }

  const isSuperAdmin = isSuperAdminUser(user);
  const canAccessMarketing = isMarketingUser(user);

  const { data: storesData } = await supabase
    .from('stores')
    .select('*')
    .eq('created_by', user.id)
    .order('created_at', { ascending: true });

  const stores = (storesData ?? []) as Store[];
  const rawMainStore = stores.find((s) => !s.parent_store_id) || stores[0] || null;

  const [{ store: syncedMainStore, expiredNotice }, catsRes, prodsRes] = await Promise.all([
    syncExpiredStoreSubscription(rawMainStore),
    rawMainStore
      ? supabase
          .from('categories')
          .select('*')
          .eq('store_id', rawMainStore.id)
          .order('order', { ascending: true })
      : Promise.resolve({ data: null }),
    rawMainStore
      ? supabase
          .from('products')
          .select('*')
          .eq('store_id', rawMainStore.id)
          .order('order', { ascending: true })
      : Promise.resolve({ data: null }),
  ]);

  const mainStore = syncedMainStore;
  if (mainStore) {
    const idx = stores.findIndex((s) => s.id === mainStore.id);
    if (idx >= 0) stores[idx] = mainStore;
  }

  const categories: Category[] = (catsRes.data ?? []) as Category[];
  const products: Product[] = ((prodsRes.data ?? []) as Product[]).map((p) => ({
    ...p,
    price: Number(p.price),
  }));

  return (
    <AdminClientWrapper
      initialStore={mainStore}
      initialStores={stores}
      initialCategories={categories}
      initialProducts={products}
      userId={user.id}
      userEmail={user.email ?? undefined}
      isSuperAdmin={isSuperAdmin}
      canAccessMarketing={canAccessMarketing}
      expiredNotice={expiredNotice}
      pricing={pricing}
    />
  );
}
