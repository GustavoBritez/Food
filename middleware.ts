import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key';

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

/**
 * Redirige dominios viejos (food-sand-alpha.vercel.app) al dominio oficial www.cartaapp.com.ar,
 * evita round-trips innecesarios de Auth cuando no existen cookies `sb-*` y protege /admin.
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

  // 1. Salida en 0ms para portada pública y endpoints públicos sin sesión
  if (pathname === '/' || isPublicStatelessApi(pathname, request.method, searchParams)) {
    return NextResponse.next();
  }

  // 2. Acceso libre en 0ms al modo interactivo Demo del panel (/admin?demo=true o ?demo=1)
  if (
    pathname === '/admin' &&
    (searchParams.get('demo') === 'true' || searchParams.get('demo') === '1')
  ) {
    return NextResponse.next();
  }

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return NextResponse.next();
  }

  // 3. Fast-path O(1): si el navegador no envía ninguna cookie `sb-*`, el visitante NO tiene sesión.
  //    Evita instanciar @supabase/ssr y hacer un round-trip HTTPS a Supabase Auth en frío.
  const allCookies = request.cookies.getAll();
  const hasSupabaseCookie = allCookies.some((c) => c.name.startsWith('sb-'));

  if (!hasSupabaseCookie) {
    if (pathname.startsWith('/admin')) {
      const url = request.nextUrl.clone();
      url.pathname = '/login';
      url.search = '';
      url.searchParams.set('next', pathname);
      return NextResponse.redirect(url);
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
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

  if (!user && pathname.startsWith('/admin')) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.search = '';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  if (user && pathname === '/login') {
    const url = request.nextUrl.clone();
    url.pathname = '/admin';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ['/', '/admin/:path*', '/login', '/auth/:path*', '/api/:path*'],
};
