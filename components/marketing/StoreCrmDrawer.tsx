'use client';

import { useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, MapPin } from 'lucide-react';
import { Sheet } from '@/components/ui/Sheet';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';
import {
  CRM_STATUS_META,
  buildContextualWhatsAppMessage,
  buildStoreWhatsAppLink,
  pickDefaultTemplateForStore,
  type CrmPriority,
  type CrmStatus,
  type MarketingStoreRow,
  type WhatsAppTemplateKey,
} from '@/lib/marketing/whatsappTemplates';
import { cn } from '@/lib/utils';

type Props = {
  store: MarketingStoreRow | null;
  onClose: () => void;
  onSaved: (updated: Partial<MarketingStoreRow> & { id: string }) => void;
};

export function StoreCrmDrawer({ store, onClose, onSaved }: Props) {
  const [crmStatus, setCrmStatus] = useState<CrmStatus>('sin_contactar');
  const [priority, setPriority] = useState<CrmPriority>('normal');
  const [nextFollowupAt, setNextFollowupAt] = useState('');
  const [notes, setNotes] = useState('');
  const [templateKey, setTemplateKey] = useState<WhatsAppTemplateKey>('activation');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!store) return;
    setCrmStatus(store.crm_status || 'sin_contactar');
    setPriority(store.priority || 'normal');
    setNextFollowupAt(store.next_followup_at || '');
    setNotes(store.notes || '');
    setTemplateKey(pickDefaultTemplateForStore(store));
    setErrorMsg(null);
  }, [store]);

  async function saveCrm(markContactedNow = false, overrideStatus?: CrmStatus) {
    if (!store) return;
    setErrorMsg(null);
    const targetStatus = overrideStatus ?? crmStatus;
    try {
      setSaving(true);
      const res = await fetch(`/api/marketing/stores/${store.id}/crm`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          crm_status: targetStatus,
          priority,
          next_followup_at: nextFollowupAt || null,
          notes: notes.trim() || null,
          mark_contacted_now: markContactedNow,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo guardar el seguimiento.');
      }
      onSaved({
        id: store.id,
        crm_status: data.crm.crm_status,
        priority: data.crm.priority,
        last_contacted_at: data.crm.last_contacted_at ?? store.last_contacted_at,
        next_followup_at: data.crm.next_followup_at,
        notes: data.crm.notes,
      });
      if (!markContactedNow) {
        onClose();
      } else {
        setCrmStatus(data.crm.crm_status);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al guardar CRM.');
    } finally {
      setSaving(false);
    }
  }

  if (!store) {
    return (
      <Sheet open={false} onClose={onClose} title="Seguimiento Comercial">
        <div />
      </Sheet>
    );
  }

  const previewMsg = buildContextualWhatsAppMessage(templateKey, store);
  const waHref = buildStoreWhatsAppLink(store.whatsapp, templateKey, store);

  return (
    <Sheet
      open={Boolean(store)}
      onClose={onClose}
      title={`CRM · ${store.name}`}
    >
      <div className="space-y-4 py-1">
        {/* Resumen del local */}
        <div className="rounded-2xl border border-black/[0.07] bg-canvas/70 p-3.5 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <a
              href={`/p/${store.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono font-bold text-ink underline"
            >
              /p/{store.slug} <ExternalLink className="h-3 w-3" />
            </a>
            <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-ink ring-1 ring-black/10">
              Plan: {store.effective_plan.toUpperCase()}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
            <span>📍 {store.location || 'Sin barrio cargado'}</span>
            <span>·</span>
            <span>🍽️ {store.products_count} platos</span>
            <span>·</span>
            <span>👀 {store.visits_30d} visitas (30d)</span>
            {store.is_on_map && (
              <span className="inline-flex items-center gap-0.5 font-bold text-emerald-700">
                <MapPin className="h-3 w-3" /> En Mapa
              </span>
            )}
          </div>

          {store.last_contacted_at && (
            <p className="text-[11px] text-emerald-800 font-semibold">
              Último contacto registrado:{' '}
              {new Date(store.last_contacted_at).toLocaleString('es-AR')}
            </p>
          )}
        </div>

        {/* Plantillas contextuales de WhatsApp */}
        <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3.5 space-y-2.5">
          <label className="block text-[11px] font-bold text-emerald-900">
            Mensaje sugerido para WhatsApp (+{store.whatsapp})
          </label>
          <select
            value={templateKey}
            onChange={(e) => setTemplateKey(e.target.value as WhatsAppTemplateKey)}
            className="input h-9 text-xs font-semibold"
          >
            <option value="upsell_map">Upsell · Pequeño Free activo en Mapa</option>
            <option value="activation">Activación · Ayuda con platos y pin en Mapa</option>
            <option value="expiring">Retención · Recordatorio de plan por vencer</option>
            <option value="expired">Win-back · Recupero de plan recién vencido</option>
          </select>

          <p className="rounded-xl bg-white p-2.5 text-[11.5px] leading-relaxed text-ink/85 ring-1 ring-black/5">
            {previewMsg.text}
          </p>

          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            onClick={() => {
              const nextSt: CrmStatus =
                templateKey === 'expiring' || templateKey === 'expired'
                  ? 'renovacion_avisada'
                  : crmStatus === 'sin_contactar'
                  ? 'contactado'
                  : crmStatus;
              void saveCrm(true, nextSt);
            }}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 text-xs font-extrabold text-neutral-950 shadow-xs transition hover:brightness-95"
          >
            <WhatsAppIcon className="h-4 w-4" />
            <span>Abrir WhatsApp y registrar contacto ahora</span>
          </a>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-900">
            {errorMsg}
          </div>
        )}

        {/* Estado comercial, prioridad y próximo seguimiento */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Estado CRM
            </label>
            <select
              value={crmStatus}
              onChange={(e) => setCrmStatus(e.target.value as CrmStatus)}
              className="input h-9 text-xs font-semibold"
            >
              {(Object.keys(CRM_STATUS_META) as CrmStatus[]).map((st) => (
                <option key={st} value={st}>
                  {CRM_STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">
              Prioridad
            </label>
            <div className="grid h-9 grid-cols-3 gap-1 rounded-xl bg-canvas p-1">
              {(['baja', 'normal', 'alta'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={cn(
                    'rounded-lg text-[11px] font-bold capitalize transition',
                    priority === p ? 'bg-ink text-white' : 'text-muted hover:text-ink'
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Próximo seguimiento agendado (opcional)
          </label>
          <input
            type="date"
            value={nextFollowupAt}
            onChange={(e) => setNextFollowupAt(e.target.value)}
            className="input h-9 text-xs"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-muted">
            Notas comerciales del equipo ({notes.length}/1000)
          </label>
          <textarea
            rows={3}
            maxLength={1000}
            placeholder="Ej: Hablamos con Martín (dueño), abre segunda sucursal en Belgrano el mes que viene..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-xl border border-black/10 bg-white p-2.5 text-xs text-ink outline-none"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-ghost h-9 px-3 text-xs"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void saveCrm(false)}
            className="btn-primary h-9 px-5 text-xs font-bold"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            <span>Guardar seguimiento</span>
          </button>
        </div>
      </div>
    </Sheet>
  );
}
