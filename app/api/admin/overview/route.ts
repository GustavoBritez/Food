import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/admin';
import { getEffectivePlanTier, isStorePubliclyActive } from '@/lib/billing/entitlements';
import { bulkExpireOverdueSubscriptions } from '@/lib/billing/syncExpiration';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Store } from '@/lib/types';

export const dynamic = 'force-dynamic';

type VisitRow = {
  store_id: string;
  visited_at: string;
  timezone: string;
  local_date: string;
  local_hour: number;
  visitor_hash: string;
};

export type StoreTrafficMetrics = {
  totalVisits: number;
  uniqueVisitors: number;
  byDay: Record<string, number>;
  byHour: number[]; // 0..23
  byTimezone: Record<string, number>;
};

export type ManagedBusinessItem = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string;
  location: string | null;
  isBranch: boolean;
  parentStoreId: string | null;
  isPublicActive: boolean;
  createdAt: string | null;
  traffic: StoreTrafficMetrics;
};

export type ManagedAccountGroup = {
  ownerId: string;
  ownerEmail: string;
  ownerCreatedAt: string | null;
  lastSignInAt: string | null;
  effectiveTier: 'free' | 'monthly' | 'yearly';
  currentPeriodEnd: string | null;
  businessesCount: number;
  totalAccountVisits: number;
  totalAccountUniqueVisitors: number;
  businesses: ManagedBusinessItem[];
};

function createEmptyMetrics(): StoreTrafficMetrics {
  return {
    totalVisits: 0,
    uniqueVisitors: 0,
    byDay: {},
    byHour: Array.from({ length: 24 }, () => 0),
    byTimezone: {},
  };
}

export async function GET(req: Request) {
  try {
    const auth = await requireSuperAdmin();
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const rawDays = Number(searchParams.get('days')) || 30;
    const days = Math.min(90, Math.max(1, rawDays));
    const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

    const admin = createAdminClient();

    // Dar de baja automáticamente planes pagos vencidos antes de listar cuentas
    await bulkExpireOverdueSubscriptions(admin);

    const [usersRes, storesRes, visitsRes] = await Promise.all([
      admin.auth.admin.listUsers({ page: 1, perPage: 1000 }).catch(() => ({ data: { users: [] } })),
      admin
        .from('stores')
        .select(
          'id, name, slug, whatsapp, location, created_by, parent_store_id, created_at, subscription_status, plan_type, current_period_end, extra_branches_purchased'
        )
        .order('created_at', { ascending: true }),
      admin
        .from('store_visits')
        .select('store_id, visited_at, timezone, local_date, local_hour, visitor_hash')
        .gte('visited_at', sinceIso)
        .order('visited_at', { ascending: false })
        .limit(25_000),
    ]);

    const authUsers = usersRes?.data?.users ?? [];
    const stores = ((storesRes.data ?? []) as unknown) as Store[];
    const visits = (visitsRes.error ? [] : (visitsRes.data ?? [])) as VisitRow[];

    // 1. Indexar métricas individuales por cada X negocio (store_id)
    const metricsByStore = new Map<string, StoreTrafficMetrics>();
    const uniqueSetsByStore = new Map<string, Set<string>>();

    const globalMetrics = createEmptyMetrics();
    const globalUniqueSet = new Set<string>();

    for (const v of visits) {
      if (!metricsByStore.has(v.store_id)) {
        metricsByStore.set(v.store_id, createEmptyMetrics());
        uniqueSetsByStore.set(v.store_id, new Set());
      }
      const m = metricsByStore.get(v.store_id)!;
      const uSet = uniqueSetsByStore.get(v.store_id)!;

      m.totalVisits += 1;
      uSet.add(v.visitor_hash);
      const dayKey = String(v.local_date).slice(0, 10);
      m.byDay[dayKey] = (m.byDay[dayKey] || 0) + 1;

      const hr = Number(v.local_hour);
      if (Number.isInteger(hr) && hr >= 0 && hr <= 23) {
        m.byHour[hr] += 1;
        globalMetrics.byHour[hr] += 1;
      }

      const tz = v.timezone || 'America/Argentina/Buenos_Aires';
      m.byTimezone[tz] = (m.byTimezone[tz] || 0) + 1;

      globalMetrics.totalVisits += 1;
      globalUniqueSet.add(v.visitor_hash);
      globalMetrics.byDay[dayKey] = (globalMetrics.byDay[dayKey] || 0) + 1;
      globalMetrics.byTimezone[tz] = (globalMetrics.byTimezone[tz] || 0) + 1;
    }

    uniqueSetsByStore.forEach((set, storeId) => {
      const m = metricsByStore.get(storeId);
      if (m) m.uniqueVisitors = set.size;
    });
    globalMetrics.uniqueVisitors = globalUniqueSet.size;

    // 2. Agrupar por cuenta creada (incluyendo cuentas registradas sin negocio creado aún)
    const userMap = new Map(
      authUsers.map((u) => [
        u.id,
        {
          email: u.email || 'Sin email',
          createdAt: u.created_at || null,
          lastSignInAt: u.last_sign_in_at || null,
        },
      ])
    );

    const storeById = new Map(stores.map((s) => [s.id, s]));
    const storesByOwner = new Map<string, Store[]>();

    for (const s of stores) {
      const ownerKey = s.created_by || 'system-seed';
      const list = storesByOwner.get(ownerKey) || [];
      list.push(s);
      storesByOwner.set(ownerKey, list);
    }

    // Asegurar que usuarios registrados que aún no completaron onboarding también figuren en "Cuentas creadas"
    for (const u of authUsers) {
      if (!storesByOwner.has(u.id)) {
        storesByOwner.set(u.id, []);
      }
    }

    const accounts: ManagedAccountGroup[] = [];

    storesByOwner.forEach((ownerStores, ownerId) => {
      const userInfo = userMap.get(ownerId);
      const mainStore = ownerStores.find((s) => !s.parent_store_id) || ownerStores[0] || null;
      const effectiveTier = getEffectivePlanTier(mainStore);

      const businesses: ManagedBusinessItem[] = ownerStores.map((s) => {
        const parent = s.parent_store_id ? storeById.get(s.parent_store_id) ?? null : null;
        const traffic = metricsByStore.get(s.id) ?? createEmptyMetrics();
        return {
          id: s.id,
          name: s.name,
          slug: s.slug,
          whatsapp: s.whatsapp,
          location: s.location ?? null,
          isBranch: Boolean(s.parent_store_id),
          parentStoreId: s.parent_store_id ?? null,
          isPublicActive: isStorePubliclyActive(s, parent),
          createdAt: s.created_at ?? null,
          traffic,
        };
      });

      const totalAccountVisits = businesses.reduce((acc, b) => acc + b.traffic.totalVisits, 0);
      const totalAccountUniqueVisitors = businesses.reduce(
        (acc, b) => acc + b.traffic.uniqueVisitors,
        0
      );

      accounts.push({
        ownerId,
        ownerEmail:
          ownerId === 'system-seed'
            ? 'Demo / Seed del Sistema'
            : userInfo?.email || `Cuenta ${ownerId.slice(0, 8)}`,
        ownerCreatedAt: userInfo?.createdAt ?? mainStore?.created_at ?? null,
        lastSignInAt: userInfo?.lastSignInAt ?? null,
        effectiveTier,
        currentPeriodEnd: mainStore?.current_period_end ?? null,
        businessesCount: businesses.length,
        totalAccountVisits,
        totalAccountUniqueVisitors,
        businesses,
      });
    });

    accounts.sort((a, b) => {
      if (b.totalAccountVisits !== a.totalAccountVisits) {
        return b.totalAccountVisits - a.totalAccountVisits;
      }
      return (b.ownerCreatedAt || '').localeCompare(a.ownerCreatedAt || '');
    });

    return NextResponse.json({
      days,
      totals: {
        accountsCount: accounts.filter((a) => a.ownerId !== 'system-seed').length,
        businessesCount: stores.length,
        paidAccountsCount: accounts.filter((a) => a.effectiveTier !== 'free').length,
        annualAccountsCount: accounts.filter((a) => a.effectiveTier === 'yearly').length,
        globalTraffic: globalMetrics,
      },
      accounts,
    });
  } catch (err: unknown) {
    console.error('[Admin Overview GET] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error cargando métricas globales.' },
      { status: 500 }
    );
  }
}
