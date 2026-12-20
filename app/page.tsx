import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowRight, Compass, HandPlatter, Sparkles } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { PublicDrawer } from '@/components/navigation/PublicDrawer';
import { PwaInstallButton } from '@/components/PwaInstallButton';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';

type Props = { searchParams: Record<string, string | string[] | undefined> };

export default function HomePage({ searchParams }: Props) {
  const code = typeof searchParams.code === 'string' ? searchParams.code : null;
  if (code) redirect(`/auth/callback?code=${encodeURIComponent(code)}&next=/admin`);

  return (
    <div className="flex min-h-dvh flex-col justify-between bg-white">
      {/* Header Minimalista con Menú Hamburguesa Lateral */}
      <header className="shrink-0 border-b border-black/[0.05] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-15 max-w-5xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <PublicDrawer variant="light" />
            <Logo />
          </div>
          <div className="flex items-center gap-2">
            <PwaInstallButton
              variant="button"
              label="App"
              className="hidden sm:inline-flex h-9 px-3.5 text-xs"
            />
            <Link href="/login" className="btn-ghost text-xs font-semibold">
              Ingresar
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Ultra-Minimalista */}
      <main className="flex flex-1 flex-col items-center justify-center px-5 py-10">
        <div className="mx-auto w-full max-w-2xl text-center">
          <div className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-canvas px-3.5 py-1 text-xs font-medium text-muted">
            <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
            <span>1er negocio gratis · Sin comisiones</span>
          </div>

          <h1 className="text-4xl font-bold tracking-tight text-ink sm:text-6xl leading-[1.08]">
            El Cliente, es Tuyo
          </h1>

          <p className="mx-auto mt-3 max-w-md text-sm sm:text-base text-muted">
            Tu carta digital directa a la mesa y WhatsApp.
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link href="/login" className="btn-primary h-11 px-6 text-sm">
              Empezar gratis <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/p/demo?view=catalogo" className="btn-secondary h-11 px-5 text-sm">
              Ver un ejemplo
            </Link>
            <Link href="/menu-principal" className="btn-secondary h-11 px-5 text-sm">
              <Compass className="h-4 w-4" /> Explorar
            </Link>
          </div>
        </div>

        {/* 3 Píldoras Minimalistas */}
        <div className="mx-auto mt-12 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white text-ink shadow-soft">
              <HandPlatter className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-ink">En mesa</p>
              <p className="text-[11px] text-muted">QR instantáneo</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl bg-canvas px-4 py-3.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white text-whatsapp-dark shadow-soft">
              <WhatsAppIcon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold text-ink">WhatsApp</p>
              <p className="text-[11px] text-muted">Trato directo</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl bg-ink px-4 py-3.5 text-white">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/10 text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-semibold">Freemium</p>
              <p className="text-[11px] text-white/70">1 local 100% libre</p>
            </div>
          </div>
        </div>
      </main>

      <footer className="shrink-0 border-t border-black/[0.04] py-4 text-center text-[11px] text-subtle">
        Carta App · Sin intermediarios
      </footer>
    </div>
  );
}
