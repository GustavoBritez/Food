-- =============================================================================
-- CARTA APP · MIGRACIÓN V6: CRM OPERATIVO DE LOCALES, PROSPECCIÓN Y ALERTAS DE VENCIMIENTO
-- =============================================================================
-- 100% idempotente. Permite a Marketing y Dirección gestionar prospección por
-- barrio en CABA, activación de locales Free y retención de planes por vencer,
-- sin exponer jamás mp_payment_id, mp_preference_id ni billing_payments.
-- =============================================================================

-- 1. TRAZABILIDAD DE VENCIMIENTOS RECIENTES EN STORES
alter table public.stores
  add column if not exists last_paid_period_end timestamptz,
  add column if not exists last_paid_plan text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'stores_last_paid_plan_check'
  ) then
    alter table public.stores
      add constraint stores_last_paid_plan_check
      check (last_paid_plan is null or last_paid_plan in ('trial', 'monthly', 'yearly'));
  end if;
end;
$$;

create index if not exists stores_last_paid_period_end_idx
  on public.stores (last_paid_period_end desc)
  where last_paid_period_end is not null;

-- Actualizar expire_overdue_subscriptions() para conservar last_paid_period_end y last_paid_plan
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
       set last_paid_period_end = current_period_end,
           last_paid_plan = plan_type,
           subscription_status = 'active',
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

revoke all on function public.expire_overdue_subscriptions() from public, anon, authenticated;
grant execute on function public.expire_overdue_subscriptions() to service_role;

-- Actualizar protect_stores_billing_columns() para blindar también columnas de atribución y vencimiento histórico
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
      NEW.last_paid_period_end := null;
      NEW.last_paid_plan := null;
      NEW.mp_payment_id := null;
      NEW.mp_preference_id := null;
      NEW.mp_merchant_order_id := null;
      NEW.extra_branches_purchased := 0;
    elsif TG_OP = 'UPDATE' then
      if (NEW.subscription_status is distinct from OLD.subscription_status) or
         (NEW.plan_type is distinct from OLD.plan_type) or
         (NEW.trial_end is distinct from OLD.trial_end) or
         (NEW.current_period_end is distinct from OLD.current_period_end) or
         (NEW.last_paid_period_end is distinct from OLD.last_paid_period_end) or
         (NEW.last_paid_plan is distinct from OLD.last_paid_plan) or
         (NEW.mp_payment_id is distinct from OLD.mp_payment_id) or
         (NEW.mp_preference_id is distinct from OLD.mp_preference_id) or
         (NEW.mp_merchant_order_id is distinct from OLD.mp_merchant_order_id) or
         (NEW.extra_branches_purchased is distinct from OLD.extra_branches_purchased) or
         (NEW.acquisition_campaign is distinct from OLD.acquisition_campaign) or
         (NEW.acquisition_source is distinct from OLD.acquisition_source) or
         (NEW.acquisition_medium is distinct from OLD.acquisition_medium) then
        raise exception 'Acceso denegado: No está permitido modificar columnas de facturación o atribución directamente.';
      end if;
    end if;
  end if;
  return NEW;
end;
$$;

-- 2. TABLA SEPARADA DE SEGUIMIENTO COMERCIAL CRM
create table if not exists public.marketing_store_crm (
  store_id            uuid primary key references public.stores(id) on delete cascade,
  crm_status          text not null default 'sin_contactar'
    check (crm_status in (
      'sin_contactar', 'contactado', 'en_negociacion',
      'renovacion_avisada', 'convertido', 'no_interesado'
    )),
  priority            text not null default 'normal'
    check (priority in ('baja', 'normal', 'alta')),
  last_contacted_at   timestamptz,
  last_contacted_by   uuid references auth.users(id) on delete set null,
  next_followup_at    date,
  notes               text check (notes is null or char_length(notes) <= 1000),
  updated_at          timestamptz not null default now()
);

create index if not exists marketing_store_crm_status_updated_idx
  on public.marketing_store_crm (crm_status, updated_at desc);
create index if not exists marketing_store_crm_followup_idx
  on public.marketing_store_crm (next_followup_at);
create index if not exists marketing_store_crm_contacted_by_idx
  on public.marketing_store_crm (last_contacted_by);

alter table public.marketing_store_crm enable row level security;
revoke all on table public.marketing_store_crm from anon, authenticated;
grant all on table public.marketing_store_crm to service_role;

-- 3. RPC SQL 1: KPIS DE PROSPECCIÓN, MAPA Y VENCIMIENTOS
create or replace function public.get_marketing_stores_kpis()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with prod_counts as (
    select store_id, count(*)::int as cnt
    from public.products
    where available = true
    group by store_id
  ),
  branch_counts as (
    select parent_store_id as store_id, count(*)::int as cnt
    from public.stores
    where parent_store_id is not null
    group by parent_store_id
  ),
  map_pins as (
    select distinct on (store_id)
      store_id, lat, lng
    from public.gastro_map_markers
    where store_id is not null
    order by store_id, updated_at desc nulls last, created_at desc
  ),
  visits_30d as (
    select store_id, count(*)::int as cnt
    from public.store_visits
    where visited_at >= (now() - interval '30 days')
    group by store_id
  ),
  enriched as (
    select
      s.id,
      s.parent_store_id,
      coalesce(nullif(trim(s.location), ''), 'Sin barrio') as neighborhood,
      s.business_type,
      s.current_period_end,
      s.last_paid_period_end,
      case
        when s.parent_store_id is not null then
          case
            when p.subscription_status = 'active'
                 and p.plan_type in ('monthly', 'yearly')
                 and p.current_period_end is not null
                 and p.current_period_end > now()
            then p.plan_type
            else 'free'
          end
        when s.subscription_status = 'active'
             and s.plan_type in ('monthly', 'yearly')
             and s.current_period_end is not null
             and s.current_period_end > now()
        then s.plan_type
        else 'free'
      end as effective_plan,
      coalesce(pc.cnt, 0) as products_count,
      coalesce(bc.cnt, 0) as branches_count,
      (mp.store_id is not null) as is_on_map,
      coalesce(v30.cnt, 0) as visits_30d
    from public.stores s
    left join public.stores p on p.id = s.parent_store_id
    left join prod_counts pc on pc.store_id = coalesce(s.parent_store_id, s.id)
    left join branch_counts bc on bc.store_id = s.id
    left join map_pins mp on mp.store_id = s.id
    left join visits_30d v30 on v30.store_id = s.id
  ),
  neighborhood_agg as (
    select
      neighborhood,
      count(*)::int as total,
      (count(*) filter (where parent_store_id is null and effective_plan = 'free'))::int as free_count,
      (count(*) filter (where parent_store_id is null and effective_plan = 'free' and is_on_map))::int as free_on_map_count,
      (count(*) filter (where parent_store_id is null and effective_plan in ('monthly', 'yearly')))::int as paid_count,
      coalesce(sum(visits_30d), 0)::int as visits_30d
    from enriched
    group by neighborhood
  )
  select jsonb_build_object(
    'total_stores', (select count(*)::int from enriched),
    'main_stores', (select count(*)::int from enriched where parent_store_id is null),
    'branches', (select count(*)::int from enriched where parent_store_id is not null),
    'total_free', (select count(*)::int from enriched where parent_store_id is null and effective_plan = 'free'),
    'small_free_total', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan = 'free'
        and branches_count = 0
        and products_count <= 20
    ),
    'small_free_on_map', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan = 'free'
        and branches_count = 0
        and products_count <= 20
        and is_on_map
    ),
    'free_without_map', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan = 'free'
        and not is_on_map
    ),
    'free_without_products', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan = 'free'
        and products_count = 0
    ),
    'paid_monthly', (
      select count(*)::int from enriched
      where parent_store_id is null and effective_plan = 'monthly'
    ),
    'paid_yearly', (
      select count(*)::int from enriched
      where parent_store_id is null and effective_plan = 'yearly'
    ),
    'expiring_3d', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan in ('monthly', 'yearly')
        and current_period_end <= (now() + interval '3 days')
    ),
    'expiring_7d', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan in ('monthly', 'yearly')
        and current_period_end <= (now() + interval '7 days')
    ),
    'expiring_15d', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan in ('monthly', 'yearly')
        and current_period_end <= (now() + interval '15 days')
    ),
    'recently_expired_15d', (
      select count(*)::int from enriched
      where parent_store_id is null
        and effective_plan = 'free'
        and (
          (last_paid_period_end is not null and last_paid_period_end >= (now() - interval '15 days'))
          or
          (current_period_end is not null and current_period_end <= now() and current_period_end >= (now() - interval '15 days'))
        )
    ),
    'by_neighborhood', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'neighborhood', neighborhood,
            'total', total,
            'free_count', free_count,
            'free_on_map_count', free_on_map_count,
            'paid_count', paid_count,
            'visits_30d', visits_30d
          )
          order by free_on_map_count desc, free_count desc, visits_30d desc
        )
        from neighborhood_agg
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.get_marketing_stores_kpis() from public, anon, authenticated;
grant execute on function public.get_marketing_stores_kpis() to service_role;

-- 4. RPC SQL 2: DIRECTORIO FILTRABLE Y PAGINADO EN SERVIDOR (SIN COLUMNAS DE COBRO)
create or replace function public.get_marketing_stores_directory(
  p_search text default null,
  p_registered_from date default null,
  p_registered_to date default null,
  p_plan_filter text default 'all',
  p_map_filter text default 'all',
  p_size_filter text default 'all',
  p_neighborhood text default null,
  p_crm_status text default 'all',
  p_sort_by text default 'created_desc',
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with prod_counts as (
    select store_id, count(*)::int as cnt
    from public.products
    where available = true
    group by store_id
  ),
  branch_counts as (
    select parent_store_id as store_id, count(*)::int as cnt
    from public.stores
    where parent_store_id is not null
    group by parent_store_id
  ),
  map_pins as (
    select distinct on (store_id)
      store_id, lat, lng
    from public.gastro_map_markers
    where store_id is not null
    order by store_id, updated_at desc nulls last, created_at desc
  ),
  visits_30d as (
    select store_id, count(*)::int as cnt
    from public.store_visits
    where visited_at >= (now() - interval '30 days')
    group by store_id
  ),
  active_promos as (
    select store_id, count(*)::int as cnt
    from public.promo_posts
    where store_id is not null
      and is_active = true
      and expires_at > now()
    group by store_id
  ),
  base as (
    select
      s.id,
      s.name,
      s.slug,
      s.whatsapp,
      s.location,
      coalesce(nullif(trim(s.location), ''), 'Sin barrio') as neighborhood_norm,
      s.category_tag,
      coalesce(s.business_type, 'local') as business_type,
      (s.parent_store_id is not null) as is_branch,
      s.created_at,
      s.acquisition_campaign,
      s.acquisition_source,
      case
        when s.parent_store_id is not null then
          case
            when p.subscription_status = 'active'
                 and p.plan_type in ('monthly', 'yearly')
                 and p.current_period_end is not null
                 and p.current_period_end > now()
            then p.plan_type
            else 'free'
          end
        when s.subscription_status = 'active'
             and s.plan_type in ('monthly', 'yearly')
             and s.current_period_end is not null
             and s.current_period_end > now()
        then s.plan_type
        else 'free'
      end as effective_plan,
      case
        when s.parent_store_id is not null then p.current_period_end
        else s.current_period_end
      end as effective_period_end,
      coalesce(
        case when s.parent_store_id is not null then p.last_paid_period_end else s.last_paid_period_end end,
        case
          when (case when s.parent_store_id is not null then p.current_period_end else s.current_period_end end) <= now()
          then (case when s.parent_store_id is not null then p.current_period_end else s.current_period_end end)
          else null
        end
      ) as effective_last_paid_end,
      coalesce(pc.cnt, 0) as products_count,
      coalesce(bc.cnt, 0) as branches_count,
      (mp.store_id is not null) as is_on_map,
      mp.lat as map_lat,
      mp.lng as map_lng,
      coalesce(v30.cnt, 0) as visits_30d,
      coalesce(ap.cnt, 0) as active_promos_count,
      coalesce(crm.crm_status, 'sin_contactar') as crm_status,
      coalesce(crm.priority, 'normal') as priority,
      crm.last_contacted_at,
      crm.next_followup_at,
      crm.notes
    from public.stores s
    left join public.stores p on p.id = s.parent_store_id
    left join prod_counts pc on pc.store_id = coalesce(s.parent_store_id, s.id)
    left join branch_counts bc on bc.store_id = s.id
    left join map_pins mp on mp.store_id = s.id
    left join visits_30d v30 on v30.store_id = s.id
    left join active_promos ap on ap.store_id = s.id
    left join public.marketing_store_crm crm on crm.store_id = s.id
  ),
  computed as (
    select
      b.*,
      case
        when b.effective_plan in ('monthly', 'yearly') and b.effective_period_end is not null then
          ceil(extract(epoch from (b.effective_period_end - now())) / 86400.0)::int
        when b.effective_plan = 'free' and b.effective_last_paid_end is not null then
          floor(extract(epoch from (b.effective_last_paid_end - now())) / 86400.0)::int
        else null
      end as days_until_expiration
    from base b
  ),
  filtered as (
    select *
    from computed c
    where
      (
        nullif(trim(coalesce(p_search, '')), '') is null
        or c.name ilike '%' || trim(p_search) || '%'
        or c.slug ilike '%' || trim(p_search) || '%'
        or coalesce(c.location, '') ilike '%' || trim(p_search) || '%'
        or c.whatsapp ilike '%' || trim(p_search) || '%'
      )
      and (p_registered_from is null or (c.created_at at time zone 'America/Argentina/Buenos_Aires')::date >= p_registered_from)
      and (p_registered_to is null or (c.created_at at time zone 'America/Argentina/Buenos_Aires')::date <= p_registered_to)
      and (
        coalesce(p_plan_filter, 'all') = 'all'
        or (p_plan_filter = 'free' and c.effective_plan = 'free')
        or (p_plan_filter = 'monthly' and c.effective_plan = 'monthly')
        or (p_plan_filter = 'yearly' and c.effective_plan = 'yearly')
        or (p_plan_filter = 'paid' and c.effective_plan in ('monthly', 'yearly'))
        or (p_plan_filter = 'expiring_3d' and not c.is_branch and c.effective_plan in ('monthly', 'yearly') and c.days_until_expiration is not null and c.days_until_expiration between 0 and 3)
        or (p_plan_filter = 'expiring_7d' and not c.is_branch and c.effective_plan in ('monthly', 'yearly') and c.days_until_expiration is not null and c.days_until_expiration between 0 and 7)
        or (p_plan_filter = 'expiring_15d' and not c.is_branch and c.effective_plan in ('monthly', 'yearly') and c.days_until_expiration is not null and c.days_until_expiration between 0 and 15)
        or (p_plan_filter = 'recently_expired' and not c.is_branch and c.effective_plan = 'free' and c.effective_last_paid_end is not null and c.effective_last_paid_end >= (now() - interval '15 days'))
      )
      and (
        coalesce(p_map_filter, 'all') = 'all'
        or (p_map_filter = 'on_map' and c.is_on_map)
        or (p_map_filter = 'not_on_map' and not c.is_on_map)
      )
      and (
        coalesce(p_size_filter, 'all') = 'all'
        or (p_size_filter = 'small_free' and not c.is_branch and c.effective_plan = 'free' and c.branches_count = 0 and c.products_count <= 20)
        or (p_size_filter = 'empty_menu' and c.products_count = 0)
        or (p_size_filter = 'multi_branch' and (c.is_branch or c.branches_count > 0))
        or (p_size_filter = 'food_truck' and c.business_type = 'food_truck')
      )
      and (
        nullif(trim(coalesce(p_neighborhood, '')), '') is null
        or lower(c.neighborhood_norm) = lower(trim(p_neighborhood))
      )
      and (
        coalesce(p_crm_status, 'all') = 'all'
        or c.crm_status = p_crm_status
      )
  ),
  paged as (
    select *
    from filtered f
    order by
      case when p_sort_by = 'created_asc' then f.created_at end asc,
      case when p_sort_by = 'expiring_asc' then coalesce(f.days_until_expiration, 999999) end asc,
      case when p_sort_by = 'visits_desc' then f.visits_30d end desc,
      case when p_sort_by = 'name_asc' then lower(f.name) end asc,
      f.created_at desc
    limit greatest(1, least(500, coalesce(p_limit, 50)))
    offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
    'total_count', (select count(*)::int from filtered),
    'items', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'id', id,
            'name', name,
            'slug', slug,
            'whatsapp', whatsapp,
            'location', location,
            'category_tag', category_tag,
            'business_type', business_type,
            'is_branch', is_branch,
            'created_at', created_at,
            'acquisition_campaign', acquisition_campaign,
            'acquisition_source', acquisition_source,
            'effective_plan', effective_plan,
            'current_period_end', effective_period_end,
            'last_paid_period_end', effective_last_paid_end,
            'days_until_expiration', days_until_expiration,
            'products_count', products_count,
            'branches_count', branches_count,
            'is_on_map', is_on_map,
            'map_lat', map_lat,
            'map_lng', map_lng,
            'visits_30d', visits_30d,
            'active_promos_count', active_promos_count,
            'crm_status', crm_status,
            'priority', priority,
            'last_contacted_at', last_contacted_at,
            'next_followup_at', next_followup_at,
            'notes', notes
          )
        )
        from paged
      ),
      '[]'::jsonb
    )
  );
$$;

revoke all on function public.get_marketing_stores_directory(text, date, date, text, text, text, text, text, text, int, int) from public, anon, authenticated;
grant execute on function public.get_marketing_stores_directory(text, date, date, text, text, text, text, text, text, int, int) to service_role;

-- Endurecer permisos EXECUTE de funciones trigger internas (evita exposición por PostgREST /rpc)
revoke execute on function public.check_store_branch_limit() from public, anon, authenticated;
revoke execute on function public.protect_stores_billing_columns() from public, anon, authenticated;
revoke execute on function public.protect_stores_with_billing_history() from public, anon, authenticated;
