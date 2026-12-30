'use client';

import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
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
import {
  BILLING_PLANS_META,
  buildPricingSnapshotFromMep,
  DEFAULT_MEP_RATE,
  type BillingPricingSnapshot,
  type PlanId,
} from '@/lib/billing/plans';
import type { ExpiredSubscriptionNotice } from '@/lib/billing/syncExpiration';
import { whatsappUrl } from '@/lib/order';
import type { Store } from '@/lib/types';

type Props = {
  store: Store;
  branchesCount?: number;
  expiredNotice?: ExpiredSubscriptionNotice | null;
  pricing?: BillingPricingSnapshot;
};

const DEV_WHATSAPP =
  process.env.NEXT_PUBLIC_DEV_CONTACT_WHATSAPP || '5491100000000';
const DEV_EMAIL =
  process.env.NEXT_PUBLIC_DEV_CONTACT_EMAIL || 'desarrollo@cartaapp.com.ar';

export function SubscriptionBanner({
  store,
  branchesCount = 0,
  expiredNotice = null,
  pricing: pricingProp,
}: Props) {
  const pricing = pricingProp ?? buildPricingSnapshotFromMep(DEFAULT_MEP_RATE);

  const [loadingPlan, setLoadingPlan] = useState<PlanId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingNotice, setPendingNotice] = useState(false);
  const [checkingPayment, setCheckingPayment] = useState(false);
  const [showPlans, setShowPlans] = useState(false);
  const [showDevMenu, setShowDevMenu] = useState(false);

  const isDemo = store.id === 'demo-store';
  const tier = isDemo ? 'yearly' : getEffectivePlanTier(store);
  const allowance = getStoreAllowance(store, branchesCount);
  const hasDevIntegrations = isDemo || canAccessCustomIntegrations(store);

  const rawEndMs = store.current_period_end ? new Date(store.current_period_end).getTime() : null;
  const isLocallyExpired =
    !isDemo &&
    rawEndMs !== null &&
    Number.isFinite(rawEndMs) &&
    rawEndMs <= Date.now() &&
    (store.plan_type === 'monthly' || store.plan_type === 'yearly' || store.plan_type === 'trial');

  const expiredDateLabel = (() => {
    const iso = expiredNotice?.expiredAt || (isLocallyExpired ? store.current_period_end : null);
    if (!iso) return null;
    return new Intl.DateTimeFormat('es-AR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'America/Argentina/Buenos_Aires',
    }).format(new Date(iso));
  })();

  useEffect(() => {
    if (typeof window === 'undefined' || isDemo) return;
    const params = new URLSearchParams(window.location.search);
    const billingParam = params.get('billing');
    const statusParam = params.get('status') || params.get('collection_status');
    const paymentId = params.get('payment_id') || params.get('collection_id');

    if (billingParam === 'pending' && !paymentId && statusParam !== 'approved') {
      setPendingNotice(true);
      window.history.replaceState({}, '', '/admin');
      return;
    }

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

        if (res.ok && (data.updated || data.alreadyProcessed)) {
          const target =
            billingParam === 'extra_branch_success'
              ? '/admin?extra_confirmed=1'
              : '/admin?confirmed=1';
          window.location.replace(target);
          return;
        }

        if (attempt < 3 && !data.stalePayment) {
          setTimeout(() => confirmWithRetry(attempt + 1), 2200);
          return;
        }

        // Tras 3 intentos sin confirmación inmediata, avisamos claramente que está en proceso de acreditación
        window.location.replace('/admin?billing=pending');
      } catch {
        if (!cancelled) {
          setTimeout(() => window.location.replace('/admin?billing=pending'), 2000);
        }
      }
    }

    confirmWithRetry(1);
    return () => {
      cancelled = true;
    };
  }, [isDemo]);

  const periodEndFormatted =
    tier !== 'free' && store.current_period_end && rawEndMs && rawEndMs > Date.now()
      ? new Intl.DateTimeFormat('es-AR', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          timeZone: 'America/Argentina/Buenos_Aires',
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
      <div className="flex items-center gap-3 rounded-2xl border border-sky-500/25 bg-sky-500/[0.07] px-4 py-3 text-sky-950 animate-fade-in">
        <Loader2 className="h-4 w-4 animate-spin text-[#009ee3] shrink-0" />
        <p className="text-xs font-semibold">Confirmando pago con Mercado Pago...</p>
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

  const monthlyQuote = pricing.plans.monthly;
  const yearlyQuote = pricing.plans.yearly;

  return (
    <div className="w-full min-w-0 space-y-2.5">
      {pendingNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-sky-500/30 bg-sky-500/[0.08] px-3.5 py-2.5 text-xs text-sky-950 animate-fade-in">
          <span className="flex items-center gap-2 font-medium">
            <Clock className="h-3.5 w-3.5 shrink-0 text-sky-700" />
            <span>
              <strong>Pago en proceso de acreditación:</strong> apenas Mercado Pago confirme la operación, tu plan se activará automáticamente.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setPendingNotice(false)}
            className="font-semibold text-sky-800"
          >
            Entendido
          </button>
        </div>
      )}

      {expiredDateLabel && tier === 'free' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/25 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs text-amber-950 animate-fade-in">
          <span className="flex items-center gap-2 font-medium">
            <Clock className="h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span>
              Tu plan pago venció el <strong>{expiredDateLabel}</strong> y se dio de baja automáticamente. Tu 1er negocio sigue activo en <strong>Plan Free</strong>.
            </span>
          </span>
          <button
            type="button"
            onClick={() => setShowPlans(true)}
            className="btn h-7 bg-amber-600 px-3 text-[11px] font-semibold text-white"
          >
            Renovar
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-black/[0.06] bg-white px-3.5 py-2.5 shadow-soft">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ${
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

          <span className="text-[11.5px] text-muted">
            {isDemo
              ? 'Modo Demo'
              : tier === 'free'
              ? 'Sin límite de tiempo'
              : `Hasta ${allowance.maxTotalStores} negocios${
                  periodEndFormatted ? ` · Vence ${periodEndFormatted}` : ''
                }`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {hasDevIntegrations && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowDevMenu((v) => !v)}
                className="btn h-8 bg-emerald-600 px-3 text-[11.5px] font-semibold text-white shadow-sm hover:bg-emerald-700"
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Integraciones</span>
              </button>

              {showDevMenu && (
                <div className="absolute right-0 top-9 z-40 w-56 rounded-2xl border border-black/10 bg-white p-2 shadow-xl animate-fade-in">
                  <p className="px-2.5 py-1 text-[10.5px] font-medium text-muted">
                    Desarrollo (Exclusivo Anual)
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

          {!isDemo && tier !== 'yearly' && (
            <button
              type="button"
              onClick={() => setShowPlans((v) => !v)}
              className="btn-secondary h-8 px-3 text-[11.5px] font-semibold"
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
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-900 animate-fade-in">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="font-semibold text-red-700"
          >
            Cerrar
          </button>
        </div>
      )}

      {showPlans && !isDemo && tier !== 'yearly' && (
        <div
          className={`grid gap-3 pt-1 animate-fade-in ${
            tier === 'free' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 max-w-md'
          }`}
        >
          {tier === 'free' && (
            <div className="card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-baseline justify-between">
                  <h3 className="text-base font-bold text-ink">Mensual</h3>
                  <span className="text-[11px] text-muted">Multi-negocio</span>
                </div>
                <div className="mt-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-extrabold tracking-tight text-ink">
                      USD {monthlyQuote.usd}
                    </span>
                    <span className="text-xs text-muted">/ mes</span>
                  </div>
                  <p className="mt-0.5 text-[11.5px] font-medium text-muted">
                    ~${monthlyQuote.formattedArs} ARS · Dólar MEP (${pricing.formattedMepRate})
                  </p>
                </div>
                <ul className="mt-3 space-y-1.5 text-xs text-muted">
                  {BILLING_PLANS_META.monthly.features.map((f) => (
                    <li key={f} className="flex items-center gap-2">
                      <Check className="h-3.5 w-3.5 shrink-0 text-ink" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={loadingPlan !== null}
                onClick={() => handleCheckout('monthly')}
                className="btn-secondary mt-5 h-10 w-full text-xs font-semibold"
              >
                {loadingPlan === 'monthly' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  `Elegir Mensual ($${monthlyQuote.formattedArs} ARS)`
                )}
              </button>
            </div>
          )}

          <div className="card relative flex flex-col justify-between border-ink/20 p-5 ring-1 ring-ink/10">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-ink">Anual</h3>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700">
                  2 meses gratis
                </span>
              </div>
              <div className="mt-2">
                <div className="flex items-baseline gap-1.5">
                  <span className="text-2xl font-extrabold tracking-tight text-ink">
                    USD {yearlyQuote.usd}
                  </span>
                  <span className="text-xs text-muted">/ año</span>
                </div>
                <p className="mt-0.5 text-[11.5px] font-medium text-muted">
                  ~${yearlyQuote.formattedArs} ARS · Dólar MEP (${pricing.formattedMepRate})
                </p>
              </div>
              <ul className="mt-3 space-y-1.5 text-xs text-muted">
                {BILLING_PLANS_META.yearly.features.map((f) => (
                  <li key={f} className="flex items-start gap-2">
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 mt-0.5" />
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
              className="btn-primary mt-5 h-10 w-full text-xs font-semibold"
            >
              {loadingPlan === 'yearly' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                `Elegir Anual ($${yearlyQuote.formattedArs} ARS)`
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
