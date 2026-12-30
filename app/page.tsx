import Link from 'next/link';
import {
  ArrowRight,
  Compass,
  Flame,
  HandPlatter,
  MapPin,
  Sparkles,
  Store,
} from 'lucide-react';
import { Logo } from '@/components/Logo';
import { PublicDrawer } from '@/components/navigation/PublicDrawer';
import { PwaInstallButton } from '@/components/PwaInstallButton';
import { WhatsAppIcon } from '@/components/WhatsAppIcon';

/**
 * Portada 100% estática (Edge CDN) orientada al comensal (B2C):
 * - Invita a descubrir el Paseo Gastronómico (/mapa), Explorar Promos y Bares (/menu-principal)
 *   y Novedades (/que-hacemos).
 * - Conserva una franja inferior limpia para dueños de locales gastronómicos (B2B Freemium).
 */
export default function HomePage() {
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
            <Link
              href="/mapa"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-canvas px-3.5 py-1.5 text-xs font-semibold text-ink transition hover:bg-black/[0.07]"
            >
              <MapPin className="h-3.5 w-3.5 text-emerald-600" />
              <span>Mapa</span>
            </Link>
            <PwaInstallButton
              variant="button"
              label="Instalar App"
              className="h-9 px-3.5 text-xs"
            />
          </div>
        </div>
      </header>

      {/* Hero B2C: Descubrimiento Gastronómico sin Intermediarios */}
      <main className="flex flex-1 flex-col items-center justify-center px-5 py-10 sm:py-14">
        <div className="mx-auto w-full max-w-2xl text-center">
          <div className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3.5 py-1 text-xs font-semibold text-emerald-800">
            <Flame className="h-3.5 w-3.5 text-rose-500 fill-current" />
            <span>Bares, cafeterías, food trucks y ferias en vivo</span>
          </div>

          <h1 className="text-4xl font-extrabold tracking-tight text-ink sm:text-6xl leading-[1.06]">
            Descubrí dónde comer hoy
          </h1>

          <p className="mx-auto mt-3.5 max-w-lg text-sm sm:text-base text-muted leading-relaxed">
            Recorré el mapa gastronómico, encontrá promociones reales cerca tuyo y mirá la carta digital para pedir en mesa o directo por WhatsApp.
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <Link href="/mapa" className="btn-primary h-12 px-6 text-sm shadow-md">
              <MapPin className="h-4 w-4 text-emerald-400" />
              <span>Abrir Paseo Gastronómico</span>
            </Link>
            <Link href="/menu-principal" className="btn-secondary h-12 px-6 text-sm font-semibold">
              <Compass className="h-4 w-4 text-rose-500" />
              <span>Explorar Locales y Promos</span>
            </Link>
            <Link href="/que-hacemos" className="btn-ghost h-11 px-4 text-xs font-semibold">
              <Sparkles className="h-3.5 w-3.5 text-amber-600" />
              <span>¿Qué hacemos?</span>
            </Link>
          </div>
        </div>

        {/* 3 Píldoras B2C Minimalistas */}
        <div className="mx-auto mt-11 grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
          <Link
            href="/mapa"
            className="group flex items-center gap-3 rounded-2xl border border-black/[0.05] bg-canvas/80 px-4 py-3.5 transition hover:bg-canvas active:scale-[0.99]"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-emerald-700 shadow-soft">
              <MapPin className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-bold text-ink group-hover:text-emerald-700">
                Mapa y Eventos
              </p>
              <p className="text-[11px] text-muted">Locales y food trucks por barrio</p>
            </div>
          </Link>

          <Link
            href="/menu-principal"
            className="group flex items-center gap-3 rounded-2xl border border-black/[0.05] bg-canvas/80 px-4 py-3.5 transition hover:bg-canvas active:scale-[0.99]"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-rose-600 shadow-soft">
              <HandPlatter className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-bold text-ink group-hover:text-rose-600">
                Cartas y Promos 15d
              </p>
              <p className="text-[11px] text-muted">Precios directos del local</p>
            </div>
          </Link>

          <Link
            href="/p/demo?view=catalogo"
            className="group flex items-center gap-3 rounded-2xl border border-black/[0.05] bg-canvas/80 px-4 py-3.5 transition hover:bg-canvas active:scale-[0.99]"
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-whatsapp-dark shadow-soft">
              <WhatsAppIcon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-bold text-ink group-hover:text-whatsapp-dark">
                Sin comisiones
              </p>
              <p className="text-[11px] text-muted">Pedí en mesa o por WhatsApp</p>
            </div>
          </Link>
        </div>

        {/* Banda B2B Discreta para Dueños de Locales */}
        <div className="mx-auto mt-10 flex w-full max-w-3xl flex-col items-center justify-between gap-3 rounded-3xl border border-black/[0.07] bg-neutral-950 px-5 py-4 text-white sm:flex-row sm:px-6">
          <div className="flex items-center gap-3 text-center sm:text-left">
            <span className="hidden sm:grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-emerald-400">
              <Store className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs sm:text-[13px] font-bold">
                ¿Tenés un bar, cafetería o food truck?
              </p>
              <p className="text-[11.5px] text-white/70">
                El Cliente, es Tuyo · Tu 1er negocio es 100% gratis y sin comisiones.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/p/demo?view=catalogo"
              className="btn h-9 rounded-full bg-white/10 px-3.5 text-xs font-semibold text-white hover:bg-white/15"
            >
              Ver demo
            </Link>
            <Link
              href="/login"
              className="btn h-9 rounded-full bg-white px-4 text-xs font-bold text-neutral-950 hover:bg-neutral-100"
            >
              <span>Crear mi carta</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </main>

      <footer className="shrink-0 border-t border-black/[0.04] py-4 text-center text-[11px] text-subtle">
        Carta App · Gastronomía directa sin intermediarios
      </footer>
    </div>
  );
}
