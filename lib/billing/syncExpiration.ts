import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import type { PlanType, Store } from '@/lib/types';

export type ExpiredSubscriptionNotice = {
  previousPlan: PlanType;
  expiredAt: string;
  needsRevalidate?: boolean;
};

/**
 * Detecta si un negocio tiene un período pago o de prueba cuya fecha de vigencia ya caducó.
 */
export function isSubscriptionOverdue(
  store: Pick<Store, 'id' | 'plan_type' | 'subscription_status' | 'current_period_end'> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!store || store.id === 'demo-store' || store.id === 'demo-truck') return false;
  if (!store.current_period_end) return false;

  const endMs = new Date(store.current_period_end).getTime();
  if (!Number.isFinite(endMs) || endMs > nowMs) return false;

  return (
    store.plan_type === 'monthly' ||
    store.plan_type === 'yearly' ||
    store.plan_type === 'trial' ||
    store.subscription_status === 'trialing'
  );
}

/**
 * Da de baja automáticamente en PostgreSQL cualquier suscripción paga o trial vencida que no haya sido renovada,
 * pasando el 1er negocio al Plan Free (y conservando `last_paid_period_end` + `last_paid_plan` para alertas CRM).
 *
 * IMPORTANTE (Next.js 14): NO llama a `revalidatePath` durante el render del Server Component.
 * Devuelve `needsRevalidate: true` para que el cliente o un Route Handler dispare `POST /api/revalidate`.
 */
export async function syncExpiredStoreSubscription(
  mainStore: Store | null
): Promise<{ store: Store | null; expiredNotice: ExpiredSubscriptionNotice | null }> {
  if (!mainStore) return { store: null, expiredNotice: null };

  if (isSubscriptionOverdue(mainStore)) {
    const previousPlan = (mainStore.plan_type as PlanType) || 'monthly';
    const expiredAt = mainStore.current_period_end!;
    const expiredNotice: ExpiredSubscriptionNotice = {
      previousPlan,
      expiredAt,
      needsRevalidate: true,
    };

    try {
      const admin = createAdminClient();
      const { data: downgraded } = await admin
        .from('stores')
        .update({
          last_paid_period_end: expiredAt,
          last_paid_plan:
            previousPlan === 'monthly' || previousPlan === 'yearly' || previousPlan === 'trial'
              ? previousPlan
              : null,
          subscription_status: 'active',
          plan_type: 'free',
          current_period_end: null,
        })
        .eq('id', mainStore.id)
        .lte('current_period_end', new Date().toISOString())
        .select('*')
        .maybeSingle();

      if (downgraded) {
        return { store: downgraded as Store, expiredNotice };
      }
    } catch {
      /* si falta SUPABASE_SERVICE_ROLE_KEY en desarrollo local, igual reflejamos la baja en memoria */
    }

    return {
      store: {
        ...mainStore,
        subscription_status: 'active',
        plan_type: 'free',
        current_period_end: null,
      },
      expiredNotice,
    };
  }

  if (!mainStore.parent_store_id && mainStore.subscription_status === 'inactive') {
    try {
      const admin = createAdminClient();
      const { data: healed } = await admin
        .from('stores')
        .update({
          subscription_status: 'active',
          plan_type: 'free',
          current_period_end: null,
        })
        .eq('id', mainStore.id)
        .select('*')
        .maybeSingle();
      if (healed) {
        return { store: healed as Store, expiredNotice: null };
      }
    } catch {
      /* ignore */
    }
  }

  return { store: mainStore, expiredNotice: null };
}

/**
 * Barre y da de baja masivamente en PostgreSQL todas las suscripciones vencidas no renovadas,
 * devolviendo los IDs de las casas matrices vencidas para purgar la caché ISR desde el Route Handler.
 */
export async function bulkExpireOverdueSubscriptions(
  admin: SupabaseClient
): Promise<{ expiredCount: number; expiredMainStoreIds: string[] }> {
  try {
    const nowIso = new Date().toISOString();
    const { data: overdueRows } = await admin
      .from('stores')
      .select('id, plan_type, current_period_end')
      .is('parent_store_id', null)
      .in('plan_type', ['monthly', 'yearly', 'trial'])
      .not('current_period_end', 'is', null)
      .lte('current_period_end', nowIso);

    if (!overdueRows || overdueRows.length === 0) {
      return { expiredCount: 0, expiredMainStoreIds: [] };
    }

    await admin.rpc('expire_overdue_subscriptions');

    return {
      expiredCount: overdueRows.length,
      expiredMainStoreIds: overdueRows.map((r) => String(r.id)),
    };
  } catch {
    return { expiredCount: 0, expiredMainStoreIds: [] };
  }
}
