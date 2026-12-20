'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Compass,
  Home,
  Map as MapIcon,
  Menu,
  Sparkles,
  Store,
  X,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { PwaInstallButton } from '@/components/PwaInstallButton';
import { cn } from '@/lib/utils';

type Props = {
  variant?: 'light' | 'dark';
};

const NAV_ITEMS = [
  {
    href: '/mapa',
    label: 'Mapa Gastronómico',
    badge: 'Ghibli',
    icon: MapIcon,
  },
  {
    href: '/que-hacemos',
    label: '¿Qué hacemos?',
    badge: null,
    icon: Sparkles,
  },
  {
    href: '/menu-principal',
    label: 'Explorar locales',
    badge: null,
    icon: Compass,
  },
  {
    href: '/',
    label: 'Inicio',
    badge: null,
    icon: Home,
  },
];

/**
 * Menú hamburguesa lateral minimalista disponible en Web y PWA
 * (Portada, Menú Principal, Mapa Gastronómico y ¿Qué hacemos?).
 */
export function PublicDrawer({ variant = 'light' }: Props) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Abrir menú lateral"
        title="Menú"
        className={cn(
          'grid h-10 w-10 shrink-0 place-items-center rounded-full transition-[opacity,background-color,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 active:opacity-75',
          variant === 'dark'
            ? 'bg-white/[0.08] text-white ring-1 ring-white/12 hover:bg-white/15'
            : 'bg-canvas text-ink ring-1 ring-black/[0.06] hover:bg-black/[0.07]'
        )}
      >
        <Menu className="h-4.5 w-4.5" />
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex">
          {/* Backdrop con fade */}
          <div
            onClick={() => setOpen(false)}
            className="fixed inset-0 bg-black/45 backdrop-blur-xs animate-fade-in"
          />

          {/* Panel lateral minimalista */}
          <aside
            aria-label="Navegación principal"
            className="relative z-10 flex h-full w-[285px] max-w-[84vw] flex-col justify-between border-r border-black/[0.06] bg-white px-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pt-[max(1.25rem,env(safe-area-inset-top,0px))] text-ink shadow-2xl animate-fade-in"
          >
            <div>
              <div className="flex items-center justify-between pb-5 border-b border-black/[0.06]">
                <Logo />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Cerrar menú"
                  className="icon-btn h-8 w-8"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <nav className="mt-5 space-y-1.5">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className={cn(
                        'flex items-center justify-between rounded-2xl px-3.5 py-3 text-sm font-medium transition-[opacity,background-color,transform] duration-300 active:scale-[0.98] active:opacity-75',
                        active
                          ? 'bg-ink text-white font-semibold shadow-sm'
                          : 'text-ink hover:bg-canvas'
                      )}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-4 w-4 shrink-0" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge && (
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            active
                              ? 'bg-white/20 text-white'
                              : 'bg-amber-500/15 text-amber-800'
                          )}
                        >
                          {item.badge}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-2.5 border-t border-black/[0.06] pt-4">
              <PwaInstallButton
                variant="button"
                label="Instalar App"
                className="w-full justify-center h-10 text-xs"
              />
              <Link
                href="/login"
                onClick={() => setOpen(false)}
                className="btn-primary h-10 w-full text-xs"
              >
                <Store className="h-3.5 w-3.5" />
                <span>Mi negocio</span>
              </Link>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
