'use client';

import { useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Pause,
  Play,
  Plus,
  QrCode,
  Trash2,
} from 'lucide-react';
import { Sheet } from '@/components/ui/Sheet';
import { formatArsNumber } from '@/lib/billing/plans';
import {
  CABA_COMMON_NEIGHBORHOODS,
  MARKETING_CHANNEL_META,
  buildCampaignTrackedUrl,
  type CampaignAudience,
  type MarketingCampaign,
  type MarketingChannel,
} from '@/lib/marketing/predictability';
import { cn } from '@/lib/utils';

type Props = {
  campaigns: MarketingCampaign[];
  mepRate: number;
  siteUrl: string;
  onRefresh: () => Promise<void>;
};

export function CampaignsManagerTab({
  campaigns,
  mepRate,
  siteUrl,
  onRefresh,
}: Props) {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [channel, setChannel] = useState<MarketingChannel>('folleto_qr');
  const [targetAudience, setTargetAudience] = useState<CampaignAudience>('ambos');
  const [destinationPath, setDestinationPath] = useState('/mapa');
  const [neighborhood, setNeighborhood] = useState('');
  const [budgetUsd, setBudgetUsd] = useState('');
  const [budgetArs, setBudgetArs] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [qrCampaign, setQrCampaign] = useState<MarketingCampaign | null>(null);
  const printQrRef = useRef<HTMLDivElement>(null);

  function autoSlugFromName(val: string) {
    return val
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const usdNum = Math.max(0, Number(budgetUsd) || 0);
    const arsNum =
      budgetArs.trim() !== ''
        ? Math.max(0, Number(budgetArs) || 0)
        : Math.round(usdNum * mepRate);

    try {
      setSubmitting(true);
      const res = await fetch('/api/marketing/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          slug: (slug.trim() || autoSlugFromName(name)).toLowerCase(),
          channel,
          target_audience: targetAudience,
          destination_path: destinationPath.trim() || '/',
          neighborhood: neighborhood.trim() || null,
          budget_usd: usdNum,
          budget_ars: arsNum,
          notes: notes.trim() || null,
          status: 'active',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo crear la campaña.');
      }
      setName('');
      setSlug('');
      setBudgetUsd('');
      setBudgetArs('');
      setNotes('');
      setShowCreate(false);
      await onRefresh();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al crear campaña.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStatus(c: MarketingCampaign) {
    const nextStatus = c.status === 'active' ? 'paused' : 'active';
    try {
      setBusyId(c.id);
      const res = await fetch('/api/marketing/campaigns', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: c.id, status: nextStatus }),
      });
      if (!res.ok) throw new Error();
      await onRefresh();
    } catch {
      alert('No se pudo actualizar el estado de la campaña.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(c: MarketingCampaign) {
    if (!confirm(`¿Eliminar la campaña "${c.name}"? Los eventos históricos conservarán su slug.`)) {
      return;
    }
    try {
      setBusyId(c.id);
      const res = await fetch(`/api/marketing/campaigns?id=${encodeURIComponent(c.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error();
      await onRefresh();
    } catch {
      alert('No se pudo eliminar la campaña.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyUrl(c: MarketingCampaign) {
    const url = buildCampaignTrackedUrl(siteUrl, c);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(c.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      /* noop */
    }
  }

  function handleDownloadCampaignQr() {
    if (!qrCampaign) return;
    const hiResCanvas = printQrRef.current?.querySelector('canvas');
    if (!hiResCanvas) return;

    const exportCanvas = document.createElement('canvas');
    const size = 1024;
    const padding = 96;
    exportCanvas.width = size;
    exportCanvas.height = size;
    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;

    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(hiResCanvas, padding, padding, size - padding * 2, size - padding * 2);

    const a = document.createElement('a');
    a.download = `qr-campana-${qrCampaign.slug}.png`;
    a.href = exportCanvas.toDataURL('image/png');
    a.click();
  }

  const qrUrl = qrCampaign ? buildCampaignTrackedUrl(siteUrl, qrCampaign) : '';

  return (
    <div className="space-y-5">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <div>
          <h3 className="text-base font-bold text-ink">
            Campañas, Links UTM y Generador de QRs Imprimibles
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            Creá campañas por canal o barrio para folletos en vía pública, pauta digital, influencers o WhatsApp, y medí exactamente cuántas visitas y locales pagos genera cada una.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="btn-primary h-9 px-4 text-xs"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{showCreate ? 'Cerrar formulario' : 'Nueva Campaña / QR'}</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateCampaign}
          className="card p-5 space-y-4 animate-fade-in"
        >
          <h4 className="text-sm font-bold text-ink">Nueva Campaña con Atribución UTM</h4>

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-900">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Nombre interno *
              </label>
              <input
                type="text"
                required
                placeholder="Ej: Stickers QR Palermo Octubre"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!slug) setSlug(autoSlugFromName(e.target.value));
                }}
                className="input h-9 text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Código utm_campaign (slug único) *
              </label>
              <input
                type="text"
                required
                placeholder="stickers-palermo-oct"
                value={slug}
                onChange={(e) => setSlug(autoSlugFromName(e.target.value))}
                className="input h-9 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Canal *
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as MarketingChannel)}
                className="input h-9 text-xs font-semibold"
              >
                {(Object.keys(MARKETING_CHANNEL_META) as MarketingChannel[]).map((ch) => (
                  <option key={ch} value={ch}>
                    {MARKETING_CHANNEL_META[ch].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Público objetivo
              </label>
              <select
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value as CampaignAudience)}
                className="input h-9 text-xs font-semibold"
              >
                <option value="ambos">Ambos (Comensales + Dueños)</option>
                <option value="b2c">B2C · Comensales</option>
                <option value="b2b">B2B · Dueños de Locales</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Página de aterrizaje
              </label>
              <select
                value={destinationPath}
                onChange={(e) => setDestinationPath(e.target.value)}
                className="input h-9 text-xs font-semibold"
              >
                <option value="/">/ (Portada Principal)</option>
                <option value="/mapa">/mapa (Paseo Gastronómico CABA)</option>
                <option value="/menu-principal">/menu-principal (Explorar y Promos)</option>
                <option value="/login">/login (Crear Carta Gratis B2B)</option>
                <option value="/p/demo">/p/demo (Carta Demo Interactiva)</option>
                <option value="/que-hacemos">/que-hacemos (Novedades)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Barrio foco (opcional)
              </label>
              <input
                type="text"
                list="caba-neighborhoods-list"
                placeholder="Ej: Palermo, CABA"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                className="input h-9 text-xs"
              />
              <datalist id="caba-neighborhoods-list">
                {CABA_COMMON_NEIGHBORHOODS.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Presupuesto USD (para CAC)
              </label>
              <input
                type="number"
                min={0}
                step="1"
                placeholder="Ej: 150"
                value={budgetUsd}
                onChange={(e) => setBudgetUsd(e.target.value)}
                className="input h-9 text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Presupuesto ARS (opc., auto MEP)
              </label>
              <input
                type="number"
                min={0}
                step="1000"
                placeholder={
                  budgetUsd
                    ? `Auto: ${formatArsNumber((Number(budgetUsd) || 0) * mepRate)}`
                    : 'Ej: 180000'
                }
                value={budgetArs}
                onChange={(e) => setBudgetArs(e.target.value)}
                className="input h-9 text-xs tabular-nums"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Notas internas
              </label>
              <input
                type="text"
                maxLength={300}
                placeholder="Ej: 500 stickers repartidos en Plaza Serrano"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="input h-9 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="btn-ghost h-9 px-3 text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary h-9 px-5 text-xs font-bold"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              <span>Crear Campaña y Generar Link/QR</span>
            </button>
          </div>
        </form>
      )}

      {campaigns.length === 0 ? (
        <div className="card p-10 text-center">
          <QrCode className="mx-auto h-8 w-8 text-subtle" />
          <p className="mt-2 text-sm font-bold text-ink">
            Todavía no creaste campañas con seguimiento UTM
          </p>
          <p className="mt-1 text-xs text-muted">
            Tocá &ldquo;Nueva Campaña / QR&rdquo; arriba para crear tu primer enlace medible o código QR para imprenta.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {campaigns.map((c) => {
            const trackedUrl = buildCampaignTrackedUrl(siteUrl, c);
            const channelLabel =
              MARKETING_CHANNEL_META[c.channel]?.label || c.channel;
            const isBusy = busyId === c.id;
            const isCopied = copiedId === c.id;

            return (
              <article key={c.id} className="card p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h4 className="truncate text-sm font-bold text-ink">{c.name}</h4>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-bold',
                          c.status === 'active'
                            ? 'bg-emerald-500/15 text-emerald-800'
                            : 'bg-neutral-200 text-neutral-700'
                        )}
                      >
                        {c.status === 'active' ? 'Activa' : 'Pausada'}
                      </span>
                      <span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] font-semibold text-ink">
                        {channelLabel}
                      </span>
                      {c.neighborhood && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                          📍 {c.neighborhood}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-muted">
                      utm_campaign={c.slug} · destino {c.destination_path}
                    </p>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setQrCampaign(c)}
                      className="btn-secondary h-8 px-2.5 text-[11px] font-bold"
                      title="Ver y descargar QR HD 1024px"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      <span>QR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyUrl(c)}
                      className="btn-secondary h-8 px-2.5 text-[11px] font-bold"
                      title="Copiar link con UTM"
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{isCopied ? 'Copiado' : 'Link'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleToggleStatus(c)}
                      className="icon-btn h-8 w-8"
                      title={c.status === 'active' ? 'Pausar campaña' : 'Reactivar campaña'}
                    >
                      {c.status === 'active' ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5 text-emerald-700" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDelete(c)}
                      className="icon-btn h-8 w-8 hover:text-red-600"
                      title="Eliminar campaña"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Métricas atribuidas a la campaña */}
                <div className="grid grid-cols-4 gap-2 rounded-2xl bg-canvas/70 p-3 text-center">
                  <div>
                    <p className="text-[10.5px] text-muted">Visitas</p>
                    <p className="text-sm font-extrabold tabular-nums text-ink">
                      {c.unique_visitors ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-muted">Pedidos/WA</p>
                    <p className="text-sm font-extrabold tabular-nums text-ink">
                      {c.b2c_intent_actions ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-muted">Altas Free</p>
                    <p className="text-sm font-extrabold tabular-nums text-ink">
                      {c.stores_free ?? 0}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10.5px] text-muted">Pagos (USD)</p>
                    <p className="text-sm font-extrabold tabular-nums text-emerald-700">
                      {c.stores_paid ?? 0}{' '}
                      <span className="text-[10px] font-semibold">
                        (${Number(c.revenue_usd || 0)})
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                  <span className="truncate font-mono text-[10.5px]">{trackedUrl}</span>
                  <span>
                    Presupuesto:{' '}
                    <strong className="text-ink">
                      USD {Number(c.budget_usd || 0)} ($ {formatArsNumber(Number(c.budget_ars || 0))})
                    </strong>
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Sheet de descarga de QR HD 1024x1024 sin interpolación borrosa */}
      <Sheet
        open={Boolean(qrCampaign)}
        onClose={() => setQrCampaign(null)}
        title={qrCampaign ? `QR Campaña · ${qrCampaign.name}` : 'QR de Campaña'}
      >
        {qrCampaign && (
          <div className="flex flex-col items-center py-2 text-center space-y-4">
            <p className="text-xs text-muted">
              Cada escaneo de este QR queda atribuido automáticamente a{' '}
              <strong className="font-mono text-ink">{qrCampaign.slug}</strong> (
              {MARKETING_CHANNEL_META[qrCampaign.channel]?.label}).
            </p>

            <div className="rounded-3xl border border-black/10 bg-white p-6 shadow-soft">
              <QRCodeCanvas
                value={qrUrl}
                size={240}
                level="H"
                marginSize={2}
                imageSettings={{
                  src: '/icons/default-store-logo.png',
                  height: 46,
                  width: 46,
                  excavate: true,
                }}
              />
            </div>

            <div ref={printQrRef} className="sr-only" aria-hidden>
              <QRCodeCanvas
                value={qrUrl}
                size={832}
                level="H"
                marginSize={2}
                imageSettings={{
                  src: '/icons/default-store-logo.png',
                  height: 160,
                  width: 160,
                  excavate: true,
                }}
              />
            </div>

            <div className="flex w-full flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={handleDownloadCampaignQr}
                className="btn-primary h-10 flex-1 text-xs font-bold"
              >
                <Download className="h-4 w-4" />
                <span>Descargar PNG Imprenta (1024×1024 px)</span>
              </button>
              <a
                href={qrUrl}
                target="_blank"
                rel="noreferrer"
                className="btn-secondary h-10 px-4 text-xs font-semibold"
              >
                <span>Probar link</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        )}
      </Sheet>
    </div>
  );
}
