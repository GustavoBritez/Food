'use client';

import { useState } from 'react';
import {
  ArrowRight,
  Check,
  CreditCard,
  Loader2,
  Sparkles,
  Store as StoreIcon,
  Truck,
} from 'lucide-react';
import { Sheet } from '@/components/ui/Sheet';
import { getStoreAllowance } from '@/lib/billing/entitlements';
import {
  buildPricingSnapshotFromMep,
  DEFAULT_MEP_RATE,
  type BillingPricingSnapshot,
  type PlanId,
} from '@/lib/billing/plans';
import { createClient } from '@/lib/supabase/client';
import type { BusinessType, Store } from '@/lib/types';
import { cn, isReservedSlug, normalizeWhatsapp, SLUG_REGEX, slugify } from '@/lib/utils';

type Props = {
  open: boolean;
  onClose: () => void;
  mainStore: Store;
  branchesCount: number;
  userId: string;
  onCreated: (newBranch: Store) => void;
  onExtraSlotPurchased?: (updatedStore: Store) => void;
  pricing?: BillingPricingSnapshot;
};

export function BranchModal({
  open,
  onClose,
  mainStore,
  branchesCount,
  userId,
  onCreated,
  onExtraSlotPurchased,
  pricing: pricingProp,
}: Props) {
  const pricing = pricingProp ?? buildPricingSnapshotFromMep(DEFAULT_MEP_RATE);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('local');
  const [location, setLocation] = useState('');
  const [whatsapp, setWhatsapp] = useState(mainStore.whatsapp || '');
  const [loading, setLoading] = useState(false);
  const [checkoutPlan, setCheckoutPlan] = useState<PlanId | null>(null);
  const [error, setError] = useState('');

  const isDemo = mainStore.id === 'demo-store' || userId === 'demo-user';
  const allowance = getStoreAllowance(mainStore, branchesCount);

  function handleNameChange(val: string) {
    setName(val);
    setSlug(slugify(val));
  }

  async function startCheckout(plan: PlanId) {
    setCheckoutPlan(plan);
    setError('');

    if (isDemo && plan === 'extra_branch') {
      const updatedStore: Store = {
        ...mainStore,
        extra_branches_purchased: (mainStore.extra_branches_purchased || 0) + 1,
      };
      onExtraSlotPurchased?.(updatedStore);
      setCheckoutPlan(null);
      return;
    }

    try {
      const res = await fetch('/api/mercadopago/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Error al iniciar pago.');
      }
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error conectando con Mercado Pago.');
      setCheckoutPlan(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanSlug = slug.trim().toLowerCase();
    const cleanWp = normalizeWhatsapp(whatsapp);

    if (!cleanName) {
      setError('Ingresá el nombre del negocio.');
      return;
    }
    if (!SLUG_REGEX.test(cleanSlug)) {
      setError('Solo letras minúsculas, números y guiones.');
      return;
    }
    if (isReservedSlug(cleanSlug)) {
      setError(`"/p/${cleanSlug}" está reservado.`);
      return;
    }
    if (!cleanWp || cleanWp.length < 8) {
      setError('WhatsApp inválido.');
      return;
    }

    try {
      setLoading(true);
      setError('');

      if (isDemo) {
        const demoBranch: Store = {
          id: `demo-branch-${Date.now()}`,
          parent_store_id: mainStore.id,
          name: cleanName,
          slug: cleanSlug,
          whatsapp: cleanWp,
          created_by: userId,
          logo_url: mainStore.logo_url,
          cover_url: mainStore.cover_url,
          tagline: cleanName,
          location: location.trim() || mainStore.location || null,
          business_type: businessType,
          category_tag:
            businessType === 'food_truck'
              ? 'Food Trucks'
              : mainStore.category_tag || 'Restaurante',
          accent_color: mainStore.accent_color,
          layout: mainStore.layout,
          theme: mainStore.theme,
          bg_color: mainStore.bg_color,
          button_style: mainStore.button_style,
          theme_config: mainStore.theme_config,
          subscription_status: 'active',
        };
        onCreated(demoBranch);
        setName('');
        setSlug('');
        onClose();
        return;
      }

      const supabase = createClient();
      const { data: newBranch, error: branchErr } = await supabase
        .from('stores')
        .insert({
          name: cleanName,
          slug: cleanSlug,
          whatsapp: cleanWp,
          parent_store_id: mainStore.id,
          created_by: userId,
          logo_url: mainStore.logo_url,
          cover_url: mainStore.cover_url,
          tagline: cleanName,
          location: location.trim() || mainStore.location || null,
          business_type: businessType,
          category_tag:
            businessType === 'food_truck'
              ? 'Food Trucks'
              : mainStore.category_tag || 'Restaurante',
          accent_color: mainStore.accent_color,
          layout: mainStore.layout,
          theme: mainStore.theme,
          bg_color: mainStore.bg_color,
          button_style: mainStore.button_style,
          theme_config: mainStore.theme_config,
        })
        .select()
        .single();

      if (branchErr) {
        if (branchErr.code === '23505') {
          throw new Error(`"/p/${cleanSlug}" ya está ocupado.`);
        }
        throw new Error(branchErr.message);
      }

      onCreated(newBranch as Store);
      setName('');
      setSlug('');
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el negocio.');
    } finally {
      setLoading(false);
    }
  }

  // Caso A: Usuario en Plan Free -> Requiere activar Plan Mensual o Anual para tener más de 1 negocio
  if (allowance.requiresBasePlanUpgrade && !isDemo) {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title="Sumar otro negocio"
        description="Tu primer negocio es gratis. Elegí un plan para agregar más."
      >
        <div className="space-y-3 pt-2">
          <div className="rounded-2xl border border-black/10 bg-white p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-bold text-ink">Plan Mensual</span>
              <span className="text-lg font-extrabold text-ink">
                USD {pricing.plans.monthly.usd}{' '}
                <span className="text-xs font-normal text-muted">/ mes</span>
              </span>
            </div>
            <p className="mt-0.5 text-[11px] font-medium text-muted">
              ~${pricing.plans.monthly.formattedArs} ARS al Dólar MEP (${pricing.formattedMepRate})
            </p>
            <p className="mt-1 text-xs text-muted">Hasta 3 negocios activos con QR propio.</p>
            <button
              type="button"
              disabled={checkoutPlan !== null}
              onClick={() => startCheckout('monthly')}
              className="btn-secondary mt-3 h-10 w-full text-xs font-semibold"
            >
              {checkoutPlan === 'monthly' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                `Activar Mensual ($${pricing.plans.monthly.formattedArs} ARS)`
              )}
            </button>
          </div>

          <div className="rounded-2xl border border-ink/25 bg-canvas/50 p-4">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-sm font-bold text-ink">
                <Sparkles className="h-3.5 w-3.5 text-emerald-600" /> Plan Anual
              </span>
              <span className="text-lg font-extrabold text-ink">
                USD {pricing.plans.yearly.usd}{' '}
                <span className="text-xs font-normal text-muted">/ año</span>
              </span>
            </div>
            <p className="mt-0.5 text-[11px] font-medium text-muted">
              ~${pricing.plans.yearly.formattedArs} ARS al Dólar MEP (${pricing.formattedMepRate})
            </p>
            <ul className="mt-2 space-y-1 text-xs text-muted">
              <li className="flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-emerald-600" /> Hasta 3 negocios + 2 meses gratis
              </li>
              <li className="flex items-center gap-1.5 font-medium text-ink">
                <Check className="h-3.5 w-3.5 text-emerald-600" /> Contacto con Desarrollo para integraciones
              </li>
            </ul>
            <button
              type="button"
              disabled={checkoutPlan !== null}
              onClick={() => startCheckout('yearly')}
              className="btn-primary mt-3 h-10 w-full text-xs font-semibold"
            >
              {checkoutPlan === 'yearly' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                `Activar Anual ($${pricing.plans.yearly.formattedArs} ARS)`
              )}
            </button>
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      </Sheet>
    );
  }

  // Caso B: Plan Mensual/Anual activo pero llegó al tope de negocios -> Comprar cupo extra (USD 25 al MEP)
  if (!allowance.hasAvailableBranchSlot) {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title="Cupo adicional"
        description={`${branchesCount + 1} de ${allowance.maxTotalStores} negocios en uso.`}
      >
        <div className="space-y-4 pt-2">
          <div className="rounded-2xl border border-black/10 bg-canvas p-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm font-bold text-ink">+1 Negocio / Sucursal</span>
              <span className="text-xl font-extrabold text-ink">
                USD {pricing.plans.extra_branch.usd}
              </span>
            </div>
            <p className="mt-0.5 text-[11.5px] font-semibold text-ink/80">
              ~${pricing.plans.extra_branch.formattedArs} ARS · Dólar MEP (${pricing.formattedMepRate})
            </p>
            <p className="mt-1 text-xs text-muted">
              Hereda tu catálogo con link, QR y WhatsApp independiente.
            </p>
          </div>

          {error && <p className="text-xs text-red-600">{error}</p>}

          <button
            type="button"
            onClick={() => startCheckout('extra_branch')}
            disabled={checkoutPlan !== null}
            className="btn-primary h-11 w-full text-sm"
          >
            {checkoutPlan === 'extra_branch' ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <CreditCard className="h-4 w-4" />
                <span>{isDemo ? 'Desbloquear en Demo' : 'Habilitar con Mercado Pago'}</span>
              </>
            )}
          </button>
        </div>
      </Sheet>
    );
  }

  // Caso C: Tiene cupo disponible -> Formulario minimalista
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Nuevo negocio"
      description={`Negocio ${branchesCount + 2} de ${allowance.maxTotalStores} disponibles.`}
    >
      <form onSubmit={handleSubmit} className="space-y-3.5 pt-2">
        <div>
          <span className="label">¿Qué estás sumando?</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setBusinessType('local')}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition',
                businessType === 'local'
                  ? 'border-ink bg-ink text-white shadow-sm'
                  : 'border-black/10 bg-canvas text-ink hover:bg-black/5'
              )}
            >
              <StoreIcon className="h-4 w-4" /> Local físico
            </button>
            <button
              type="button"
              onClick={() => setBusinessType('food_truck')}
              className={cn(
                'flex items-center justify-center gap-2 rounded-xl border py-2.5 text-xs font-semibold transition',
                businessType === 'food_truck'
                  ? 'border-ink bg-ink text-white shadow-sm'
                  : 'border-black/10 bg-canvas text-ink hover:bg-black/5'
              )}
            >
              <Truck className="h-4 w-4" /> Food Truck
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-muted">
            {businessType === 'food_truck'
              ? 'Podrás mover su pin en el Paseo Gastronómico y unirlo a Eventos con un clic.'
              : 'Podrás marcar su dirección fija en el Paseo Gastronómico desde Datos del Local.'}
          </p>
        </div>

        <div>
          <label htmlFor="branch-name" className="label">
            Nombre
          </label>
          <input
            id="branch-name"
            type="text"
            required
            autoFocus
            placeholder={
              businessType === 'food_truck' ? 'Ej: Dulcea Food Truck' : 'Ej: Sucursal Centro'
            }
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            className="input"
          />
        </div>

        <div>
          <label htmlFor="branch-slug" className="label">
            Enlace
          </label>
          <div className="flex items-center rounded-xl border border-black/10 bg-canvas px-3.5 focus-within:border-ink/40 focus-within:bg-white">
            <span className="text-[13px] font-mono text-subtle">/p/</span>
            <input
              id="branch-slug"
              type="text"
              required
              placeholder="sucursal-centro"
              value={slug}
              onChange={(e) => setSlug(slugify(e.target.value))}
              className="h-11 w-full bg-transparent px-1 text-[14px] font-mono text-ink outline-none"
            />
          </div>
        </div>

        <div>
          <label htmlFor="branch-location" className="label">
            {businessType === 'food_truck' ? 'Zona habitual (opcional)' : 'Zona / Barrio (opcional)'}
          </label>
          <input
            id="branch-location"
            type="text"
            maxLength={80}
            placeholder={
              businessType === 'food_truck' ? 'Ej: Ferias y Costanera' : 'Ej: Palermo, CABA'
            }
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="input"
          />
        </div>

        <div>
          <label htmlFor="branch-wp" className="label">
            WhatsApp
          </label>
          <input
            id="branch-wp"
            type="tel"
            required
            placeholder="11 2345 6789"
            value={whatsapp}
            onChange={(e) => setWhatsapp(e.target.value)}
            className="input"
          />
        </div>

        {error && <p className="text-xs text-red-600">{error}</p>}

        <div className="pt-2">
          <button type="submit" className="btn-primary h-11 w-full" disabled={loading}>
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                Crear negocio <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </div>
      </form>
    </Sheet>
  );
}
