import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';

/**
 * Cuentas Super-Administradoras oficiales por defecto + las configuradas en SUPER_ADMIN_EMAIL.
 * SEGURIDAD (Fail-Closed): Ninguna otra cuenta tiene acceso a "Gestionar", "Muro de Promos",
 * edición del "Mapa Gastronómico" ni "¿Qué hacemos?".
 */
const BUILTIN_SUPER_ADMIN_EMAILS = [
  'gustavo.britez.alv@gmail.com',
  'gustavo.britez.alv@gmail.com.ar',
];

function getConfiguredSuperAdminEmails(): Set<string> {
  const raw = process.env.SUPER_ADMIN_EMAIL || process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL || '';
  const fromEnv = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 3 && e.includes('@') && e !== 'tu-email-admin@gmail.com');

  return new Set([...BUILTIN_SUPER_ADMIN_EMAILS, ...fromEnv]);
}

export function isSuperAdminUser(
  user: Pick<User, 'email' | 'app_metadata'> | null | undefined
): boolean {
  if (!user) return false;

  if (user.app_metadata?.role === 'super_admin' || user.app_metadata?.is_super_admin === true) {
    return true;
  }

  const email = user.email?.trim().toLowerCase();
  if (!email) return false;

  return getConfiguredSuperAdminEmails().has(email);
}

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
      error: 'Acceso exclusivo para cuentas administradoras autorizadas.',
    };
  }

  return {
    authorized: true as const,
    user,
  };
}
