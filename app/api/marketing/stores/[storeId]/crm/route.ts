import { NextResponse } from 'next/server';
import { requireMarketingOrAdmin } from '@/lib/auth/marketing';
import {
  CRM_STATUS_META,
  type CrmPriority,
  type CrmStatus,
} from '@/lib/marketing/whatsappTemplates';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_STATUSES = new Set<CrmStatus>(Object.keys(CRM_STATUS_META) as CrmStatus[]);
const VALID_PRIORITIES = new Set<CrmPriority>(['baja', 'normal', 'alta']);

export async function PATCH(
  req: Request,
  context: { params: { storeId: string } }
) {
  const auth = await requireMarketingOrAdmin();
  if (!auth.authorized) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const storeId = context.params?.storeId ?? '';
  if (!UUID_REGEX.test(storeId)) {
    return NextResponse.json({ error: 'ID de local inválido.' }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 });
  }

  const crmStatus = body.crm_status as CrmStatus;
  if (!VALID_STATUSES.has(crmStatus)) {
    return NextResponse.json({ error: 'Estado CRM inválido.' }, { status: 400 });
  }

  const priority: CrmPriority = VALID_PRIORITIES.has(body.priority)
    ? body.priority
    : 'normal';

  const nextFollowupAt =
    typeof body.next_followup_at === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(body.next_followup_at.trim())
      ? body.next_followup_at.trim()
      : null;

  const rawNotes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (rawNotes.length > 1000) {
    return NextResponse.json(
      { error: 'Las notas comerciales no pueden superar los 1000 caracteres.' },
      { status: 400 }
    );
  }

  const markContactedNow = Boolean(body.mark_contacted_now);
  const nowIso = new Date().toISOString();

  const admin = createAdminClient();
  const payload: Record<string, unknown> = {
    store_id: storeId,
    crm_status: crmStatus,
    priority,
    next_followup_at: nextFollowupAt,
    notes: rawNotes || null,
    updated_at: nowIso,
  };

  if (markContactedNow) {
    payload.last_contacted_at = nowIso;
    payload.last_contacted_by = auth.user.id;
  }

  const { data, error } = await admin
    .from('marketing_store_crm')
    .upsert(payload, { onConflict: 'store_id' })
    .select(
      'store_id, crm_status, priority, last_contacted_at, next_followup_at, notes, updated_at'
    )
    .single();

  if (error) {
    return NextResponse.json(
      { error: 'No se pudo guardar el seguimiento comercial.' },
      { status: 500 }
    );
  }

  return NextResponse.json({ crm: data });
}
