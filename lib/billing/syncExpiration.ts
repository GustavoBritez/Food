import type { SupabaseClient } from '@supabase/supabase-js';
import { revalidateStoreAndBranches } from '@/lib/mercadopago';
import { createAdminClient } from '@/lib/supabase/admin';
import type { PlanType, Store } from '@/lib/types';

export type ExpiredSubscriptionNotice = {
  previousPlan: PlanType;
  expiredAt: string;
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

  // Si tenía plan mensual, anual o trial y la fecha ya pasó sin nuevo pago acreditado, caducó
  return (
    store.plan_type === 'monthly' ||
    store.plan_type === 'yearly' ||
    store.plan_type === 'trial' ||
    store.subscription_status === 'trialing'
  );
}

/**
 * Da de baja automáticamente en PostgreSQL cualquier suscripción paga o trial vencida que no haya sido renovada,
 * pasando el 1er negocio al Plan Free (y pausando automáticamente las sucursales adicionales).
 */
export async function syncExpiredStoreSubscription(
  mainStore: Store | null
): Promise<{ store: Store | null; expiredNotice: ExpiredSubscriptionNotice | null }> {
  if (!mainStore) return { store: null, expiredNotice: null };

  // 1. Caso: Suscripción paga (Mensual / Anual) o Trial cuya fecha ya venció -> Baja automática a Free
  if (isSubscriptionOverdue(mainStore)) {
    const expiredNotice: ExpiredSubscriptionNotice = {
      previousPlan: (mainStore.plan_type as PlanType) || 'monthly',
      expiredAt: mainStore.current_period_end!,
    };

    try {
      const admin = createAdminClient();
      const { data: downgraded } = await admin
        .from('stores')
        .update({
          subscription_status: 'active',
          plan_type: 'free',
          current_period_end: null,
        })
        .eq('id', mainStore.id)
        .lte('current_period_end', new Date().toISOString())
        .select('*')
        .maybeSingle();

      await revalidateStoreAndBranches(admin, mainStore.id);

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

  // 2. Caso legado: Tienda principal que había quedado 'inactive' -> activar su 1er negocio Free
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
 * Barre y da de baja masivamente en PostgreSQL todas las suscripciones vencidas no debitadas/renovadas.
 */
export async function bulkExpireOverdueSubscriptions(admin: SupabaseClient): Promise<number> {
  try {
    const nowIso = new Date().toISOString();
    const { data } = await admin
      .from('stores')
      .update({
        subscription_status: 'active',
        plan_type: 'free',
        current_period_end: null,
      })
      .is('parent_store_id', null)
      .in('plan_type', ['monthly', 'yearly', 'trial'])
      .not('current_period_end', 'is', null)
      .lte('current_period_end', nowIso)
      .select('id');

    return data?.length ?? 0;
  } catch {
    return 0;
  }
}
