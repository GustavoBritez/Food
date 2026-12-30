-- =============================================================================
-- CARTA APP · MIGRACIÓN V4: FREEMIUM + SEGURIDAD PAGOS + MAPA GHIBLI + MÉTRICAS + QUÉ HACEMOS
-- =============================================================================
-- Ejecutá este script en el SQL Editor de Supabase si ya tenías COMPLETE_SETUP_3 instalado.
-- Es 100% idempotente (puede correrse múltiples veces sin romper datos existentes).
-- =============================================================================

-- 1. ACTUALIZACIÓN DE MODELO FREEMIUM EN STORES
-- El 1er negocio (parent_store_id IS NULL) es 100% gratuito para siempre (plan_type = 'free').
-- Para agregar negocios/sucursales adicionales se requiere Plan Mensual o Anual activo.

alter table public.stores drop constraint if exists stores_plan_type_check;
alter table public.stores
  add constraint stores_plan_type_check
  check (plan_type is null or plan_type in ('free', 'trial', 'monthly', 'yearly'));

alter table public.stores alter column subscription_status set default 'active';
alter table public.stores alter column plan_type set default 'free';

-- Dar de baja automáticamente planes pagos (monthly/yearly) o trials cuya fecha current_period_end ya venció,
-- y migrar locales principales inactivos al Plan Free activo
update public.stores
   set subscription_status = 'active',
       plan_type = 'free',
       current_period_end = null
 where parent_store_id is null
   and (
     subscription_status in ('inactive', 'past_due', 'canceled', 'unpaid')
     or (plan_type in ('trial', 'monthly', 'yearly') and current_period_end is not null and current_period_end <= now())
   );

-- Función SQL reutilizable para caducar automáticamente planes vencidos sin renovación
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

-- Ampliar slugs reservados para las nuevas rutas públicas
alter table public.stores drop constraint if exists stores_slug_not_reserved;
alter table public.stores add constraint stores_slug_not_reserved
  check (slug not in (
    'demo', 'demo-truck', 'admin', 'login', 'api', 'auth', 'p',
    'menu-principal', 'explorar', 'promos', 'mapa', 'que-hacemos', 'gestionar', 'marketing'
  ));

-- Permitir múltiples renovaciones sin colisión si mp_payment_id se reasigna (auditoría real vive en billing_payments)
alter table public.stores drop constraint if exists stores_mp_payment_id_key;

-- 2. FUNCIONES DE SEGURIDAD Y RLS FREEMIUM
-- El local principal del dueño SIEMPRE está activo para editar su catálogo y subir fotos.
-- Las sucursales adicionales requieren suscripción paga vigente (monthly o yearly) en la casa matriz.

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
        -- El 1er negocio (casa matriz) es gratis y activo para siempre
        s.parent_store_id is null
        or
        -- Negocios adicionales requieren Plan Mensual o Anual vigente en el negocio principal
        (
          p.subscription_status = 'active'
          and p.plan_type in ('monthly', 'yearly')
          and p.current_period_end is not null
          and p.current_period_end > now()
        )
      )
  );
$$;

-- Trigger Anti-Tampering actualizado a Freemium:
-- Toda tienda principal creada desde el cliente nace en plan 'free' activa, sin datos de pago falsificables.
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

-- Trigger Freemium de límite de negocios:
-- 1 negocio gratis libre de pagos; para crear el 2º o 3º exige Plan Mensual o Anual activo (+ cupos extra).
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

    -- Regla Freemium: solo planes pagos vigentes pueden agregar negocios adicionales
    if jwt_role in ('authenticated', 'anon') then
      if parent_status <> 'active'
         or coalesce(parent_plan, 'free') not in ('monthly', 'yearly')
         or (parent_period_end is not null and parent_period_end <= now()) then
        raise exception 'Tu primer negocio es gratuito. Para sumar más negocios activá el Plan Mensual o Anual.';
      end if;
    end if;

    select count(*)
      into current_count
      from public.stores
     where parent_store_id = NEW.parent_store_id;

    if current_count >= (2 + parent_extra) then
      raise exception 'Límite de negocios alcanzado (% de % adicionales). Adquirí un cupo extra desde Facturación para continuar.', current_count, (2 + parent_extra);
    end if;
  end if;
  return NEW;
end;
$$;

-- Asegurar que anon también pueda leer plan_type para validar vigencia de sucursales en SSR/ISR
grant select (
  id, name, slug, whatsapp, logo_url, cover_url, tagline,
  location, category_tag,
  accent_color, layout, theme, bg_color, button_style,
  theme_config, subscription_status, plan_type, current_period_end,
  parent_store_id
) on table public.stores to anon;

-- 3. LIBRO MAYOR DE PAGOS MERCADO PAGO + TRANSACCIONES ATÓMICAS (ACID)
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

alter table public.billing_payments alter column store_id drop not null;
alter table public.billing_payments drop constraint if exists billing_payments_store_id_fkey;
alter table public.billing_payments
  add constraint billing_payments_store_id_fkey
  foreign key (store_id) references public.stores(id) on delete set null;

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

create index if not exists billing_payments_store_id_idx on public.billing_payments (store_id, processed_at desc);

alter table public.billing_payments enable row level security;
revoke all on table public.billing_payments from anon, authenticated;
grant all on table public.billing_payments to service_role;

-- RPC Atómica: Acredita un pago aprobado de Mercado Pago con bloqueo de fila (FOR UPDATE) e idempotencia total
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

  -- Bloquear fila del negocio principal para evitar race conditions entre Webhook y Confirm
  select * into v_store
    from public.stores
   where id = p_store_id
   for update;

  if not found then
    return jsonb_build_object('applied', false, 'reason', 'store_not_found');
  end if;

  -- Idempotencia estricta sobre billing_payments y mp_webhook_events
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
    update public.stores
       set extra_branches_purchased = v_next_extra
     where id = p_store_id;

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

-- RPC Atómica: Revoca un pago reembolsado o contracargado (vuelve a Freemium sin romper el 1er negocio gratuito)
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
  select * into v_store
    from public.stores
   where id = p_store_id
   for update;

  if not found then
    return jsonb_build_object('revoked', false, 'reason', 'store_not_found');
  end if;

  if exists (select 1 from public.mp_webhook_events where id = v_event_key) then
    return jsonb_build_object('revoked', false, 'already_processed', true, 'slug', v_store.slug);
  end if;

  insert into public.mp_webhook_events (id, topic)
  values (v_event_key, 'payment.' || p_reason);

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
      update public.stores
         set current_period_end = v_next_end
       where id = p_store_id;
    else
      -- En Freemium el 1er negocio vuelve a plan 'free' activo; las sucursales adicionales se pausan automáticamente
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

-- 4. ANALÍTICAS DE TRÁFICO POR NEGOCIO / SUCURSAL, DÍA Y ZONA HORARIA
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

-- 5. MAPA GASTRONÓMICO (MARCADORES DE COMIDA ESTILO GHIBLI - SOLO ADMIN CREA/BORRA)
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

-- 6. FEED "¿QUÉ HACEMOS?" (PUBLICACIONES DEL ADMINISTRADOR HASTA 3 FOTOS)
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

-- 7. ROTACIÓN AVANZADA DE PUBLICACIONES (EXPLORAR + ¿QUÉ HACEMOS?) Y TICKETS DE LOCALES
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

-- 8. BLINDAJE DE SEARCH_PATH, EJECUCIÓN RPC Y COBERTURA DE CLAVES FORÁNEAS
create or replace function public.all_https_urls(urls text[])
returns boolean
language sql
immutable
set search_path = public
as $$
  select coalesce(bool_and(u ~ '^https://[^\s]+$' and char_length(u) <= 500), true)
  from unnest(urls) as u;
$$;

revoke all on function public.expire_overdue_subscriptions() from public, anon, authenticated;
grant execute on function public.expire_overdue_subscriptions() to service_role;

revoke all on function public.current_user_has_active_store() from public, anon;
grant execute on function public.current_user_has_active_store() to authenticated, service_role;

revoke all on function public.is_store_owner_active(uuid) from public, anon;
grant execute on function public.is_store_owner_active(uuid) to authenticated, service_role;

create index if not exists admin_feed_posts_created_by_idx on public.admin_feed_posts (created_by);
create index if not exists publication_requests_reviewed_by_idx on public.publication_requests (reviewed_by);
create index if not exists gastro_map_markers_store_id_idx on public.gastro_map_markers (store_id);
create index if not exists gastro_map_markers_created_by_idx on public.gastro_map_markers (created_by);

-- 9. TIPO DE NEGOCIO (LOCAL vs FOOD TRUCK), PIN PROPIO DEL DUEÑO Y PUNTOS DE EVENTO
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

-- 10. MODERACIÓN ANTI-TROLLEO: SOLICITUDES DE UBICACIÓN EN EL MAPA Y ADHESIÓN A EVENTOS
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

-- 11. OPTIMIZACIÓN DE RENDIMIENTO: SEPARACIÓN RLS, ÍNDICES COMPUESTOS Y RPCS SQL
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
