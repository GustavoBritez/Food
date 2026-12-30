-- =============================================================================
-- CARTA APP · MIGRACIÓN V5: SISTEMA DE GESTIÓN, ATRIBUCIÓN Y PREDICTIBILIDAD DE MARKETING
-- =============================================================================
-- 100% idempotente. Diseñado para FinOps (cuota 500 MB Supabase), Zero-PII para
-- comensales (hashes diarios anónimos) y aislamiento estricto RBAC (service_role).
-- =============================================================================

-- 0. RESERVAR RUTA '/p/marketing' EN STORES
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'stores_slug_not_marketing_check'
  ) then
    alter table public.stores
      add constraint stores_slug_not_marketing_check
      check (slug <> 'marketing');
  end if;
end;
$$;

-- 1. COLUMNAS ADITIVAS DE ATRIBUCIÓN EN STORES (ORIGEN DEL LOCAL)
alter table public.stores
  add column if not exists acquisition_campaign text check (acquisition_campaign is null or char_length(acquisition_campaign) <= 64),
  add column if not exists acquisition_source text check (acquisition_source is null or char_length(acquisition_source) <= 64),
  add column if not exists acquisition_medium text check (acquisition_medium is null or char_length(acquisition_medium) <= 64);

create index if not exists stores_acquisition_campaign_idx
  on public.stores (acquisition_campaign)
  where acquisition_campaign is not null;

-- 2. TABLA DE CAMPAÑAS DE MARKETING (DIGITAL + FOLLETOS FÍSICOS CON QR)
create table if not exists public.marketing_campaigns (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (char_length(name) between 2 and 120),
  slug              text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  channel           text not null check (channel in (
    'instagram', 'tiktok', 'meta_ads', 'google_ads', 'folleto_qr',
    'influencer', 'whatsapp', 'email', 'organico', 'otro'
  )),
  target_audience   text not null check (target_audience in ('b2c_comensal', 'b2b_local', 'mixto')),
  destination_path  text not null default '/mapa' check (destination_path ~ '^/[a-zA-Z0-9/_-]*$' and char_length(destination_path) <= 120),
  neighborhood      text check (neighborhood is null or char_length(neighborhood) <= 80),
  budget_ars        numeric(12, 2) not null default 0 check (budget_ars >= 0),
  budget_usd        numeric(12, 2) not null default 0 check (budget_usd >= 0),
  starts_at         date,
  ends_at           date,
  status            text not null default 'active' check (status in ('draft', 'active', 'paused', 'completed')),
  notes             text check (notes is null or char_length(notes) <= 1000),
  created_by        uuid references auth.users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists marketing_campaigns_status_created_idx
  on public.marketing_campaigns (status, created_at desc);
create index if not exists marketing_campaigns_channel_idx
  on public.marketing_campaigns (channel);
create index if not exists marketing_campaigns_created_by_idx
  on public.marketing_campaigns (created_by);

alter table public.marketing_campaigns enable row level security;
revoke all on table public.marketing_campaigns from anon, authenticated;
grant all on table public.marketing_campaigns to service_role;

-- 3. TABLA DE EVENTOS DE EMBUDO B2C / B2B (ZERO-PII)
create table if not exists public.marketing_events (
  id             uuid primary key default gen_random_uuid(),
  event_name     text not null check (event_name in (
    'landing_view', 'map_open', 'map_pin_click', 'event_view', 'promo_click',
    'menu_view', 'whatsapp_click', 'table_order', 'pwa_install',
    'demo_click', 'b2b_signup_start', 'store_created_free',
    'checkout_started', 'subscription_paid'
  )),
  audience       text not null default 'b2c' check (audience in ('b2c', 'b2b')),
  store_id       uuid references public.stores(id) on delete set null,
  campaign_slug  text check (campaign_slug is null or char_length(campaign_slug) <= 64),
  utm_source     text check (utm_source is null or char_length(utm_source) <= 64),
  utm_medium     text check (utm_medium is null or char_length(utm_medium) <= 64),
  utm_content    text check (utm_content is null or char_length(utm_content) <= 80),
  path           text check (path is null or char_length(path) <= 160),
  neighborhood   text check (neighborhood is null or char_length(neighborhood) <= 80),
  value_usd      numeric(10, 2) check (value_usd is null or value_usd >= 0),
  visitor_hash   text not null check (char_length(visitor_hash) between 8 and 128),
  local_date     date not null default current_date,
  local_hour     smallint not null check (local_hour between 0 and 23),
  created_at     timestamptz not null default now()
);

create index if not exists marketing_events_date_campaign_event_idx
  on public.marketing_events (local_date desc, campaign_slug, event_name);
create index if not exists marketing_events_event_created_idx
  on public.marketing_events (event_name, created_at desc);
create index if not exists marketing_events_store_event_idx
  on public.marketing_events (store_id, event_name);
create index if not exists marketing_events_dedup_idx
  on public.marketing_events (visitor_hash, event_name, created_at desc);

alter table public.marketing_events enable row level security;
revoke all on table public.marketing_events from anon, authenticated;
grant all on table public.marketing_events to service_role;

-- 4. TABLA DE AGREGADOS DIARIOS Y RETENCIÓN FINOPS DE 90 DÍAS
create table if not exists public.marketing_daily_rollups (
  local_date       date not null,
  event_name       text not null,
  audience         text not null,
  campaign_slug    text not null default '',
  utm_source       text not null default '',
  utm_medium       text not null default '',
  neighborhood     text not null default '',
  events_count     int not null default 0,
  unique_visitors  int not null default 0,
  total_value_usd  numeric(12, 2) not null default 0,
  updated_at       timestamptz not null default now(),
  primary key (local_date, event_name, audience, campaign_slug, utm_source, utm_medium, neighborhood)
);

alter table public.marketing_daily_rollups enable row level security;
revoke all on table public.marketing_daily_rollups from anon, authenticated;
grant all on table public.marketing_daily_rollups to service_role;

create or replace function public.rollup_and_prune_marketing_events(
  p_keep_days int default 90
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cutoff_date date := current_date - greatest(14, coalesce(p_keep_days, 90));
  v_rolled int := 0;
  v_deleted int := 0;
begin
  with agg as (
    select
      local_date,
      event_name,
      audience,
      coalesce(campaign_slug, '') as campaign_slug,
      coalesce(utm_source, '') as utm_source,
      coalesce(utm_medium, '') as utm_medium,
      coalesce(neighborhood, '') as neighborhood,
      count(*)::int as events_count,
      count(distinct visitor_hash)::int as unique_visitors,
      coalesce(sum(value_usd), 0)::numeric(12, 2) as total_value_usd
    from public.marketing_events
    where local_date < v_cutoff_date
    group by 1, 2, 3, 4, 5, 6, 7
  ),
  upserted as (
    insert into public.marketing_daily_rollups (
      local_date, event_name, audience, campaign_slug, utm_source, utm_medium, neighborhood,
      events_count, unique_visitors, total_value_usd, updated_at
    )
    select
      local_date, event_name, audience, campaign_slug, utm_source, utm_medium, neighborhood,
      events_count, unique_visitors, total_value_usd, now()
    from agg
    on conflict (local_date, event_name, audience, campaign_slug, utm_source, utm_medium, neighborhood)
    do update set
      events_count = public.marketing_daily_rollups.events_count + excluded.events_count,
      unique_visitors = greatest(public.marketing_daily_rollups.unique_visitors, excluded.unique_visitors),
      total_value_usd = public.marketing_daily_rollups.total_value_usd + excluded.total_value_usd,
      updated_at = now()
    returning 1
  )
  select count(*) into v_rolled from upserted;

  with pruned as (
    delete from public.marketing_events
    where local_date < v_cutoff_date
    returning 1
  )
  select count(*) into v_deleted from pruned;

  return jsonb_build_object(
    'cutoff_date', v_cutoff_date,
    'rolled_groups', v_rolled,
    'deleted_events', v_deleted
  );
end;
$$;

revoke all on function public.rollup_and_prune_marketing_events(int) from public, anon, authenticated;
grant execute on function public.rollup_and_prune_marketing_events(int) to service_role;

-- 5. RPC DE INGESTA CON DEDUPLICACIÓN DE 5 MINUTOS
create or replace function public.record_marketing_event(
  p_event_name text,
  p_audience text,
  p_store_id uuid,
  p_campaign_slug text,
  p_utm_source text,
  p_utm_medium text,
  p_utm_content text,
  p_path text,
  p_neighborhood text,
  p_value_usd numeric,
  p_visitor_hash text,
  p_local_date date,
  p_local_hour smallint
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_campaign text := nullif(lower(trim(coalesce(p_campaign_slug, ''))), '');
  v_clean_path text := nullif(trim(coalesce(p_path, '')), '');
  v_neighborhood text := nullif(trim(coalesce(p_neighborhood, '')), '');
begin
  -- Las conversiones transaccionales críticas nunca se descartan por ventana de 5 min
  if p_event_name not in ('store_created_free', 'subscription_paid') then
    if exists (
      select 1
      from public.marketing_events e
      where e.visitor_hash = p_visitor_hash
        and e.event_name = p_event_name
        and coalesce(e.path, '') = coalesce(v_clean_path, '')
        and coalesce(e.campaign_slug, '') = coalesce(v_clean_campaign, '')
        and e.created_at >= (now() - interval '5 minutes')
    ) then
      return false;
    end if;
  end if;

  -- Autocompletar barrio desde el local o la campaña si no vino informado en el evento
  if v_neighborhood is null and p_store_id is not null then
    select nullif(trim(s.location), '') into v_neighborhood
    from public.stores s
    where s.id = p_store_id;
  end if;

  if v_neighborhood is null and v_clean_campaign is not null then
    select nullif(trim(c.neighborhood), '') into v_neighborhood
    from public.marketing_campaigns c
    where c.slug = v_clean_campaign;
  end if;

  insert into public.marketing_events (
    event_name, audience, store_id, campaign_slug,
    utm_source, utm_medium, utm_content, path, neighborhood,
    value_usd, visitor_hash, local_date, local_hour
  ) values (
    p_event_name,
    case when p_audience = 'b2b' then 'b2b' else 'b2c' end,
    p_store_id,
    v_clean_campaign,
    nullif(lower(trim(coalesce(p_utm_source, ''))), ''),
    nullif(lower(trim(coalesce(p_utm_medium, ''))), ''),
    nullif(trim(coalesce(p_utm_content, '')), ''),
    v_clean_path,
    v_neighborhood,
    p_value_usd,
    p_visitor_hash,
    coalesce(p_local_date, current_date),
    greatest(0, least(23, coalesce(p_local_hour, 0)))
  );

  return true;
end;
$$;

revoke all on function public.record_marketing_event(text, text, uuid, text, text, text, text, text, text, numeric, text, date, smallint) from public, anon, authenticated;
grant execute on function public.record_marketing_event(text, text, uuid, text, text, text, text, text, text, numeric, text, date, smallint) to service_role;

-- 6. RPC DE REPORTE DE EMBUDO, CAMPAÑAS, CANALES, BARRIOS Y LÍNEA BASE PREDICTIVA
create or replace function public.get_marketing_predictability_report(
  p_since timestamptz,
  p_until timestamptz default now(),
  p_audience text default 'all',
  p_channel text default 'all'
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with raw_window as (
    select
      e.*,
      coalesce(
        c.channel,
        case
          when e.utm_medium = 'qr' or e.utm_source in ('folleto', 'flyer', 'qr') then 'folleto_qr'
          when e.utm_source in ('instagram', 'ig') then 'instagram'
          when e.utm_source = 'tiktok' then 'tiktok'
          when e.utm_source in ('meta', 'facebook', 'fb', 'meta_ads') then 'meta_ads'
          when e.utm_source in ('google', 'gads', 'google_ads') then 'google_ads'
          when e.utm_source = 'influencer' then 'influencer'
          when e.utm_source in ('whatsapp', 'wa') then 'whatsapp'
          when e.utm_source in ('email', 'newsletter') then 'email'
          when e.campaign_slug is null and e.utm_source is null then 'organico'
          else 'otro'
        end
      ) as resolved_channel
    from public.marketing_events e
    left join public.marketing_campaigns c on c.slug = e.campaign_slug
    where e.created_at >= p_since
      and e.created_at <= coalesce(p_until, now())
  ),
  filtered as (
    select *
    from raw_window
    where (coalesce(p_audience, 'all') = 'all' or audience = p_audience)
      and (coalesce(p_channel, 'all') = 'all' or resolved_channel = p_channel)
  ),
  b2c_funnel as (
    select jsonb_build_object(
      'discovery_visitors', count(distinct visitor_hash) filter (where event_name in ('landing_view', 'map_open', 'promo_click', 'menu_view')),
      'landing_or_map_visitors', count(distinct visitor_hash) filter (where event_name in ('landing_view', 'map_open')),
      'map_pin_or_promo_visitors', count(distinct visitor_hash) filter (where event_name in ('map_pin_click', 'event_view', 'promo_click')),
      'menu_view_visitors', count(distinct visitor_hash) filter (where event_name = 'menu_view'),
      'intent_visitors', count(distinct visitor_hash) filter (where event_name in ('whatsapp_click', 'table_order')),
      'whatsapp_clicks', count(*) filter (where event_name = 'whatsapp_click'),
      'table_orders', count(*) filter (where event_name = 'table_order'),
      'pwa_installs', count(*) filter (where event_name = 'pwa_install')
    ) as data
    from filtered
  ),
  b2b_funnel as (
    select jsonb_build_object(
      'landing_visitors', count(distinct visitor_hash) filter (where event_name = 'landing_view'),
      'demo_clicks', count(distinct visitor_hash) filter (where event_name = 'demo_click'),
      'signup_starts', count(distinct visitor_hash) filter (where event_name = 'b2b_signup_start'),
      'stores_created_free', count(*) filter (where event_name = 'store_created_free'),
      'checkouts_started', count(*) filter (where event_name = 'checkout_started'),
      'subscriptions_paid', count(*) filter (where event_name = 'subscription_paid'),
      'revenue_usd', coalesce(sum(value_usd) filter (where event_name = 'subscription_paid'), 0)
    ) as data
    from filtered
  ),
  campaign_metrics as (
    select
      c.id,
      c.name,
      c.slug,
      c.channel,
      c.target_audience,
      c.destination_path,
      c.neighborhood,
      c.budget_ars,
      c.budget_usd,
      c.starts_at,
      c.ends_at,
      c.status,
      c.notes,
      c.created_at,
      count(distinct f.visitor_hash)::int as unique_visitors,
      (count(*) filter (where f.event_name = 'menu_view'))::int as menu_views,
      (count(*) filter (where f.event_name in ('whatsapp_click', 'table_order')))::int as b2c_intent_actions,
      (count(*) filter (where f.event_name = 'pwa_install'))::int as pwa_installs,
      (count(*) filter (where f.event_name = 'demo_click'))::int as demo_clicks,
      (count(*) filter (where f.event_name = 'b2b_signup_start'))::int as signup_starts,
      (count(*) filter (where f.event_name = 'store_created_free'))::int as stores_free,
      (count(*) filter (where f.event_name = 'checkout_started'))::int as checkouts_started,
      (count(*) filter (where f.event_name = 'subscription_paid'))::int as stores_paid,
      coalesce(sum(f.value_usd) filter (where f.event_name = 'subscription_paid'), 0)::numeric(12, 2) as revenue_usd
    from public.marketing_campaigns c
    left join filtered f on f.campaign_slug = c.slug
    where (coalesce(p_channel, 'all') = 'all' or c.channel = p_channel)
    group by c.id
  ),
  campaigns_json as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', id,
          'name', name,
          'slug', slug,
          'channel', channel,
          'target_audience', target_audience,
          'destination_path', destination_path,
          'neighborhood', neighborhood,
          'budget_ars', budget_ars,
          'budget_usd', budget_usd,
          'starts_at', starts_at,
          'ends_at', ends_at,
          'status', status,
          'notes', notes,
          'created_at', created_at,
          'unique_visitors', unique_visitors,
          'menu_views', menu_views,
          'b2c_intent_actions', b2c_intent_actions,
          'pwa_installs', pwa_installs,
          'demo_clicks', demo_clicks,
          'signup_starts', signup_starts,
          'stores_free', stores_free,
          'checkouts_started', checkouts_started,
          'stores_paid', stores_paid,
          'revenue_usd', revenue_usd
        )
        order by created_at desc
      ),
      '[]'::jsonb
    ) as list
    from campaign_metrics
  ),
  channel_budgets as (
    select
      channel,
      coalesce(sum(budget_ars), 0)::numeric(12, 2) as budget_ars,
      coalesce(sum(budget_usd), 0)::numeric(12, 2) as budget_usd
    from public.marketing_campaigns
    where status in ('active', 'completed', 'paused')
      and (coalesce(p_channel, 'all') = 'all' or channel = p_channel)
    group by channel
  ),
  channel_events as (
    select
      resolved_channel as channel,
      count(*)::int as total_events,
      count(distinct visitor_hash)::int as unique_visitors,
      (count(*) filter (where event_name = 'menu_view'))::int as menu_views,
      (count(*) filter (where event_name in ('whatsapp_click', 'table_order')))::int as b2c_intent_actions,
      (count(*) filter (where event_name = 'store_created_free'))::int as stores_free,
      (count(*) filter (where event_name = 'subscription_paid'))::int as stores_paid,
      coalesce(sum(value_usd) filter (where event_name = 'subscription_paid'), 0)::numeric(12, 2) as revenue_usd
    from filtered
    group by resolved_channel
  ),
  all_channels as (
    select coalesce(ce.channel, cb.channel) as channel,
           coalesce(ce.total_events, 0) as total_events,
           coalesce(ce.unique_visitors, 0) as unique_visitors,
           coalesce(ce.menu_views, 0) as menu_views,
           coalesce(ce.b2c_intent_actions, 0) as b2c_intent_actions,
           coalesce(ce.stores_free, 0) as stores_free,
           coalesce(ce.stores_paid, 0) as stores_paid,
           coalesce(ce.revenue_usd, 0) as revenue_usd,
           coalesce(cb.budget_ars, 0) as budget_ars,
           coalesce(cb.budget_usd, 0) as budget_usd
    from channel_events ce
    full outer join channel_budgets cb on cb.channel = ce.channel
  ),
  channels_json as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'channel', channel,
          'sample_size', total_events,
          'unique_visitors', unique_visitors,
          'menu_views', menu_views,
          'b2c_intent_actions', b2c_intent_actions,
          'stores_free', stores_free,
          'stores_paid', stores_paid,
          'revenue_usd', revenue_usd,
          'budget_ars', budget_ars,
          'budget_usd', budget_usd
        )
        order by unique_visitors desc, budget_usd desc
      ),
      '[]'::jsonb
    ) as list
    from all_channels
    where channel is not null
  ),
  neighborhoods_json as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'neighborhood', neighborhood_key,
          'unique_visitors', unique_visitors,
          'menu_views', menu_views,
          'b2c_intent_actions', b2c_intent_actions,
          'stores_free', stores_free,
          'stores_paid', stores_paid
        )
        order by b2c_intent_actions desc, unique_visitors desc
      ),
      '[]'::jsonb
    ) as list
    from (
      select
        coalesce(nullif(trim(neighborhood), ''), 'Sin barrio especificado') as neighborhood_key,
        count(distinct visitor_hash)::int as unique_visitors,
        (count(*) filter (where event_name = 'menu_view'))::int as menu_views,
        (count(*) filter (where event_name in ('whatsapp_click', 'table_order')))::int as b2c_intent_actions,
        (count(*) filter (where event_name = 'store_created_free'))::int as stores_free,
        (count(*) filter (where event_name = 'subscription_paid'))::int as stores_paid
      from filtered
      group by 1
    ) n
  ),
  hours_json as (
    select coalesce(jsonb_object_agg(local_hour::text, cnt), '{}'::jsonb) as map
    from (
      select local_hour, count(*)::int as cnt
      from filtered
      where local_hour between 0 and 23
      group by local_hour
    ) h
  ),
  weekdays_json as (
    select coalesce(jsonb_object_agg(dow::text, cnt), '{}'::jsonb) as map
    from (
      select extract(dow from local_date)::int as dow, count(*)::int as cnt
      from filtered
      group by 1
    ) w
  ),
  daily_json as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'date', local_date::text,
          'unique_visitors', unique_visitors,
          'b2c_intent_actions', b2c_intent_actions,
          'stores_free', stores_free,
          'stores_paid', stores_paid
        )
        order by local_date asc
      ),
      '[]'::jsonb
    ) as list
    from (
      select
        local_date,
        count(distinct visitor_hash)::int as unique_visitors,
        (count(*) filter (where event_name in ('whatsapp_click', 'table_order')))::int as b2c_intent_actions,
        (count(*) filter (where event_name = 'store_created_free'))::int as stores_free,
        (count(*) filter (where event_name = 'subscription_paid'))::int as stores_paid
      from filtered
      group by local_date
    ) d
  ),
  hist_30d as (
    select
      coalesce(
        c.channel,
        case
          when e.utm_medium = 'qr' or e.utm_source in ('folleto', 'flyer', 'qr') then 'folleto_qr'
          when e.utm_source in ('instagram', 'ig') then 'instagram'
          when e.utm_source = 'tiktok' then 'tiktok'
          when e.utm_source in ('meta', 'facebook', 'fb', 'meta_ads') then 'meta_ads'
          when e.utm_source in ('google', 'gads', 'google_ads') then 'google_ads'
          when e.utm_source = 'influencer' then 'influencer'
          when e.utm_source in ('whatsapp', 'wa') then 'whatsapp'
          when e.utm_source in ('email', 'newsletter') then 'email'
          when e.campaign_slug is null and e.utm_source is null then 'organico'
          else 'otro'
        end
      ) as channel,
      count(*)::int as sample_size,
      count(distinct e.visitor_hash)::int as unique_visitors,
      (count(*) filter (where e.event_name in ('whatsapp_click', 'table_order')))::int as b2c_intent_actions,
      (count(*) filter (where e.event_name = 'store_created_free'))::int as stores_free,
      (count(*) filter (where e.event_name = 'subscription_paid'))::int as stores_paid,
      coalesce(sum(e.value_usd) filter (where e.event_name = 'subscription_paid'), 0)::numeric(12, 2) as revenue_usd
    from public.marketing_events e
    left join public.marketing_campaigns c on c.slug = e.campaign_slug
    where e.created_at >= (now() - interval '30 days')
    group by 1
  ),
  baseline_json as (
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'channel', coalesce(h.channel, cb.channel),
          'sample_size', coalesce(h.sample_size, 0),
          'unique_visitors', coalesce(h.unique_visitors, 0),
          'b2c_intent_actions', coalesce(h.b2c_intent_actions, 0),
          'stores_free', coalesce(h.stores_free, 0),
          'stores_paid', coalesce(h.stores_paid, 0),
          'revenue_usd', coalesce(h.revenue_usd, 0),
          'budget_ars', coalesce(cb.budget_ars, 0),
          'budget_usd', coalesce(cb.budget_usd, 0)
        )
      ),
      '[]'::jsonb
    ) as list
    from hist_30d h
    full outer join (
      select channel,
             coalesce(sum(budget_ars), 0)::numeric(12, 2) as budget_ars,
             coalesce(sum(budget_usd), 0)::numeric(12, 2) as budget_usd
      from public.marketing_campaigns
      where created_at >= (now() - interval '30 days') or status = 'active'
      group by channel
    ) cb on cb.channel = h.channel
    where coalesce(h.channel, cb.channel) is not null
  ),
  totals_budget as (
    select
      coalesce(sum(budget_ars), 0)::numeric(12, 2) as total_budget_ars,
      coalesce(sum(budget_usd), 0)::numeric(12, 2) as total_budget_usd
    from public.marketing_campaigns
    where (coalesce(p_channel, 'all') = 'all' or channel = p_channel)
      and status in ('active', 'completed', 'paused')
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'budget_ars', (select total_budget_ars from totals_budget),
      'budget_usd', (select total_budget_usd from totals_budget),
      'sample_size', (select count(*)::int from filtered),
      'unique_visitors', (select count(distinct visitor_hash)::int from filtered)
    ),
    'b2c_funnel', (select data from b2c_funnel),
    'b2b_funnel', (select data from b2b_funnel),
    'campaigns', (select list from campaigns_json),
    'by_channel', (select list from channels_json),
    'by_neighborhood', (select list from neighborhoods_json),
    'by_hour', (select map from hours_json),
    'by_weekday', (select map from weekdays_json),
    'daily_series', (select list from daily_json),
    'baseline_30d', (select list from baseline_json)
  );
$$;

revoke all on function public.get_marketing_predictability_report(timestamptz, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.get_marketing_predictability_report(timestamptz, timestamptz, text, text) to service_role;
