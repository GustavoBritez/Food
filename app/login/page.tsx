import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo } from '@/components/Logo';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = {
  title: 'Ingresar · Carta App',
  robots: { index: false },
};

type Props = { searchParams: Record<string, string | string[] | undefined> };

export default function LoginPage({ searchParams }: Props) {
  const rawNext = typeof searchParams.next === 'string' ? searchParams.next : '/admin';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/admin';
  const error = typeof searchParams.error === 'string' ? searchParams.error : undefined;

  return (
    <main className="flex min-h-dvh flex-col bg-canvas px-5">
      <header className="mx-auto flex h-14 w-full max-w-md items-center">
        <Link href="/">
          <Logo />
        </Link>
      </header>
      <div className="flex flex-1 items-center justify-center pb-20">
        <div className="card w-full max-w-md p-7 sm:p-8">
          <h1 className="text-2xl font-bold tracking-tight text-ink">Ingresar</h1>
          <p className="mt-1 text-sm text-muted">
            Acceso por correo · 1er negocio gratis.
          </p>
          <LoginForm next={next} error={error} />

          <div className="mt-5 border-t border-black/[0.06] pt-4 text-center">
            <Link
              href="/admin?demo=true"
              className="btn-ghost h-8 px-3 text-xs font-semibold text-emerald-700"
            >
              Probar Modo Demo
            </Link>
          </div>
        </div>
      </div>
    </main>
  );
}
