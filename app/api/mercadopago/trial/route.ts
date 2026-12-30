import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { isPaidSubscriptionActive } from '@/lib/billing/entitlements';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Bajo el modelo Freemium, el 1er negocio de cada cuenta es gratuito sin vencimiento.
 * Este endpoint garantiza compatibilidad para activar el Plan Free permanente si una tienda
 * legada quedó en estado 'inactive'.
 */
export async function POST() {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const { data: store, error: storeError } = await supabase
      .from('stores')
      .select('id, slug, subscription_status, plan_type, current_period_end')
      .eq('created_by', user.id)
      .is('parent_store_id', null)
      .maybeSingle();

    if (storeError || !store) {
      return NextResponse.json({ error: 'Negocio no encontrado.' }, { status: 404 });
    }

    if (isPaidSubscriptionActive(store)) {
      return NextResponse.json({
        success: true,
        subscription_status: 'active',
        plan_type: store.plan_type,
      });
    }

    const admin = createAdminClient();
    const { error: updateErr } = await admin
      .from('stores')
      .update({
        subscription_status: 'active',
        plan_type: 'free',
        current_period_end: null,
      })
      .eq('id', store.id);

    if (updateErr) {
      throw updateErr;
    }

    try {
      revalidatePath(`/p/${store.slug}`);
    } catch {
      /* noop */
    }

    return NextResponse.json({
      success: true,
      subscription_status: 'active',
      plan_type: 'free',
    });
  } catch (err: unknown) {
    console.error('[Freemium Activate] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error inesperado.' },
      { status: 500 }
    );
  }
}
