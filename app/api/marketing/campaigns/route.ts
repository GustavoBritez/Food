import { NextResponse } from 'next/server';
import { requireMarketingOrAdmin } from '@/lib/auth/marketing';
import { createAdminClient } from '@/lib/supabase/admin';
import type {
  CampaignAudience,
  CampaignStatus,
  MarketingChannel,
} from '@/lib/marketing/predictability';

export const dynamic = 'force-dynamic';

const VALID_CHANNELS = new Set<MarketingChannel>([
  'instagram',
  'tiktok',
  'meta_ads',
  'google_ads',
  'folleto_qr',
  'influencer',
  'whatsapp',
  'email',
  'organico',
  'otro',
]);

const VALID_AUDIENCES = new Set<CampaignAudience>(['b2c', 'b2b', 'ambos']);
const VALID_STATUSES = new Set<CampaignStatus>(['draft', 'active', 'paused', 'completed']);
const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeSlug(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function GET() {
  const auth = await requireMarketingOrAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('marketing_campaigns')
    .select(
      'id, name, slug, channel, target_audience, destination_path, neighborhood, budget_ars, budget_usd, starts_at, ends_at, status, notes, created_at, updated_at'
    )
    .order('created_at', { ascending: false });

  if (error) {
    return NextResponse.json(
      { error: 'No se pudieron obtener las campañas.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ campaigns: data ?? [] });
}

export async function POST(req: Request) {
  const auth = await requireMarketingOrAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Datos inválidos.' }, { status: 400 });
  }

  const name = String(body.name ?? '').trim();
  if (name.length < 2 || name.length > 120) {
    return NextResponse.json(
      { error: 'El nombre de la campaña debe tener entre 2 y 120 caracteres.' },
      { status: 400 }
    );
  }

  const slug = normalizeSlug(body.slug || name);
  if (!SLUG_REGEX.test(slug)) {
    return NextResponse.json(
      {
        error:
          'El código UTM (slug) debe tener entre 3 y 50 caracteres (solo minúsculas, números y guiones).',
      },
      { status: 400 }
    );
  }

  const channel = body.channel as MarketingChannel;
  if (!VALID_CHANNELS.has(channel)) {
    return NextResponse.json({ error: 'Canal inválido.' }, { status: 400 });
  }

  const targetAudience: CampaignAudience = VALID_AUDIENCES.has(body.target_audience)
    ? body.target_audience
    : 'ambos';

  const rawPath = String(body.destination_path ?? '/').trim() || '/';
  if (!rawPath.startsWith('/') || rawPath.startsWith('//') || rawPath.length > 180) {
    return NextResponse.json(
      { error: 'La ruta de destino debe comenzar con / (ej: /, /mapa, /menu-principal).' },
      { status: 400 }
    );
  }

  const budgetArs = Math.max(0, Number(body.budget_ars) || 0);
  const budgetUsd = Math.max(0, Number(body.budget_usd) || 0);
  const status: CampaignStatus = VALID_STATUSES.has(body.status) ? body.status : 'active';
  const neighborhood =
    typeof body.neighborhood === 'string' && body.neighborhood.trim()
      ? body.neighborhood.trim().slice(0, 80)
      : null;
  const notes =
    typeof body.notes === 'string' && body.notes.trim()
      ? body.notes.trim().slice(0, 1000)
      : null;
  const startsAt =
    typeof body.starts_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.starts_at)
      ? body.starts_at
      : null;
  const endsAt =
    typeof body.ends_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.ends_at)
      ? body.ends_at
      : null;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('marketing_campaigns')
    .insert({
      name,
      slug,
      channel,
      target_audience: targetAudience,
      destination_path: rawPath,
      neighborhood,
      budget_ars: budgetArs,
      budget_usd: budgetUsd,
      starts_at: startsAt,
      ends_at: endsAt,
      status,
      notes,
      created_by: auth.user.id,
    })
    .select(
      'id, name, slug, channel, target_audience, destination_path, neighborhood, budget_ars, budget_usd, starts_at, ends_at, status, notes, created_at'
    )
    .single();

  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: `Ya existe una campaña con el código "${slug}". Elegí otro.` },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: 'No se pudo crear la campaña.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ campaign: data }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireMarketingOrAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || !UUID_REGEX.test(String(body.id ?? ''))) {
    return NextResponse.json({ error: 'ID de campaña inválido.' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof body.name === 'string') {
    const cleanName = body.name.trim();
    if (cleanName.length < 2 || cleanName.length > 120) {
      return NextResponse.json({ error: 'Nombre inválido.' }, { status: 400 });
    }
    patch.name = cleanName;
  }

  if (typeof body.channel === 'string' && VALID_CHANNELS.has(body.channel as MarketingChannel)) {
    patch.channel = body.channel;
  }
  if (
    typeof body.target_audience === 'string' &&
    VALID_AUDIENCES.has(body.target_audience as CampaignAudience)
  ) {
    patch.target_audience = body.target_audience;
  }
  if (typeof body.status === 'string' && VALID_STATUSES.has(body.status as CampaignStatus)) {
    patch.status = body.status;
  }
  if (typeof body.destination_path === 'string') {
    const p = body.destination_path.trim() || '/';
    if (!p.startsWith('/') || p.startsWith('//') || p.length > 180) {
      return NextResponse.json({ error: 'Ruta de destino inválida.' }, { status: 400 });
    }
    patch.destination_path = p;
  }
  if (body.budget_ars !== undefined) {
    patch.budget_ars = Math.max(0, Number(body.budget_ars) || 0);
  }
  if (body.budget_usd !== undefined) {
    patch.budget_usd = Math.max(0, Number(body.budget_usd) || 0);
  }
  if (body.neighborhood !== undefined) {
    patch.neighborhood =
      typeof body.neighborhood === 'string' && body.neighborhood.trim()
        ? body.neighborhood.trim().slice(0, 80)
        : null;
  }
  if (body.notes !== undefined) {
    patch.notes =
      typeof body.notes === 'string' && body.notes.trim()
        ? body.notes.trim().slice(0, 1000)
        : null;
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('marketing_campaigns')
    .update(patch)
    .eq('id', body.id)
    .select(
      'id, name, slug, channel, target_audience, destination_path, neighborhood, budget_ars, budget_usd, starts_at, ends_at, status, notes, created_at'
    )
    .single();

  if (error) {
    return NextResponse.json(
      { error: 'No se pudo actualizar la campaña.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ campaign: data });
}

export async function DELETE(req: Request) {
  const auth = await requireMarketingOrAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id') ?? '';
  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'ID inválido.' }, { status: 400 });
  }

  const admin = createAdminClient();
  const { error } = await admin.from('marketing_campaigns').delete().eq('id', id);
  if (error) {
    return NextResponse.json(
      { error: 'No se pudo eliminar la campaña.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ ok: true });
}
