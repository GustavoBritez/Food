'use client';

import { AlertTriangle, Crown, MapPin, Store as StoreIcon } from 'lucide-react';
import type { MarketingStoresKpis } from '@/lib/marketing/whatsappTemplates';
import { cn } from '@/lib/utils';

type Props = {
  kpis: MarketingStoresKpis;
  activeQuickPreset: string | null;
  onApplyPreset: (preset: 'all' | 'small_free_map' | 'free_no_map' | 'paid' | 'expiring') => void;
};

export function MarketingStoresKpisCards({
  kpis,
  activeQuickPreset,
  onApplyPreset,
}: Props) {
  const paidTotal = kpis.paid_monthly + kpis.paid_yearly;
  const alertsTotal = kpis.expiring_15d + kpis.recently_expired_15d;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <button
        type="button"
        onClick={() => onApplyPreset('all')}
        className={cn(
          'card p-4 text-left transition hover:ring-1 hover:ring-ink/20',
          activeQuickPreset === 'all' && 'ring-2 ring-ink'
        )}
      >
        <div className="flex items-center justify-between text-xs text-muted">
          <span>Locales registrados</span>
          <StoreIcon className="h-3.5 w-3.5" />
        </div>
        <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
          {kpis.total_stores}
        </p>
        <p className="mt-0.5 text-[11px] text-subtle">
          {kpis.main_stores} principales · {kpis.branches} sucursales/trucks
        </p>
      </button>

      <button
        type="button"
        onClick={() => onApplyPreset('small_free_map')}
        className={cn(
          'card p-4 text-left transition hover:ring-1 hover:ring-emerald-600/30',
          activeQuickPreset === 'small_free_map' && 'ring-2 ring-emerald-600'
        )}
      >
        <div className="flex items-center justify-between text-xs text-emerald-800 font-semibold">
          <span>Pequeños Free en Mapa</span>
          <MapPin className="h-3.5 w-3.5 text-emerald-700" />
        </div>
        <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-700">
          {kpis.small_free_on_map}
        </p>
        <p className="mt-0.5 text-[11px] text-subtle">
          De {kpis.small_free_total} pequeños Free (prospectos ideales Upsell)
        </p>
      </button>

      <button
        type="button"
        onClick={() => onApplyPreset('free_no_map')}
        className={cn(
          'card p-4 text-left transition hover:ring-1 hover:ring-ink/20',
          activeQuickPreset === 'free_no_map' && 'ring-2 ring-ink'
        )}
      >
        <div className="flex items-center justify-between text-xs text-muted">
          <span>Free sin pin en Mapa</span>
          <MapPin className="h-3.5 w-3.5" />
        </div>
        <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
          {kpis.free_without_map}
        </p>
        <p className="mt-0.5 text-[11px] text-subtle">
          {kpis.free_without_products} aún con carta vacía (0 platos)
        </p>
      </button>

      <button
        type="button"
        onClick={() => onApplyPreset('paid')}
        className={cn(
          'card p-4 text-left transition hover:ring-1 hover:ring-ink/20',
          activeQuickPreset === 'paid' && 'ring-2 ring-ink'
        )}
      >
        <div className="flex items-center justify-between text-xs text-muted">
          <span>Planes Pagos Vigentes</span>
          <Crown className="h-3.5 w-3.5 text-amber-600" />
        </div>
        <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">{paidTotal}</p>
        <p className="mt-0.5 text-[11px] text-subtle">
          {kpis.paid_monthly} mensuales · {kpis.paid_yearly} anuales
        </p>
      </button>

      <button
        type="button"
        onClick={() => onApplyPreset('expiring')}
        className={cn(
          'card col-span-2 lg:col-span-1 p-4 text-left transition hover:ring-1 hover:ring-amber-600/30',
          activeQuickPreset === 'expiring' && 'ring-2 ring-amber-600',
          kpis.expiring_3d > 0 && 'border-rose-300 bg-rose-50/40'
        )}
      >
        <div className="flex items-center justify-between text-xs font-semibold text-amber-900">
          <span>Por vencer / Recién vencidos</span>
          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
        </div>
        <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">{alertsTotal}</p>
        <p className="mt-0.5 text-[11px] text-subtle">
          {kpis.expiring_3d} en ≤3d · {kpis.expiring_15d} en ≤15d · {kpis.recently_expired_15d} vencidos
        </p>
      </button>
    </div>
  );
}
