import { NextResponse } from 'next/server';
import { requireSuperAdmin } from '@/lib/auth/admin';
import { getEffectivePlanTier, isStorePubliclyActive } from '@/lib/billing/entitlements';
import { bulkExpireOverdueSubscriptions } from '@/lib/billing/syncExpiration';
import { invalidateExploreCache, invalidateGastroMapCache } from '@/lib/cache/tags';
import { revalidateStoreAndBranches } from '@/lib/mercadopago';
import { createAdminClient } from '@/lib/supabase/admin';
import type { Store } from '@/lib/types';

export const dynamic = 'force-dynamic';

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

type SqlSummaryBlock = {
  totalVisits?: number;
  uniqueVisitors?: number;
  byDay?: Record<string, number>;
  byHour?: Record<string, number>;
  byTimezone?: Record<string, number>;
};

type SqlTrafficSummaryResponse = {
  global?: SqlSummaryBlock;
  byStore?: Record<string, SqlSummaryBlock>;
  byOwnerUniques?: Record<string, number>;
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

function hydrateMetrics(raw?: SqlSummaryBlock | null): StoreTrafficMetrics {
  const base = createEmptyMetrics();
  if (!raw) return base;

  base.totalVisits = Number(raw.totalVisits) || 0;
  base.uniqueVisitors = Number(raw.uniqueVisitors) || 0;

  if (raw.byDay && typeof raw.byDay === 'object') {
    for (const [k, v] of Object.entries(raw.byDay)) {
      base.byDay[String(k).slice(0, 10)] = Number(v) || 0;
    }
  }
  if (raw.byHour && typeof raw.byHour === 'object') {
    for (const [k, v] of Object.entries(raw.byHour)) {
      const hr = Number(k);
      if (Number.isInteger(hr) && hr >= 0 && hr <= 23) {
        base.byHour[hr] = Number(v) || 0;
      }
    }
  }
  if (raw.byTimezone && typeof raw.byTimezone === 'object') {
    for (const [k, v] of Object.entries(raw.byTimezone)) {
      base.byTimezone[k] = Number(v) || 0;
    }
  }

  return base;
}

async function listAllAuthUsers(admin: ReturnType<typeof createAdminClient>) {
  const allUsers: Array<{
    id: string;
    email?: string | null;
    created_at?: string | null;
    last_sign_in_at?: string | null;
  }> = [];

  for (let page = 1; page <= 10; page++) {
    const res = await admin.auth.admin
      .listUsers({ page, perPage: 1000 })
      .catch(() => ({ data: { users: [] } }));
    const batch = res?.data?.users ?? [];
    allUsers.push(...batch);
    if (batch.length < 1000) break;
  }

  return allUsers;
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

    // 1. Primero expirar vencidos y revalidar sus rutas ISR para evitar condición de carrera al leer `stores`
    const { expiredCount, expiredMainStoreIds } = await bulkExpireOverdueSubscriptions(admin);
    if (expiredCount > 0) {
      await Promise.all(
        expiredMainStoreIds.map((storeId) => revalidateStoreAndBranches(admin, storeId))
      );
      invalidateExploreCache();
      invalidateGastroMapCache();
    }

    // 2. Consultar en paralelo usuarios paginados, tiendas actualizadas y agregación SQL de tráfico
    const [authUsers, storesRes, trafficRpcRes] = await Promise.all([
      listAllAuthUsers(admin),
      admin
        .from('stores')
        .select(
          'id, name, slug, whatsapp, location, created_by, parent_store_id, created_at, subscription_status, plan_type, current_period_end, extra_branches_purchased'
        )
        .order('created_at', { ascending: true }),
      admin.rpc('get_admin_traffic_summary', { p_since: sinceIso }),
    ]);

    const stores = ((storesRes.data ?? []) as unknown) as Store[];

    const summary = (trafficRpcRes.error ? null : trafficRpcRes.data) as SqlTrafficSummaryResponse | null;
    const globalMetrics = hydrateMetrics(summary?.global);
    const byStoreRaw = summary?.byStore ?? {};
    const byOwnerUniques = summary?.byOwnerUniques ?? {};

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

    for (const u of authUsers) {
      if (!storesByOwner.has(u.id)) {
        storesByOwner.set(u.id, []);
      }
    }

    const accounts: ManagedAccountGroup[] = [];
    const nowMs = Date.now();

    storesByOwner.forEach((ownerStores, ownerId) => {
      const userInfo = userMap.get(ownerId);
      const mainStore = ownerStores.find((s) => !s.parent_store_id) || ownerStores[0] || null;
      const effectiveTier = getEffectivePlanTier(mainStore, nowMs);

      const businesses: ManagedBusinessItem[] = ownerStores.map((s) => {
        const parent = s.parent_store_id ? storeById.get(s.parent_store_id) ?? null : null;
        const traffic = hydrateMetrics(byStoreRaw[s.id]);
        return {
          id: s.id,
          name: s.name,
          slug: s.slug,
          whatsapp: s.whatsapp,
          location: s.location ?? null,
          isBranch: Boolean(s.parent_store_id),
          parentStoreId: s.parent_store_id ?? null,
          isPublicActive: isStorePubliclyActive(s, parent, nowMs),
          createdAt: s.created_at ?? null,
          traffic,
        };
      });

      const totalAccountVisits = businesses.reduce((acc, b) => acc + b.traffic.totalVisits, 0);
      const exactOwnerUniques = byOwnerUniques[ownerId];
      const totalAccountUniqueVisitors =
        typeof exactOwnerUniques === 'number'
          ? exactOwnerUniques
          : businesses.reduce((acc, b) => acc + b.traffic.uniqueVisitors, 0);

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
