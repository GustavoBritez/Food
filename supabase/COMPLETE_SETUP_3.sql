-- =============================================================================
-- CARTA APP · SETUP COMPLETO UNIFICADO PARA SUPABASE (SQL EDITOR)
-- =============================================================================
-- Este archivo contiene la arquitectura completa:
--  1. Estructura de tablas (stores, categories, products, mp_webhook_events)
--  2. Índices B-Tree optimizados para multi-tenant (+1.000 bares)
--  3. Trigger Anti-Tampering (blindaje de columnas de facturación)
--  4. Funciones de verificación de seguridad y suscripción
--  5. Políticas Row Level Security (RLS Hard-Lock)
--  6. Configuración de Storage (fotos y videos cortos en bucket "menus")
--  7. Local y menú demo de ejemplo ("Bar de Prueba" -> /p/bar-de-prueba)
--
-- INSTRUCCIONES:
-- 1. Ve a tu Dashboard de Supabase (https://supabase.com/dashboard)
-- 2. Entra en tu proyecto > Menú lateral izquierdo: "SQL Editor"
-- 3. Haz clic en "+ New query"
-- 4. Pega TODO este contenido y haz clic en "RUN" (o presiona Ctrl + Enter)
-- =============================================================================

-- =============================================================================
-- 1. TABLAS PRINCIPALES
-- =============================================================================

-- STORES: Un local por dueño
create table if not exists public.stores (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null check (char_length(name) between 2 and 80),
  -- URL pública de la carta: /p/[slug]
  slug                    text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  -- Teléfono con código de país sin "+" (ej: 5491123456789)
  whatsapp                text not null check (whatsapp ~ '^[0-9]{8,15}$'),
  logo_url                text,
  cover_url               text,
  tagline                 text check (tagline is null or char_length(tagline) <= 120),
  accent_color            text not null default '#22c55e' check (accent_color ~ '^#[0-9a-fA-F]{6}$'),
  layout                  text not null default 'feed' check (layout in ('feed', 'list', 'grid', 'editorial')),
  theme                   text not null default 'dark' check (theme in ('dark', 'light')),
  bg_color                text check (bg_color is null or bg_color ~ '^#[0-9a-fA-F]{6}$'),
  button_style            text not null default 'accent' check (button_style in ('accent', 'whatsapp', 'monochrome')),
  theme_config            jsonb not null default '{
    "presetId": "urban_bar",
    "fontPair": "modern",
    "bgPattern": "none",
    "priceFormat": "badge",
    "showNetPrice": false,
    "showWatermark": false
  }'::jsonb,
  created_by              uuid references auth.users (id) on delete cascade default auth.uid(),
  -- Relación de Sucursales / Food Trucks (NULL si es local principal, o ID del local padre si es sucursal)
  parent_store_id         uuid references public.stores (id) on delete cascade,
  created_at              timestamptz not null default now(),
  -- Campos de suscripción y facturación Mercado Pago ($50.000 ARS/mes o $500.000 ARS/año + 30 días gratis)
  subscription_status     text not null default 'inactive'
    check (subscription_status in ('inactive', 'trialing', 'active', 'past_due', 'canceled', 'unpaid')),
  plan_type               text check (plan_type in ('trial', 'monthly', 'yearly')),
  trial_end               timestamptz,
  current_period_end      timestamptz,
  mp_payment_id           text unique,
  mp_preference_id        text,
  mp_merchant_order_id    text
);

-- Asegura las columnas si la tabla ya fue creada previamente
alter table public.stores add column if not exists parent_store_id uuid references public.stores (id) on delete cascade;
alter table public.stores add column if not exists cover_url text;
alter table public.stores add column if not exists theme text not null default 'dark';
alter table public.stores add column if not exists bg_color text;
alter table public.stores drop constraint if exists stores_bg_color_check;
alter table public.stores add constraint stores_bg_color_check
  check (bg_color is null or bg_color ~ '^#[0-9a-fA-F]{6}$');
alter table public.stores add column if not exists button_style text not null default 'accent';
alter table public.stores add column if not exists plan_type text check (plan_type in ('trial', 'monthly', 'yearly'));
alter table public.stores add column if not exists trial_end timestamptz;
alter table public.stores add column if not exists mp_payment_id text;
alter table public.stores add column if not exists mp_preference_id text;
alter table public.stores add column if not exists mp_merchant_order_id text;
alter table public.stores add column if not exists extra_branches_purchased int not null default 0;
alter table public.stores add column if not exists location text check (location is null or char_length(location) <= 80);
alter table public.stores add column if not exists category_tag text check (category_tag is null or char_length(category_tag) <= 40);
alter table public.stores
  add column if not exists theme_config jsonb not null default '{
    "presetId": "urban_bar",
    "fontPair": "modern",
    "bgPattern": "none",
    "priceFormat": "badge",
    "showNetPrice": false,
    "showWatermark": false
  }'::jsonb;
alter table public.stores drop constraint if exists stores_layout_check;
update public.stores set layout = 'feed' where layout not in ('feed', 'list', 'grid', 'editorial');
alter table public.stores add constraint stores_layout_check check (layout in ('feed', 'list', 'grid', 'editorial'));

-- Slugs reservados que no pueden ser usados por ningún local
alter table public.stores drop constraint if exists stores_slug_not_reserved;
alter table public.stores add constraint stores_slug_not_reserved
  check (slug not in ('demo', 'demo-truck', 'admin', 'login', 'api', 'auth', 'p', 'menu-principal', 'explorar', 'promos'));

-- Un dueño = un local principal (y hasta 2 sucursales / food trucks con parent_store_id)
drop index if exists stores_created_by_key;
create unique index if not exists stores_main_created_by_key on public.stores (created_by) where parent_store_id is null;

-- CATEGORIES: Categorías del menú
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  store_id    uuid not null references public.stores (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  "order"     int  not null default 0,
  created_at  timestamptz not null default now(),
  -- Clave compuesta para integridad referencial estricta
  unique (id, store_id)
);

-- PRODUCTS: Platos, bebidas y artículos
create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores (id) on delete cascade,
  category_id  uuid not null,
  name         text not null check (char_length(name) between 1 and 100),
  description  text check (description is null or char_length(description) <= 500),
  price        numeric(12, 2) not null check (price >= 0),
  photo_url           text,
  video_url           text,
  available           boolean not null default true,
  -- Herencia de Catálogo: IDs de sucursales o food trucks donde este plato NO está disponible
  excluded_store_ids  uuid[] not null default '{}',
  "order"             int not null default 0,
  created_at          timestamptz not null default now(),
  -- Garantiza que la categoría pertenezca a la misma tienda
  constraint products_category_fk
    foreign key (category_id, store_id)
    references public.categories (id, store_id)
    on delete cascade
);

alter table public.products add column if not exists excluded_store_ids uuid[] not null default '{}';

-- Soporte para Arquetipos de Folleto Digital y Variantes de Precio Simples
alter table public.categories
  add column if not exists subtitle text check (subtitle is null or char_length(subtitle) <= 180),
  add column if not exists display_mode text not null default 'standard'
    check (display_mode in ('standard', 'promo_cards', 'matrix_table', 'highlighted_box')),
  add column if not exists price_columns text[] not null default '{}';

alter table public.products
  add column if not exists badge_label text check (badge_label is null or char_length(badge_label) <= 25),
  add column if not exists price_variants jsonb not null default '[]'::jsonb;

-- MP_WEBHOOK_EVENTS: Tabla de idempotencia para webhooks de Mercado Pago
create table if not exists public.mp_webhook_events (
  id          text primary key,
  topic       text,
  created_at  timestamptz not null default now()
);

-- =============================================================================
-- 2. ÍNDICES B-TREE PARA ALTO RENDIMIENTO (+1.000 BARES)
-- =============================================================================
create index if not exists stores_created_by_idx on public.stores (created_by);
create index if not exists stores_parent_store_id_idx on public.stores (parent_store_id);
create index if not exists stores_whatsapp_idx on public.stores (whatsapp);
create index if not exists stores_mp_payment_id_idx on public.stores (mp_payment_id);
create index if not exists stores_subscription_status_idx on public.stores (subscription_status);
create index if not exists categories_store_id_idx on public.categories (store_id);
create index if not exists categories_store_order_idx on public.categories (store_id, "order");
create index if not exists products_store_idx on public.products (store_id);
create index if not exists products_category_order_idx on public.products (category_id, "order");
-- Índice GIN para acelerar consultas de productos filtrados por sucursal
create index if not exists products_excluded_stores_idx on public.products using gin (excluded_store_ids);

-- =============================================================================
-- 3. FUNCIONES DE SEGURIDAD
-- =============================================================================

-- Comprueba si el usuario autenticado actual tiene una tienda activa (para Storage)
create or replace function public.current_user_has_active_store()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.stores s
    left join public.stores p on p.id = s.parent_store_id
    where s.created_by = (select auth.uid())
      and (
        (s.subscription_status in ('active', 'trialing') and (s.current_period_end is null or s.current_period_end > now()))
        or
        (p.subscription_status in ('active', 'trialing') and (p.current_period_end is null or p.current_period_end > now()))
      )
  );
$$;

-- Comprueba si el usuario autenticado es dueño del local
create or replace function public.is_store_owner(sid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.stores s
    where s.id = sid and s.created_by = (select auth.uid())
  );
$$;

-- Comprueba si el dueño tiene suscripción activa o período vigente (hereda de tienda padre si es sucursal)
create or replace function public.is_store_owner_active(sid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.stores s
    left join public.stores p on p.id = s.parent_store_id
    where s.id = sid
      and s.created_by = (select auth.uid())
      and (
        (s.subscription_status in ('active', 'trialing') and (s.current_period_end is null or s.current_period_end > now()))
        or
        (p.subscription_status in ('active', 'trialing') and (p.current_period_end is null or p.current_period_end > now()))
      )
  );
$$;

-- Trigger Anti-Tampering: bloquea mutación de campos de Mercado Pago tanto en INSERT como en UPDATE
create or replace function public.protect_stores_billing_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(
    current_setting('request.jwt.claim.role', true),
    (auth.role())::text,
    ''
  );
begin
  if jwt_role in ('authenticated', 'anon') then
    if TG_OP = 'INSERT' then
      -- Forzamos que toda tienda creada desde el cliente nazca inactiva y sin datos de facturación
      NEW.subscription_status := 'inactive';
      NEW.plan_type := null;
      NEW.trial_end := null;
      NEW.current_period_end := null;
      NEW.mp_payment_id := null;
      NEW.mp_preference_id := null;
      NEW.mp_merchant_order_id := null;
      NEW.extra_branches_purchased := 0;
    elsif TG_OP = 'UPDATE' then
      if (NEW.subscription_status is distinct from OLD.subscription_status) or
         (NEW.plan_type is distinct from OLD.plan_type) or
         (NEW.trial_end is distinct from OLD.trial_end) or
         (NEW.current_period_end is distinct from OLD.current_period_end) or
         (NEW.mp_payment_id is distinct from OLD.mp_payment_id) or
         (NEW.mp_preference_id is distinct from OLD.mp_preference_id) or
         (NEW.mp_merchant_order_id is distinct from OLD.mp_merchant_order_id) or
         (NEW.extra_branches_purchased is distinct from OLD.extra_branches_purchased) then
        raise exception 'Acceso denegado: No está permitido modificar columnas de facturación directamente.';
      end if;
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists tr_protect_stores_billing on public.stores;
create trigger tr_protect_stores_billing
  before insert or update on public.stores
  for each row
  execute function public.protect_stores_billing_columns();

-- Trigger Anti-Abuso: Control estricto de hasta 3 locales en plan base (1 matriz + 2 sucursales/food trucks) + cupos extras ($25.000 ARS c/u)
-- Además valida que parent_store_id pertenezca estrictamente al mismo dueño (Anti-Privilege Escalation) y no sea sucursal anidada.
create or replace function public.check_store_branch_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent_extra int := 0;
  parent_owner uuid := null;
  parent_parent uuid := null;
  current_count int := 0;
  jwt_role text := coalesce(
    current_setting('request.jwt.claim.role', true),
    (auth.role())::text,
    ''
  );
begin
  if NEW.parent_store_id is not null then
    if TG_OP = 'UPDATE' and NEW.parent_store_id = OLD.parent_store_id then
      return NEW;
    end if;

    if NEW.parent_store_id = NEW.id then
      raise exception 'Operación inválida: Un local no puede ser sucursal de sí mismo.';
    end if;

    select coalesce(extra_branches_purchased, 0), created_by, parent_store_id
      into parent_extra, parent_owner, parent_parent
      from public.stores
     where id = NEW.parent_store_id;

    if not found then
      raise exception 'El local principal especificado no existe.';
    end if;

    if parent_parent is not null then
      raise exception 'No se permite crear sucursales anidadas dentro de otra sucursal.';
    end if;

    if jwt_role in ('authenticated', 'anon') and (parent_owner is null or parent_owner is distinct from (select auth.uid())) then
      raise exception 'Acceso denegado: El local principal no pertenece a tu cuenta de usuario.';
    end if;

    select count(*)
      into current_count
      from public.stores
     where parent_store_id = NEW.parent_store_id;

    if current_count >= (2 + parent_extra) then
      raise exception 'Límite de locales alcanzado (% de % sucursales/food trucks permitidos). Adquirí un punto de venta adicional ($25.000 ARS) para continuar.', current_count, (2 + parent_extra);
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists tr_check_store_branch_limit on public.stores;
create trigger tr_check_store_branch_limit
  before insert or update on public.stores
  for each row
  execute function public.check_store_branch_limit();

-- =============================================================================
-- 4. ROW LEVEL SECURITY (RLS) & PRIVACIDAD
-- =============================================================================
alter table public.stores                enable row level security;
alter table public.categories            enable row level security;
alter table public.products              enable row level security;
alter table public.mp_webhook_events     enable row level security;

-- Permiso explícito de lectura para PostgREST / Supabase
-- PENTESTING FIX: Ocultar mp_payment_id, created_by y campos sensibles a usuarios no autenticados (anon)
revoke select on table public.stores from anon;

grant select (
  id, name, slug, whatsapp, logo_url, cover_url, tagline,
  location, category_tag,
  accent_color, layout, theme, bg_color, button_style,
  theme_config, subscription_status, current_period_end,
  parent_store_id
) on table public.stores to anon;

grant select on table public.stores to authenticated, service_role;
grant select on table public.categories to anon, authenticated;
grant select on table public.products to anon, authenticated;

-- mp_webhook_events solo accesible por el backend (service_role)
revoke all on table public.mp_webhook_events from anon, authenticated;
grant all on table public.mp_webhook_events to service_role;

-- STORES:
-- Lectura pública para comensales (rol anon con columnas públicas restringidas)
drop policy if exists "stores: lectura publica" on public.stores;
create policy "stores: lectura publica" on public.stores
  for select to anon
  using (true);

-- Lectura autenticada aislada por dueño (impide que un dueño autenticado lea mp_payment_id o datos de otros dueños)
drop policy if exists "stores: lectura del dueño" on public.stores;
create policy "stores: lectura del dueño" on public.stores
  for select to authenticated
  using (created_by = (select auth.uid()) or created_by is null);

-- Creación solo para el usuario logueado
drop policy if exists "stores: alta del dueño" on public.stores;
create policy "stores: alta del dueño" on public.stores
  for insert to authenticated
  with check (created_by = (select auth.uid()));

-- Edición solo del dueño (el trigger protege las columnas de facturación)
drop policy if exists "stores: edicion del dueño" on public.stores;
create policy "stores: edicion del dueño" on public.stores
  for update to authenticated
  using (created_by = (select auth.uid()))
  with check (created_by = (select auth.uid()));

-- Eliminación solo del dueño (bloqueado para la tienda principal si tiene plan pago activo o usó trial; permitido libremente para sucursales)
drop policy if exists "stores: baja del dueño" on public.stores;
create policy "stores: baja del dueño" on public.stores
  for delete to authenticated
  using (
    created_by = (select auth.uid())
    and (
      parent_store_id is not null
      or (coalesce(plan_type, 'free') = 'free' and trial_end is null)
    )
  );

-- CATEGORIES:
-- Lectura pública
drop policy if exists "categories: lectura publica" on public.categories;
create policy "categories: lectura publica" on public.categories
  for select using (true);

-- Escritura protegida por RLS HARD-LOCK (requiere suscripción activa)
drop policy if exists "categories: escritura del dueño" on public.categories;
create policy "categories: escritura del dueño" on public.categories
  for all to authenticated
  using (public.is_store_owner_active(store_id))
  with check (public.is_store_owner_active(store_id));

-- PRODUCTS:
-- Lectura pública
drop policy if exists "products: lectura publica" on public.products;
create policy "products: lectura publica" on public.products
  for select using (true);

-- Escritura protegida por RLS HARD-LOCK (requiere suscripción activa)
drop policy if exists "products: escritura del dueño" on public.products;
create policy "products: escritura del dueño" on public.products
  for all to authenticated
  using (public.is_store_owner_active(store_id))
  with check (public.is_store_owner_active(store_id));

-- =============================================================================
-- 5. STORAGE BUCKET ("menus" para fotos y videos)
-- =============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'menus', 'menus', true, 4194304, -- 4 MB máx. por archivo (protección FinOps contra videos crudos gigantes)
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Ajuste inmediato si el bucket ya existía previamente con cuota mayor:
update storage.buckets
set file_size_limit = 4194304
where id = 'menus';

-- Políticas de aislamiento de Storage: cada dueño solo opera en su carpeta /{auth.uid()}/
drop policy if exists "menus: el dueño lista su carpeta" on storage.objects;
create policy "menus: el dueño lista su carpeta" on storage.objects
  for select to authenticated
  using (bucket_id = 'menus' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "menus: el dueño sube a su carpeta" on storage.objects;
create policy "menus: el dueño sube a su carpeta" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'menus'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.current_user_has_active_store()
  );

drop policy if exists "menus: el dueño edita su carpeta" on storage.objects;
create policy "menus: el dueño edita su carpeta" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'menus'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.current_user_has_active_store()
  );

drop policy if exists "menus: el dueño borra su carpeta" on storage.objects;
create policy "menus: el dueño borra su carpeta" on storage.objects
  for delete to authenticated
  using (bucket_id = 'menus' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- =============================================================================
-- 6. BAR DE PRUEBA INICIAL (DATOS SEED DE EJEMPLO)
-- =============================================================================
-- Este local queda precargado en /p/bar-de-prueba con suscripción activa
-- para que puedas probar la aplicación inmediatamente.

insert into public.stores (
  id, name, slug, whatsapp, logo_url, cover_url, created_by, tagline, accent_color, layout,
  subscription_status, plan_type, current_period_end
)
values (
  '00000000-0000-4000-8000-000000000001',
  'Bar de Prueba',
  'bar-de-prueba',
  '5491123456789',
  null,
  'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1200&q=80',
  null,
  'Pizzas, burgers y cerveza artesanal',
  '#f97316',
  'feed',
  'active',
  'monthly',
  now() + interval '1 year'
)
on conflict (id) do update
  set name = excluded.name,
      slug = excluded.slug,
      whatsapp = excluded.whatsapp,
      cover_url = excluded.cover_url,
      tagline = excluded.tagline,
      accent_color = excluded.accent_color,
      layout = excluded.layout,
      subscription_status = excluded.subscription_status,
      plan_type = excluded.plan_type,
      current_period_end = excluded.current_period_end;

-- Sucursal 1 (Food Truck de Prueba) que hereda el catálogo del Bar de Prueba
insert into public.stores (
  id, name, slug, whatsapp, parent_store_id, logo_url, cover_url, created_by, tagline, accent_color, layout,
  subscription_status, current_period_end
)
values (
  '00000000-0000-4000-8000-000000000002',
  'Bar de Prueba - Food Truck',
  'bar-de-prueba-truck',
  '5491123456789',
  '00000000-0000-4000-8000-000000000001',
  null,
  'https://images.unsplash.com/photo-1565123409695-7b5ef63a2efb?auto=format&fit=crop&w=1200&q=80',
  null,
  'Punto móvil · Burgers y Cervezas al paso',
  '#f97316',
  'feed',
  'active',
  now() + interval '1 year'
)
on conflict (id) do update
  set name = excluded.name,
      slug = excluded.slug,
      parent_store_id = excluded.parent_store_id;

-- Categorías de prueba
insert into public.categories (id, store_id, name, "order") values
  ('c0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'Pizzas',          0),
  ('c0000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Hamburguesas',    1),
  ('c0000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'Para compartir',  2),
  ('c0000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'Cervezas',        3)
on conflict (id) do update
  set name = excluded.name, "order" = excluded."order";

-- Productos de prueba
insert into public.products
  (id, store_id, category_id, name, description, price, photo_url, available, "order")
values
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   'Pizza Muzzarella', 'Salsa de tomate, muzzarella, orégano y aceitunas verdes. 8 porciones.', 9500,
   'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=800&q=75', true, 0),
  ('a0000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   'Pizza Napolitana', 'Muzzarella, rodajas de tomate, ajo y albahaca fresca.', 11200,
   'https://images.unsplash.com/photo-1574071318508-1cdbab80d002?auto=format&fit=crop&w=800&q=75', true, 1),
  ('a0000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
   'Hamburguesa Clásica', 'Medallón de 180 g, cheddar, lechuga, tomate y salsa de la casa. Con papas fritas.', 10800,
   'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=75', true, 0),
  ('a0000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000002',
   'Hamburguesa Doble Bacon', 'Doble medallón, cheddar, panceta crocante y cebolla caramelizada.', 13900,
   'https://images.unsplash.com/photo-1553979459-d2229ba7433b?auto=format&fit=crop&w=800&q=75', true, 1),
  ('a0000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000003',
   'Papas Fritas Cheddar y Bacon', 'Porción abundante de papas rústicas con salsa cheddar y panceta crocante.', 7800,
   'https://images.unsplash.com/photo-1585109649139-366815a0d713?auto=format&fit=crop&w=800&q=75', true, 0),
  ('a0000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000004',
   'Cerveza IPA Artesanal (Pinta)', 'Cerveza rubia de amargor medio con notas cítricas. 500 cc.', 4200,
   'https://images.unsplash.com/photo-1608270191599-52d3a95d4606?auto=format&fit=crop&w=800&q=75', true, 0)
on conflict (id) do update
  set name = excluded.name, price = excluded.price, description = excluded.description;

-- =============================================================================
-- 7. EXTENSIÓN PARA MOTOR DE PLANTILLAS Y ESTILO EDITORIAL (PATRÓN JSONB)
-- =============================================================================

-- 1. Ampliar los layouts permitidos en stores ('feed', 'list', 'grid', 'editorial')
alter table public.stores drop constraint if exists stores_layout_check;
alter table public.stores add constraint stores_layout_check
  check (layout in ('feed', 'list', 'grid', 'editorial'));

-- 2. Agregar columna JSONB para tokens de diseño (fuentes, texturas, impuestos, presets)
alter table public.stores
  add column if not exists theme_config jsonb not null default '{
    "presetId": "urban_bar",
    "fontPair": "modern",
    "bgPattern": "none",
    "priceFormat": "badge",
    "showNetPrice": false,
    "showWatermark": false
  }'::jsonb;

-- Validación de seguridad para evitar que suban un JSON gigante malicioso en theme_config
alter table public.stores drop constraint if exists stores_theme_config_size_check;
alter table public.stores add constraint stores_theme_config_size_check
  check (pg_column_size(theme_config) <= 4096);

-- 3. Agregar subtítulo/horario opcional a las categorías (ej. Menú Ejecutivo de 12 a 15:30hs)
alter table public.categories
  add column if not exists subtitle text check (subtitle is null or char_length(subtitle) <= 180);

-- 4. Agregar etiquetas gastronómicas (badges) a los productos (vegano, sin_tacc, picante, etc.)
alter table public.products
  add column if not exists badges text[] not null default '{}';

-- 1. Restringir badges exclusivamente a valores válidos y máximo 5 etiquetas por plato (Anti-DoS)
alter table public.products drop constraint if exists products_badges_valid_check;
alter table public.products add constraint products_badges_valid_check
  check (
    cardinality(badges) <= 5
    and badges <@ array['vegano', 'vegetariano', 'sin_tacc', 'picante', 'destacado']::text[]
  );

-- 2. Blindaje Anti-SSRF y Anti-XSS en todas las columnas de URLs (solo HTTPS permitido)
alter table public.stores drop constraint if exists stores_urls_https_check;
alter table public.stores add constraint stores_urls_https_check
  check (
    (logo_url is null or (logo_url ~ '^https://[^\s]+$' and char_length(logo_url) <= 500))
    and (cover_url is null or (cover_url ~ '^https://[^\s]+$' and char_length(cover_url) <= 500))
  );

alter table public.products drop constraint if exists products_urls_https_check;
alter table public.products add constraint products_urls_https_check
  check (
    (photo_url is null or (photo_url ~ '^https://[^\s]+$' and char_length(photo_url) <= 500))
    and (video_url is null or (video_url ~ '^https://[^\s]+$' and char_length(video_url) <= 500))
  );

-- =============================================================================
-- 8. MENÚ PRINCIPAL ESTILO INSTAGRAM (MURO DE PROMOS CON AUTODESTRUCCIÓN 15 DÍAS)
-- =============================================================================

create table if not exists public.promo_posts (
  id              uuid primary key default gen_random_uuid(),
  store_id        uuid references public.stores (id) on delete cascade,
  store_name      text not null check (char_length(store_name) between 2 and 80),
  store_slug      text,
  store_whatsapp  text not null check (store_whatsapp ~ '^[0-9]{8,15}$'),
  store_logo_url  text check (store_logo_url is null or (store_logo_url ~ '^https://[^\s]+$' and char_length(store_logo_url) <= 500)),
  image_url       text not null check (image_url ~ '^https://[^\s]+$' and char_length(image_url) <= 500),
  storage_path    text,
  caption         text not null check (char_length(caption) between 1 and 500),
  promo_price     numeric(12, 2) check (promo_price is null or promo_price >= 0),
  badge_text      text check (badge_text is null or char_length(badge_text) <= 30),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default (now() + interval '15 days')
);

create index if not exists promo_posts_expires_at_idx on public.promo_posts (expires_at desc);
create index if not exists promo_posts_created_at_idx on public.promo_posts (created_at desc);
create index if not exists promo_posts_store_id_idx on public.promo_posts (store_id);

alter table public.promo_posts enable row level security;

revoke all on table public.promo_posts from anon, authenticated;
grant select on table public.promo_posts to anon, authenticated, service_role;
grant all on table public.promo_posts to service_role;

-- Solo se pueden leer las publicaciones que aún NO cumplieron sus 15 días de vida
drop policy if exists "promo_posts: lectura publica vigentes" on public.promo_posts;
create policy "promo_posts: lectura publica vigentes" on public.promo_posts
  for select to anon, authenticated
  using (expires_at > now());

-- Función SQL de limpieza automática de publicaciones vencidas (> 15 días)
create or replace function public.cleanup_expired_promo_posts()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  deleted_count int := 0;
begin
  with deleted as (
    delete from public.promo_posts
     where expires_at <= now()
    returning id, storage_path
  )
  select count(*) into deleted_count from deleted;

  return deleted_count;
end;
$$;

-- Datos iniciales de ejemplo para el Menú Principal (/menu-principal)
insert into public.promo_posts (
  id, store_id, store_name, store_slug, store_whatsapp, store_logo_url,
  image_url, caption, promo_price, badge_text, created_at, expires_at
)
values
  (
    'f0000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000001',
    'Bar de Prueba',
    'bar-de-prueba',
    '5491123456789',
    null,
    'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=1080&q=80',
    '🔥 2x1 en Hamburguesa Doble Bacon + Papas Cheddar todos los Miércoles y Jueves. ¡Hacé tu pedido directo por WhatsApp!',
    15900,
    '2x1 BURGERS',
    now() - interval '1 day',
    now() + interval '14 days'
  ),
  (
    'f0000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000002',
    'Bar de Prueba - Food Truck',
    'bar-de-prueba-truck',
    '5491123456789',
    null,
    'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1080&q=80',
    '🍕 Promo Noche de Pizzas: 1 Napolitana Grande + 1 Muzzarella + 2 Pintas de IPA Artesanal Tirada.',
    22500,
    'COMBO AMIGOS',
    now() - interval '2 days',
    now() + interval '13 days'
  )
on conflict (id) do update
  set caption = excluded.caption,
      promo_price = excluded.promo_price,
      badge_text = excluded.badge_text,
      expires_at = excluded.expires_at;

-- =============================================================================
-- 9. ARQUITECTURA V4: FREEMIUM + PAGOS ATÓMICOS + MAPA GHIBLI + MÉTRICAS + QUÉ HACEMOS
-- =============================================================================

alter table public.stores drop constraint if exists stores_plan_type_check;
alter table public.stores
  add constraint stores_plan_type_check
  check (plan_type is null or plan_type in ('free', 'trial', 'monthly', 'yearly'));

alter table public.stores alter column subscription_status set default 'active';
alter table public.stores alter column plan_type set default 'free';
alter table public.stores drop constraint if exists stores_mp_payment_id_key;

create or replace function public.expire_overdue_subscriptions()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int := 0;
begin
  with expired as (
    update public.stores
       set subscription_status = 'active',
           plan_type = 'free',
           current_period_end = null
     where parent_store_id is null
       and plan_type in ('trial', 'monthly', 'yearly')
       and current_period_end is not null
       and current_period_end <= now()
    returning id
  )
  select count(*) into v_count from expired;
  return v_count;
end;
$$;

alter table public.stores drop constraint if exists stores_slug_not_reserved;
alter table public.stores add constraint stores_slug_not_reserved
  check (slug not in (
    'demo', 'demo-truck', 'admin', 'login', 'api', 'auth', 'p',
    'menu-principal', 'explorar', 'promos', 'mapa', 'que-hacemos', 'gestionar', 'marketing'
  ));

create or replace function public.current_user_has_active_store()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.stores s
    where s.created_by = (select auth.uid())
      and s.parent_store_id is null
  );
$$;

create or replace function public.is_store_owner_active(sid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.stores s
    left join public.stores p on p.id = s.parent_store_id
    where s.id = sid
      and s.created_by = (select auth.uid())
      and (
        s.parent_store_id is null
        or (
          p.subscription_status = 'active'
          and p.plan_type in ('monthly', 'yearly')
          and p.current_period_end is not null
          and p.current_period_end > now()
        )
      )
  );
$$;

create or replace function public.protect_stores_billing_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := coalesce(
    current_setting('request.jwt.claim.role', true),
    (auth.role())::text,
    ''
  );
begin
  if jwt_role in ('authenticated', 'anon') then
    if TG_OP = 'INSERT' then
      NEW.subscription_status := 'active';
      NEW.plan_type := case when NEW.parent_store_id is null then 'free' else null end;
      NEW.trial_end := null;
      NEW.current_period_end := null;
      NEW.mp_payment_id := null;
      NEW.mp_preference_id := null;
      NEW.mp_merchant_order_id := null;
      NEW.extra_branches_purchased := 0;
    elsif TG_OP = 'UPDATE' then
      if (NEW.subscription_status is distinct from OLD.subscription_status) or
         (NEW.plan_type is distinct from OLD.plan_type) or
         (NEW.trial_end is distinct from OLD.trial_end) or
         (NEW.current_period_end is distinct from OLD.current_period_end) or
         (NEW.mp_payment_id is distinct from OLD.mp_payment_id) or
         (NEW.mp_preference_id is distinct from OLD.mp_preference_id) or
         (NEW.mp_merchant_order_id is distinct from OLD.mp_merchant_order_id) or
         (NEW.extra_branches_purchased is distinct from OLD.extra_branches_purchased) then
        raise exception 'Acceso denegado: No está permitido modificar columnas de facturación directamente.';
      end if;
    end if;
  end if;
  return NEW;
end;
$$;

create or replace function public.check_store_branch_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  parent_extra int := 0;
  parent_owner uuid := null;
  parent_parent uuid := null;
  parent_status text := null;
  parent_plan text := null;
  parent_period_end timestamptz := null;
  current_count int := 0;
  jwt_role text := coalesce(
    current_setting('request.jwt.claim.role', true),
    (auth.role())::text,
    ''
  );
begin
  if NEW.parent_store_id is not null then
    if TG_OP = 'UPDATE' and NEW.parent_store_id = OLD.parent_store_id then
      return NEW;
    end if;
    if NEW.parent_store_id = NEW.id then
      raise exception 'Operación inválida: Un negocio no puede depender de sí mismo.';
    end if;

    select coalesce(extra_branches_purchased, 0), created_by, parent_store_id,
           subscription_status, plan_type, current_period_end
      into parent_extra, parent_owner, parent_parent,
           parent_status, parent_plan, parent_period_end
      from public.stores
     where id = NEW.parent_store_id;

    if not found then
      raise exception 'El negocio principal especificado no existe.';
    end if;
    if parent_parent is not null then
      raise exception 'No se permite anidar sucursales dentro de otra sucursal.';
    end if;
    if jwt_role in ('authenticated', 'anon') and (parent_owner is null or parent_owner is distinct from (select auth.uid())) then
      raise exception 'Acceso denegado: El negocio principal no pertenece a tu cuenta.';
    end if;
    if jwt_role in ('authenticated', 'anon') then
      if parent_status <> 'active'
         or coalesce(parent_plan, 'free') not in ('monthly', 'yearly')
         or (parent_period_end is not null and parent_period_end <= now()) then
        raise exception 'Tu primer negocio es gratuito. Para sumar más negocios activá el Plan Mensual o Anual.';
      end if;
    end if;

    select count(*) into current_count from public.stores where parent_store_id = NEW.parent_store_id;
    if current_count >= (2 + parent_extra) then
      raise exception 'Límite de negocios alcanzado (% de % adicionales). Adquirí un cupo extra desde Facturación para continuar.', current_count, (2 + parent_extra);
    end if;
  end if;
  return NEW;
end;
$$;

grant select (
  id, name, slug, whatsapp, logo_url, cover_url, tagline,
  location, category_tag,
  accent_color, layout, theme, bg_color, button_style,
  theme_config, subscription_status, plan_type, current_period_end,
  parent_store_id
) on table public.stores to anon;

create table if not exists public.billing_payments (
  payment_id          text primary key,
  store_id            uuid references public.stores(id) on delete set null,
  plan_type           text not null check (plan_type in ('monthly', 'yearly', 'extra_branch')),
  status              text not null check (status in ('approved', 'refunded', 'charged_back')),
  amount              numeric(12, 2) not null check (amount >= 0),
  currency            text not null default 'ARS',
  payer_email         text,
  external_reference  text,
  processed_at        timestamptz not null default now(),
  revoked_at          timestamptz
);

create index if not exists billing_payments_store_id_idx on public.billing_payments (store_id, processed_at desc);
alter table public.billing_payments enable row level security;
revoke all on table public.billing_payments from anon, authenticated;
grant all on table public.billing_payments to service_role;

create or replace function public.apply_approved_mp_payment(
  p_payment_id text,
  p_store_id uuid,
  p_plan text,
  p_amount numeric,
  p_currency text,
  p_payer_email text default null,
  p_external_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores%rowtype;
  v_event_key text := 'mp-payment-' || p_payment_id || '-approved';
  v_days int;
  v_base_time timestamptz;
  v_new_period_end timestamptz;
  v_next_extra int;
begin
  if p_plan not in ('monthly', 'yearly', 'extra_branch') then
    raise exception 'Plan inválido: %', p_plan;
  end if;

  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'store_not_found');
  end if;

  if exists (select 1 from public.billing_payments where payment_id = p_payment_id)
     or exists (select 1 from public.mp_webhook_events where id = v_event_key) then
    return jsonb_build_object(
      'applied', false,
      'already_processed', true,
      'slug', v_store.slug,
      'subscription_status', v_store.subscription_status,
      'plan_type', v_store.plan_type,
      'current_period_end', v_store.current_period_end,
      'extra_branches_purchased', v_store.extra_branches_purchased
    );
  end if;

  insert into public.mp_webhook_events (id, topic)
  values (v_event_key, 'payment.approved.' || p_plan)
  on conflict (id) do nothing;

  insert into public.billing_payments (
    payment_id, store_id, plan_type, status, amount, currency, payer_email, external_reference
  ) values (
    p_payment_id, p_store_id, p_plan, 'approved', p_amount, p_currency, p_payer_email, p_external_ref
  );

  if p_plan = 'extra_branch' then
    v_next_extra := coalesce(v_store.extra_branches_purchased, 0) + 1;
    update public.stores set extra_branches_purchased = v_next_extra where id = p_store_id;
    return jsonb_build_object(
      'applied', true,
      'plan_type', 'extra_branch',
      'slug', v_store.slug,
      'extra_branches_purchased', v_next_extra
    );
  end if;

  v_days := case when p_plan = 'yearly' then 365 else 30 end;
  v_base_time := greatest(now(), coalesce(v_store.current_period_end, now()));
  v_new_period_end := v_base_time + make_interval(days => v_days);

  update public.stores
     set subscription_status = 'active',
         plan_type = p_plan,
         mp_payment_id = p_payment_id,
         current_period_end = v_new_period_end
   where id = p_store_id;

  return jsonb_build_object(
    'applied', true,
    'slug', v_store.slug,
    'subscription_status', 'active',
    'plan_type', p_plan,
    'current_period_end', v_new_period_end,
    'extra_branches_purchased', v_store.extra_branches_purchased
  );
end;
$$;

create or replace function public.revoke_mp_payment(
  p_payment_id text,
  p_store_id uuid,
  p_plan text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store public.stores%rowtype;
  v_event_key text := 'mp-payment-' || p_payment_id || '-' || p_reason;
  v_days int;
  v_next_end timestamptz;
begin
  select * into v_store from public.stores where id = p_store_id for update;
  if not found then
    return jsonb_build_object('revoked', false, 'reason', 'store_not_found');
  end if;

  if exists (select 1 from public.mp_webhook_events where id = v_event_key) then
    return jsonb_build_object('revoked', false, 'already_processed', true, 'slug', v_store.slug);
  end if;

  insert into public.mp_webhook_events (id, topic) values (v_event_key, 'payment.' || p_reason);

  update public.billing_payments
     set status = case when p_reason = 'charged_back' then 'charged_back' else 'refunded' end,
         revoked_at = now()
   where payment_id = p_payment_id;

  if p_plan = 'extra_branch' then
    update public.stores
       set extra_branches_purchased = greatest(0, coalesce(extra_branches_purchased, 0) - 1)
     where id = p_store_id;
  else
    v_days := case when p_plan = 'yearly' then 365 else 30 end;
    if v_store.current_period_end is not null and (v_store.current_period_end - make_interval(days => v_days)) > now() then
      v_next_end := v_store.current_period_end - make_interval(days => v_days);
      update public.stores set current_period_end = v_next_end where id = p_store_id;
    else
      update public.stores
         set subscription_status = 'active',
             plan_type = 'free',
             current_period_end = null
       where id = p_store_id;
    end if;
  end if;

  return jsonb_build_object('revoked', true, 'slug', v_store.slug);
end;
$$;

revoke all on function public.apply_approved_mp_payment(text, uuid, text, numeric, text, text, text) from public, anon, authenticated;
grant execute on function public.apply_approved_mp_payment(text, uuid, text, numeric, text, text, text) to service_role;
revoke all on function public.revoke_mp_payment(text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.revoke_mp_payment(text, uuid, text, text) to service_role;

create table if not exists public.store_visits (
  id            uuid primary key default gen_random_uuid(),
  store_id      uuid not null references public.stores(id) on delete cascade,
  visited_at    timestamptz not null default now(),
  timezone      text not null default 'America/Argentina/Buenos_Aires' check (char_length(timezone) between 2 and 64),
  local_date    date not null default current_date,
  local_hour    smallint not null check (local_hour between 0 and 23),
  visitor_hash  text not null check (char_length(visitor_hash) between 8 and 128)
);

create index if not exists store_visits_store_date_idx on public.store_visits (store_id, local_date desc);
create index if not exists store_visits_visited_at_idx on public.store_visits (visited_at desc);
create index if not exists store_visits_store_hour_idx on public.store_visits (store_id, local_hour);
alter table public.store_visits enable row level security;
revoke all on table public.store_visits from anon, authenticated;
grant all on table public.store_visits to service_role;

create table if not exists public.gastro_map_markers (
  id          uuid primary key default gen_random_uuid(),
  lat         double precision not null check (lat between -90 and 90),
  lng         double precision not null check (lng between -180 and 180),
  food_type   text not null check (food_type in (
    'ramen', 'burger', 'pizza', 'sushi', 'beer', 'coffee', 'cake', 'onigiri', 'taco', 'salad'
  )),
  title       text not null check (char_length(title) between 1 and 80),
  note        text check (note is null or char_length(note) <= 220),
  store_id    uuid references public.stores(id) on delete set null,
  store_slug  text,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index if not exists gastro_map_markers_coords_idx on public.gastro_map_markers (lat, lng);
alter table public.gastro_map_markers enable row level security;
revoke all on table public.gastro_map_markers from anon, authenticated;
grant select on table public.gastro_map_markers to anon, authenticated, service_role;
grant all on table public.gastro_map_markers to service_role;

drop policy if exists "gastro_map_markers: lectura publica" on public.gastro_map_markers;
create policy "gastro_map_markers: lectura publica" on public.gastro_map_markers
  for select to anon, authenticated
  using (true);

create or replace function public.all_https_urls(urls text[])
returns boolean
language sql
immutable
as $$
  select coalesce(bool_and(u ~ '^https://[^\s]+$' and char_length(u) <= 500), true)
  from unnest(urls) as u;
$$;

create table if not exists public.admin_feed_posts (
  id            uuid primary key default gen_random_uuid(),
  title         text check (title is null or char_length(title) <= 120),
  content       text not null check (char_length(content) between 1 and 1500),
  image_urls    text[] not null default '{}' check (cardinality(image_urls) <= 3 and public.all_https_urls(image_urls)),
  storage_paths text[] not null default '{}' check (cardinality(storage_paths) <= 3),
  author_label  text not null default 'Carta App' check (char_length(author_label) between 1 and 60),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);

create index if not exists admin_feed_posts_created_at_idx on public.admin_feed_posts (created_at desc);
alter table public.admin_feed_posts enable row level security;
revoke all on table public.admin_feed_posts from anon, authenticated;
grant select on table public.admin_feed_posts to anon, authenticated, service_role;
grant all on table public.admin_feed_posts to service_role;

drop policy if exists "admin_feed_posts: lectura publica" on public.admin_feed_posts;
create policy "admin_feed_posts: lectura publica" on public.admin_feed_posts
  for select to anon, authenticated
  using (true);

-- =============================================================================
-- 10. ROTACIÓN AVANZADA DE PUBLICACIONES (EXPLORAR + ¿QUÉ HACEMOS?) Y TICKETS DE LOCALES
-- =============================================================================

alter table public.admin_feed_posts
  add column if not exists store_id uuid references public.stores(id) on delete set null,
  add column if not exists store_name text check (store_name is null or char_length(store_name) <= 80),
  add column if not exists store_slug text check (store_slug is null or char_length(store_slug) <= 60),
  add column if not exists store_whatsapp text check (store_whatsapp is null or store_whatsapp ~ '^[0-9]{8,15}$'),
  add column if not exists store_logo_url text check (store_logo_url is null or (store_logo_url ~ '^https://[^\s]+$' and char_length(store_logo_url) <= 500)),
  add column if not exists cta_label text check (cta_label is null or char_length(cta_label) <= 40),
  add column if not exists badge_text text check (badge_text is null or char_length(badge_text) <= 30),
  add column if not exists promo_price numeric(12, 2) check (promo_price is null or promo_price >= 0),
  add column if not exists is_pinned boolean not null default false,
  add column if not exists is_active boolean not null default true,
  add column if not exists sort_order int not null default 0,
  add column if not exists updated_at timestamptz not null default now();

create index if not exists admin_feed_posts_rotation_idx
  on public.admin_feed_posts (is_active, is_pinned desc, sort_order asc, created_at desc);

create index if not exists admin_feed_posts_store_id_idx
  on public.admin_feed_posts (store_id);

drop policy if exists "admin_feed_posts: lectura publica" on public.admin_feed_posts;
create policy "admin_feed_posts: lectura publica" on public.admin_feed_posts
  for select to anon, authenticated
  using (is_active = true);

alter table public.promo_posts
  add column if not exists is_pinned boolean not null default false,
  add column if not exists is_active boolean not null default true,
  add column if not exists sort_order int not null default 0;

create index if not exists promo_posts_rotation_idx
  on public.promo_posts (is_active, expires_at desc, is_pinned desc, sort_order asc, created_at desc);

drop policy if exists "promo_posts: lectura publica vigentes" on public.promo_posts;
create policy "promo_posts: lectura publica vigentes" on public.promo_posts
  for select to anon, authenticated
  using (is_active = true and expires_at > now());

create table if not exists public.publication_requests (
  id                  uuid primary key default gen_random_uuid(),
  store_id            uuid not null references public.stores(id) on delete cascade,
  created_by          uuid not null references auth.users(id) on delete cascade default auth.uid(),
  target_feed         text not null default 'explorar'
    check (target_feed in ('explorar', 'que_hacemos', 'ambos')),
  title               text check (title is null or char_length(title) <= 120),
  caption             text not null check (char_length(caption) between 1 and 1000),
  image_urls          text[] not null default '{}'
    check (cardinality(image_urls) between 1 and 3 and public.all_https_urls(image_urls)),
  storage_paths       text[] not null default '{}'
    check (cardinality(storage_paths) <= 3),
  promo_price         numeric(12, 2) check (promo_price is null or promo_price >= 0),
  badge_text          text check (badge_text is null or char_length(badge_text) <= 30),
  status              text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  admin_notes         text check (admin_notes is null or char_length(admin_notes) <= 500),
  reviewed_at         timestamptz,
  reviewed_by         uuid references auth.users(id) on delete set null,
  published_promo_id  uuid references public.promo_posts(id) on delete set null,
  published_feed_id   uuid references public.admin_feed_posts(id) on delete set null,
  created_at          timestamptz not null default now()
);

create index if not exists publication_requests_status_created_idx
  on public.publication_requests (status, created_at desc);

create index if not exists publication_requests_owner_created_idx
  on public.publication_requests (created_by, created_at desc);

create index if not exists publication_requests_store_id_idx
  on public.publication_requests (store_id);

create index if not exists publication_requests_published_promo_idx
  on public.publication_requests (published_promo_id);

create index if not exists publication_requests_published_feed_idx
  on public.publication_requests (published_feed_id);

alter table public.publication_requests enable row level security;

revoke all on table public.publication_requests from anon, authenticated;
grant select, insert, delete on table public.publication_requests to authenticated;
grant all on table public.publication_requests to service_role;

drop policy if exists "publication_requests: lectura del dueño" on public.publication_requests;
create policy "publication_requests: lectura del dueño" on public.publication_requests
  for select to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists "publication_requests: alta del dueño" on public.publication_requests;
create policy "publication_requests: alta del dueño" on public.publication_requests
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.is_store_owner(store_id)
    and status = 'pending'
    and reviewed_at is null
    and reviewed_by is null
    and published_promo_id is null
    and published_feed_id is null
  );

drop policy if exists "publication_requests: cancelar pendiente del dueño" on public.publication_requests;
create policy "publication_requests: cancelar pendiente del dueño" on public.publication_requests
  for delete to authenticated
  using (created_by = (select auth.uid()) and status = 'pending');

create or replace function public.all_https_urls(urls text[])
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(bool_and(u ~ '^https://[^\s]+$' and char_length(u) <= 500), true)
  from unnest(urls) as u;
$$;

revoke all on function public.cleanup_expired_promo_posts() from public, anon, authenticated;
grant execute on function public.cleanup_expired_promo_posts() to service_role;

revoke all on function public.expire_overdue_subscriptions() from public, anon, authenticated;
grant execute on function public.expire_overdue_subscriptions() to service_role;

revoke all on function public.current_user_has_active_store() from public, anon;
grant execute on function public.current_user_has_active_store() to authenticated, service_role;

revoke all on function public.is_store_owner(uuid) from public, anon;
grant execute on function public.is_store_owner(uuid) to authenticated, service_role;

revoke all on function public.is_store_owner_active(uuid) from public, anon;
grant execute on function public.is_store_owner_active(uuid) to authenticated, service_role;

create index if not exists admin_feed_posts_created_by_idx on public.admin_feed_posts (created_by);
create index if not exists publication_requests_reviewed_by_idx on public.publication_requests (reviewed_by);
create index if not exists gastro_map_markers_store_id_idx on public.gastro_map_markers (store_id);
create index if not exists gastro_map_markers_created_by_idx on public.gastro_map_markers (created_by);

-- =============================================================================
-- 11. TIPO DE NEGOCIO (LOCAL vs FOOD TRUCK), PIN DEL DUEÑO Y EVENTOS EN PASEO GASTRONÓMICO
-- =============================================================================

alter table public.stores
  add column if not exists business_type text not null default 'local';

alter table public.stores drop constraint if exists stores_business_type_check;
alter table public.stores add constraint stores_business_type_check
  check (business_type in ('local', 'food_truck'));

grant select (
  id, name, slug, whatsapp, logo_url, cover_url, tagline,
  location, category_tag, business_type,
  accent_color, layout, theme, bg_color, button_style,
  theme_config, subscription_status, plan_type, current_period_end,
  parent_store_id
) on table public.stores to anon;

alter table public.gastro_map_markers
  add column if not exists owner_managed boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists gastro_map_markers_owner_store_uidx
  on public.gastro_map_markers (store_id)
  where owner_managed = true and store_id is not null;

create table if not exists public.gastro_events (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 2 and 100),
  description   text check (description is null or char_length(description) <= 400),
  address_label text check (address_label is null or char_length(address_label) <= 120),
  lat           double precision not null check (lat between -90 and 90),
  lng           double precision not null check (lng between -180 and 180),
  starts_at     timestamptz,
  ends_at       timestamptz,
  is_active     boolean not null default true,
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);

create index if not exists gastro_events_active_coords_idx on public.gastro_events (is_active, created_at desc);
create index if not exists gastro_events_created_by_idx on public.gastro_events (created_by);

alter table public.gastro_events enable row level security;
revoke all on table public.gastro_events from anon, authenticated;
grant select on table public.gastro_events to anon, authenticated, service_role;
grant all on table public.gastro_events to service_role;

drop policy if exists "gastro_events: lectura publica activos" on public.gastro_events;
create policy "gastro_events: lectura publica activos" on public.gastro_events
  for select to anon, authenticated
  using (is_active = true);

create table if not exists public.gastro_event_participants (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.gastro_events(id) on delete cascade,
  store_id    uuid not null references public.stores(id) on delete cascade,
  note        text check (note is null or char_length(note) <= 160),
  joined_by   uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (event_id, store_id)
);

create index if not exists gastro_event_participants_event_idx on public.gastro_event_participants (event_id, created_at asc);
create index if not exists gastro_event_participants_store_idx on public.gastro_event_participants (store_id);
create index if not exists gastro_event_participants_joined_by_idx on public.gastro_event_participants (joined_by);

alter table public.gastro_event_participants enable row level security;
revoke all on table public.gastro_event_participants from anon, authenticated;
grant select on table public.gastro_event_participants to anon, authenticated, service_role;
grant insert, delete on table public.gastro_event_participants to authenticated;
grant all on table public.gastro_event_participants to service_role;

drop policy if exists "gastro_event_participants: lectura publica" on public.gastro_event_participants;
create policy "gastro_event_participants: lectura publica" on public.gastro_event_participants
  for select to anon, authenticated
  using (true);

drop policy if exists "gastro_event_participants: adherir propio local" on public.gastro_event_participants;
create policy "gastro_event_participants: adherir propio local" on public.gastro_event_participants
  for insert to authenticated
  with check (
    public.is_store_owner(store_id)
    and joined_by = (select auth.uid())
    and exists (
      select 1 from public.gastro_events e
      where e.id = event_id and e.is_active = true
    )
  );

drop policy if exists "gastro_event_participants: retirar propio local" on public.gastro_event_participants;
create policy "gastro_event_participants: retirar propio local" on public.gastro_event_participants
  for delete to authenticated
  using (public.is_store_owner(store_id));

-- =============================================================================
-- 12. MODERACIÓN ANTI-TROLLEO: SOLICITUDES DE UBICACIÓN EN EL MAPA Y ADHESIÓN A EVENTOS
-- =============================================================================

revoke insert on table public.gastro_event_participants from authenticated;
drop policy if exists "gastro_event_participants: adherir propio local" on public.gastro_event_participants;

create table if not exists public.map_pin_requests (
  id               uuid primary key default gen_random_uuid(),
  store_id         uuid not null references public.stores(id) on delete cascade,
  created_by       uuid not null references auth.users(id) on delete cascade default auth.uid(),
  request_type     text not null default 'pin'
    check (request_type in ('pin', 'event_join')),
  lat              double precision check (lat is null or (lat between -90 and 90)),
  lng              double precision check (lng is null or (lng between -180 and 180)),
  food_type        text check (food_type is null or food_type in (
    'ramen', 'burger', 'pizza', 'sushi', 'beer', 'coffee', 'cake', 'onigiri', 'taco', 'salad'
  )),
  title            text check (title is null or char_length(title) <= 80),
  note             text check (note is null or char_length(note) <= 220),
  event_id         uuid references public.gastro_events(id) on delete cascade,
  remove_loose_pin boolean not null default false,
  contact_whatsapp text not null check (contact_whatsapp ~ '^[0-9]{8,15}$'),
  status           text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  admin_notes      text check (admin_notes is null or char_length(admin_notes) <= 500),
  reviewed_at      timestamptz,
  reviewed_by      uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  constraint map_pin_requests_payload_check check (
    (request_type = 'pin' and lat is not null and lng is not null and food_type is not null)
    or
    (request_type = 'event_join' and event_id is not null)
  )
);

create index if not exists map_pin_requests_status_created_idx on public.map_pin_requests (status, created_at desc);
create index if not exists map_pin_requests_owner_created_idx on public.map_pin_requests (created_by, created_at desc);
create index if not exists map_pin_requests_store_id_idx on public.map_pin_requests (store_id);
create index if not exists map_pin_requests_event_id_idx on public.map_pin_requests (event_id);
create index if not exists map_pin_requests_reviewed_by_idx on public.map_pin_requests (reviewed_by);

alter table public.map_pin_requests enable row level security;
revoke all on table public.map_pin_requests from anon, authenticated;
grant select, insert, delete on table public.map_pin_requests to authenticated;
grant all on table public.map_pin_requests to service_role;

drop policy if exists "map_pin_requests: lectura del dueño" on public.map_pin_requests;
create policy "map_pin_requests: lectura del dueño" on public.map_pin_requests
  for select to authenticated
  using (created_by = (select auth.uid()));

drop policy if exists "map_pin_requests: alta del dueño" on public.map_pin_requests;
create policy "map_pin_requests: alta del dueño" on public.map_pin_requests
  for insert to authenticated
  with check (
    created_by = (select auth.uid())
    and public.is_store_owner(store_id)
    and status = 'pending'
    and reviewed_at is null
    and reviewed_by is null
  );

drop policy if exists "map_pin_requests: cancelar pendiente del dueño" on public.map_pin_requests;
create policy "map_pin_requests: cancelar pendiente del dueño" on public.map_pin_requests
  for delete to authenticated
  using (created_by = (select auth.uid()) and status = 'pending');

-- =============================================================================
-- 13. OPTIMIZACIÓN DE RENDIMIENTO: SEPARACIÓN RLS, ÍNDICES COMPUESTOS Y RPCS SQL
-- =============================================================================

drop policy if exists "categories: escritura del dueño" on public.categories;
drop policy if exists "categories: alta del dueño" on public.categories;
drop policy if exists "categories: edicion del dueño" on public.categories;
drop policy if exists "categories: baja del dueño" on public.categories;

create policy "categories: alta del dueño" on public.categories
  for insert to authenticated
  with check (public.is_store_owner_active(store_id));

create policy "categories: edicion del dueño" on public.categories
  for update to authenticated
  using (public.is_store_owner_active(store_id))
  with check (public.is_store_owner_active(store_id));

create policy "categories: baja del dueño" on public.categories
  for delete to authenticated
  using (public.is_store_owner_active(store_id));

drop policy if exists "products: escritura del dueño" on public.products;
drop policy if exists "products: alta del dueño" on public.products;
drop policy if exists "products: edicion del dueño" on public.products;
drop policy if exists "products: baja del dueño" on public.products;

create policy "products: alta del dueño" on public.products
  for insert to authenticated
  with check (public.is_store_owner_active(store_id));

create policy "products: edicion del dueño" on public.products
  for update to authenticated
  using (public.is_store_owner_active(store_id))
  with check (public.is_store_owner_active(store_id));

create policy "products: baja del dueño" on public.products
  for delete to authenticated
  using (public.is_store_owner_active(store_id));

create index if not exists products_category_store_idx
  on public.products (category_id, store_id);

create index if not exists products_store_available_order_idx
  on public.products (store_id, "order")
  where available = true;

create index if not exists store_visits_dedup_idx
  on public.store_visits (store_id, visitor_hash, visited_at desc);

create or replace function public.record_store_visit(
  p_store_id uuid,
  p_timezone text,
  p_local_date date,
  p_local_hour smallint,
  p_visitor_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (
    select 1
    from public.store_visits
    where store_id = p_store_id
      and visitor_hash = p_visitor_hash
      and visited_at >= (now() - interval '20 minutes')
  ) then
    return false;
  end if;

  insert into public.store_visits (
    store_id, visited_at, timezone, local_date, local_hour, visitor_hash
  ) values (
    p_store_id, now(), p_timezone, p_local_date, p_local_hour, p_visitor_hash
  );

  return true;
end;
$$;

revoke all on function public.record_store_visit(uuid, text, date, smallint, text) from public, anon, authenticated;
grant execute on function public.record_store_visit(uuid, text, date, smallint, text) to service_role;

create or replace function public.batch_reorder_posts(
  p_target text,
  p_ids uuid[]
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated int := 0;
begin
  if p_ids is null or cardinality(p_ids) = 0 then
    return 0;
  end if;

  if p_target = 'admin_feed_posts' then
    with ord as (
      select id, (idx - 1)::int as next_order
      from unnest(p_ids) with ordinality as u(id, idx)
    ),
    upd as (
      update public.admin_feed_posts p
         set sort_order = ord.next_order,
             updated_at = now()
        from ord
       where p.id = ord.id
      returning p.id
    )
    select count(*) into v_updated from upd;
  elsif p_target = 'promo_posts' then
    with ord as (
      select id, (idx - 1)::int as next_order
      from unnest(p_ids) with ordinality as u(id, idx)
    ),
    upd as (
      update public.promo_posts p
         set sort_order = ord.next_order
        from ord
       where p.id = ord.id
      returning p.id
    )
    select count(*) into v_updated from upd;
  else
    raise exception 'Tabla destino inválida para reordenamiento: %', p_target;
  end if;

  return v_updated;
end;
$$;

revoke all on function public.batch_reorder_posts(text, uuid[]) from public, anon, authenticated;
grant execute on function public.batch_reorder_posts(text, uuid[]) to service_role;

create or replace function public.get_admin_traffic_summary(p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with filtered as (
    select store_id,
           local_date::text as day_key,
           local_hour,
           coalesce(nullif(timezone, ''), 'America/Argentina/Buenos_Aires') as tz_key,
           visitor_hash
    from public.store_visits
    where visited_at >= p_since
  ),
  store_totals as (
    select store_id,
           count(*)::int as total_visits,
           count(distinct visitor_hash)::int as unique_visitors
    from filtered
    group by store_id
  ),
  store_days as (
    select store_id, jsonb_object_agg(day_key, cnt) as by_day
    from (select store_id, day_key, count(*)::int as cnt from filtered group by store_id, day_key) d
    group by store_id
  ),
  store_hours as (
    select store_id, jsonb_object_agg(local_hour::text, cnt) as by_hour
    from (select store_id, local_hour, count(*)::int as cnt from filtered where local_hour between 0 and 23 group by store_id, local_hour) h
    group by store_id
  ),
  store_tz as (
    select store_id, jsonb_object_agg(tz_key, cnt) as by_tz
    from (select store_id, tz_key, count(*)::int as cnt from filtered group by store_id, tz_key) t
    group by store_id
  ),
  per_store as (
    select coalesce(
      jsonb_object_agg(
        st.store_id::text,
        jsonb_build_object(
          'totalVisits', st.total_visits,
          'uniqueVisitors', st.unique_visitors,
          'byDay', coalesce(sd.by_day, '{}'::jsonb),
          'byHour', coalesce(sh.by_hour, '{}'::jsonb),
          'byTimezone', coalesce(stz.by_tz, '{}'::jsonb)
        )
      ),
      '{}'::jsonb
    ) as stores_map
    from store_totals st
    left join store_days sd using (store_id)
    left join store_hours sh using (store_id)
    left join store_tz stz using (store_id)
  ),
  g_totals as (
    select count(*)::int as total_visits,
           count(distinct visitor_hash)::int as unique_visitors
    from filtered
  ),
  g_days as (
    select coalesce(jsonb_object_agg(day_key, cnt), '{}'::jsonb) as by_day
    from (select day_key, count(*)::int as cnt from filtered group by day_key) d
  ),
  g_hours as (
    select coalesce(jsonb_object_agg(local_hour::text, cnt), '{}'::jsonb) as by_hour
    from (select local_hour, count(*)::int as cnt from filtered where local_hour between 0 and 23 group by local_hour) h
  ),
  g_tz as (
    select coalesce(jsonb_object_agg(tz_key, cnt), '{}'::jsonb) as by_tz
    from (select tz_key, count(*)::int as cnt from filtered group by tz_key) t
  )
  select jsonb_build_object(
    'global', jsonb_build_object(
      'totalVisits', (select total_visits from g_totals),
      'uniqueVisitors', (select unique_visitors from g_totals),
      'byDay', (select by_day from g_days),
      'byHour', (select by_hour from g_hours),
      'byTimezone', (select by_tz from g_tz)
    ),
    'byStore', (select stores_map from per_store)
  );
$$;

revoke all on function public.get_admin_traffic_summary(timestamptz) from public, anon, authenticated;
grant execute on function public.get_admin_traffic_summary(timestamptz) to service_role;

-- =============================================================================
-- ¡FIN DEL SCRIPT! Todo configurado y blindado exitosamente.
-- =============================================================================
