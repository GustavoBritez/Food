'use client';

import { useState } from 'react';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { OnboardingStore } from '@/components/admin/OnboardingStore';
import type { BillingPricingSnapshot } from '@/lib/billing/plans';
import type { ExpiredSubscriptionNotice } from '@/lib/billing/syncExpiration';
import type { Category, Product, Store } from '@/lib/types';

type Props = {
  initialStore: Store | null;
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

export function AdminClientWrapper({
  initialStore,
  initialStores,
  initialCategories,
  initialProducts,
  userId,
  userEmail,
  isSuperAdmin = false,
  canAccessMarketing = false,
  expiredNotice = null,
  pricing,
}: Props) {
  const [store, setStore] = useState<Store | null>(initialStore);
  const [stores, setStores] = useState<Store[]>(
    initialStores || (initialStore ? [initialStore] : [])
  );
  const [categories, setCategories] = useState<Category[]>(initialCategories);

  if (!store) {
    return (
      <OnboardingStore
        userId={userId}
        onCreated={(newStore, createdCategories) => {
          setStore(newStore);
          setStores([newStore]);
          setCategories(createdCategories);
        }}
      />
    );
  }

  return (
    <AdminDashboard
      initialStore={store}
      initialStores={stores}
      initialCategories={categories}
      initialProducts={initialProducts}
      userId={userId}
      userEmail={userEmail}
      isSuperAdmin={isSuperAdmin}
      canAccessMarketing={canAccessMarketing}
      expiredNotice={expiredNotice}
      pricing={pricing}
    />
  );
}
