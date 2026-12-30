import { createClient as createSupabaseClient } from '@supabase/supabase-js';

/**
 * Cliente Supabase Admin con SERVICE_ROLE_KEY.
 * EXCLUSIVO para operaciones backend de servidor (Webhooks de Mercado Pago, métricas, tareas de sistema).
 * Este cliente BYPASSEA las políticas RLS y posee permisos totales de lectura y escritura.
 * NUNCA debe ser importado en componentes de cliente ni expuesto en el bundle del navegador.
 */
export function createAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!supabaseUrl || !supabaseUrl.startsWith('https://')) {
    throw new Error(
      'NEXT_PUBLIC_SUPABASE_URL no está configurada o es inválida en las variables de entorno del servidor.'
    );
  }

  if (!serviceRoleKey) {
    throw new Error(
      'SUPABASE_SERVICE_ROLE_KEY no está configurada en las variables de entorno del servidor.'
    );
  }

  return createSupabaseClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
