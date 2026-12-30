'use client';

import { ArrowRight, Store as StoreIcon, TrendingUp, Users } from 'lucide-react';
import { PredictabilitySimulator } from '@/components/marketing/PredictabilitySimulator';
import { PLAN_USD_PRICES, formatArsNumber } from '@/lib/billing/plans';
import type { MarketingPredictabilityReport } from '@/lib/marketing/predictability';

type Props = {
  report: MarketingPredictabilityReport;
  mepRate: number;
  days: number;
};

function pct(part: number, whole: number): string {
  if (!whole || whole <= 0) return '0%';
  return `${Math.min(100, Math.round((part / whole) * 100))}%`;
}

export function MarketingOverviewTab({ report, mepRate, days }: Props) {
  const b2c = report.b2c_funnel;
  const b2b = report.b2b_funnel;

  const totalSpendUsd =
    report.totals.budget_usd > 0
      ? report.totals.budget_usd
      : report.totals.budget_ars > 0
      ? report.totals.budget_ars / Math.max(1, mepRate)
      : 0;

  const cpaFreeUsd =
    b2b.stores_created_free > 0 && totalSpendUsd > 0
      ? (totalSpendUsd / b2b.stores_created_free).toFixed(1)
      : null;

  const cacPaidUsd =
    b2b.subscriptions_paid > 0 && totalSpendUsd > 0
      ? (totalSpendUsd / b2b.subscriptions_paid).toFixed(0)
      : null;

  const paybackMonths =
    cacPaidUsd !== null
      ? (Number(cacPaidUsd) / PLAN_USD_PRICES.monthly).toFixed(1)
      : null;

  const b2cSteps = [
    {
      label: '1. Descubrimiento (Home / Mapa / Explorar)',
      value: b2c.discovery_visitors,
      prev: b2c.discovery_visitors,
    },
    {
      label: '2. Clic en Pin de Mapa / Evento / Promo',
      value: b2c.map_pin_or_promo_visitors,
      prev: b2c.discovery_visitors,
    },
    {
      label: '3. Apertura de Carta Digital (/p/slug)',
      value: b2c.menu_view_visitors,
      prev: Math.max(b2c.map_pin_or_promo_visitors, b2c.menu_view_visitors),
    },
    {
      label: '4. Intención Real (Pedido Mesa o Clic WhatsApp)',
      value: b2c.intent_visitors,
      prev: b2c.menu_view_visitors,
    },
  ];

  const b2bSteps = [
    {
      label: '1. Visitas a Landing / Demo interactiva',
      value: Math.max(b2b.landing_visitors, b2b.demo_clicks),
      prev: Math.max(b2b.landing_visitors, b2b.demo_clicks),
    },
    {
      label: '2. Inicio de Registro / Login Dueño',
      value: b2b.signup_starts,
      prev: Math.max(1, b2b.landing_visitors),
    },
    {
      label: '3. Local Free Creado',
      value: b2b.stores_created_free,
      prev: Math.max(b2b.signup_starts, b2b.stores_created_free),
    },
    {
      label: '4. Checkout Mercado Pago Iniciado',
      value: b2b.checkouts_started,
      prev: Math.max(1, b2b.stores_created_free),
    },
    {
      label: '5. Suscripción Paga Confirmada',
      value: b2b.subscriptions_paid,
      prev: Math.max(1, b2b.checkouts_started),
    },
  ];

  return (
    <div className="space-y-6">
      {/* KPIs ejecutivos de adquisición y economía unitaria */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="card p-4">
          <p className="text-xs text-muted">Visitantes únicos ({days}d)</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
            {report.totals.unique_visitors.toLocaleString('es-AR')}
          </p>
          <p className="mt-0.5 text-[11px] text-subtle">
            {report.totals.sample_size.toLocaleString('es-AR')} eventos medidos
          </p>
        </div>

        <div className="card p-4">
          <p className="text-xs text-muted">Pedidos / Clics WA B2C</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-700">
            {(b2c.whatsapp_clicks + b2c.table_orders).toLocaleString('es-AR')}
          </p>
          <p className="mt-0.5 text-[11px] text-subtle">
            {b2c.whatsapp_clicks} WA · {b2c.table_orders} mesa · {b2c.pwa_installs} PWA
          </p>
        </div>

        <div className="card p-4">
          <p className="text-xs text-muted">Locales Free → Pagos</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">
            {b2b.stores_created_free}{' '}
            <span className="text-sm font-bold text-emerald-700">
              → {b2b.subscriptions_paid} pagos
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-subtle">
            Conv. Free a Pago: {pct(b2b.subscriptions_paid, b2b.stores_created_free)}
          </p>
        </div>

        <div className="card p-4">
          <p className="text-xs text-muted">CPA Free / CAC Pago</p>
          <p className="mt-1 text-xl font-extrabold tabular-nums text-ink">
            {cpaFreeUsd ? `USD ${cpaFreeUsd}` : '—'}{' '}
            <span className="text-xs font-semibold text-muted">/</span>{' '}
            <span className="text-emerald-700">
              {cacPaidUsd ? `USD ${cacPaidUsd}` : '—'}
            </span>
          </p>
          <p className="mt-0.5 text-[11px] text-subtle">
            Inversión: USD {totalSpendUsd.toFixed(0)} ($ {formatArsNumber(totalSpendUsd * mepRate)})
          </p>
        </div>

        <div className="card col-span-2 lg:col-span-1 p-4">
          <p className="text-xs text-muted">Facturación atribuida & Payback</p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-emerald-700">
            USD {Number(b2b.revenue_usd || 0).toLocaleString('es-AR')}
          </p>
          <p className="mt-0.5 text-[11px] text-subtle">
            Payback est.:{' '}
            <strong className="text-ink">
              {paybackMonths ? `${paybackMonths} meses` : 'Sin gasto cargado'}
            </strong>
          </p>
        </div>
      </div>

      {/* Embudos paralelos B2C y B2B */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-ink" />
              <h3 className="text-sm font-bold text-ink">
                Embudo B2C · Comensales ({days}d)
              </h3>
            </div>
            <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              Carta → Pedido: {pct(b2c.intent_visitors, b2c.menu_view_visitors)}
            </span>
          </div>

          <div className="space-y-3">
            {b2cSteps.map((st, idx) => {
              const maxBase = Math.max(1, b2cSteps[0].value, st.value);
              const barPct = Math.max(4, Math.round((st.value / maxBase) * 100));
              return (
                <div key={st.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">{st.label}</span>
                    <span className="font-bold tabular-nums text-ink">
                      {st.value.toLocaleString('es-AR')}
                      {idx > 0 && (
                        <span className="ml-1.5 text-[11px] font-normal text-muted">
                          ({pct(st.value, st.prev)})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      style={{ width: `${barPct}%` }}
                      className="h-full rounded-full bg-ink transition-all duration-300"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <StoreIcon className="h-4 w-4 text-emerald-700" />
              <h3 className="text-sm font-bold text-ink">
                Embudo B2B · Dueños de Locales ({days}d)
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-ink/5 px-2.5 py-0.5 text-[11px] font-bold text-ink">
              <TrendingUp className="h-3 w-3" /> Free <ArrowRight className="h-2.5 w-2.5" /> Pago:{' '}
              {pct(b2b.subscriptions_paid, b2b.stores_created_free)}
            </span>
          </div>

          <div className="space-y-3">
            {b2bSteps.map((st, idx) => {
              const maxBase = Math.max(1, b2bSteps[0].value, st.value);
              const barPct = Math.max(4, Math.round((st.value / maxBase) * 100));
              return (
                <div key={st.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">{st.label}</span>
                    <span className="font-bold tabular-nums text-ink">
                      {st.value.toLocaleString('es-AR')}
                      {idx > 0 && (
                        <span className="ml-1.5 text-[11px] font-normal text-muted">
                          ({pct(st.value, st.prev)})
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      style={{ width: `${barPct}%` }}
                      className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Simulador Predictivo con semáforo de confianza */}
      <PredictabilitySimulator
        mepRate={mepRate}
        baselineRows={report.baseline_30d ?? []}
      />
    </div>
  );
}
