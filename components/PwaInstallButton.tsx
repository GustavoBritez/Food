'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Compass,
  Download,
  MoreVertical,
  PlusSquare,
  Share2,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { trackEvent } from '@/lib/marketing/track';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

type Props = {
  className?: string;
  variant?: 'button' | 'badge' | 'glass';
  label?: string;
  storeId?: string | null;
};

export function PwaInstallButton({
  className = '',
  variant = 'button',
  label = 'Instalar App',
  storeId = null,
}: Props) {
  const pathname = usePathname();
  const isStoreMenuContext = Boolean(pathname?.startsWith('/p/'));

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  const [platform, setPlatform] = useState({
    isIOS: false,
    isAndroid: false,
    isInApp: false,
  });

  useEffect(() => {
    setMounted(true);

    if (typeof window === 'undefined') return;

    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
      Boolean(document.referrer && document.referrer.includes('android-app://'));

    if (standalone) {
      setIsInstalled(true);
      return;
    }

    const ua = navigator.userAgent || '';
    const isIOSDevice =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isAndroidDevice = /Android/i.test(ua);
    const isInAppBrowser =
      /FBAN|FBAV|Instagram|WhatsApp|Line|Twitter|Snapchat|MicroMessenger|TikTok/i.test(ua);

    setPlatform({
      isIOS: isIOSDevice,
      isAndroid: isAndroidDevice,
      isInApp: isInAppBrowser,
    });

    const earlyPrompt = (window as unknown as { __pwaPrompt?: BeforeInstallPromptEvent }).__pwaPrompt;
    if (earlyPrompt) {
      setDeferredPrompt(earlyPrompt);
    }

    const handlePromptReady = () => {
      const p = (window as unknown as { __pwaPrompt?: BeforeInstallPromptEvent }).__pwaPrompt;
      if (p) setDeferredPrompt(p);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvt = e as BeforeInstallPromptEvent;
      (window as unknown as { __pwaPrompt?: BeforeInstallPromptEvent }).__pwaPrompt = promptEvt;
      setDeferredPrompt(promptEvt);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setModalOpen(false);
      (window as unknown as { __pwaPrompt?: BeforeInstallPromptEvent | null }).__pwaPrompt = null;
      trackEvent({
        eventName: 'pwa_install',
        audience: 'b2c',
        storeId,
        oncePerSessionKey: 'pwa_install',
      });
    };

    window.addEventListener('pwa-prompt-ready', handlePromptReady);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('pwa-prompt-ready', handlePromptReady);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [storeId]);

  // Cerrar con Escape y bloquear scroll del body mientras el modal está abierto
  useEffect(() => {
    if (!modalOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [modalOpen]);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async (e: React.MouseEvent) => {
    e.stopPropagation();

    let promptEvent =
      deferredPrompt ||
      (typeof window !== 'undefined'
        ? (window as unknown as { __pwaPrompt?: BeforeInstallPromptEvent }).__pwaPrompt
        : null);

    if (!promptEvent && typeof window !== 'undefined') {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 300);
        window.addEventListener(
          'pwa-prompt-ready',
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true }
        );
      });
      promptEvent =
        deferredPrompt ||
        (window as unknown as { __pwaPrompt?: BeforeInstallPromptEvent }).__pwaPrompt ||
        null;
    }

    if (promptEvent) {
      try {
        await promptEvent.prompt();
        const { outcome } = await promptEvent.userChoice;
        if (outcome === 'accepted') {
          setDeferredPrompt(null);
          if (typeof window !== 'undefined') {
            (window as unknown as { __pwaPrompt?: BeforeInstallPromptEvent | null }).__pwaPrompt = null;
          }
          setIsInstalled(true);
          trackEvent({
            eventName: 'pwa_install',
            audience: 'b2c',
            storeId,
            oncePerSessionKey: 'pwa_install',
          });
        }
        return;
      } catch (err) {
        console.warn('Error al ejecutar prompt nativo PWA:', err);
      }
    }

    setModalOpen(true);
  };

  const baseStyles =
    variant === 'glass'
      ? 'inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/40 px-3 py-1.5 text-[12px] font-medium text-white backdrop-blur-md transition hover:bg-black/60 active:scale-95 shadow-sm'
      : variant === 'badge'
      ? 'inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 px-3 py-1 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 transition active:scale-95'
      : 'inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-neutral-950 shadow-sm transition-all hover:bg-emerald-400 active:scale-95';

  const modalTitle = isStoreMenuContext
    ? 'Instalar Menú en tu Celular'
    : 'Instalar Carta App en tu Celular';
  const modalDesc = isStoreMenuContext
    ? 'Accedé a esta carta al instante como una App, sin descargas pesadas'
    : 'Explorá el mapa, promos y cartas al instante desde tu pantalla principal';

  const modalContent = modalOpen && mounted ? (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[99999] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-md animate-fade-in"
      onClick={() => setModalOpen(false)}
    >
      <div
        className="relative w-full max-w-md rounded-t-3xl sm:rounded-3xl border border-white/10 bg-neutral-900 p-6 text-white shadow-2xl animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setModalOpen(false)}
          className="absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white"
          aria-label="Cerrar ventana"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/30">
            <Smartphone className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1 pr-6">
            <h3 className="text-[17px] font-bold tracking-tight text-white">{modalTitle}</h3>
            <p className="text-[12.5px] text-neutral-400">{modalDesc}</p>
          </div>
        </div>

        {platform.isInApp && (
          <div className="mt-4 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-[13px] text-amber-200">
            <p className="font-semibold flex items-center gap-1.5 text-amber-300">
              <Compass className="h-4 w-4 shrink-0" /> Abrir en tu navegador principal
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-amber-200/90">
              Estás dentro de WhatsApp o Instagram. Tocá los tres puntos{' '}
              <strong className="text-white">(⋮)</strong> o el ícono de brújula y elegí{' '}
              <strong className="text-white">&ldquo;Abrir en Chrome&rdquo;</strong> o{' '}
              <strong className="text-white">&ldquo;Abrir en Safari&rdquo;</strong> para poder instalar la App.
            </p>
          </div>
        )}

        <div className="mt-5 space-y-3">
          {platform.isIOS ? (
            <div className="space-y-3 rounded-2xl bg-white/[0.04] p-4 border border-white/5">
              <p className="text-[12px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" /> Pasos para iPhone / Safari:
              </p>
              <ol className="space-y-3 text-[13px] text-neutral-200">
                <li className="flex items-start gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500 text-neutral-950 font-bold text-xs">
                    1
                  </span>
                  <div>
                    Tocá el botón <strong>Compartir</strong> en la barra inferior de Safari:
                    <div className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2 py-0.5 text-xs text-white">
                      <Share2 className="h-3.5 w-3.5 text-blue-400" /> Ícono de compartir
                    </div>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500 text-neutral-950 font-bold text-xs">
                    2
                  </span>
                  <div>
                    Deslizá las opciones y tocá:
                    <div className="mt-1 inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2 py-0.5 text-xs font-semibold text-white">
                      <PlusSquare className="h-3.5 w-3.5 text-emerald-400" /> &ldquo;Agregar a pantalla de inicio&rdquo;
                    </div>
                  </div>
                </li>
                <li className="flex items-start gap-3">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500 text-neutral-950 font-bold text-xs">
                    3
                  </span>
                  <p>
                    Tocá <strong>&ldquo;Agregar&rdquo;</strong> arriba a la derecha y listo.
                  </p>
                </li>
              </ol>
            </div>
          ) : (
            <div className="space-y-2.5 rounded-2xl bg-white/[0.04] p-4 border border-white/5 text-[13px] text-neutral-200">
              <p className="text-[12px] font-bold uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" /> Pasos en Android / Chrome:
              </p>
              <ol className="space-y-2 text-[12.5px] leading-relaxed text-neutral-300">
                <li className="flex items-start gap-2.5">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-neutral-950 font-bold text-[11px]">
                    1
                  </span>
                  <span>
                    Tocá el menú de opciones{' '}
                    <span className="inline-flex items-center rounded bg-white/10 px-1.5 py-0.5 text-white font-semibold">
                      <MoreVertical className="h-3 w-3" /> (⋮)
                    </span>{' '}
                    arriba a la derecha en tu navegador.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500 text-neutral-950 font-bold text-[11px]">
                    2
                  </span>
                  <span>
                    Elegí <strong className="text-white">&ldquo;Instalar aplicación&rdquo;</strong> o{' '}
                    <strong className="text-white">&ldquo;Agregar a pantalla principal&rdquo;</strong>.
                  </span>
                </li>
              </ol>
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={() => setModalOpen(false)}
            className="flex h-11 w-full items-center justify-center rounded-2xl bg-white/10 text-[13.5px] font-semibold text-white transition hover:bg-white/20 active:scale-[0.98]"
          >
            ¡Entendido!
          </button>
        </div>
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        className={`${baseStyles} ${className}`}
        title="Instalar App en tu pantalla de inicio"
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>{label}</span>
      </button>

      {modalContent && typeof document !== 'undefined'
        ? createPortal(modalContent, document.body)
        : null}
    </>
  );
}
