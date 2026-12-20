'use client';

import { useState } from 'react';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { OnboardingStore } from '@/components/admin/OnboardingStore';
import type { Category, Product, Store } from '@/lib/types';

type Props = {
  initialStore: Store | null;
  initialStores?: Store[];
  initialCategories: Category[];
  initialProducts: Product[];
  userId: string;
  userEmail?: string;
  isSuperAdmin?: boolean;
};

export function AdminClientWrapper({
  initialStore,
  initialStores,
  initialCategories,
  initialProducts,
  userId,
  userEmail,
  isSuperAdmin = false,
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
    />
  );
}
