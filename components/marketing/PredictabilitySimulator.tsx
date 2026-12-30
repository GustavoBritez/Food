'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Info,
  Sparkles,
} from 'lucide-react';
import { formatArsNumber } from '@/lib/billing/plans';
import {
  MARKETING_CHANNEL_META,
  simulateMarketingOutcome,
  type ChannelBreakdownRow,
  type MarketingChannel,
} from '@/lib/marketing/predictability';
import { cn } from '@/lib/utils';

type Props = {
  mepRate: number;
  baselineRows: ChannelBreakdownRow[];
};

const SIMULATOR_CHANNELS: MarketingChannel[] = [
  'meta_ads',
  'google_ads',
  'folleto_qr',
  'instagram',
  'tiktok',
  'influencer',
  'whatsapp',
  'email',
];

export function PredictabilitySimulator({ mepRate, baselineRows }: Props) {
  const [currency, setCurrency] = useState<'USD' | 'ARS'>('USD');
  const [rawBudget, setRawBudget] = useState<string>('250');
  const [channel, setChannel] = useState<MarketingChannel>('meta_ads');
  const [audience, setAudience] = useState<'b2c' | 'b2b'>('b2b');
  const [horizonDays, setHorizonDays] = useState<number>(30);

  const budgetUsd = useMemo(() => {
    const parsed = Math.max(0, Number(rawBudget) || 0);
    return currency === 'USD' ? parsed : parsed / Math.max(1, mepRate);
  }, [rawBudget, currency, mepRate]);

  const simulation = useMemo(
    () =>
      simulateMarketingOutcome({
        budgetUsd,
        mepRate,
        channel,
        audience,
        horizonDays,
        baselineRows,
      }),
    [budgetUsd, mepRate, channel, audience, horizonDays, baselineRows]
  );

  const semaphore = simulation.confidence;

  function handleCurrencySwitch(next: 'USD' | 'ARS') {
    if (next === currency) return;
    const currentNum = Math.max(0, Number(rawBudget) || 0);
    if (next === 'ARS') {
      setRawBudget(String(Math.round(currentNum * mepRate)));
    } else {
      setRawBudget(String(Math.round(currentNum / Math.max(1, mepRate))));
    }
    setCurrency(next);
  }

  return (
    <div className="card p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-emerald-700" />
            <h3 className="text-base font-bold text-ink">
              Simulador de Predictibilidad e Inversión
            </h3>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Proyectá visitas, pedidos B2C, altas Free, conversiones Pagas, CAC y Payback según el historial de los últimos 30 días (Dólar MEP ref.:{' '}
            <strong className="text-ink">$ {formatArsNumber(mepRate)} ARS</strong>).
          </p>
        </div>

        {/* Semáforo de confianza estadística */}
        <div
          className={cn(
            'inline-flex items-center gap-2 rounded-2xl border px-3 py-1.5 text-xs font-bold',
            semaphore.level === 'green'
              ? 'border-emerald-500/30 bg-emerald-500/12 text-emerald-800'
              : semaphore.level === 'yellow'
              ? 'border-amber-500/30 bg-amber-500/15 text-amber-900'
              : 'border-rose-500/30 bg-rose-500/12 text-rose-800'
          )}
          title={semaphore.description}
        >
          {semaphore.level === 'green' ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          ) : semaphore.level === 'yellow' ? (
            <Info className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{semaphore.label}</span>
        </div>
      </div>

      {/* Controles del simulador */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <div className="mb-1 flex items-center justify-between">
            <label className="text-[11px] font-semibold text-muted">
              Presupuesto a invertir
            </label>
            <div className="inline-flex rounded-lg bg-canvas p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => handleCurrencySwitch('USD')}
                className={cn(
                  'rounded-md px-2 py-0.5 transition',
                  currency === 'USD' ? 'bg-ink text-white' : 'text-muted'
                )}
              >
                USD
              </button>
              <button
                type="button"
                onClick={() => handleCurrencySwitch('ARS')}
                className={cn(
                  'rounded-md px-2 py-0.5 transition',
                  currency === 'ARS' ? 'bg-ink text-white' : 'text-muted'
                )}
              >
                ARS
              </button>
            </div>
          </div>
          <input
            type="number"
            min={0}
            step={currency === 'USD' ? '10' : '10000'}
            value={rawBudget}
            onChange={(e) => setRawBudget(e.target.value)}
            className="input h-10 text-sm font-bold tabular-nums"
          />
          <p className="mt-1 text-[11px] text-subtle tabular-nums">
            Equivale a{' '}
            {currency === 'USD'
              ? `$ ${formatArsNumber(simulation.budgetArs)} ARS`
              : `USD ${simulation.budgetUsd.toFixed(0)}`}
          </p>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Canal de adquisición
          </label>
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as MarketingChannel)}
            className="input h-10 text-xs font-semibold"
          >
            {SIMULATOR_CHANNELS.map((ch) => (
              <option key={ch} value={ch}>
                {MARKETING_CHANNEL_META[ch].label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-subtle">
            Muestra 30d: <strong>{simulation.sampleSize}</strong> eventos
          </p>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Foco de campaña
          </label>
          <div className="grid h-10 grid-cols-2 gap-1 rounded-xl bg-canvas p-1">
            <button
              type="button"
              onClick={() => setAudience('b2b')}
              className={cn(
                'rounded-lg text-xs font-bold transition',
                audience === 'b2b' ? 'bg-ink text-white shadow-xs' : 'text-muted hover:text-ink'
              )}
            >
              🏪 Locales B2B
            </button>
            <button
              type="button"
              onClick={() => setAudience('b2c')}
              className={cn(
                'rounded-lg text-xs font-bold transition',
                audience === 'b2c' ? 'bg-ink text-white shadow-xs' : 'text-muted hover:text-ink'
              )}
            >
              🍔 Comensales B2C
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Horizonte de maduración
          </label>
          <div className="grid h-10 grid-cols-3 gap-1 rounded-xl bg-canvas p-1">
            {[14, 30, 60].map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizonDays(h)}
                className={cn(
                  'rounded-lg text-xs font-bold transition',
                  horizonDays === h ? 'bg-ink text-white shadow-xs' : 'text-muted hover:text-ink'
                )}
              >
                {h} días
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Aviso explicativo del semáforo */}
      <div className="rounded-2xl border border-black/[0.06] bg-canvas/70 px-3.5 py-2.5 text-xs text-muted">
        {semaphore.description}
      </div>

      {/* Tres escenarios (-20%, Esperado, +20%) */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {(
          [
            {
              key: 'conservative',
              title: 'Conservador (-20%)',
              badge: 'Piso prudente',
              data: simulation.conservative,
              highlight: false,
            },
            {
              key: 'expected',
              title: 'Escenario Esperado',
              badge: 'Proyección central',
              data: simulation.expected,
              highlight: true,
            },
            {
              key: 'optimistic',
              title: 'Optimista (+20%)',
              badge: 'Techo estimado',
              data: simulation.optimistic,
              highlight: false,
            },
          ] as const
        ).map((sc) => (
          <div
            key={sc.key}
            className={cn(
              'rounded-2xl border p-4 space-y-3',
              sc.highlight
                ? 'border-ink bg-ink text-white shadow-md'
                : 'border-black/[0.07] bg-white text-ink'
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold">{sc.title}</span>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-bold',
                  sc.highlight
                    ? 'bg-emerald-400 text-neutral-950'
                    : 'bg-canvas text-muted'
                )}
              >
                {sc.badge}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <p className={cn('text-[11px]', sc.highlight ? 'text-white/70' : 'text-muted')}>
                  Visitantes únicos
                </p>
                <p className="text-lg font-extrabold tabular-nums">
                  {sc.data.visitors.toLocaleString('es-AR')}
                </p>
              </div>

              <div>
                <p className={cn('text-[11px]', sc.highlight ? 'text-white/70' : 'text-muted')}>
                  Pedidos / Clics WA
                </p>
                <p className="text-lg font-extrabold tabular-nums">
                  {sc.data.b2cActions.toLocaleString('es-AR')}
                </p>
              </div>

              <div>
                <p className={cn('text-[11px]', sc.highlight ? 'text-white/70' : 'text-muted')}>
                  Nuevos Locales Free
                </p>
                <p className="text-base font-extrabold tabular-nums">{sc.data.freeStores}</p>
              </div>

              <div>
                <p className={cn('text-[11px]', sc.highlight ? 'text-white/70' : 'text-muted')}>
                  Locales Pagos (USD 50)
                </p>
                <p
                  className={cn(
                    'text-base font-extrabold tabular-nums',
                    sc.highlight ? 'text-emerald-300' : 'text-emerald-700'
                  )}
                >
                  {sc.data.paidStores}
                </p>
              </div>
            </div>

            <div
              className={cn(
                'flex flex-wrap items-center justify-between gap-2 border-t pt-2.5 text-[11px]',
                sc.highlight ? 'border-white/15 text-white/85' : 'border-black/[0.06] text-muted'
              )}
            >
              <span>
                MRR nuevo: <strong>USD {sc.data.newMrrUsd}/mes</strong>
              </span>
              <span>
                CAC:{' '}
                <strong>
                  {sc.data.cacUsd !== null ? `USD ${sc.data.cacUsd}` : '—'}
                </strong>
                {sc.data.paybackMonths !== null && ` (${sc.data.paybackMonths}m payback)`}
              </span>
            </div>
          </div>
        ))}
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-subtle">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
        <span>
          Payback calculado contra el plan Mensual estándar (USD 50/mes). Las suscripciones anuales (USD 500/año) recuperan el CAC de inmediato en el mes 1.
        </span>
      </p>
    </div>
  );
}
