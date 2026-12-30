'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Loader2,
  MapPin,
  Megaphone,
  QrCode,
  RefreshCw,
  Store as StoreIcon,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { CampaignsManagerTab } from '@/components/marketing/CampaignsManagerTab';
import { ChannelInsightsTab } from '@/components/marketing/ChannelInsightsTab';
import { MarketingOverviewTab } from '@/components/marketing/MarketingOverviewTab';
import { RenewalsAlertTab } from '@/components/marketing/RenewalsAlertTab';
import { StoresCrmGrid } from '@/components/marketing/StoresCrmGrid';
import type { BillingPricingSnapshot } from '@/lib/billing/plans';
import {
  MARKETING_CHANNEL_META,
  type MarketingChannel,
  type MarketingPredictabilityReport,
} from '@/lib/marketing/predictability';
import { cn } from '@/lib/utils';

type TabId = 'overview' | 'campaigns' | 'insights' | 'crm' | 'renewals';

type Props = {
  userEmail: string;
  isSuperAdmin: boolean;
  pricing: BillingPricingSnapshot;
  siteUrl: string;
};

const EMPTY_REPORT: MarketingPredictabilityReport = {
  totals: { budget_ars: 0, budget_usd: 0, sample_size: 0, unique_visitors: 0 },
  b2c_funnel: {
    discovery_visitors: 0,
    landing_or_map_visitors: 0,
    map_pin_or_promo_visitors: 0,
    menu_view_visitors: 0,
    intent_visitors: 0,
    whatsapp_clicks: 0,
    table_orders: 0,
    pwa_installs: 0,
  },
  b2b_funnel: {
    landing_visitors: 0,
    demo_clicks: 0,
    signup_starts: 0,
    stores_created_free: 0,
    checkouts_started: 0,
    subscriptions_paid: 0,
    revenue_usd: 0,
  },
  campaigns: [],
  by_channel: [],
  by_neighborhood: [],
  by_hour: {},
  by_weekday: {},
  daily_series: [],
  baseline_30d: [],
};

export function MarketingDashboard({
  userEmail,
  isSuperAdmin,
  pricing,
  siteUrl,
}: Props) {
  const [tab, setTab] = useState<TabId>('overview');
  const [days, setDays] = useState<number>(30);
  const [audience, setAudience] = useState<'all' | 'b2c' | 'b2b'>('all');
  const [channel, setChannel] = useState<string>('all');

  const [report, setReport] = useState<MarketingPredictabilityReport>(EMPTY_REPORT);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      const res = await fetch(
        `/api/marketing/report?days=${days}&audience=${audience}&channel=${encodeURIComponent(
          channel
        )}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo cargar el reporte de atribución.');
      }
      if (data.report) {
        setReport(data.report as MarketingPredictabilityReport);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error de red.');
    } finally {
      setLoading(false);
    }
  }, [days, audience, channel]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Barra superior compacta y centrada */}
      <header className="sticky top-0 z-30 border-b border-black/[0.06] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <Logo />
            <div className="hidden sm:block h-4 w-px bg-black/10" />
            <div className="flex items-center gap-1.5">
              <Megaphone className="h-4 w-4 text-emerald-700" />
              <span className="text-sm font-extrabold tracking-tight text-ink">
                Marketing, Predictibilidad & CRM
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden md:inline-block rounded-full bg-canvas px-3 py-1 text-xs font-medium text-muted">
              {userEmail} · MEP $ {pricing.formattedMepRate}
            </span>
            <Link
              href="/admin"
              className="btn-secondary h-8 px-3 text-xs font-semibold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{isSuperAdmin ? 'Panel Admin' : 'Mi Negocio'}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-5 sm:py-7">
        {/* Navegación de 5 módulos + filtros temporales */}
        <div className="flex flex-col gap-3 rounded-3xl border border-black/[0.06] bg-white p-2.5 shadow-soft lg:flex-row lg:items-center lg:justify-between">
          <div className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-1.5">
            <button
              type="button"
              onClick={() => setTab('overview')}
              className={cn(
                'btn h-9 px-3.5 text-xs font-bold',
                tab === 'overview'
                  ? 'bg-ink text-white'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              )}
            >
              <BarChart3 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Embudo y Predictibilidad</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('campaigns')}
              className={cn(
                'btn h-9 px-3.5 text-xs font-bold',
                tab === 'campaigns'
                  ? 'bg-ink text-white'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              )}
            >
              <QrCode className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Campañas y QRs</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('insights')}
              className={cn(
                'btn h-9 px-3.5 text-xs font-bold',
                tab === 'insights'
                  ? 'bg-ink text-white'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              )}
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Canales y Barrios</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('crm')}
              className={cn(
                'btn h-9 px-3.5 text-xs font-bold',
                tab === 'crm'
                  ? 'bg-ink text-white'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              )}
            >
              <StoreIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Directorio CRM</span>
            </button>

            <button
              type="button"
              onClick={() => setTab('renewals')}
              className={cn(
                'btn col-span-2 sm:col-span-1 h-9 px-3.5 text-xs font-bold',
                tab === 'renewals'
                  ? 'bg-ink text-white'
                  : 'text-muted hover:bg-canvas hover:text-ink'
              )}
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Vencimientos</span>
            </button>
          </div>

          {(tab === 'overview' || tab === 'campaigns' || tab === 'insights') && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[7, 14, 30, 90].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={cn(
                    'btn h-8 px-2.5 text-xs font-semibold',
                    days === d
                      ? 'bg-canvas text-ink ring-1 ring-black/10'
                      : 'text-muted hover:text-ink'
                  )}
                >
                  {d}d
                </button>
              ))}

              <select
                value={audience}
                onChange={(e) => setAudience(e.target.value as 'all' | 'b2c' | 'b2b')}
                className="input h-8 w-auto px-2.5 text-xs font-semibold"
              >
                <option value="all">Público: Todo</option>
                <option value="b2c">B2C Comensales</option>
                <option value="b2b">B2B Dueños</option>
              </select>

              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                className="input h-8 w-auto px-2.5 text-xs font-semibold"
              >
                <option value="all">Canal: Todos</option>
                {(Object.keys(MARKETING_CHANNEL_META) as MarketingChannel[]).map((ch) => (
                  <option key={ch} value={ch}>
                    {MARKETING_CHANNEL_META[ch].label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => void loadReport()}
                className="icon-btn h-8 w-8"
                title="Actualizar reporte"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
            {errorMsg}
          </div>
        )}

        {tab === 'overview' &&
          (loading && report.totals.sample_size === 0 ? (
            <div className="card flex items-center justify-center py-16 text-muted">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <MarketingOverviewTab
              report={report}
              mepRate={pricing.mepRate}
              days={days}
            />
          ))}

        {tab === 'campaigns' && (
          <CampaignsManagerTab
            campaigns={report.campaigns ?? []}
            mepRate={pricing.mepRate}
            siteUrl={siteUrl}
            onRefresh={loadReport}
          />
        )}

        {tab === 'insights' && (
          <ChannelInsightsTab
            report={report}
            days={days}
            audience={audience}
            channel={channel}
          />
        )}

        {tab === 'crm' && <StoresCrmGrid />}

        {tab === 'renewals' && <RenewalsAlertTab />}
      </main>
    </div>
  );
}
