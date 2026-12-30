'use client';

import { Clock, Download, MapPin, Share2 } from 'lucide-react';
import {
  MARKETING_CHANNEL_META,
  getConfidenceSemaphore,
  type MarketingChannel,
  type MarketingPredictabilityReport,
} from '@/lib/marketing/predictability';
import { cn } from '@/lib/utils';

type Props = {
  report: MarketingPredictabilityReport;
  days: number;
  audience: string;
  channel: string;
};

const WEEKDAY_LABELS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export function ChannelInsightsTab({ report, days, audience, channel }: Props) {
  const hours = Array.from({ length: 24 }, (_, hr) => Number(report.by_hour?.[String(hr)] || 0));
  const maxHour = Math.max(1, ...hours);

  const weekdays = Array.from({ length: 7 }, (_, d) =>
    Number(report.by_weekday?.[String(d)] || 0)
  );
  const maxWeekday = Math.max(1, ...weekdays);

  const csvUrl = `/api/marketing/report?days=${days}&audience=${encodeURIComponent(
    audience
  )}&channel=${encodeURIComponent(channel)}&format=csv`;

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h3 className="text-base font-bold text-ink">
            Rendimiento por Canal, Barrio de CABA y Franja Horaria ({days}d)
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            Identificá en qué barrios y horarios se concentra la demanda real para enfocar pauta y prospección en calle.
          </p>
        </div>
        <a href={csvUrl} className="btn-secondary h-9 px-4 text-xs font-bold">
          <Download className="h-3.5 w-3.5" />
          <span>Exportar Reporte CSV</span>
        </a>
      </div>

      {/* Tabla de canales */}
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-black/[0.06] px-5 py-3.5">
          <Share2 className="h-4 w-4 text-ink" />
          <h4 className="text-sm font-bold text-ink">Comparativa por Canal de Adquisición</h4>
        </div>

        {(report.by_channel ?? []).length === 0 ? (
          <p className="p-8 text-center text-xs text-muted">
            Todavía no hay tráfico registrado en los últimos {days} días para este filtro.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-black/[0.06] bg-canvas/70 text-[11px] font-bold uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Canal</th>
                  <th className="px-4 py-3 text-right">Visitantes</th>
                  <th className="px-4 py-3 text-right">Vistas Carta</th>
                  <th className="px-4 py-3 text-right">Pedidos / WA</th>
                  <th className="px-4 py-3 text-right">Locales Free</th>
                  <th className="px-4 py-3 text-right">Locales Pagos</th>
                  <th className="px-4 py-3 text-right">Ingresos USD</th>
                  <th className="px-4 py-3">Confianza</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05]">
                {report.by_channel.map((row) => {
                  const label =
                    MARKETING_CHANNEL_META[row.channel as MarketingChannel]?.label ||
                    row.channel;
                  const sem = getConfidenceSemaphore(row.sample_size);
                  return (
                    <tr key={row.channel} className="hover:bg-canvas/40">
                      <td className="px-4 py-3 font-bold text-ink">{label}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {row.unique_visitors.toLocaleString('es-AR')}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-muted">
                        {(row.menu_views ?? 0).toLocaleString('es-AR')}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-ink">
                        {row.b2c_intent_actions.toLocaleString('es-AR')}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums">
                        {row.stores_free}
                      </td>
                      <td className="px-4 py-3 text-right font-extrabold tabular-nums text-emerald-700">
                        {row.stores_paid}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700">
                        USD {Number(row.revenue_usd || 0).toLocaleString('es-AR')}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'inline-block rounded-full px-2 py-0.5 text-[10px] font-bold',
                            sem.level === 'green'
                              ? 'bg-emerald-500/15 text-emerald-800'
                              : sem.level === 'yellow'
                              ? 'bg-amber-500/20 text-amber-900'
                              : 'bg-neutral-200 text-neutral-700'
                          )}
                        >
                          {row.sample_size} ev.
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Barrios + Horarios */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-rose-600" />
            <h4 className="text-sm font-bold text-ink">Demanda por Barrio / Ubicación</h4>
          </div>

          {(report.by_neighborhood ?? []).length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">
              Sin actividad segmentada por barrio en este rango.
            </p>
          ) : (
            <div className="divide-y divide-black/[0.05]">
              {report.by_neighborhood.slice(0, 12).map((n) => (
                <div
                  key={n.neighborhood}
                  className="flex items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <span className="truncate font-semibold text-ink">{n.neighborhood}</span>
                  <div className="flex shrink-0 items-center gap-3 tabular-nums">
                    <span className="text-muted">{n.unique_visitors} vis.</span>
                    <span className="font-bold text-emerald-700">
                      {n.b2c_intent_actions} pedidos/WA
                    </span>
                    {n.stores_free > 0 && (
                      <span className="rounded-full bg-ink/5 px-2 py-0.5 text-[10.5px] font-bold text-ink">
                        +{n.stores_free} local(es)
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5 space-y-5">
          <div>
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-sm font-bold text-ink">
                <Clock className="h-4 w-4" /> Actividad por Hora en CABA (00h – 23h)
              </span>
              <span className="text-[11px] text-muted">Hora Argentina</span>
            </div>

            <div className="flex h-28 items-end gap-1 pt-2">
              {hours.map((cnt, hr) => {
                const pct = cnt === 0 ? 5 : Math.max(12, Math.round((cnt / maxHour) * 100));
                return (
                  <div
                    key={hr}
                    className="group flex flex-1 flex-col items-center gap-1"
                    title={`${String(hr).padStart(2, '0')}:00 hs · ${cnt} eventos`}
                  >
                    <div className="flex h-20 w-full items-end justify-center">
                      <div
                        style={{ height: `${pct}%` }}
                        className={cn(
                          'w-full rounded-t-sm transition-all',
                          cnt === 0 ? 'bg-black/10' : 'bg-ink group-hover:bg-emerald-600'
                        )}
                      />
                    </div>
                    <span className="text-[9px] tabular-nums text-subtle">
                      {hr % 3 === 0 ? `${hr}h` : ''}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-black/[0.06] pt-4">
            <p className="mb-2.5 text-xs font-bold text-ink">Distribución por Día de Semana</p>
            <div className="grid grid-cols-7 gap-1.5 text-center">
              {weekdays.map((cnt, idx) => {
                const intensity = cnt === 0 ? 0 : Math.max(0.15, cnt / maxWeekday);
                return (
                  <div
                    key={WEEKDAY_LABELS[idx]}
                    className="rounded-xl border border-black/[0.06] p-2"
                    style={{
                      backgroundColor:
                        intensity > 0
                          ? `rgba(16, 185, 129, ${(intensity * 0.28).toFixed(2)})`
                          : undefined,
                    }}
                  >
                    <p className="text-[10.5px] font-bold text-muted">{WEEKDAY_LABELS[idx]}</p>
                    <p className="mt-0.5 text-xs font-extrabold tabular-nums text-ink">{cnt}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
