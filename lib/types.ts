export type MenuLayout = 'feed' | 'list' | 'grid' | 'editorial';
export type MenuTheme = 'dark' | 'light';
export type ButtonStyle = 'accent' | 'whatsapp' | 'monochrome';
export type FontPair = 'modern' | 'serif' | 'script' | 'mono';
export type BgPattern = 'none' | 'waves' | 'paper' | 'dots';
export type PriceFormat = 'badge' | 'inline-dot' | 'minimal';
export type ProductBadge = 'vegano' | 'vegetariano' | 'sin_tacc' | 'picante' | 'destacado';

export interface ThemeConfig {
  presetId?: string;
  fontPair?: FontPair;       // Tipografía de títulos de sección
  bgPattern?: BgPattern;     // Textura de fondo (ondas orientales, papel crema, etc.)
  priceFormat?: PriceFormat; // 'inline-dot' -> "Gyozas de cerdo • $11.000"
  showNetPrice?: boolean;    // Calcula y muestra "Precio sin impuestos Nacionales (IVA 21%)"
  showWatermark?: boolean;   // Muestra el logo/sello al pie de cada categoría
}

export type SubscriptionStatus =
  | 'inactive'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid';

export type PlanType = 'free' | 'trial' | 'monthly' | 'yearly';
export type BusinessType = 'local' | 'food_truck';

export type Store = {
  id: string;
  name: string;
  slug: string;
  whatsapp: string;
  logo_url: string | null;
  /** Foto de portada o imagen de fondo del local */
  cover_url: string | null;
  created_by: string | null;
  /** Frase corta debajo del nombre (ej: "Pizzas a la piedra · Palermo") */
  tagline: string | null;
  /** Ubicación / Barrio / Ciudad para filtrar en el Menú Principal (ej: "Palermo, CABA") */
  location?: string | null;
  /** Rubro principal del local (ej: "Hamburguesas", "Pizzas", "Cervecerías", "Food Trucks") */
  category_tag?: string | null;
  /** Modalidad del negocio: local físico o food truck móvil */
  business_type?: BusinessType;
  /** Color de marca en HEX (#22c55e) */
  accent_color: string;
  /** Estilo del menú público: feed, list, grid o editorial */
  layout: MenuLayout;
  /** Tema visual: dark (Modo Oscuro) o light (Modo Claro) */
  theme?: MenuTheme;
  /** Color de fondo personalizado del menú en HEX (ej: #0a0a0a, #ffffff, #1e1b18) */
  bg_color?: string | null;
  /** Estilo de color de los botones principales: accent, whatsapp o monochrome */
  button_style?: ButtonStyle;
  /** Tokens de diseño tipográfico y visual para motor de plantillas */
  theme_config?: ThemeConfig;
  created_at?: string;
  /** Campos de facturación Mercado Pago (USD 50/mes o USD 500/año en ARS al Dólar MEP; 1er local Free) */
  mp_payment_id?: string | null;
  mp_preference_id?: string | null;
  mp_merchant_order_id?: string | null;
  plan_type?: PlanType | null;
  subscription_status?: SubscriptionStatus;
  trial_end?: string | null;
  current_period_end?: string | null;
  last_paid_period_end?: string | null;
  last_paid_plan?: PlanType | null;
  /** ID del local principal si esta tienda es una sucursal o food truck */
  parent_store_id?: string | null;
  /** Cantidad de cupos extras comprados para sucursales o food trucks (USD 25 c/u al Dólar MEP) */
  extra_branches_purchased?: number;
  /** Atribución UTM de origen del negocio (inmutable tras creación) */
  acquisition_campaign?: string | null;
  acquisition_source?: string | null;
  acquisition_medium?: string | null;
};

export type CategoryDisplayMode = 'standard' | 'promo_cards' | 'matrix_table' | 'highlighted_box';

export type PriceVariant = {
  label: string;
  price: number;
};

export type Category = {
  id: string;
  store_id: string;
  name: string;
  subtitle?: string | null;
  order: number;
  display_mode?: CategoryDisplayMode;
  price_columns?: string[];
};

export type Product = {
  id: string;
  store_id: string;
  category_id: string;
  name: string;
  description: string | null;
  price: number;
  photo_url: string | null;
  video_url: string | null;
  available: boolean;
  badges?: ProductBadge[];
  badge_label?: string | null;
  price_variants?: PriceVariant[];
  /** IDs de sucursales o food trucks donde este plato está oculto */
  excluded_store_ids?: string[];
  order: number;
};

/** Datos del local que necesita el menú público */
export type PublicStore = Pick<
  Store,
  | 'name'
  | 'slug'
  | 'whatsapp'
  | 'logo_url'
  | 'cover_url'
  | 'tagline'
  | 'location'
  | 'category_tag'
  | 'business_type'
  | 'accent_color'
  | 'layout'
  | 'theme'
  | 'bg_color'
  | 'button_style'
  | 'theme_config'
  | 'id'
  | 'parent_store_id'
> & {
  subscription_status?: SubscriptionStatus;
  plan_type?: PlanType | null;
  trial_end?: string | null;
  current_period_end?: string | null;
};

/** Publicación del Menú Principal estilo Instagram (autodestruible a los 15 días) */
export type PromoPost = {
  id: string;
  store_id: string | null;
  store_name: string;
  store_slug: string | null;
  store_whatsapp: string;
  store_logo_url: string | null;
  image_url: string;
  storage_path?: string | null;
  caption: string;
  promo_price?: number | null;
  badge_text?: string | null;
  is_pinned?: boolean;
  is_active?: boolean;
  sort_order?: number;
  created_at: string;
  expires_at: string;
};

/** Local o Food Truck mostrado en el Directorio del Menú Principal (/menu-principal) */
export type DirectoryStore = PublicStore & {
  is_branch: boolean;
  has_promos: boolean;
  featured_products: Array<{
    id: string;
    name: string;
    price: number;
  }>;
};

/** Tipos de íconos ilustrados estilo Ghibli en el Mapa Gastronómico */
export type GhibliFoodType =
  | 'ramen'
  | 'burger'
  | 'pizza'
  | 'sushi'
  | 'beer'
  | 'coffee'
  | 'cake'
  | 'onigiri'
  | 'taco'
  | 'salad';

/** Pin del Paseo Gastronómico (/mapa) gestionado por Administradores o por el propio dueño del local */
export type GastroMapMarker = {
  id: string;
  lat: number;
  lng: number;
  food_type: GhibliFoodType;
  title: string;
  note?: string | null;
  store_id?: string | null;
  store_slug?: string | null;
  owner_managed?: boolean;
  business_type?: BusinessType;
  created_at: string;
};

/** Local o Food Truck adherido a un Punto de Evento en el Paseo Gastronómico */
export type GastroEventParticipant = {
  id: string;
  event_id: string;
  store_id: string;
  note?: string | null;
  created_at: string;
  store: {
    id: string;
    name: string;
    slug: string;
    whatsapp: string;
    logo_url: string | null;
    tagline?: string | null;
    category_tag?: string | null;
    business_type?: BusinessType;
  };
};

/** Punto de Evento creado por Administradores en el Paseo Gastronómico (/mapa) */
export type GastroEvent = {
  id: string;
  title: string;
  description?: string | null;
  address_label?: string | null;
  lat: number;
  lng: number;
  starts_at?: string | null;
  ends_at?: string | null;
  is_active: boolean;
  created_at: string;
  participants: GastroEventParticipant[];
};

/** Publicación oficial del feed "¿Qué hacemos?" (/que-hacemos) con hasta 3 fotos y rotación de locales */
export type AdminFeedPost = {
  id: string;
  title?: string | null;
  content: string;
  image_urls: string[];
  storage_paths?: string[];
  author_label: string;
  store_id?: string | null;
  store_name?: string | null;
  store_slug?: string | null;
  store_whatsapp?: string | null;
  store_logo_url?: string | null;
  cta_label?: string | null;
  badge_text?: string | null;
  promo_price?: number | null;
  is_pinned?: boolean;
  is_active?: boolean;
  sort_order?: number;
  created_at: string;
  updated_at?: string;
};

export type PublicationTargetFeed = 'explorar' | 'que_hacemos' | 'ambos';
export type PublicationRequestStatus = 'pending' | 'approved' | 'rejected';

/** Ticket / Solicitud enviada por un local (ej. Dulcea Cafe) para publicar en Explorar o ¿Qué hacemos? */
export type PublicationRequest = {
  id: string;
  store_id: string;
  created_by: string;
  target_feed: PublicationTargetFeed;
  title?: string | null;
  caption: string;
  image_urls: string[];
  storage_paths?: string[];
  promo_price?: number | null;
  badge_text?: string | null;
  status: PublicationRequestStatus;
  admin_notes?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  published_promo_id?: string | null;
  published_feed_id?: string | null;
  created_at: string;
  /** Datos enriquecidos del local al listar tickets */
  store?: {
    id: string;
    name: string;
    slug: string;
    whatsapp: string;
    logo_url: string | null;
  } | null;
};

export type MapPinRequestType = 'pin' | 'event_join';

/** Ticket de solicitud para colocar/mover un punto en el Paseo Gastronómico o adherirse a un Evento (requiere aprobación Admin) */
export type MapPinRequest = {
  id: string;
  store_id: string;
  created_by: string;
  request_type: MapPinRequestType;
  lat?: number | null;
  lng?: number | null;
  food_type?: GhibliFoodType | null;
  title?: string | null;
  note?: string | null;
  event_id?: string | null;
  remove_loose_pin?: boolean;
  contact_whatsapp: string;
  status: PublicationRequestStatus;
  admin_notes?: string | null;
  reviewed_at?: string | null;
  reviewed_by?: string | null;
  created_at: string;
  store?: {
    id: string;
    name: string;
    slug: string;
    whatsapp: string;
    logo_url: string | null;
    business_type?: BusinessType;
  } | null;
  event?: {
    id: string;
    title: string;
    address_label?: string | null;
    lat: number;
    lng: number;
  } | null;
};



