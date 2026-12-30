import { NextResponse } from 'next/server';
import { requireMarketingOrAdmin } from '@/lib/auth/marketing';
import {
  CRM_STATUS_META,
  type MarketingStoreRow,
  type MarketingStoresKpis,
} from '@/lib/marketing/whatsappTemplates';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const VALID_PLAN_FILTERS = new Set([
  'all',
  'free',
  'monthly',
  'yearly',
  'paid',
  'expiring_3d',
  'expiring_7d',
  'expiring_15d',
  'recently_expired',
]);
const VALID_MAP_FILTERS = new Set(['all', 'on_map', 'not_on_map']);
const VALID_SIZE_FILTERS = new Set([
  'all',
  'small_free',
  'empty_menu',
  'multi_branch',
  'food_truck',
]);
const VALID_CRM_FILTERS = new Set(['all', ...Object.keys(CRM_STATUS_META)]);
const VALID_SORT_BY = new Set([
  'created_desc',
  'created_asc',
  'expiring_asc',
  'visits_desc',
  'name_asc',
]);

function parseIsoDateOrNull(raw: string | null): string | null {
  if (!raw) return null;
  const clean = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(clean) ? clean : null;
}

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
  const search = (searchParams.get('search') || '').trim().slice(0, 120) || null;
  const from = parseIsoDateOrNull(searchParams.get('from'));
  const to = parseIsoDateOrNull(searchParams.get('to'));

  const rawPlan = searchParams.get('plan') || 'all';
  const plan = VALID_PLAN_FILTERS.has(rawPlan) ? rawPlan : 'all';

  const rawMap = searchParams.get('map') || 'all';
  const mapFilter = VALID_MAP_FILTERS.has(rawMap) ? rawMap : 'all';

  const rawSize = searchParams.get('size') || 'all';
  const sizeFilter = VALID_SIZE_FILTERS.has(rawSize) ? rawSize : 'all';

  const rawNeighborhood = (searchParams.get('neighborhood') || '').trim();
  const neighborhood =
    rawNeighborhood && rawNeighborhood !== 'all' ? rawNeighborhood.slice(0, 80) : null;

  const rawCrm = searchParams.get('crmStatus') || 'all';
  const crmStatus = VALID_CRM_FILTERS.has(rawCrm) ? rawCrm : 'all';

  const rawSort = searchParams.get('sort') || 'created_desc';
  const sort = VALID_SORT_BY.has(rawSort) ? rawSort : 'created_desc';

  const format = searchParams.get('format') || 'json';
  const page = Math.max(1, Number(searchParams.get('page') || '1') || 1);
  const pageSize =
    format === 'csv'
      ? 500
      : Math.min(100, Math.max(10, Number(searchParams.get('pageSize') || '30') || 30));
  const offset = format === 'csv' ? 0 : (page - 1) * pageSize;

  const admin = createAdminClient();
  const [kpisRes, dirRes] = await Promise.all([
    admin.rpc('get_marketing_stores_kpis'),
    admin.rpc('get_marketing_stores_directory', {
      p_search: search,
      p_registered_from: from,
      p_registered_to: to,
      p_plan_filter: plan,
      p_map_filter: mapFilter,
      p_size_filter: sizeFilter,
      p_neighborhood: neighborhood,
      p_crm_status: crmStatus,
      p_sort_by: sort,
      p_limit: pageSize,
      p_offset: offset,
    }),
  ]);

  if (kpisRes.error || dirRes.error || !dirRes.data) {
    return NextResponse.json(
      { error: 'No se pudo consultar el directorio operativo de locales.' },
      { status: 500 }
    );
  }

  const kpis = kpisRes.data as MarketingStoresKpis;
  const directory = dirRes.data as {
    total_count: number;
    items: MarketingStoreRow[];
  };

  if (format === 'csv') {
    const headers = [
      'Nombre',
      'Slug',
      'Tipo',
      'Barrio_Ubicacion',
      'Rubro',
      'WhatsApp',
      'Fecha_Alta',
      'Plan_Vigente',
      'Vencimiento_Actual',
      'Dias_Para_Vencer',
      'En_Mapa_CABA',
      'Platos_Activos',
      'Sucursales',
      'Visitas_30d',
      'Campana_Origen',
      'Estado_CRM',
      'Prioridad',
      'Ultimo_Contacto',
      'Proximo_Seguimiento',
      'Notas_Comerciales',
    ];

    const lines = [headers.map(csvCell).join(',')];
    for (const item of directory.items ?? []) {
      lines.push(
        [
          item.name,
          `/p/${item.slug}`,
          item.business_type === 'food_truck'
            ? 'Food Truck'
            : item.is_branch
            ? 'Sucursal'
            : 'Local Principal',
          item.location || 'Sin barrio',
          item.category_tag || '',
          item.whatsapp,
          item.created_at ? item.created_at.slice(0, 10) : '',
          item.effective_plan.toUpperCase(),
          item.current_period_end ? item.current_period_end.slice(0, 10) : '',
          item.days_until_expiration ?? '',
          item.is_on_map ? 'SI' : 'NO',
          item.products_count,
          item.branches_count,
          item.visits_30d,
          item.acquisition_campaign || item.acquisition_source || 'organico',
          CRM_STATUS_META[item.crm_status]?.label || item.crm_status,
          item.priority,
          item.last_contacted_at ? item.last_contacted_at.slice(0, 16).replace('T', ' ') : '',
          item.next_followup_at || '',
          item.notes || '',
        ]
          .map(csvCell)
          .join(',')
      );
    }

    const csvContent = `\uFEFF${lines.join('\r\n')}`;
    const todayStr = new Date().toISOString().slice(0, 10);
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="cartaapp-crm-locales-${todayStr}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  return NextResponse.json({
    kpis,
    totalCount: directory.total_count ?? 0,
    page,
    pageSize,
    items: directory.items ?? [],
  });
}
