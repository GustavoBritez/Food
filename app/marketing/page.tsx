import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { MarketingDashboard } from '@/components/marketing/MarketingDashboard';
import { requireMarketingOrAdmin } from '@/lib/auth/marketing';
import { getServerPricingSnapshot } from '@/lib/billing/mep';
import { getSiteUrl } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Marketing, Predictibilidad & CRM · Carta App',
  robots: { index: false, follow: false },
};

export default async function MarketingPage() {
  const auth = await requireMarketingOrAdmin();

  if (!auth.authorized && auth.status === 401) {
    redirect('/login?next=/marketing');
  }

  if (!auth.authorized) {
    return (
      <main className="grid min-h-screen place-items-center bg-canvas px-4">
        <div className="card max-w-md p-6 text-center space-y-4">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-rose-500/12 text-rose-700">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-ink">Acceso restringido</h1>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Este panel es de uso exclusivo para el equipo de Marketing y Dirección de Carta App.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2">
            <Link href="/admin" className="btn-primary h-9 px-4 text-xs">
              Ir a Mi Negocio
            </Link>
            <Link href="/" className="btn-secondary h-9 px-4 text-xs">
              Volver al inicio
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const pricing = await getServerPricingSnapshot();

  return (
    <MarketingDashboard
      userEmail={auth.user.email || 'Marketing'}
      isSuperAdmin={auth.isSuperAdmin}
      pricing={pricing}
      siteUrl={getSiteUrl()}
    />
  );
}
