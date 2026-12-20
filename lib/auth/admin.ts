import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

/**
 * Obtiene la lista blanca de correos Super-Admin desde variables de entorno del servidor.
 * SEGURIDAD (Fail-Closed): Si SUPER_ADMIN_EMAIL no está configurada, devuelve un Set vacío
 * y NADIE recibe privilegios de Super-Admin por omisión.
 */
function getConfiguredSuperAdminEmails(): Set<string> {
  const raw = process.env.SUPER_ADMIN_EMAIL || process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL || '';
  const emails = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 3 && e.includes('@') && e !== 'tu-email-admin@gmail.com');
  return new Set(emails);
}

/**
 * Verifica si un usuario de Supabase Auth posee rol de Super-Admin:
 * 1) Por app_metadata.role === 'super_admin' (asignable únicamente con service_role en Supabase)
 * 2) O por coincidencia exacta en SUPER_ADMIN_EMAIL (lista blanca del servidor)
 */
export function isSuperAdminUser(user: Pick<User, 'email' | 'app_metadata'> | null | undefined): boolean {
  if (!user) return false;

  if (user.app_metadata?.role === 'super_admin' || user.app_metadata?.is_super_admin === true) {
    return true;
  }

  const email = user.email?.trim().toLowerCase();
  if (!email) return false;

  const allowed = getConfiguredSuperAdminEmails();
  if (allowed.size === 0) return false; // Fail-closed

  return allowed.has(email);
}

/**
 * Guard de servidor para endpoints exclusivos de Super-Admin (/api/admin/*, /api/map-markers, /api/feed-posts).
 */
export async function requireSuperAdmin() {
  const supabase = createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      authorized: false as const,
      status: 401,
      error: 'No autenticado.',
    };
  }

  if (!isSuperAdminUser(user)) {
    return {
      authorized: false as const,
      status: 403,
      error: 'Acceso restringido a administradores.',
    };
  }

  return {
    authorized: true as const,
    user,
  };
}
