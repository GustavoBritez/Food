import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

type CookieToSet = {
  name: string;
  value: string;
  options: CookieOptions;
};

const CANONICAL_PROD_ORIGIN = 'https://www.cartaapp.com.ar';
const LEGACY_VERCEL_HOSTS = new Set(['food-sand-alpha.vercel.app']);

function isPublicStatelessApi(pathname: string, method: string, searchParams: URLSearchParams): boolean {
  if (
    pathname === '/api/mercadopago/webhook' ||
    pathname === '/api/analytics/visit' ||
    pathname === '/api/analytics/event' ||
    pathname.startsWith('/api/pwa-icon/')
  ) {
    return true;
  }

  if (method === 'GET') {
    if (pathname === '/api/feed-posts' && searchParams.get('scope') !== 'admin') return true;
    if (pathname === '/api/map-events' && searchParams.get('scope') !== 'admin') return true;
    if (pathname === '/api/map-markers' && !searchParams.get('store_id')) return true;
  }

  return false;
}

function isProtectedAppRoute(pathname: string): boolean {
  return pathname.startsWith('/admin') || pathname.startsWith('/marketing');
}

function buildLoginRedirect(request: NextRequest, pathname: string, errorCode?: string) {
  const url = request.nextUrl.clone();
  url.pathname = '/login';
  url.search = '';
  url.searchParams.set('next', pathname);
  if (errorCode) {
    url.searchParams.set('error', errorCode);
  }
  return NextResponse.redirect(url);
}

/**
 * Redirige dominios viejos al dominio oficial www.cartaapp.com.ar,
 * captura ?code= en `/` sin volver dinámica la portada, evita round-trips innecesarios de Auth
 * cuando no existen cookies `sb-*` y protege `/admin` y `/marketing` en modo Fail-Closed.
 */
export async function middleware(request: NextRequest) {
  const { pathname, searchParams, search, hostname } = request.nextUrl;

  // 0. Redirección canónica inmediata desde food-sand-alpha.vercel.app hacia www.cartaapp.com.ar
  if (LEGACY_VERCEL_HOSTS.has(hostname.toLowerCase())) {
    const targetOrigin = (process.env.NEXT_PUBLIC_SITE_URL || CANONICAL_PROD_ORIGIN)
      .trim()
      .replace(/\/+$/, '');
    const safeOrigin = targetOrigin.includes('food-sand-alpha.vercel.app')
      ? CANONICAL_PROD_ORIGIN
      : targetOrigin;
    return NextResponse.redirect(`${safeOrigin}${pathname}${search}`, 308);
  }

  // 1. Portada pública: interceptar ?code= de Magic Link sin forzar SSR dinámico en app/page.tsx
  if (pathname === '/') {
    const code = searchParams.get('code');
    if (code) {
      const cbUrl = request.nextUrl.clone();
      cbUrl.pathname = '/auth/callback';
      cbUrl.search = '';
      cbUrl.searchParams.set('code', code);
      cbUrl.searchParams.set('next', '/admin');
      return NextResponse.redirect(cbUrl);
    }
    return NextResponse.next();
  }

  if (isPublicStatelessApi(pathname, request.method, searchParams)) {
    return NextResponse.next();
  }

  // 2. Acceso libre en 0ms al modo interactivo Demo del panel (/admin?demo=true o ?demo=1)
  if (
    pathname === '/admin' &&
    (searchParams.get('demo') === 'true' || searchParams.get('demo') === '1')
  ) {
    return NextResponse.next();
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  // Fail-Closed: si faltan variables de Supabase en el entorno, bloquear acceso a rutas privadas
  if (!supabaseUrl || !supabaseAnonKey) {
    if (isProtectedAppRoute(pathname)) {
      return buildLoginRedirect(request, pathname, 'config');
    }
    return NextResponse.next();
  }

  // 3. Fast-path O(1): si el navegador no envía ninguna cookie `sb-*`, el visitante NO tiene sesión.
  const allCookies = request.cookies.getAll();
  const hasSupabaseCookie = allCookies.some((c) => c.name.startsWith('sb-'));

  if (!hasSupabaseCookie) {
    if (isProtectedAppRoute(pathname)) {
      return buildLoginRedirect(request, pathname);
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options as Parameters<typeof response.cookies.set>[2])
        );
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && isProtectedAppRoute(pathname)) {
    return buildLoginRedirect(request, pathname);
  }

  if (user && pathname === '/login') {
    const rawNext = searchParams.get('next') || '/admin';
    const safeNext = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/admin';
    const url = request.nextUrl.clone();
    url.pathname = safeNext;
    url.search = '';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ['/', '/admin/:path*', '/marketing/:path*', '/login', '/auth/:path*', '/api/:path*'],
};
