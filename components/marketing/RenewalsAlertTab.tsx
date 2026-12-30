'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { StoreCrmDrawer } from '@/components/marketing/StoreCrmDrawer';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import {
  CRM_STATUS_META,
  buildStoreWhatsAppLink,
  type MarketingStoreRow,
} from '@/lib/marketing/whatsappTemplates';
import { cn } from '@/lib/utils';

export function RenewalsAlertTab() {
  const [expiringItems, setExpiringItems] = useState<MarketingStoreRow[]>([]);
  const [expiredItems, setExpiredItems] = useState<MarketingStoreRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeStore, setActiveStore] = useState<MarketingStoreRow | null>(null);

  const loadRenewals = useCallback(async () => {
    try {
      setLoading(true);
      const [expRes, recRes] = await Promise.all([
        fetch('/api/marketing/stores?plan=expiring_15d&sort=expiring_asc&pageSize=100'),
        fetch('/api/marketing/stores?plan=recently_expired&sort=created_desc&pageSize=100'),
      ]);
      const [expData, recData] = await Promise.all([
        expRes.json().catch(() => ({})),
        recRes.json().catch(() => ({})),
      ]);
      setExpiringItems(Array.isArray(expData.items) ? expData.items : []);
      setExpiredItems(Array.isArray(recData.items) ? recData.items : []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRenewals();
  }, [loadRenewals]);

  async function markNotified(store: MarketingStoreRow) {
    try {
      setBusyId(store.id);
      const res = await fetch(`/api/marketing/stores/${store.id}/crm`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          crm_status: 'renovacion_avisada',
          priority: 'alta',
          next_followup_at: store.next_followup_at,
          notes: store.notes,
          mark_contacted_now: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.crm) {
        const patch = {
          crm_status: data.crm.crm_status,
          last_contacted_at: data.crm.last_contacted_at,
        };
        setExpiringItems((prev) =>
          prev.map((s) => (s.id === store.id ? { ...s, ...patch } : s))
        );
        setExpiredItems((prev) =>
          prev.map((s) => (s.id === store.id ? { ...s, ...patch } : s))
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  function handleDrawerSaved(updated: Partial<MarketingStoreRow> & { id: string }) {
    setExpiringItems((prev) =>
      prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s))
    );
    setExpiredItems((prev) =>
      prev.map((s) => (s.id === updated.id ? { ...s, ...updated } : s))
    );
  }

  const critical3d = expiringItems.filter(
    (s) => (s.days_until_expiration ?? 99) <= 3
  );
  const upcoming4to15d = expiringItems.filter(
    (s) => (s.days_until_expiration ?? 99) > 3
  );

  function renderRow(st: MarketingStoreRow, mode: 'critical' | 'upcoming' | 'expired') {
    const waHref = buildStoreWhatsAppLink(
      st.whatsapp,
      mode === 'expired' ? 'expired' : 'expiring',
      st
    );
    const alreadyNotified = st.crm_status === 'renovacion_avisada';
    const isBusy = busyId === st.id;

    return (
      <div
        key={st.id}
        className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-bold text-ink">{st.name}</span>
            <a
              href={`/p/${st.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 rounded-full bg-canvas px-2 py-0.5 font-mono text-[11px] text-muted hover:text-ink"
            >
              /p/{st.slug} <ExternalLink className="h-2.5 w-2.5" />
            </a>

            {mode === 'critical' && (
              <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-[10.5px] font-extrabold text-white">
                Vence en {Math.max(0, st.days_until_expiration ?? 0)}d
              </span>
            )}
            {mode === 'upcoming' && (
              <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10.5px] font-extrabold text-amber-900">
                Vence en {st.days_until_expiration}d
              </span>
            )}
            {mode === 'expired' && (
              <span className="rounded-full bg-neutral-800 px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                Venció el {st.last_paid_period_end?.slice(0, 10) || 'recientemente'}
              </span>
            )}

            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[10.5px] font-bold',
                CRM_STATUS_META[st.crm_status]?.badgeClass
              )}
            >
              {CRM_STATUS_META[st.crm_status]?.label}
            </span>
          </div>

          <p className="text-xs text-muted">
            📍 {st.location || 'Sin barrio'} · Plan:{' '}
            <strong className="text-ink">{st.effective_plan.toUpperCase()}</strong> ·{' '}
            {st.branches_count > 0 && (
              <strong className="text-rose-700">
                {st.branches_count} sucursal(es) vinculada(s) ·{' '}
              </strong>
            )}
            👀 {st.visits_30d} visitas (30d)
            {st.last_contacted_at && (
              <span className="ml-2 font-semibold text-emerald-800">
                · Avisado el {new Date(st.last_contacted_at).toLocaleDateString('es-AR')}
              </span>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            onClick={() => void markNotified(st)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#25D366] px-3.5 text-[11px] font-bold text-neutral-950 transition hover:brightness-95"
          >
            <WhatsAppIcon className="h-3.5 w-3.5" />
            <span>
              {mode === 'expired' ? 'Enviar mensaje recupero' : 'Avisar por WhatsApp'}
            </span>
          </a>

          {!alreadyNotified && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void markNotified(st)}
              className="btn-secondary h-8 px-2.5 text-[11px] font-semibold"
              title="Marcar como ya avisado para evitar mensajes duplicados del equipo"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
              )}
              <span>Marcar avisado</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveStore(st)}
            className="btn-secondary h-8 px-2.5 text-[11px] font-semibold"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>Notas</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h3 className="text-base font-bold text-ink">
            Alertas de Vencimiento y Retención Preventiva
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            Contactá a los dueños antes de que caduque su período pago para evitar que se pausen sus sucursales, y recuperá planes recién vencidos con 1 clic.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRenewals()}
          className="btn-secondary h-9 px-3.5 text-xs font-bold"
        >
          <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
          <span>Actualizar alertas</span>
        </button>
      </div>

      {loading ? (
        <div className="card flex items-center justify-center py-12 text-muted">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : (
        <>
          {/* 1. Críticos <= 3 días */}
          <div className="card overflow-hidden border-rose-500/25">
            <div className="flex items-center gap-2 border-b border-rose-500/15 bg-rose-500/[0.06] px-4 py-3">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <h4 className="text-sm font-extrabold text-rose-950">
                Urgentes · Vencen en 3 días o menos ({critical3d.length})
              </h4>
            </div>
            {critical3d.length === 0 ? (
              <p className="p-6 text-xs text-muted">
                No hay suscripciones críticas por vencer en las próximas 72 horas.
              </p>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {critical3d.map((s) => renderRow(s, 'critical'))}
              </div>
            )}
          </div>

          {/* 2. Próximos 4 a 15 días */}
          <div className="card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-black/[0.06] bg-amber-500/[0.06] px-4 py-3">
              <Clock className="h-4 w-4 text-amber-700" />
              <h4 className="text-sm font-bold text-ink">
                Próximos · Vencen entre 4 y 15 días ({upcoming4to15d.length})
              </h4>
            </div>
            {upcoming4to15d.length === 0 ? (
              <p className="p-6 text-xs text-muted">
                No hay planes con vencimiento entre 4 y 15 días.
              </p>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {upcoming4to15d.map((s) => renderRow(s, 'upcoming'))}
              </div>
            )}
          </div>

          {/* 3. Recién vencidos <= 15 días */}
          <div className="card overflow-hidden">
            <div className="flex items-center gap-2 border-b border-black/[0.06] bg-canvas/80 px-4 py-3">
              <RotateCcw className="h-4 w-4 text-ink" />
              <h4 className="text-sm font-bold text-ink">
                Recién vencidos (últimos 15 días · Win-back) ({expiredItems.length})
              </h4>
            </div>
            {expiredItems.length === 0 ? (
              <p className="p-6 text-xs text-muted">
                Ningún plan pago venció sin renovar en los últimos 15 días.
              </p>
            ) : (
              <div className="divide-y divide-black/[0.06]">
                {expiredItems.map((s) => renderRow(s, 'expired'))}
              </div>
            )}
          </div>
        </>
      )}

      <StoreCrmDrawer
        store={activeStore}
        onClose={() => setActiveStore(null)}
        onSaved={handleDrawerSaved}
      />
    </div>
  );
}
