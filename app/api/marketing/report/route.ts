import { NextResponse } from 'next/server';
import { requireMarketingOrAdmin } from '@/lib/auth/marketing';
import {
  MARKETING_CHANNEL_META,
  type MarketingChannel,
  type MarketingPredictabilityReport,
} from '@/lib/marketing/predictability';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

function csvCell(val: unknown): string {
  const str = String(val ?? '').replace(/"/g, '""');
  return `"${str}"`;
}

export async function GET(req: Request) {
  const auth = await requireMarketingOrAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const rawDays = Number(searchParams.get('days') || '30');
  const days = [7, 14, 30, 90].includes(rawDays) ? rawDays : 30;

  const rawAudience = searchParams.get('audience') || 'all';
  const audience = ['all', 'b2c', 'b2b'].includes(rawAudience) ? rawAudience : 'all';

  const rawChannel = searchParams.get('channel') || 'all';
  const validChannels = new Set(['all', ...Object.keys(MARKETING_CHANNEL_META)]);
  const channel = validChannels.has(rawChannel) ? rawChannel : 'all';

  const format = searchParams.get('format') || 'json';

  const until = new Date();
  const since = new Date(until.getTime() - days * 86_400_000);

  const admin = createAdminClient();
  const { data, error } = await admin.rpc('get_marketing_predictability_report', {
    p_since: since.toISOString(),
    p_until: until.toISOString(),
    p_audience: audience,
    p_channel: channel,
  });

  if (error || !data) {
    return NextResponse.json(
      { error: 'No se pudo generar el reporte de marketing.' },
      { status: 500 }
    );
  }

  const report = data as MarketingPredictabilityReport;

  if (format === 'csv') {
    const lines: string[] = [];
    lines.push(
      [
        'Seccion',
        'Canal_o_Barrio',
        'Muestra_Eventos',
        'Visitantes_Unicos',
        'Vistas_Carta',
        'Acciones_Intencion_B2C',
        'Locales_Free',
        'Locales_Pagos',
        'Ingresos_USD',
        'Inversion_USD',
        'Inversion_ARS',
      ]
        .map(csvCell)
        .join(',')
    );

    for (const row of report.by_channel ?? []) {
      const label =
        MARKETING_CHANNEL_META[row.channel as MarketingChannel]?.label || row.channel;
      lines.push(
        [
          'Canal',
          label,
          row.sample_size,
          row.unique_visitors,
          row.menu_views ?? 0,
          row.b2c_intent_actions,
          row.stores_free,
          row.stores_paid,
          row.revenue_usd,
          row.budget_usd,
          row.budget_ars,
        ]
          .map(csvCell)
          .join(',')
      );
    }

    for (const n of report.by_neighborhood ?? []) {
      lines.push(
        [
          'Barrio',
          n.neighborhood,
          '',
          n.unique_visitors,
          n.menu_views,
          n.b2c_intent_actions,
          n.stores_free,
          n.stores_paid,
          '',
          '',
          '',
        ]
          .map(csvCell)
          .join(',')
      );
    }

    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    const todayStr = until.toISOString().slice(0, 10);
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="cartaapp-marketing-${days}d-${todayStr}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  return NextResponse.json({
    days,
    audience,
    channel,
    report,
  });
}
