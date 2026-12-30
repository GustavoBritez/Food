import type { User } from '@supabase/supabase-js';
import { isSuperAdminUser } from '@/lib/auth/admin';
import { createClient } from '@/lib/supabase/server';

/**
 * Verificación RBAC Fail-Closed para el Panel de Marketing, Atribución y CRM (/marketing).
 * Autoriza exclusivamente a:
 *  1) Super-Administradores (`isSuperAdminUser`).
 *  2) Usuarios con `user.app_metadata.role === 'marketing'` en Supabase Auth.
 *  3) Correos listados en la variable exclusiva de servidor `MARKETING_TEAM_EMAILS` (separados por coma).
 *
 * SEGURIDAD:
 *  - Prohibido usar variables `NEXT_PUBLIC_*` para correos del equipo.
 *  - El rol `marketing` NUNCA accede a `billing_payments`, `mp_webhook_events`, `mp_payment_id` ni borra locales.
 */
function getConfiguredMarketingEmails(): Set<string> {
  const raw = process.env.MARKETING_TEAM_EMAILS || '';
  const list = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.length > 3 && e.includes('@'));
  return new Set(list);
}

export function isMarketingUser(
  user: Pick<User, 'email' | 'app_metadata'> | null | undefined
): boolean {
  if (!user) return false;

  if (isSuperAdminUser(user)) {
    return true;
  }

  if (user.app_metadata?.role === 'marketing') {
    return true;
  }

  const email = user.email?.trim().toLowerCase();
  if (!email) return false;

  return getConfiguredMarketingEmails().has(email);
}

export async function requireMarketingOrAdmin() {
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

  if (!isMarketingUser(user)) {
    return {
      authorized: false as const,
      status: 403,
      error: 'Acceso exclusivo para el equipo de Marketing y Dirección.',
    };
  }

  return {
    authorized: true as const,
    user,
    isSuperAdmin: isSuperAdminUser(user),
  };
}
