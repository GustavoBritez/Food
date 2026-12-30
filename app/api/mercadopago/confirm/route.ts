import { NextResponse } from 'next/server';
import { recordServerMarketingConversion } from '@/lib/marketing/serverTrack';
import {
  applyApprovedPaymentAtomically,
  getPaymentDetails,
  parseAndValidatePaymentReference,
  searchLatestApprovedPaymentForStore,
  validatePaymentFinancialIntegrity,
} from '@/lib/mercadopago';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const MAX_CONFIRM_PAYMENT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function POST(req: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rawPaymentId = body?.paymentId ? String(body.paymentId).trim() : '';

    if (rawPaymentId && !/^\d{4,24}$/.test(rawPaymentId)) {
      return NextResponse.json({ error: 'ID de comprobante inválido.' }, { status: 400 });
    }

    const admin = createAdminClient();
    const { data: store } = await admin
      .from('stores')
      .select('id, slug, subscription_status, plan_type, current_period_end, extra_branches_purchased')
      .eq('created_by', user.id)
      .is('parent_store_id', null)
      .maybeSingle();

    if (!store) {
      return NextResponse.json({ error: 'Negocio no encontrado.' }, { status: 404 });
    }

    const payment = rawPaymentId
      ? await getPaymentDetails(rawPaymentId)
      : await searchLatestApprovedPaymentForStore(store.id);

    if (!payment || payment.status !== 'approved') {
      return NextResponse.json({
        updated: false,
        status: payment?.status ? String(payment.status) : 'pending',
      });
    }

    const parsedRef = parseAndValidatePaymentReference(payment);
    if (!parsedRef || parsedRef.storeId !== store.id.toLowerCase()) {
      return NextResponse.json(
        { error: 'El comprobante de pago no pertenece a esta cuenta.' },
        { status: 403 }
      );
    }

    const approvedDateMs = new Date(
      String(payment.date_approved || payment.date_created || 0)
    ).getTime();

    // Si es un pago viejo (> 7 días), devolvemos 400 y alreadyProcessed: false para no simular éxito en pagos nuevos pendientes
    if (!Number.isFinite(approvedDateMs) || Date.now() - approvedDateMs > MAX_CONFIRM_PAYMENT_AGE_MS) {
      return NextResponse.json(
        {
          updated: false,
          alreadyProcessed: false,
          stalePayment: true,
          status: 'stale_payment',
          error:
            'No detectamos un pago nuevo aprobado recientemente. Si pagaste por transferencia, aguardá unos minutos.',
        },
        { status: 400 }
      );
    }

    const integrity = validatePaymentFinancialIntegrity(payment, parsedRef.plan);
    if (!integrity.valid) {
      return NextResponse.json({ error: integrity.reason }, { status: 400 });
    }

    const paymentIdStr = String(payment.id);
    const payerObj = (payment.payer as Record<string, unknown> | undefined) ?? {};
    const payerEmail = typeof payerObj.email === 'string' ? payerObj.email : user.email ?? null;

    const result = await applyApprovedPaymentAtomically(admin, {
      paymentId: paymentIdStr,
      storeId: store.id,
      plan: parsedRef.plan,
      amount: integrity.amount,
      currency: integrity.currency,
      payerEmail,
      externalReference: parsedRef.externalReference,
    });

    if (result.applied) {
      await recordServerMarketingConversion(admin, {
        eventName: 'subscription_paid',
        storeId: store.id,
        valueUsd: integrity.usdValue,
        distinctSeed: paymentIdStr,
      });
    }

    return NextResponse.json({
      updated: Boolean(result.applied),
      alreadyProcessed: Boolean(result.already_processed),
      type: parsedRef.plan,
      plan_type: result.plan_type ?? parsedRef.plan,
      subscription_status: result.subscription_status ?? 'active',
      current_period_end: result.current_period_end ?? store.current_period_end,
      extra_branches_purchased: result.extra_branches_purchased ?? store.extra_branches_purchased,
      payment_id: paymentIdStr,
    });
  } catch (err: unknown) {
    console.error('[MP Confirm] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error al confirmar el pago.' },
      { status: 500 }
    );
  }
}
