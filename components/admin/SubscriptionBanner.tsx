'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Loader2,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import {
  canAccessCustomIntegrations,
  getEffectivePlanTier,
  getStoreAllowance,
} from '@/lib/billing/entitlements';
import { MERCADOPAGO_PLANS, type PlanId } from '@/lib/mercadopago';
import { whatsappUrl } from '@/lib/order';
import type { Store } from '@/lib/types';

type Props = {
  store: Store;
  branchesCount?: number;
};

const DEV_WHATSAPP =
  process.env.NEXT_PUBLIC_DEV_CONTACT_WHATSAPP || '5491128989237';
const DEV_EMAIL =
  process.env.NEXT_PUBLIC_DEV_CONTACT_EMAIL || 'desarrollo@cartaapp.com';

export function SubscriptionBanner({ store, branchesCount = 0 }: Props) {
  const [loadingPlan, setLoadingPlan] = useState<PlanId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [showPlans, setShowPlans] = useState(false);
  const [showDevMenu, setShowDevMenu] = useState(false);

  const isDemo = store.id === 'demo-store';
  const tier = isDemo ? 'yearly' : getEffectivePlanTier(store);
  const allowance = getStoreAllowance(store, branchesCount);
  const hasDevIntegrations = isDemo || canAccessCustomIntegrations(store);

  // Confirmación automática con reintento al regresar de Mercado Pago Checkout Pro
  useEffect(() => {
    if (typeof window === 'undefined' || isDemo) return;
    const params = new URLSearchParams(window.location.search);
    const billingParam = params.get('billing');
    const statusParam = params.get('status') || params.get('collection_status');
    const paymentId = params.get('payment_id') || params.get('collection_id');

    const isReturnFromMp =
      billingParam === 'success' ||
      billingParam === 'extra_branch_success' ||
      statusParam === 'approved' ||
      Boolean(paymentId);

    if (!isReturnFromMp) return;

    let cancelled = false;
    setCheckingPayment(true);

    async function confirmWithRetry(attempt = 1) {
      try {
        const res = await fetch('/api/mercadopago/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentId }),
        });
        const data = await res.json().catch(() => ({}));

        if (cancelled) return;

        if (data.updated || data.alreadyProcessed) {
          const target =
            billingParam === 'extra_branch_success'
              ? '/admin?extra_confirmed=1'
              : '/admin?confirmed=1';
          window.location.replace(target);
          return;
        }

        // Si Mercado Pago aún está indexando el pago en /payments/search, reintentamos hasta 2 veces
        if (attempt < 3) {
          setTimeout(() => confirmWithRetry(attempt + 1), 2200);
          return;
        }

        window.location.replace('/admin');
      } catch {
        if (!cancelled) {
          setTimeout(() => window.location.replace('/admin'), 2000);
        }
      }
    }

    confirmWithRetry(1);
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const periodEndFormatted = store.current_period_end
    ? new Intl.DateTimeFormat('es-AR', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(new Date(store.current_period_end))
    : null;

  async function handleCheckout(plan: PlanId) {
    setLoadingPlan(plan);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/mercadopago/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo conectar con Mercado Pago.');
      }
      if (data.url) {
        window.location.href = data.url;
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error inesperado.');
      setLoadingPlan(null);
    }
  }

  if (checkingPayment) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-sky-500/25 bg-sky-500/[0.07] px-4 py-3.5 text-sky-950 animate-fade-in">
        <Loader2 className="h-4 w-4 animate-spin text-[#009ee3] shrink-0" />
        <p className="text-xs sm:text-sm font-semibold">Confirmando pago con Mercado Pago...</p>
      </div>
    );
  }

  const devWhatsappHref = whatsappUrl(
    DEV_WHATSAPP,
    `Hola equipo de desarrollo de Carta App! Soy cliente del Plan Anual (${store.name} - /p/${store.slug}) y quiero consultar por una integración personalizada.`
  );
  const devMailHref = `mailto:${DEV_EMAIL}?subject=${encodeURIComponent(
    `Integración personalizada · ${store.name}`
  )}`;

  return (
    <div className="space-y-3">
      {/* Barra minimalista de estado Freemium / Premium */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/[0.06] bg-white px-4 py-3 shadow-soft">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
              tier === 'yearly'
                ? 'bg-emerald-500/10 text-emerald-700'
                : tier === 'monthly'
                ? 'bg-blue-500/10 text-blue-700'
                : 'bg-canvas text-ink'
            }`}
          >
            {tier === 'yearly' ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5" /> Plan Anual
              </>
            ) : tier === 'monthly' ? (
              <>
                <Sparkles className="h-3.5 w-3.5" /> Plan Mensual
              </>
            ) : (
              <>Plan Free · 1 negocio gratis</>
            )}
          </span>

          <span className="text-xs text-muted">
            {isDemo
              ? 'Modo Demo · Todas las funciones activas'
              : tier === 'free'
              ? 'Todas las cartas desbloqueadas'
              : `Hasta ${allowance.maxTotalStores} negocios${
                  periodEndFormatted ? ` · Vigente al ${periodEndFormatted}` : ''
                }`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Beneficio exclusivo Plan Anual: Contacto directo con Desarrollo */}
          {hasDevIntegrations && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowDevMenu((v) => !v)}
                className="btn h-8 bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Integraciones a medida</span>
              </button>

              {showDevMenu && (
                <div className="absolute right-0 top-10 z-40 w-60 rounded-2xl border border-black/10 bg-white p-2 shadow-xl animate-fade-in">
                  <p className="px-2.5 py-1 text-[11px] font-medium text-muted">
                    Equipo de Desarrollo (Exclusivo Anual)
                  </p>
                  <a
                    href={devWhatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setShowDevMenu(false)}
                    className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-ink transition hover:bg-canvas"
                  >
                    <WhatsAppIcon className="h-4 w-4 text-whatsapp" />
                    <span>WhatsApp Desarrollo</span>
                  </a>
                  <a
                    href={devMailHref}
                    onClick={() => setShowDevMenu(false)}
                    className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-ink transition hover:bg-canvas"
                  >
                    <Mail className="h-4 w-4 text-muted" />
                    <span>Email Corporativo</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Botón para expandir planes si es Free o Mensual */}
          {!isDemo && tier !== 'yearly' && (
            <button
              type="button"
              onClick={() => setShowPlans((v) => !v)}
              className="btn-secondary h-8 px-3.5 text-xs font-semibold"
            >
              <span>{tier === 'free' ? 'Sumar negocios' : 'Pasar a Anual'}</span>
              {showPlans ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900 animate-fade-in">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="font-semibold text-red-700 hover:opacity-75"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Tarjetas minimalistas de actualización */}
      {showPlans && !isDemo && tier !== 'yearly' && (
        <div
          className={`grid gap-4 pt-1 animate-fade-in ${
            tier === 'free' ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 max-w-md'
          }`}
        >
          {tier === 'free' && (
            <div className="card flex flex-col justify-between p-6">
              <div>
                <div className="flex items-baseline justify-between">
                  <h3 className="text-lg font-bold text-ink">Mensual</h3>
                  <span className="text-xs text-muted">Multi-negocio</span>
                </div>
                <div className="mt-3 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold tracking-tight text-ink">
                    ${MERCADOPAGO_PLANS.monthly.formattedPrice}
                  </span>
                  <span className="text-xs text-muted">ARS / mes</span>
                </div>
                <ul className="mt-4 space-y-2 text-xs text-muted">
                  {MERCADOPAGO_PLANS.monthly.features.map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 text-ink shrink-0" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={loadingPlan !== null}
                onClick={() => handleCheckout('monthly')}
                className="btn-secondary mt-6 h-10 w-full text-xs font-semibold"
              >
                {loadingPlan === 'monthly' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Elegir Mensual'
                )}
              </button>
            </div>
          )}

          <div className="card relative flex flex-col justify-between border-ink/20 p-6 ring-1 ring-ink/10">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-bold text-ink">Anual</h3>
                <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  2 meses gratis
                </span>
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-3xl font-extrabold tracking-tight text-ink">
                  ${MERCADOPAGO_PLANS.yearly.formattedPrice}
                </span>
                <span className="text-xs text-muted">ARS / año</span>
              </div>
              <ul className="mt-4 space-y-2 text-xs text-muted">
                {MERCADOPAGO_PLANS.yearly.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span className={f.includes('Desarrollo') ? 'font-semibold text-ink' : ''}>
                      {f}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              type="button"
              disabled={loadingPlan !== null}
              onClick={() => handleCheckout('yearly')}
              className="btn-primary mt-6 h-10 w-full text-xs font-semibold"
            >
              {loadingPlan === 'yearly' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                'Elegir Anual'
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
