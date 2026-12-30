import type { Metadata, Viewport } from 'next';
import { Inter, Playfair_Display, Caveat } from 'next/font/google';
import { MarketingAttributionTracker } from '@/components/analytics/MarketingAttributionTracker';
import { PwaRegister } from '@/components/PwaRegister';
import './globals.css';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-serif', display: 'swap' });
const caveat = Caveat({ subsets: ['latin'], variable: '--font-script', display: 'swap' });

function resolveSafeMetadataBase(): URL {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (raw && !raw.includes('food-sand-alpha.vercel.app')) {
    const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    try {
      return new URL(withProtocol);
    } catch {
      /* fallback seguro */
    }
  }
  return new URL('https://www.cartaapp.com.ar');
}

export const metadata: Metadata = {
  metadataBase: resolveSafeMetadataBase(),
  title: {
    default: 'Carta App · Paseo Gastronómico, Promos y Cartas Digitales',
    template: '%s · Carta App',
  },
  description:
    'Descubrí bares, restaurantes, cafeterías y food trucks cerca tuyo. Recorré el Paseo Gastronómico, mirá promos vigentes y pedí directo en mesa o por WhatsApp.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Carta App',
  },
  icons: {
    icon: [
      { url: '/icons/favicon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" className={`${inter.variable} ${playfair.variable} ${caveat.variable} h-full`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window.__pwaPrompt = null;
              window.addEventListener('beforeinstallprompt', function(e) {
                e.preventDefault();
                window.__pwaPrompt = e;
                window.dispatchEvent(new Event('pwa-prompt-ready'));
              });
            `,
          }}
        />
      </head>
      <body className="h-full min-h-dvh bg-white antialiased">
        <PwaRegister />
        <MarketingAttributionTracker />
        {children}
      </body>
    </html>
  );
}
