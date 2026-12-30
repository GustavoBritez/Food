import type { PlanType, PublicStore, Store } from '@/lib/types';

export const BASE_PAID_INCLUDED_BRANCHES = 2; // 1 principal + 2 adicionales = 3 negocios
export const BASE_PAID_INCLUDED_STORES = 3;

export type EffectivePlanTier = 'free' | 'monthly' | 'yearly';

type StoreBillingLike = Pick<
  Store,
  | 'id'
  | 'parent_store_id'
  | 'subscription_status'
  | 'plan_type'
  | 'current_period_end'
  | 'extra_branches_purchased'
>;

type PublicStoreBillingLike = Pick<
  PublicStore,
  'id' | 'parent_store_id' | 'subscription_status' | 'plan_type' | 'current_period_end'
>;

/**
 * Determina si una tienda principal posee una suscripción paga (Mensual o Anual) activa y vigente.
 */
export function isPaidSubscriptionActive(
  store: StoreBillingLike | PublicStoreBillingLike | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!store) return false;
  if (store.id === 'demo-store' || store.id === 'demo-truck') return true;
  if (store.subscription_status !== 'active') return false;

  // Si plan_type está presente (panel autenticado o base V4+), debe ser explícitamente monthly o yearly
  // y contar siempre con una fecha de vencimiento válida y futura (sin planes vitalicios accidentales)
  if (store.plan_type !== undefined && store.plan_type !== null) {
    if (store.plan_type !== 'monthly' && store.plan_type !== 'yearly') {
      return false;
    }
    if (!store.current_period_end) return false;
    const endMs = new Date(store.current_period_end).getTime();
    return Number.isFinite(endMs) && endMs > nowMs;
  }

  // Fallback para consultas públicas anon si aún no se aplicó grant select(plan_type):
  // En Freemium, el plan 'free' tiene current_period_end = null; los planes pagos tienen fecha futura.
  if (!store.current_period_end) return false;
  const endMs = new Date(store.current_period_end).getTime();
  return Number.isFinite(endMs) && endMs > nowMs;
}

/**
 * Determina el nivel efectivo de plan bajo el modelo Freemium:
 * Si no pagó o su suscripción venció, el local principal opera automáticamente en 'free'.
 */
export function getEffectivePlanTier(
  mainStore: StoreBillingLike | PublicStoreBillingLike | null | undefined,
  nowMs = Date.now()
): EffectivePlanTier {
  if (!mainStore) return 'free';
  if (isPaidSubscriptionActive(mainStore, nowMs)) {
    return mainStore.plan_type === 'yearly' ? 'yearly' : 'monthly';
  }
  return 'free';
}

/**
 * Regla del Directorio: solo quienes tienen Plan Anual vigente pueden contactar al equipo de desarrollo
 * para integraciones personalizadas.
 */
export function canAccessCustomIntegrations(
  mainStore: StoreBillingLike | PublicStoreBillingLike | null | undefined,
  nowMs = Date.now()
): boolean {
  return getEffectivePlanTier(mainStore, nowMs) === 'yearly';
}

/**
 * Regla Freemium para acceso público a cartas (/p/[slug] y /p/[slug]/pdf):
 * - El 1er negocio (parent_store_id == null) es 100% gratuito y siempre accesible.
 * - Los negocios adicionales (parent_store_id != null) requieren suscripción paga activa en la casa matriz.
 */
export function isStorePubliclyActive(
  store: PublicStoreBillingLike,
  parentStore?: PublicStoreBillingLike | null,
  nowMs = Date.now()
): boolean {
  if (store.id === 'demo-store' || store.id === 'demo-truck') return true;
  if (!store.parent_store_id) return true; // 1er negocio siempre gratis y activo
  return isPaidSubscriptionActive(parentStore ?? store, nowMs);
}

/**
 * Calcula cuántos negocios/sucursales adicionales puede tener una cuenta según su plan Freemium.
 */
export function getStoreAllowance(mainStore: StoreBillingLike | null | undefined, branchesCount: number) {
  const tier = getEffectivePlanTier(mainStore);
  const extraPurchased = mainStore?.extra_branches_purchased ?? 0;

  if (tier === 'free') {
    return {
      tier,
      maxBranches: 0,
      maxTotalStores: 1,
      hasAvailableBranchSlot: false,
      requiresBasePlanUpgrade: true,
      canBuyExtraBranchSlot: false,
    };
  }

  const maxBranches = BASE_PAID_INCLUDED_BRANCHES + extraPurchased;
  const maxTotalStores = BASE_PAID_INCLUDED_STORES + extraPurchased;

  return {
    tier,
    maxBranches,
    maxTotalStores,
    hasAvailableBranchSlot: branchesCount < maxBranches,
    requiresBasePlanUpgrade: false,
    canBuyExtraBranchSlot: true,
  };
}
