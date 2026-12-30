import { NextResponse } from 'next/server';
import { recordServerMarketingConversion } from '@/lib/marketing/serverTrack';
import {
  applyApprovedPaymentAtomically,
  getPaymentDetails,
  parseAndValidatePaymentReference,
  revokePaymentAtomically,
  validatePaymentFinancialIntegrity,
  verifyMercadoPagoWebhookSignature,
} from '@/lib/mercadopago';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const url = new URL(req.url);

    const urlDataId = url.searchParams.get('data.id') || url.searchParams.get('id') || '';
    let topic = url.searchParams.get('type') || url.searchParams.get('topic') || '';

    let body: Record<string, unknown> | null = null;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      body = null;
    }

    const bodyData = (body?.data as Record<string, unknown> | undefined) ?? {};
    const resourceId = String(urlDataId || bodyData.id || '').trim();
    if (!topic && typeof body?.type === 'string') topic = body.type;
    if (!topic && typeof body?.topic === 'string') topic = body.topic;
    const action = typeof body?.action === 'string' ? body.action : '';

    if (!resourceId) {
      return NextResponse.json({ received: true, message: 'Ping OK' }, { status: 200 });
    }

    const isPaymentEvent =
      topic === 'payment' || action.startsWith('payment.') || (!topic && !action);
    if (!isPaymentEvent) {
      return NextResponse.json({ received: true, ignored: topic || action }, { status: 200 });
    }

    // 1. Verificación criptográfica HMAC-SHA256 + ventana anti-replay
    if (!verifyMercadoPagoWebhookSignature(req, urlDataId || resourceId)) {
      console.warn(`[MP Webhook] Firma inválida para resourceId=${resourceId}`);
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 });
    }

    // 2. Consultar fuente de verdad en servidores de Mercado Pago
    const payment = await getPaymentDetails(resourceId);
    if (!payment) {
      return NextResponse.json({ received: true, ignored: 'payment_not_found' }, { status: 200 });
    }

    const parsedRef = parseAndValidatePaymentReference(payment);
    if (!parsedRef) {
      return NextResponse.json({ received: true, ignored: 'invalid_reference' }, { status: 200 });
    }

    const paymentStatus = String(payment.status || '');
    const paymentIdStr = String(payment.id);
    const admin = createAdminClient();

    // 3. Pago aprobado -> acreditación atómica + atribución server-side verificada
    if (paymentStatus === 'approved') {
      const integrity = validatePaymentFinancialIntegrity(payment, parsedRef.plan);
      if (!integrity.valid) {
        console.warn(`[MP Webhook] Rechazado por integridad financiera: ${integrity.reason}`);
        return NextResponse.json({ received: true, ignored: integrity.reason }, { status: 200 });
      }

      const payerObj = (payment.payer as Record<string, unknown> | undefined) ?? {};
      const payerEmail = typeof payerObj.email === 'string' ? payerObj.email : null;

      const result = await applyApprovedPaymentAtomically(admin, {
        paymentId: paymentIdStr,
        storeId: parsedRef.storeId,
        plan: parsedRef.plan,
        amount: integrity.amount,
        currency: integrity.currency,
        payerEmail,
        externalReference: parsedRef.externalReference,
      });

      if (result.applied) {
        await recordServerMarketingConversion(admin, {
          eventName: 'subscription_paid',
          storeId: parsedRef.storeId,
          valueUsd: integrity.usdValue,
          distinctSeed: paymentIdStr,
        });
      }

      return NextResponse.json(
        {
          received: true,
          applied: result.applied,
          duplicate: Boolean(result.already_processed),
          plan: parsedRef.plan,
        },
        { status: 200 }
      );
    }

    // 4. Reembolso o contracargo -> revocación atómica
    if (paymentStatus === 'refunded' || paymentStatus === 'charged_back') {
      const result = await revokePaymentAtomically(admin, {
        paymentId: paymentIdStr,
        storeId: parsedRef.storeId,
        plan: parsedRef.plan,
        reason: paymentStatus,
      });

      return NextResponse.json({ received: true, ...result }, { status: 200 });
    }

    return NextResponse.json({ received: true, status: paymentStatus }, { status: 200 });
  } catch (err: unknown) {
    console.error('[MP Webhook] Error transitorio reintentable:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ status: 'ok' }, { status: 200 });
}
