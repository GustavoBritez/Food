export type CrmStatus =
  | 'sin_contactar'
  | 'contactado'
  | 'en_negociacion'
  | 'renovacion_avisada'
  | 'convertido'
  | 'no_interesado';

export type CrmPriority = 'baja' | 'normal' | 'alta';

export type MarketingStoreRow = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string;
  location: string | null;
  category_tag: string | null;
  business_type: 'local' | 'food_truck';
  is_branch: boolean;
  created_at: string;
  acquisition_campaign: string | null;
  acquisition_source: string | null;
  effective_plan: 'free' | 'monthly' | 'yearly';
  current_period_end: string | null;
  last_paid_period_end: string | null;
  days_until_expiration: number | null;
  products_count: number;
  branches_count: number;
  is_on_map: boolean;
  map_lat: number | null;
  map_lng: number | null;
  visits_30d: number;
  active_promos_count: number;
  crm_status: CrmStatus;
  priority: CrmPriority;
  last_contacted_at: string | null;
  next_followup_at: string | null;
  notes: string | null;
};

export type MarketingStoresKpis = {
  total_stores: number;
  main_stores: number;
  branches: number;
  total_free: number;
  small_free_total: number;
  small_free_on_map: number;
  free_without_map: number;
  free_without_products: number;
  paid_monthly: number;
  paid_yearly: number;
  expiring_3d: number;
  expiring_7d: number;
  expiring_15d: number;
  recently_expired_15d: number;
  by_neighborhood: Array<{
    neighborhood: string;
    total: number;
    free_count: number;
    free_on_map_count: number;
    paid_count: number;
    visits_30d: number;
  }>;
};

export const CRM_STATUS_META: Record<
  CrmStatus,
  { label: string; badgeClass: string }
> = {
  sin_contactar: {
    label: 'Sin contactar',
    badgeClass: 'bg-neutral-200/80 text-neutral-700',
  },
  contactado: {
    label: 'Contactado',
    badgeClass: 'bg-blue-500/15 text-blue-800',
  },
  en_negociacion: {
    label: 'En negociación',
    badgeClass: 'bg-amber-500/20 text-amber-900',
  },
  renovacion_avisada: {
    label: 'Renovación avisada',
    badgeClass: 'bg-purple-500/15 text-purple-800',
  },
  convertido: {
    label: 'Convertido',
    badgeClass: 'bg-emerald-500/15 text-emerald-800',
  },
  no_interesado: {
    label: 'No interesado',
    badgeClass: 'bg-rose-500/12 text-rose-800',
  },
};

export type WhatsAppTemplateKey =
  | 'expiring'
  | 'expired'
  | 'upsell_map'
  | 'activation';

export function pickDefaultTemplateForStore(
  store: Pick<
    MarketingStoreRow,
    | 'effective_plan'
    | 'days_until_expiration'
    | 'last_paid_period_end'
    | 'is_on_map'
    | 'products_count'
    | 'visits_30d'
  >
): WhatsAppTemplateKey {
  if (
    store.effective_plan !== 'free' &&
    store.days_until_expiration !== null &&
    store.days_until_expiration <= 15
  ) {
    return 'expiring';
  }
  if (store.effective_plan === 'free' && store.last_paid_period_end) {
    return 'expired';
  }
  if (store.effective_plan === 'free' && store.is_on_map && store.products_count > 0) {
    return 'upsell_map';
  }
  return 'activation';
}

export function buildContextualWhatsAppMessage(
  template: WhatsAppTemplateKey,
  store: Pick<
    MarketingStoreRow,
    'name' | 'slug' | 'days_until_expiration' | 'visits_30d' | 'location'
  >
): { label: string; text: string } {
  const days = Math.max(0, store.days_until_expiration ?? 0);
  const zona = store.location?.trim() || 'CABA';

  switch (template) {
    case 'expiring':
      return {
        label: 'Recordatorio de vencimiento',
        text:
          days <= 1
            ? `Hola equipo de ${store.name}! Te escribimos desde Carta App para avisarte que tu plan vence en las próximas horas. Podés renovarlo en 1 minuto desde www.cartaapp.com.ar/admin para que tus sucursales y beneficios sigan activos sin interrupciones. Si necesitás ayuda avisanos!`
            : `Hola equipo de ${store.name}! Te escribimos desde Carta App para recordarte que tu suscripción vence en ${days} días. Podés renovarla desde www.cartaapp.com.ar/admin para mantener tus sucursales y presencia destacada sin pausas. Cualquier consulta estamos acá!`,
      };

    case 'expired':
      return {
        label: 'Recupero de plan recién vencido',
        text: `Hola equipo de ${store.name}! Vimos que hace unos días venció tu plan pago en Carta App (tu carta principal /p/${store.slug} sigue activa en modo Free y toda tu configuración está intacta). Si querés reactivar tus sucursales o beneficios destacados, entrá a www.cartaapp.com.ar/admin o escribinos por acá y te ayudamos.`,
      };

    case 'upsell_map':
      return {
        label: 'Upsell Pequeño Free en Mapa',
        text:
          store.visits_30d > 0
            ? `Hola equipo de ${store.name}! Te saludamos de Carta App. Tu punto en el Paseo Gastronómico (${zona}) ya recibió ${store.visits_30d} visitas en los últimos 30 días. Si querés sumar sucursales/food trucks, promociones destacadas en Explorar o personalización asistida para tu carta, escribinos y te contamos los planes Mensual y Anual.`
            : `Hola equipo de ${store.name}! Te saludamos de Carta App. Vimos tu local activo en el Paseo Gastronómico (${zona}). Si te gustaría destacar una promo 15 días en Explorar o sumar otra sucursal/food truck con catálogo sincronizado, contanos y te asesoramos!`,
      };

    case 'activation':
    default:
      return {
        label: 'Activación Free (cargar platos / mapa)',
        text: `Hola equipo de ${store.name}! Bienvenidos a Carta App. Vimos que crearon su carta digital (/p/${store.slug}) y queríamos ofrecerles ayuda rápida para terminar de cargar sus platos y ubicar su pin gratis en el Paseo Gastronómico de ${zona}. ¿Quieren que los guiemos por acá?`,
      };
  }
}

export function buildStoreWhatsAppLink(
  whatsapp: string,
  template: WhatsAppTemplateKey,
  store: Pick<
    MarketingStoreRow,
    'name' | 'slug' | 'days_until_expiration' | 'visits_30d' | 'location'
  >
): string {
  const cleanPhone = (whatsapp || '').replace(/\D/g, '');
  const { text } = buildContextualWhatsAppMessage(template, store);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}
