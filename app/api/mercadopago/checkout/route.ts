import { NextResponse } from 'next/server';
import { isPaidSubscriptionActive } from '@/lib/billing/entitlements';
import { recordServerMarketingConversion } from '@/lib/marketing/serverTrack';
import {
  createPreference,
  isValidPlanId,
  resolveSafeSiteUrl,
} from '@/lib/mercadopago';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    if (!body || !isValidPlanId(body.plan)) {
      return NextResponse.json(
        { error: 'Seleccioná un plan válido (Mensual, Anual o Negocio Adicional).' },
        { status: 400 }
      );
    }
    const plan = body.plan;

    const { data: store, error: storeError } = await supabase
      .from('stores')
      .select('id, name, slug, subscription_status, plan_type, current_period_end')
      .eq('created_by', user.id)
      .is('parent_store_id', null)
      .maybeSingle();

    if (storeError || !store) {
      return NextResponse.json(
        { error: 'Primero creá tu negocio gratuito antes de contratar un plan.' },
        { status: 404 }
      );
    }

    const hasPaidPlan = isPaidSubscriptionActive(store);
    const periodEndMs = store.current_period_end ? new Date(store.current_period_end).getTime() : 0;

    // Regla Freemium: cupo extra (USD 25 al MEP) requiere contar con Plan Mensual o Anual activo
    if (plan === 'extra_branch' && !hasPaidPlan) {
      return NextResponse.json(
        {
          error:
            'Para sumar cupos adicionales primero activá el Plan Mensual o Anual (que ya incluye hasta 3 negocios).',
        },
        { status: 400 }
      );
    }

    // Protección contra cobros duplicados accidentales
    if (plan === 'monthly' && hasPaidPlan) {
      if (store.plan_type === 'yearly') {
        return NextResponse.json(
          { error: 'Tu cuenta ya posee el Plan Anual activo.' },
          { status: 400 }
        );
      }
      if (periodEndMs > Date.now() + 7 * 86_400_000) {
        return NextResponse.json(
          { error: 'Tu Plan Mensual ya se encuentra activo y vigente.' },
          { status: 400 }
        );
      }
    }

    if (
      plan === 'yearly' &&
      hasPaidPlan &&
      store.plan_type === 'yearly' &&
      periodEndMs > Date.now() + 15 * 86_400_000
    ) {
      return NextResponse.json(
        { error: 'Tu Plan Anual ya se encuentra activo y vigente.' },
        { status: 400 }
      );
    }

    const siteUrl = resolveSafeSiteUrl(req);

    const preference = await createPreference({
      storeId: store.id,
      storeSlug: store.slug,
      storeName: store.name,
      userEmail: user.email,
      plan,
      siteUrl,
    });

    try {
      const admin = createAdminClient();
      await Promise.all([
        admin.from('stores').update({ mp_preference_id: preference.id }).eq('id', store.id),
        recordServerMarketingConversion(admin, {
          eventName: 'checkout_started',
          storeId: store.id,
          distinctSeed: user.id,
        }),
      ]);
    } catch (saveErr) {
      console.warn('[MP Checkout] No se pudo guardar mp_preference_id:', saveErr);
    }

    return NextResponse.json({
      url: preference.init_point,
      id: preference.id,
      plan,
    });
  } catch (err: unknown) {
    console.error('[MP Checkout] Error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo conectar con Mercado Pago.',
      },
      { status: 500 }
    );
  }
}
